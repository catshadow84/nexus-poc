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


# ---------- availability by room type ----------

TYPE_SORTS = ("price_asc", "price_desc", "size_desc")


def _apaleo_units_left(offers: list[dict]) -> int | None:
    """Apaleo's own count of units left for a type, if it gave one."""
    counts = [o["available_units"] for o in offers if o.get("available_units") is not None]
    return min(counts) if counts else None


async def room_types(
    session: AsyncSession,
    offers: list[dict],
    arrival: datetime,
    departure: datetime,
    adults: int,
    views: set[str] | None = None,
    amenities: set[str] | None = None,
    sort: str = "price_asc",
) -> dict:
    """Free room types for a stay, the way a booking site shows them.

    Built on room_catalog, so "free" means the same thing. A type is shown when
    at least one of its free rooms matches the filters; `rooms_left` counts those
    rooms, but never more than Apaleo says it has left. `options` lists the views
    and amenities among all free rooms, and `available` counts the free types,
    both before filtering. The hotel picks the actual room at booking time.
    """
    everything = await room_catalog(session, offers, arrival, departure, adults)
    matching = await room_catalog(
        session, offers, arrival, departure, adults,
        views=views, amenities=amenities, sort="number_asc",
    )

    groups: dict[str, list[dict]] = {}
    for room in matching["rooms"]:
        groups.setdefault(room["room_type"], []).append(room)

    types = []
    for room_type, rooms in groups.items():
        type_offers = rooms[0]["offers"]
        left = len(rooms)
        apaleo_left = _apaleo_units_left(type_offers)
        if apaleo_left is not None:
            left = min(left, apaleo_left)
        if left <= 0:
            continue
        sizes = [r["size_m2"] for r in rooms]
        common = set(rooms[0]["amenities"]).intersection(*(r["amenities"] for r in rooms[1:]))
        some = {a for r in rooms for a in r["amenities"]} - common
        types.append({
            "room_type": room_type,
            "rooms_left": left,
            "beds": rooms[0]["beds"],
            "max_guests": max(r["max_guests"] for r in rooms),
            "size_min": min(sizes),
            "size_max": max(sizes),
            "views": sorted({r["view"] for r in rooms}),
            # in every room of this type, keeping the seed's order
            "amenities": [a for a in rooms[0]["amenities"] if a in common],
            "some_rooms_have": sorted(some),  # e.g. balcony on the upper floors
            "photo_key": rooms[0]["photo_key"],
            "price": rooms[0]["price"],
            "currency": rooms[0]["currency"],
            "offers": type_offers,
        })

    if sort == "price_desc":
        types.sort(key=lambda t: (-t["price"], t["room_type"]))
    elif sort == "size_desc":
        types.sort(key=lambda t: (-t["size_max"], t["price"]))
    else:
        types.sort(key=lambda t: (t["price"], t["room_type"]))

    free_types = {r["room_type"] for r in everything["rooms"]}
    return {
        "types": types,
        "total": len(types),
        "available": len(free_types),
        "options": {
            "views": everything["options"]["views"],
            "amenities": everything["options"]["amenities"],
        },
    }


SOUGHT_AFTER_VIEWS = {"sea"}  # kept free for guests who ask for them


async def pick_room_of_type(
    session: AsyncSession,
    room_type: str,
    adults: int,
    arrival: datetime,
    departure: datetime,
    views: set[str] | None = None,
    amenities: set[str] | None = None,
) -> str | None:
    """The room the hotel gives a guest who booked a type, or None if none is free:
    a free room of that type that fits the guests and has what they asked for (one of
    the views, all of the amenities; same meaning as in room_types).

    Of those, the one with the fewest extras they did not ask for (a sea view, or an
    amenity only some rooms of the type have, like a balcony), so those rooms stay free
    for guests who want them. Then the lowest room number."""
    busy = await busy_rooms(session, arrival, departure)
    result = await session.execute(
        select(Room)
        .where(Room.room_type == room_type, Room.max_guests >= adults)
    )
    views, amenities = views or set(), amenities or set()
    rooms = [(room, set(room.amenities or [])) for room in result.scalars()]
    if not rooms:
        return None
    expected = set.intersection(*(has for _, has in rooms)) | amenities

    def extras(room: Room, has: set[str]) -> int:
        return len(has - expected) + (room.view in SOUGHT_AFTER_VIEWS - views)

    free = [
        (extras(room, has), room.number, room.id)
        for room, has in rooms
        if room.id not in busy and (not views or room.view in views) and amenities <= has
    ]
    return min(free)[2] if free else None


async def has_catalog(session: AsyncSession) -> bool:
    """True once the rooms table has been seeded."""
    return (await session.execute(select(Room.id).limit(1))).first() is not None
