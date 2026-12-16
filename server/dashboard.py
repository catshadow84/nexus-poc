"""The front desk's day at a glance: arrivals, departures, who is in house, tonight's
occupancy, rooms to clean and open issues.

"Today" is the hotel's own date (hotel.local_now), not UTC. Bookings store their
planned dates as midnight datetimes, so a stay covers night D when it starts on or
before D and ends after D.
"""

from datetime import date, datetime, time as dtime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .booking_service import CHECKED_IN, CHECKED_OUT, RESERVED
from .models import Booking, Guest, Issue, Room, RoomStatus
from .ops import known_rooms

ROWS_SHOWN = 8  # the dashboard lists the first few; the front desk screen has them all


def _row(b: Booking, g: Guest) -> dict:
    return {
        "booking_id": b.id,
        "status": b.status,
        "room_id": b.room_id,
        "guest_name": g.name,
        "arrival": b.planned_check_in.date().isoformat() if b.planned_check_in else None,
        "departure": b.planned_check_out.date().isoformat() if b.planned_check_out else None,
    }


async def _room_ids(session: AsyncSession) -> list[str]:
    """The hotel's rooms: the catalog when it exists, else the configured list."""
    ids = list((await session.execute(select(Room.id))).scalars())
    return ids or sorted(await known_rooms(session))


async def today(session: AsyncSession, day: date) -> dict:
    start = datetime.combine(day, dtime.min)
    end = start + timedelta(days=1)
    with_guest = select(Booking, Guest).join(Guest, Guest.id == Booking.guest_id)

    arriving = (
        await session.execute(
            with_guest.where(
                Booking.planned_check_in >= start,
                Booking.planned_check_in < end,
                Booking.status.in_([RESERVED, CHECKED_IN]),
            ).order_by(Booking.status.desc(), Guest.name)  # still to come first
        )
    ).all()
    leaving = (
        await session.execute(
            with_guest.where(
                Booking.planned_check_out >= start,
                Booking.planned_check_out < end,
                Booking.status.in_([CHECKED_IN, CHECKED_OUT]),
            ).order_by(Booking.status, Guest.name)  # CHECKED_IN (still here) first
        )
    ).all()
    in_house = (
        await session.execute(
            select(func.count()).select_from(Booking).where(Booking.status == CHECKED_IN)
        )
    ).scalar_one()

    rooms = await _room_ids(session)
    # Rooms with a stay covering tonight (booked or already in house).
    tonight = set(
        (
            await session.execute(
                select(Booking.room_id).where(
                    Booking.status.in_([RESERVED, CHECKED_IN]),
                    Booking.planned_check_in < end,
                    Booking.planned_check_out > start,
                )
            )
        ).scalars()
    ) & set(rooms)

    states = {r.room_id: r.clean_state for r in (await session.execute(select(RoomStatus))).scalars()}
    cleaning = {"dirty": 0, "cleaning": 0, "clean": 0, "inspected": 0}
    for room_id in rooms:
        state = states.get(room_id, "clean")  # no row counts as clean
        cleaning[state] = cleaning.get(state, 0) + 1

    open_issues = (
        await session.execute(
            select(func.count()).select_from(Issue).where(Issue.status != "resolved")
        )
    ).scalar_one()

    total = len(rooms)
    return {
        "day": day.isoformat(),
        "rooms_total": total,
        "arrivals": {
            "total": len(arriving),
            "arrived": sum(1 for b, _ in arriving if b.status == CHECKED_IN),
            "rows": [_row(b, g) for b, g in arriving[:ROWS_SHOWN]],
        },
        "departures": {
            "total": len(leaving),
            "left": sum(1 for b, _ in leaving if b.status == CHECKED_OUT),
            "rows": [_row(b, g) for b, g in leaving[:ROWS_SHOWN]],
        },
        "in_house": in_house,
        "tonight": {
            "rooms_booked": len(tonight),
            "occupancy_pct": round(100 * len(tonight) / total) if total else 0,
        },
        "housekeeping": cleaning,
        "open_issues": open_issues,
    }
