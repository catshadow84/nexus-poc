"""The front desk dashboard, GET /staff/today (server/dashboard.py)."""

from datetime import date, datetime, time as dtime, timedelta

import pytest

from server import hotel
from server.auth import issue_guest_token
from server.models import Issue, RoomStatus
from server.seed_rooms import seed_rooms

STAFF_KEY = "test-staff-key-0123456789-0123456789"
STAFF = {"Authorization": f"Bearer {STAFF_KEY}"}
DAY = date(2027, 1, 12)


@pytest.fixture(autouse=True)
def auth_env(monkeypatch):
    monkeypatch.setenv("STAFF_API_KEY", STAFF_KEY)
    monkeypatch.delenv("AUTH_DISABLED", raising=False)


def at(offset: int) -> datetime:
    return datetime.combine(DAY + timedelta(days=offset), dtime.min)


@pytest.fixture
async def stay(session, make_booking):
    """A booking in room_id from DAY+start to DAY+end with the given status."""

    async def _stay(room_id, start, end, status="RESERVED"):
        b = await make_booking(room_id=room_id)
        b.planned_check_in, b.planned_check_out, b.status = at(start), at(end), status
        await session.commit()
        return b

    return _stay


async def today(client, day=DAY):
    r = await client.get(f"/staff/today?day={day.isoformat()}", headers=STAFF)
    assert r.status_code == 200, r.text
    return r.json()


async def test_arrivals_count_who_is_still_to_come(client, session, stay):
    await seed_rooms(session)
    coming = await stay("103", 0, 2)
    here = await stay("104", 0, 2, "CHECKED_IN")
    await stay("105", 0, 2, "CANCELED")
    await stay("106", 1, 3)  # tomorrow
    data = await today(client)
    assert (data["arrivals"]["total"], data["arrivals"]["arrived"]) == (2, 1)
    assert [r["booking_id"] for r in data["arrivals"]["rows"]] == [coming.id, here.id]
    assert data["arrivals"]["rows"][0]["guest_name"].startswith("Guest")


async def test_departures_count_who_has_left(client, session, stay):
    await seed_rooms(session)
    still_here = await stay("103", -2, 0, "CHECKED_IN")
    gone = await stay("104", -2, 0, "CHECKED_OUT")
    await stay("105", -2, 1, "CHECKED_IN")  # leaves tomorrow
    data = await today(client)
    assert (data["departures"]["total"], data["departures"]["left"]) == (2, 1)
    assert [r["booking_id"] for r in data["departures"]["rows"]] == [still_here.id, gone.id]
    assert data["in_house"] == 2


async def test_tonight_counts_rooms_with_a_stay_covering_the_night(client, session, stay):
    await seed_rooms(session)
    await stay("103", -1, 1, "CHECKED_IN")  # covers tonight
    await stay("104", 0, 2)  # arrives today
    await stay("105", -2, 0, "CHECKED_IN")  # leaves today: free tonight
    await stay("106", 0, 2, "CANCELED")
    await stay("107", 1, 2)  # tomorrow
    data = await today(client)
    assert data["rooms_total"] == 40
    assert data["tonight"] == {"rooms_booked": 2, "occupancy_pct": 5}


async def test_housekeeping_and_issues(client, session):
    await seed_rooms(session)
    session.add_all(
        [
            RoomStatus(room_id="103", clean_state="dirty"),
            RoomStatus(room_id="104", clean_state="dirty"),
            RoomStatus(room_id="105", clean_state="cleaning"),
            Issue(room_id="103", title="Tap drips"),
            Issue(room_id="104", title="TV", status="in_progress"),
            Issue(room_id="105", title="Fixed", status="resolved"),
        ]
    )
    await session.commit()
    data = await today(client)
    assert data["housekeeping"] == {"dirty": 2, "cleaning": 1, "clean": 37, "inspected": 0}
    assert data["open_issues"] == 2


async def test_an_empty_hotel_day(client, session):
    await seed_rooms(session)
    data = await today(client)
    assert data["arrivals"] == {"total": 0, "arrived": 0, "rows": []}
    assert data["departures"] == {"total": 0, "left": 0, "rows": []}
    assert data["tonight"] == {"rooms_booked": 0, "occupancy_pct": 0}


async def test_the_day_defaults_to_the_hotels_date(client, session):
    r = await client.get("/staff/today", headers=STAFF)
    assert r.status_code == 200
    assert r.json()["day"] == hotel.local_now().date().isoformat()


async def test_guests_cannot_see_the_dashboard(client, session, make_booking):
    booking = await make_booking()
    token = await issue_guest_token(session, booking)
    await session.commit()
    r = await client.get("/staff/today", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403
    assert (await client.get("/staff/today")).status_code == 401
