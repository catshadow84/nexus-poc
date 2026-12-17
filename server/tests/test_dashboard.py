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


# ---------- the room grid, GET /staff/rooms ----------


async def grid(client, day=DAY):
    r = await client.get(f"/staff/rooms?day={day.isoformat()}", headers=STAFF)
    assert r.status_code == 200, r.text
    body = r.json()
    cells = {c["room_id"]: c for f in body["floors"] for c in f["rooms"]}
    return body, cells


async def test_the_grid_has_every_catalog_room_by_floor(client, session):
    await seed_rooms(session)
    body, cells = await grid(client)
    assert len(cells) == 40
    floors = [f["floor"] for f in body["floors"]]
    assert floors == sorted(floors)
    first = body["floors"][0]["rooms"]
    assert [c["number"] for c in first[:3]] == ["101", "102", "103"]
    assert first[0]["room_id"] == "room1"
    assert all(c["status"] == "free" and c["clean_state"] == "clean" for c in cells.values())
    assert body["summary"] == {
        "occupied": 0, "arriving": 0, "booked": 0, "departed": 0, "canceled": 0, "free": 40,
        "departing": 0,
    }


async def test_the_grid_shows_who_is_in_each_room(client, session, stay):
    await seed_rooms(session)
    here = await stay("103", -2, 2, "CHECKED_IN")
    leaving = await stay("104", -2, 0, "CHECKED_IN")
    coming = await stay("105", 0, 2)
    late = await stay("106", -1, 1)  # reserved since yesterday, not here yet
    await stay("107", 3, 5)  # later
    dropped = await stay("108", 0, 2, "CANCELED")
    gone = await stay("109", -3, 0, "CHECKED_OUT")
    await stay("110", -5, -2, "CHECKED_OUT")  # left days ago
    await stay("201", 3, 5, "CANCELED")  # canceled, but not for tonight
    body, cells = await grid(client)

    assert cells["103"]["status"] == "occupied" and not cells["103"]["departing"]
    assert cells["103"]["guest"]["booking_id"] == here.id
    assert cells["104"]["status"] == "occupied" and cells["104"]["departing"]
    assert cells["104"]["guest"]["booking_id"] == leaving.id
    assert cells["105"]["status"] == "arriving"
    assert cells["105"]["guest"]["booking_id"] == coming.id
    assert cells["106"]["status"] == "booked"
    assert cells["106"]["guest"]["booking_id"] == late.id
    assert cells["107"]["status"] == "free" and cells["107"]["next_arrival"] == "2027-01-15"
    assert cells["108"]["status"] == "canceled"
    assert cells["108"]["guest"]["booking_id"] == dropped.id
    assert cells["109"]["status"] == "departed"
    assert cells["109"]["guest"]["booking_id"] == gone.id
    assert cells["110"]["status"] == "free" and cells["110"]["guest"] is None
    assert cells["201"]["status"] == "free"
    assert body["summary"] == {
        "occupied": 2, "arriving": 1, "booked": 1, "departed": 1, "canceled": 1, "free": 34,
        "departing": 1,
    }


async def test_the_grid_shows_cleaning_and_issues(client, session):
    await seed_rooms(session)
    session.add_all(
        [
            RoomStatus(room_id="203", clean_state="dirty"),
            Issue(room_id="203", title="Tap drips"),
            Issue(room_id="203", title="Old", status="resolved"),
        ]
    )
    await session.commit()
    _, cells = await grid(client)
    assert cells["203"]["clean_state"] == "dirty"
    assert cells["203"]["open_issues"] == 1
    assert cells["204"]["open_issues"] == 0


async def test_housekeeping_follows_the_catalog(client, session):
    await seed_rooms(session)
    r = await client.get("/housekeeping/rooms", headers=STAFF)
    ids = [row["room_id"] for row in r.json()["rooms"]]
    assert len(ids) == 40
    assert ids[:3] == ["room1", "room2", "103"]
    assert "room3" not in ids


async def test_guests_cannot_see_the_grid(client, session, make_booking):
    booking = await make_booking()
    token = await issue_guest_token(session, booking)
    await session.commit()
    r = await client.get("/staff/rooms", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403


async def test_a_new_booking_wins_over_one_that_ended_today(client, session, stay):
    await seed_rooms(session)
    await stay("103", -2, 0, "CHECKED_OUT")
    coming = await stay("103", 0, 2)
    _, cells = await grid(client)
    assert cells["103"]["status"] == "arriving"
    assert cells["103"]["guest"]["booking_id"] == coming.id


async def test_an_open_room_shows_its_next_arrival(client, session, stay):
    await seed_rooms(session)
    await stay("103", -2, 0, "CHECKED_OUT")
    await stay("103", 4, 6)
    _, cells = await grid(client)
    assert cells["103"]["status"] == "departed"
    assert cells["103"]["next_arrival"] == "2027-01-16"


@pytest.mark.parametrize("role", ["housekeeping", "maintenance"])
async def test_other_roles_see_the_grid_without_guests(client, session, stay, role):
    from server.staff import create_staff

    await seed_rooms(session)
    await stay("103", -1, 1, "CHECKED_IN")
    await create_staff(session, f"{role}-x", "X", role, "a long enough password")
    login = await client.post(
        "/staff/login", json={"username": f"{role}-x", "password": "a long enough password"}
    )
    headers = {"Authorization": f"Bearer {login.json()['token']}"}
    r = await client.get(f"/staff/rooms?day={DAY.isoformat()}", headers=headers)
    assert r.status_code == 200
    cells = {c["room_id"]: c for f in r.json()["floors"] for c in f["rooms"]}
    assert cells["103"]["status"] == "occupied"
    assert cells["103"]["guest"] is None
