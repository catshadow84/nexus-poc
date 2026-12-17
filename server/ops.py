"""Housekeeping and maintenance logic shared by the booking flow and the routes."""

import os

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Booking, Room, RoomStatus
from .notifications import notify_needs_cleaning
from .timeutil import utcnow

CLEAN_STATES = ("dirty", "cleaning", "clean", "inspected")
ISSUE_STATES = ("open", "in_progress", "resolved")
DEFAULT_ROOMS = "room1,room2,room3,room4,room5,room6"


def hotel_rooms() -> list[str]:
    """The rooms of the hotel. Set HOTEL_ROOMS in .env (comma separated) to change them."""
    raw = os.getenv("HOTEL_ROOMS", DEFAULT_ROOMS)
    return [r.strip() for r in raw.split(",") if r.strip()]


def room_order(room_id: str) -> tuple[int, str]:
    """Sort rooms by number: room1/room2 are rooms 101/102, then 103, 104 ..."""
    number = {"room1": "101", "room2": "102"}.get(room_id, room_id)
    return (int(number), "") if number.isdigit() else (10**6, room_id)


async def known_rooms(session: AsyncSession) -> set[str]:
    """The hotel's rooms: the room catalog once it is seeded. Without a catalog
    (an empty database), the configured rooms plus any room that already has a
    status or a booking."""
    catalog = set((await session.execute(select(Room.id))).scalars())
    if catalog:
        return catalog
    rooms = set(hotel_rooms())
    rooms.update((await session.execute(select(RoomStatus.room_id))).scalars())
    rooms.update((await session.execute(select(Booking.room_id).distinct())).scalars())
    return rooms


async def set_room_state(
    session: AsyncSession, room_id: str, state: str, by: str | None
) -> RoomStatus:
    """Create or update a room's cleaning state. The caller commits.
    A room that newly needs cleaning sends housekeeping an alert."""
    row = await session.get(RoomStatus, room_id)
    if row is None:
        row = RoomStatus(room_id=room_id)
        session.add(row)
    if state == "dirty" and row.clean_state != "dirty":
        notify_needs_cleaning(session, room_id, by)
    row.clean_state = state
    row.updated_at = utcnow()
    row.updated_by = by
    return row


async def mark_room_dirty(session: AsyncSession, room_id: str) -> None:
    """Called at check-out: the room now needs cleaning."""
    await set_room_state(session, room_id, "dirty", "check-out")