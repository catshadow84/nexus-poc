import pytest

from server import find_booking
from server.auth import issue_guest_token
from server.booking_service import CANCELED, RESERVED
from server.models import Booking


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    monkeypatch.delenv("AUTH_DISABLED", raising=False)
    monkeypatch.delenv("STAFF_API_KEY", raising=False)
    find_booking.reset_misses()
    yield
    find_booking.reset_misses()


@pytest.fixture
def make_apaleo(session, make_booking):
    async def _make(ref="ABCDWXYZ"):
        b = await make_booking()
        b.apaleo_booking_id = ref
        b.apaleo_reservation_id = f"{ref}-1"
        await session.commit()
        return b

    return _make


def look(client, reference, email="guest1@example.com"):
    return client.post("/bookings/find", json={"reference": reference, "email": email})


@pytest.mark.parametrize("ref", ["ABCDWXYZ", " abcdwxyz ", "ABCDWXYZ-1"])
async def test_number_and_email_open_the_booking(client, make_apaleo, ref):
    booking = await make_apaleo()
    r = await look(client, ref, "Guest1@Example.com")
    assert r.status_code == 200
    body = r.json()
    assert body["id"] == booking.id
    assert "door_pin" not in body
    headers = {"Authorization": f"Bearer {body['guest_token']}"}
    assert (await client.get(f"/bookings/{booking.id}", headers=headers)).status_code == 200


async def test_the_first_device_stays_signed_in(client, session, make_apaleo):
    booking = await make_apaleo()
    first = await issue_guest_token(session, booking)
    await session.commit()
    assert (await look(client, "ABCDWXYZ")).status_code == 200
    headers = {"Authorization": f"Bearer {first}"}
    assert (await client.get(f"/bookings/{booking.id}", headers=headers)).status_code == 200


async def test_wrong_number_and_wrong_email_get_the_same_answer(client, make_apaleo):
    await make_apaleo()
    wrong_ref = await look(client, "NOPENOPE")
    wrong_email = await look(client, "ABCDWXYZ", "someone@example.com")
    assert wrong_ref.status_code == wrong_email.status_code == 404
    assert wrong_ref.json() == wrong_email.json()


async def test_a_booking_without_a_number_cannot_be_found(client, make_booking):
    booking = await make_booking()
    assert (await look(client, booking.id)).status_code == 404
    assert (await look(client, "")).status_code == 422


async def test_guessing_is_stopped_even_with_the_right_answer(client, make_apaleo):
    await make_apaleo()
    for n in range(find_booking.MAX_MISSES):
        assert (await look(client, f"WRONG{n}")).status_code == 404
    assert (await look(client, "ABCDWXYZ")).status_code == 429


async def test_guessing_the_email_is_stopped_across_callers(session, make_apaleo):
    await make_apaleo()
    for n in range(find_booking.MAX_MISSES):
        found = await find_booking.find_booking(session, "ABCDWXYZ", f"x{n}@example.com", f"ip{n}")
        assert found is None
    with pytest.raises(find_booking.TooManyTries):
        await find_booking.find_booking(session, "ABCDWXYZ", "guest1@example.com", "another")


async def test_successful_lookups_are_not_counted(client, make_apaleo):
    await make_apaleo()
    for _ in range(find_booking.MAX_MISSES + 2):
        assert (await look(client, "ABCDWXYZ")).status_code == 200


async def test_several_reservations_open_the_one_still_ahead(client, session, make_apaleo):
    old = await make_apaleo()
    old.status = CANCELED
    ahead = Booking(
        guest_id=old.guest_id, room_id="103", status=RESERVED,
        apaleo_booking_id="ABCDWXYZ", apaleo_reservation_id="ABCDWXYZ-2",
    )
    session.add(ahead)
    await session.commit()
    assert (await look(client, "ABCDWXYZ")).json()["id"] == ahead.id
