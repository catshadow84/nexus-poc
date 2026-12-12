from collections import Counter

from sqlalchemy import func, select

from server.models import Room
from server.seed_rooms import build_catalog, seed_rooms


def test_catalog_has_40_unique_rooms():
    rooms = build_catalog()
    assert len(rooms) == 40
    assert len({r["id"] for r in rooms}) == 40
    assert len({r["number"] for r in rooms}) == 40
    assert Counter(r["floor"] for r in rooms) == {1: 10, 2: 10, 3: 10, 4: 10}


def test_device_rooms_keep_their_old_ids():
    by_number = {r["number"]: r for r in build_catalog()}
    assert by_number["101"]["id"] == "room1"
    assert by_number["102"]["id"] == "room2"
    assert [r["id"] for r in by_number.values() if r["has_devices"]] == ["room1", "room2"]


def test_catalog_has_a_mix_to_filter_on():
    rooms = build_catalog()
    assert {r["room_type"] for r in rooms} == {"Single", "Double", "Twin", "Junior Suite", "Suite"}
    assert {r["view"] for r in rooms} == {"sea", "city", "garden"}
    suites = [r for r in rooms if r["room_type"] == "Suite"]
    assert all("living_room" in r["amenities"] for r in suites)
    assert all(r["floor"] == 4 for r in suites)


async def test_seed_adds_then_updates_without_duplicates(session):
    assert await seed_rooms(session) == (40, 0)
    assert await seed_rooms(session) == (0, 40)
    count = await session.scalar(select(func.count()).select_from(Room))
    assert count == 40
    room = await session.get(Room, "room1")
    assert room.number == "101" and room.has_devices
