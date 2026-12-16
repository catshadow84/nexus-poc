"""Fill the rooms catalog with the hotel's 40 rooms (4 floors x 10 rooms).

Run from the project folder:  python -m server.seed_rooms

Safe to run again: rooms that exist are updated, missing ones are added, and
nothing is deleted. Prices are not stored here; they come from Apaleo.
"""

import asyncio

from sqlalchemy.ext.asyncio import AsyncSession

from .db import SessionLocal
from .models import Room

FLOORS = 4
ROOMS_PER_FLOOR = 10

# room_type must match the Apaleo unit group name exactly, or the catalog
# cannot show a price for the room. Rename the values here if Apaleo differs.
SINGLE = "Single"
DOUBLE = "Double"
TWIN = "Twin"
JUNIOR_SUITE = "Junior Suite"
SUITE = "Suite"

# type -> (beds, max guests, size in m2, photo)
TYPES: dict[str, tuple[str, int, int, str]] = {
    SINGLE: ("1 double bed", 1, 16, "room-3"),
    DOUBLE: ("1 queen bed", 2, 22, "room-1"),
    TWIN: ("2 single beds", 2, 24, "room-2"),
    JUNIOR_SUITE: ("1 king bed + sofa bed", 3, 34, "room-1"),
    SUITE: ("1 king bed + sofa bed", 4, 48, "room-2"),
}

# Every room is a smart room (lights, AC, curtain, speaker, door from the app).
# Rooms 101 and 102 were the first two and keep the ids "room1" and "room2" that
# older bookings, doors and the simulator use; every other room's id is its number.
DEVICE_ROOM_IDS = {"101": "room1", "102": "room2"}

BASE_AMENITIES = ["wifi", "air_conditioning", "smart_tv", "safe", "smart_controls"]


def _room_type(floor: int, position: int) -> str:
    if position == 1:
        return SINGLE
    if floor == FLOORS and position >= 8:
        return SUITE
    if position in (8, 9):
        return JUNIOR_SUITE
    if position in (6, 7):
        return TWIN
    return DOUBLE


def _view(floor: int, position: int) -> str:
    if position <= 5:
        return "garden" if floor == 1 else "sea"
    return "city"


def build_catalog() -> list[dict]:
    """The 40 rooms as plain dicts, the same every time."""
    rooms = []
    for floor in range(1, FLOORS + 1):
        for position in range(1, ROOMS_PER_FLOOR + 1):
            number = f"{floor}{position:02d}"
            room_type = _room_type(floor, position)
            beds, max_guests, size, photo = TYPES[room_type]
            corner = position in (1, ROOMS_PER_FLOOR)
            view = _view(floor, position)
            has_devices = True

            amenities = list(BASE_AMENITIES)
            if room_type != SINGLE:
                amenities.append("minibar")
            if view == "sea" and floor >= 3:
                amenities.append("balcony")
            if room_type in (JUNIOR_SUITE, SUITE):
                amenities += ["bathtub", "coffee_machine", "work_desk"]
            if room_type == SUITE:
                amenities.append("living_room")

            rooms.append(
                {
                    "id": DEVICE_ROOM_IDS.get(number, number),
                    "number": number,
                    "floor": floor,
                    "room_type": room_type,
                    "beds": beds,
                    "max_guests": max_guests,
                    "size_m2": size + (4 if corner else 0),
                    "view": view,
                    "amenities": amenities,
                    "photo_key": photo,
                    "has_devices": has_devices,
                }
            )
    return rooms


async def seed_rooms(session: AsyncSession) -> tuple[int, int]:
    """Add or update every catalog room. Returns (added, updated)."""
    added = updated = 0
    for data in build_catalog():
        room = await session.get(Room, data["id"])
        if room is None:
            session.add(Room(**data))
            added += 1
        else:
            for key, value in data.items():
                setattr(room, key, value)
            updated += 1
    await session.commit()
    return added, updated


async def main() -> None:
    async with SessionLocal() as session:
        added, updated = await seed_rooms(session)
    print(f"OK: {added} rooms added, {updated} updated")


if __name__ == "__main__":
    asyncio.run(main())
