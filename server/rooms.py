"""Picking a free room for a new booking."""

import os
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Booking, Room

DEFAULT_ASSIGNABLE = "room1,room2"  # the rooms that have (simulated) devices


def assignable_rooms() -> list[str]:
    """Rooms a new booking may be put in, in the order they are tried.

    Set ASSIGNABLE_ROOMS in .env (comma separated). The default is the two rooms
    the simulator runs, so a demo guest always lands in a room that responds.
    """
    raw = os.getenv("ASSIGNABLE_ROOMS", DEFAULT_ASSIGNABLE)
    return [r.strip() for r in raw.split(",") if r.strip()]


async def busy_rooms(
    session: AsyncSession, arrival: datetime, departure: datetime
) -> set[str]:
    """Rooms that have another stay overlapping these dates."""
    result = await session.execute(
        select(Booking).where(Booking.status.in_(("RESERVED", "CHECKED_IN")))
    )
    busy: set[str] = set()
    for other in result.scalars():
        if other.planned_check_in is None or other.planned_check_out is None:
            # No dates on record: only a guest who is in the room blocks it.
            if other.status == "CHECKED_IN":
                busy.add(other.room_id)
            continue
        if other.planned_check_in < departure and other.planned_check_out > arrival:
            busy.add(other.room_id)
    return busy


async def assign_room(
    session: AsyncSession, arrival: datetime, departure: datetime
) -> str | None:
    """The first room with no other stay overlapping these dates, or None."""
    busy = await busy_rooms(session, arrival, departure)
    for room in assignable_rooms():
        if room not in busy:
            return room
    return None


class RoomNotBookable(Exception):
    """The room the guest picked cannot be booked; str(e) says why."""

    def __init__(self, message: str, status: int = 409):
        super().__init__(message)
        self.status = status


async def check_picked_room(
    session: AsyncSession,
    room_id: str,
    room_type: str | None,
    adults: int,
    arrival: datetime,
    departure: datetime,
) -> str:
    """Return room_id if the guest may book it with this offer, else raise RoomNotBookable."""
    room = await session.get(Room, room_id)
    if room is None:
        raise RoomNotBookable("That room does not exist", status=404)
    if room_type and room.room_type != room_type:
        raise RoomNotBookable(f"That rate is for a {room_type}, but room {room.number} is a {room.room_type}")
    if room.max_guests < adults:
        raise RoomNotBookable(f"Room {room.number} sleeps at most {room.max_guests}")
    if room.id in await busy_rooms(session, arrival, departure):
        raise RoomNotBookable(f"Room {room.number} was just booked for those dates; please pick another")
    return room.id


# ---------- the room catalog ----------

SORTS = ("price_asc", "price_desc", "size_desc", "floor_asc", "number_asc")


def _room_dict(room: Room) -> dict:
    return {
        "id": room.id,
        "number": room.number,
        "floor": room.floor,
        "room_type": room.room_type,
        "beds": room.beds,
        "max_guests": room.max_guests,
        "size_m2": room.size_m2,
        "view": room.view,
        "amenities": list(room.amenities or []),
        "photo_key": room.photo_key,
        "has_devices": bool(room.has_devices),
    }


def _sort_key(sort: str):
    if sort == "price_desc":
        return lambda r: (-r["price"], r["number"])
    if sort == "size_desc":
        return lambda r: (-r["size_m2"], r["price"], r["number"])
    if sort == "floor_asc":
        return lambda r: (r["floor"], r["number"])
    if sort == "number_asc":
        return lambda r: r["number"]
    return lambda r: (r["price"], r["number"])  # price_asc


async def room_catalog(
    session: AsyncSession,
    offers: list[dict],
    arrival: datetime,
    departure: datetime,
    adults: int,
    types: set[str] | None = None,
    views: set[str] | None = None,
    floors: set[int] | None = None,
    amenities: set[str] | None = None,
    room_ids: set[str] | None = None,
    sort: str = "price_asc",
) -> dict:
    """Free rooms for these dates, each with the Apaleo offers for its type.

    offers are already simplified (see apaleo.simplify_offer). A room is shown
    only if Apaleo sells its type for these dates (prices and availability come
    from Apaleo), it fits the guests, and no other stay overlaps. `options`
    lists the filter values that would still find a room, and `available` counts
    the free rooms, both before filtering.
    """
    by_type: dict[str, list[dict]] = {}
    for o in offers:
        if o.get("room_type"):
            by_type.setdefault(o["room_type"], []).append(o)
    for items in by_type.values():
        items.sort(key=lambda o: (not o["bookable"], o["total_amount"]))

    busy = await busy_rooms(session, arrival, departure)
    result = await session.execute(select(Room))
    free: list[dict] = []
    for room in result.scalars():
        type_offers = by_type.get(room.room_type)
        if not type_offers or room.id in busy or room.max_guests < adults:
            continue
        item = _room_dict(room)
        item["price"] = type_offers[0]["total_amount"]
        item["currency"] = type_offers[0]["currency"]
        item["offers"] = type_offers
        free.append(item)

    options = {
        "types": sorted({r["room_type"] for r in free}),
        "views": sorted({r["view"] for r in free}),
        "floors": sorted({r["floor"] for r in free}),
        "amenities": sorted({a for r in free for a in r["amenities"]}),
    }

    shown = [
        r
        for r in free
        if (not types or r["room_type"] in types)
        and (not views or r["view"] in views)
        and (not floors or r["floor"] in floors)
        and (not amenities or amenities.issubset(r["amenities"]))
        and (not room_ids or r["id"] in room_ids)
    ]
    shown.sort(key=_sort_key(sort))
    return {"rooms": shown, "total": len(shown), "available": len(free), "options": options}
