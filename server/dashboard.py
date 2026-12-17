"""The front desk's day at a glance: arrivals, departures, who is in house, tonight's
occupancy, rooms to clean and open issues.

"Today" is the hotel's own date (hotel.local_now), not UTC. Bookings store their
planned dates as midnight datetimes, so a stay covers night D when it starts on or
before D and ends after D.
"""

from datetime import date, datetime, time as dtime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .booking_service import CANCELED, CHECKED_IN, CHECKED_OUT, NO_SHOW, RESERVED
from .models import Booking, Guest, Issue, Room, RoomStatus
from .ops import known_rooms, room_order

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
    return sorted(await known_rooms(session), key=room_order)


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


# ---------- the room grid ----------

def _short(b: Booking, g: Guest) -> dict:
    return {
        "booking_id": b.id,
        "guest_name": g.name,
        "arrival": b.planned_check_in.date().isoformat() if b.planned_check_in else None,
        "departure": b.planned_check_out.date().isoformat() if b.planned_check_out else None,
    }


async def room_grid(session: AsyncSession, day: date) -> dict:
    """Every catalog room by floor, with what is happening in it today.

    status is one of (the first that applies):
      occupied  a guest is checked in
      arriving  a reservation starts today and the guest has not checked in yet
      booked    a reservation covers tonight but did not start today (a late arrival)
      departed  a guest checked out today; the room is open again
      canceled  the reservation for tonight was canceled (or a no-show); open again
      free      nobody tonight
    departing is set for an occupied room whose guest leaves today, and
    next_arrival for a free room's next reservation.
    """
    start = datetime.combine(day, dtime.min)
    end = start + timedelta(days=1)
    rooms = list(
        (await session.execute(select(Room).order_by(Room.floor, Room.number))).scalars()
    )

    pairs = (
        await session.execute(
            select(Booking, Guest)
            .join(Guest, Guest.id == Booking.guest_id)
            .where(
                (Booking.status == CHECKED_IN)
                | (
                    (Booking.status == RESERVED)
                    & (Booking.planned_check_out > start)
                )
            )
            .order_by(Booking.planned_check_in)
        )
    ).all()
    # Stays that ended today: checked out today, or canceled for tonight.
    ended = (
        await session.execute(
            select(Booking, Guest)
            .join(Guest, Guest.id == Booking.guest_id)
            .where(
                ((Booking.status == CHECKED_OUT)
                 & (
                     ((Booking.actual_check_out >= start) & (Booking.actual_check_out < end))
                     | ((Booking.planned_check_out >= start) & (Booking.planned_check_out < end))
                 ))
                | (Booking.status.in_([CANCELED, NO_SHOW])
                   & (Booking.planned_check_in < end)
                   & (Booking.planned_check_out > start))
            )
            .order_by(Booking.created_at.desc())
        )
    ).all()
    departed: dict[str, tuple[Booking, Guest]] = {}
    canceled: dict[str, tuple[Booking, Guest]] = {}
    for b, g in ended:
        (departed if b.status == CHECKED_OUT else canceled).setdefault(b.room_id, (b, g))

    in_house: dict[str, tuple[Booking, Guest]] = {}
    tonight: dict[str, tuple[Booking, Guest]] = {}
    upcoming: dict[str, tuple[Booking, Guest]] = {}
    for b, g in pairs:
        if b.status == CHECKED_IN:
            in_house.setdefault(b.room_id, (b, g))
        elif b.planned_check_in and b.planned_check_in < end:
            tonight.setdefault(b.room_id, (b, g))
        elif b.planned_check_in:
            upcoming.setdefault(b.room_id, (b, g))  # earliest first

    states = {r.room_id: r.clean_state for r in (await session.execute(select(RoomStatus))).scalars()}
    issues = dict(
        (
            await session.execute(
                select(Issue.room_id, func.count())
                .where(Issue.status != "resolved")
                .group_by(Issue.room_id)
            )
        ).all()
    )

    summary = {
        "occupied": 0, "arriving": 0, "booked": 0, "departed": 0, "canceled": 0, "free": 0,
        "departing": 0,
    }
    floors: dict[int, list[dict]] = {}
    for room in rooms:
        cell = {
            "room_id": room.id,
            "number": room.number,
            "room_type": room.room_type,
            "clean_state": states.get(room.id, "clean"),
            "open_issues": issues.get(room.id, 0),
            "status": "free",
            "departing": False,
            "guest": None,
            "next_arrival": None,
        }
        if room.id in in_house:
            b, g = in_house[room.id]
            cell["status"] = "occupied"
            cell["guest"] = _short(b, g)
            cell["departing"] = bool(b.planned_check_out and b.planned_check_out < end)
        elif room.id in tonight:
            b, g = tonight[room.id]
            cell["status"] = "arriving" if b.planned_check_in >= start else "booked"
            cell["guest"] = _short(b, g)
        elif room.id in departed:
            b, g = departed[room.id]
            cell["status"] = "departed"
            cell["guest"] = _short(b, g)
        elif room.id in canceled:
            b, g = canceled[room.id]
            cell["status"] = "canceled"
            cell["guest"] = _short(b, g)
        if cell["status"] in ("free", "departed", "canceled") and room.id in upcoming:
            b, _ = upcoming[room.id]
            cell["next_arrival"] = b.planned_check_in.date().isoformat()
        summary[cell["status"]] += 1
        summary["departing"] += cell["departing"]
        floors.setdefault(room.floor, []).append(cell)

    return {
        "day": day.isoformat(),
        "floors": [{"floor": f, "rooms": cells} for f, cells in sorted(floors.items())],
        "summary": summary,
    }
