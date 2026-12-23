"""Booking confirmation emails (server/mailer.py), with Resend faked."""

import json
from datetime import date

import httpx
import pytest

from server import hotel, mailer
from server.models import Booking
from server.tests.test_rooms_catalog import ARRIVAL, book_room, catalog  # noqa: F401 (fixture)

DETAILS = dict(
    name="Sara Haddad",
    reference="ABCDEF",
    room="Double, room 202",
    arrival=date(2027, 1, 12),
    departure=date(2027, 1, 14),
    adults=2,
    rate="Flexible",
    total_cents=123700,
    currency="EUR",
    cancellation="Free cancellation until 36 hours before arrival",
    cancellation_fee_from="2027-01-11T05:00:00+01:00",
)


@pytest.fixture
def resend(monkeypatch):
    """Email switched on, with a fake Resend. `answers` holds the status codes to give."""

    class Fake:
        requests: list[httpx.Request] = []
        answers: list = []

    fake = Fake()
    fake.requests, fake.answers = [], []

    def handler(request):
        fake.requests.append(request)
        status = fake.answers.pop(0) if fake.answers else 200
        if isinstance(status, Exception):
            raise status
        return httpx.Response(status, json={"id": "e1"} if status == 200 else {"name": "some_error"})

    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("EMAIL_FROM", "NEXUS Beirut <stay@example.com>")
    monkeypatch.setattr(mailer, "transport", httpx.MockTransport(handler))
    monkeypatch.setattr(mailer, "RETRY_AFTER", (0, 0))
    return fake


async def confirm():
    return await mailer.send_booking_confirmation("sara@example.com", "b1", **DETAILS)


async def test_the_request_to_resend(resend):
    assert await confirm() is True
    [request] = resend.requests
    assert str(request.url) == "https://api.resend.com/emails"
    assert request.headers["Authorization"] == "Bearer re_test"
    assert request.headers["Idempotency-Key"] == "booking-confirmation/b1"
    assert request.headers["User-Agent"]
    body = json.loads(request.content)
    assert body["from"] == "NEXUS Beirut <stay@example.com>" and body["to"] == ["sara@example.com"]
    assert "ABCDEF" in body["subject"]
    for part in (body["text"], body["html"]):
        for fact in (
            "Hello Sara,", "ABCDEF", "Double, room 202", "Tuesday 12 January 2027, from 15:00",
            "2 nights, 2 adults", "EUR 1,237.00", "Free cancellation until Mon 11 Jan, 05:00",
        ):
            assert fact in part


@pytest.mark.parametrize("answers", [[500, 200], [429, 503, 200], [httpx.ConnectError("x"), 200]])
async def test_a_passing_problem_is_tried_again_with_the_same_key(resend, answers):
    resend.answers = list(answers)
    assert await confirm() is True
    assert len(resend.requests) == len(answers)
    assert len({r.headers["Idempotency-Key"] for r in resend.requests}) == 1


@pytest.mark.parametrize("answers, tries", [([401], 1), ([500, 500, 500], 3)])
async def test_a_failure_is_logged_without_the_address(resend, caplog, answers, tries):
    resend.answers = answers
    assert await confirm() is False
    assert len(resend.requests) == tries
    assert "was not sent" in caplog.text and "sara@example.com" not in caplog.text


async def test_without_settings_nothing_is_sent(resend, monkeypatch):
    monkeypatch.setenv("EMAIL_FROM", "")
    assert await confirm() is False and resend.requests == []


@pytest.mark.parametrize(
    "name, greeting",
    [
        ("Sara Haddad", "Hello Sara,"),
        ("Jean-Pierre", "Hello Jean-Pierre,"),
        ("سارة حداد", "Hello سارة,"),
        ("http://evil.example click", "Hello,"),
        ("evil.example", "Hello,"),
        ("<b>Win</b> a prize", "Hello,"),
    ],
)
def test_a_name_that_is_not_a_name_is_not_mailed(name, greeting):
    _, text, html = mailer.booking_confirmation(**{**DETAILS, "name": name})
    assert text.startswith(greeting + "\n")
    assert "evil" not in text + html and "Win" not in text + html


def test_values_are_escaped_and_unknown_ones_left_out(monkeypatch):
    monkeypatch.setattr(hotel, "profile", lambda: {"name": "A & B", "address": None})
    details = {**DETAILS, "rate": "<i>Flex</i>", "total_cents": None, "cancellation": None}
    _, text, html = mailer.booking_confirmation(**details)
    assert "A &amp; B" in html and "&lt;i&gt;Flex" in html and "<i>" not in html
    assert "None" not in text and "Total" not in text and "Address" not in text


async def test_booking_a_room_sends_the_confirmation(client, session, catalog, resend):  # noqa: F811
    response = await book_room(client, session, "305")
    assert response.status_code == 200, response.text
    [request] = resend.requests
    body = json.loads(request.content)
    assert body["to"] == ["pick1@example.com"]
    assert response.json()["apaleo_booking_id"] in body["text"]
    assert "Double, room 305" in body["text"] and "EUR 200.00" in body["text"]
    assert mailer._day(ARRIVAL) in body["text"]


async def test_a_booking_stands_when_the_email_fails(client, session, catalog, resend):  # noqa: F811
    resend.answers = [401]
    response = await book_room(client, session, "305")
    assert response.status_code == 200
    assert (await session.get(Booking, response.json()["id"])).status == "RESERVED"


async def test_no_email_when_the_booking_is_refused(client, session, catalog, resend):  # noqa: F811
    assert (await book_room(client, session, "306")).status_code == 409  # a Twin, not a Double
    assert resend.requests == []
