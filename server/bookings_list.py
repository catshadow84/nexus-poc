"""The front desk's bookings list and booking page.

The list is read from our own database (bookings made through the app, kept in
step with Apaleo by the webhook). Filters are by where the stay stands relative
to the hotel's own date.
"""

from datetime import date, datetime, time as dtime
from typing import Literal

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .booking_service import CANCELED, CHECKED_IN, CHECKED_OUT, NO_SHOW, RESERVED
from .models import Booking, Guest, Room, ServiceOrder

View = Literal["upcoming", "in_house", "past", "canceled", "all"]
VIEWS = ("upcoming", "in_house", "past", "canceled", "all")
PAGE = 50


def _day(dt: datetime | None) -> str | None:
    return dt.date().isoformat() if dt else None


def _nights(b: Booking) -> int | None:
    if b.planned_check_in and b.planned_check_out:
        return max((b.planned_check_out.date() - b.planned_check_in.date()).days, 0)
    return None


async def _rooms(session: AsyncSession) -> dict[str, Room]:
    return {r.id: r for r in (await session.execute(select(Room))).scalars()}


def _room_facts(room_id: str, rooms: dict[str, Room]) -> dict:
    room = rooms.get(room_id)
    number = room.number if room else {"room1": "101", "room2": "102"}.get(room_id, room_id)
    return {
        "room_id": room_id,
        "room_number": number,
        "room_type": room.room_type if room else None,
        "floor": room.floor if room else None,
    }


def _row(b: Booking, g: Guest, rooms: dict[str, Room]) -> dict:
    return {
        "booking_id": b.id,
        "status": b.status,
        "guest_name": g.name,
        "guest_email": g.email,
        **_room_facts(b.room_id, rooms),
        "arrival": _day(b.planned_check_in),
        "departure": _day(b.planned_check_out),
        "nights": _nights(b),
        "total_cents": b.total_cents,
        "currency": b.currency,
        "reservation": b.apaleo_reservation_id,
        "created_at": b.created_at.isoformat(),
    }


async def list_bookings(
    session: AsyncSession,
    today: date,
    view: View = "upcoming",
    q: str = "",
    offset: int = 0,
    limit: int = PAGE,
) -> dict:
    """One page of bookings for a view, newest stays first except upcoming
    (soonest first). q matches the guest's name or email or the reservation id."""
    start = datetime.combine(today, dtime.min)
    query = select(Booking, Guest).join(Guest, Guest.id == Booking.guest_id)

    if view == "upcoming":
        # Still to arrive, including a reservation whose arrival day has passed
        # but whose stay has not ended (a late arrival).
        query = query.where(
            Booking.status == RESERVED,
            or_(Booking.planned_check_out.is_(None), Booking.planned_check_out > start),
        ).order_by(Booking.planned_check_in.asc(), Guest.name)
    elif view == "in_house":
        query = query.where(Booking.status == CHECKED_IN).order_by(
            Booking.planned_check_out.asc(), Guest.name
        )
    elif view == "past":
        query = query.where(
            or_(
                Booking.status == CHECKED_OUT,
                # never checked in and the stay is over: probably a no-show to clear up
                (Booking.status == RESERVED) & (Booking.planned_check_out <= start),
            )
        ).order_by(Booking.planned_check_out.desc(), Guest.name)
    elif view == "canceled":
        query = query.where(Booking.status.in_([CANCELED, NO_SHOW])).order_by(
            Booking.planned_check_in.desc(), Guest.name
        )
    else:
        query = query.order_by(Booking.planned_check_in.desc(), Booking.created_at.desc())

    term = q.strip().replace("%", "").replace("_", "")
    if term:
        like = f"%{term.lower()}%"
        query = query.where(
            or_(
                func.lower(Guest.name).like(like),
                func.lower(Guest.email).like(like),
                func.lower(Booking.apaleo_reservation_id).like(like),
                Booking.id.like(f"{term}%"),
            )
        )

    total = (
        await session.execute(select(func.count()).select_from(query.order_by(None).subquery()))
    ).scalar_one()
    rows = (await session.execute(query.offset(offset).limit(limit))).all()
    rooms = await _rooms(session)
    return {
        "view": view,
        "total": total,
        "offset": offset,
        "rows": [_row(b, g, rooms) for b, g in rows],
    }


async def booking_page(session: AsyncSession, booking_id: str) -> dict | None:
    """Everything the front desk needs about one booking."""
    pair = (
        await session.execute(
            select(Booking, Guest).join(Guest, Guest.id == Booking.guest_id).where(Booking.id == booking_id)
        )
    ).first()
    if pair is None:
        return None
    b, g = pair
    rooms = await _rooms(session)
    orders = list(
        (
            await session.execute(
                select(ServiceOrder)
                .where(ServiceOrder.booking_id == b.id)
                .order_by(ServiceOrder.created_at)
            )
        ).scalars()
    )
    stays = (
        await session.execute(
            # By email: a guest who booked from different devices has several records.
            select(func.count())
            .select_from(Booking)
            .join(Guest, Guest.id == Booking.guest_id)
            .where(Guest.email == g.email, Booking.status == CHECKED_OUT, Booking.id != b.id)
        )
    ).scalar_one()
    extras = sum(o.quantity * o.unit_price_cents for o in orders)
    return {
        **_row(b, g, rooms),
        "guest_id": g.id,
        "past_stays": stays,
        "booking": b.apaleo_booking_id,
        "wishes": b.wishes,  # what the guest asked for: {"views", "amenities"} or None
        "checked_in_at": b.actual_check_in.isoformat() if b.actual_check_in else None,
        "checked_out_at": b.actual_check_out.isoformat() if b.actual_check_out else None,
        "orders": [
            {
                "item": o.item,
                "quantity": o.quantity,
                "unit_price_cents": o.unit_price_cents,
                "status": o.status,
                "created_at": o.created_at.isoformat(),
            }
            for o in orders
        ],
        "extras_cents": extras,
    }
