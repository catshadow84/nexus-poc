"""The front desk bookings list and booking page (server/bookings_list.py)."""

from datetime import date, datetime, time as dtime, timedelta

import pytest

from server import hotel
from server.auth import issue_guest_token
from server.models import Guest, ServiceOrder
from server.seed_rooms import seed_rooms

STAFF_KEY = "test-staff-key-0123456789-0123456789"
STAFF = {"Authorization": f"Bearer {STAFF_KEY}"}
DAY = date(2027, 1, 12)


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("STAFF_API_KEY", STAFF_KEY)
    monkeypatch.delenv("AUTH_DISABLED", raising=False)
    monkeypatch.setattr(hotel, "local_now", lambda: datetime.combine(DAY, dtime(10, 0)))


def at(offset: int) -> datetime:
    return datetime.combine(DAY + timedelta(days=offset), dtime.min)


@pytest.fixture
async def stay(session, make_booking):
    async def _stay(room_id, start, end, status="RESERVED", **extra):
        b = await make_booking(room_id=room_id)
        b.planned_check_in, b.planned_check_out, b.status = at(start), at(end), status
        for k, v in extra.items():
            setattr(b, k, v)
        await session.commit()
        return b

    return _stay


async def view(client, name, **params):
    r = await client.get("/staff/bookings", params={"view": name, **params}, headers=STAFF)
    assert r.status_code == 200, r.text
    return r.json()


def ids(body):
    return [r["booking_id"] for r in body["rows"]]


async def test_each_view_holds_the_right_stays(client, session, stay):
    await seed_rooms(session)
    later = await stay("103", 5, 7)
    soon = await stay("104", 1, 3)
    late = await stay("105", -1, 2)  # reserved since yesterday, not here yet
    here = await stay("106", -2, 1, "CHECKED_IN")
    gone = await stay("107", -5, -2, "CHECKED_OUT")
    missed = await stay("108", -4, -1)  # never came, stay over
    canceled = await stay("109", 2, 4, "CANCELED")
    no_show = await stay("110", -3, -1, "NO_SHOW")

    assert ids(await view(client, "upcoming")) == [late.id, soon.id, later.id]
    assert ids(await view(client, "in_house")) == [here.id]
    assert ids(await view(client, "past")) == [missed.id, gone.id]
    assert sorted(ids(await view(client, "canceled"))) == sorted([canceled.id, no_show.id])
    assert (await view(client, "all"))["total"] == 8


async def test_rows_carry_room_dates_and_price(client, session, stay):
    await seed_rooms(session)
    await stay("room1", 0, 2, total_cents=23700, currency="EUR", apaleo_reservation_id="ABC-1")
    row = (await view(client, "upcoming"))["rows"][0]
    assert row["room_number"] == "101" and row["room_type"] == "Single" and row["floor"] == 1
    assert (row["arrival"], row["departure"], row["nights"]) == ("2027-01-12", "2027-01-14", 2)
    assert (row["total_cents"], row["currency"], row["reservation"]) == (23700, "EUR", "ABC-1")
    assert row["guest_name"].startswith("Guest") and "@" in row["guest_email"]


async def test_search_by_name_email_or_reservation(client, session, stay):
    a = await stay("103", 1, 2, apaleo_reservation_id="XYZW-1")
    b = await stay("104", 1, 2)
    guest_b = (await client.get(f"/staff/bookings/{b.id}", headers=STAFF)).json()["guest_name"]
    assert ids(await view(client, "all", q="xyzw")) == [a.id]
    assert ids(await view(client, "all", q=guest_b)) == [b.id]
    assert ids(await view(client, "all", q="example.com"))  # both emails match
    assert (await view(client, "all", q="nobody-like-this"))["rows"] == []
    # a % in the search is not a wildcard
    assert (await view(client, "all", q="%"))["total"] == 2


async def test_the_list_pages_by_50(client, session, stay):
    for n in range(55):
        await stay("103", 1 + n, 2 + n)
    first = await view(client, "upcoming")
    second = await view(client, "upcoming", offset=50)
    assert (first["total"], len(first["rows"]), len(second["rows"])) == (55, 50, 5)
    assert not set(ids(first)) & set(ids(second))


async def test_an_unknown_view_is_refused(client):
    r = await client.get("/staff/bookings?view=everything", headers=STAFF)
    assert r.status_code == 422


async def test_the_booking_page(client, session, stay):
    await seed_rooms(session)
    b = await stay("204", -1, 1, "CHECKED_IN", total_cents=19700, currency="EUR")
    session.add_all(
        [
            ServiceOrder(booking_id=b.id, item="coffee", quantity=2, unit_price_cents=350),
            ServiceOrder(booking_id=b.id, item="water", quantity=1, unit_price_cents=200),
        ]
    )
    await session.commit()
    page = (await client.get(f"/staff/bookings/{b.id}", headers=STAFF)).json()
    assert page["status"] == "CHECKED_IN" and page["room_number"] == "204"
    assert [o["item"] for o in page["orders"]] == ["coffee", "water"]
    assert page["extras_cents"] == 900
    assert page["past_stays"] == 0


async def test_the_booking_page_counts_past_stays(client, session, make_booking):
    first = await make_booking()
    first.status = "CHECKED_OUT"
    await session.commit()
    again = await make_booking()  # another device: a second record with the same email
    (await session.get(Guest, again.guest_id)).email = (
        await session.get(Guest, first.guest_id)
    ).email
    await session.commit()
    page = (await client.get(f"/staff/bookings/{again.id}", headers=STAFF)).json()
    assert page["past_stays"] == 1
    # a stay that is itself over does not count itself
    page = (await client.get(f"/staff/bookings/{first.id}", headers=STAFF)).json()
    assert page["past_stays"] == 0


async def test_an_unknown_booking_is_404(client):
    r = await client.get("/staff/bookings/no-such-booking", headers=STAFF)
    assert r.status_code == 404


async def test_guests_cannot_see_the_list(client, session, make_booking):
    booking = await make_booking()
    token = await issue_guest_token(session, booking)
    await session.commit()
    headers = {"Authorization": f"Bearer {token}"}
    assert (await client.get("/staff/bookings", headers=headers)).status_code == 403
    assert (await client.get(f"/staff/bookings/{booking.id}", headers=headers)).status_code == 403
