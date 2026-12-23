"""Find my booking: a guest opens their booking on another device with its number and email.

Anyone can call this, so wrong guesses are limited per caller and per booking number, and the
answer never says which of the two was wrong.
"""

import time
from collections import defaultdict

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .booking_service import CHECKED_IN, RESERVED
from .models import Booking, Guest

MAX_MISSES = 10  # an hour, per caller and per booking number
WINDOW = 3600

_misses: dict[str, list[float]] = defaultdict(list)


class TooManyTries(Exception):
    pass


def reset_misses() -> None:
    _misses.clear()


def _recent(key: str) -> list[float]:
    now = time.time()
    recent = [t for t in _misses.get(key, []) if now - t < WINDOW]
    if recent:
        _misses[key] = recent
    else:
        _misses.pop(key, None)
    return recent


async def find_booking(
    session: AsyncSession, reference: str, email: str, caller: str
) -> Booking | None:
    """The booking with this Apaleo booking or reservation number and guest email, or None."""
    ref = reference.strip().upper()
    keys = (f"caller:{caller}", f"ref:{ref}")
    if any(len(_recent(k)) >= MAX_MISSES for k in keys):
        raise TooManyTries

    rows = await session.execute(
        select(Booking)
        .join(Guest, Guest.id == Booking.guest_id)
        .where(func.lower(Guest.email) == email.strip().lower())
        .where(
            or_(
                func.upper(Booking.apaleo_booking_id) == ref,
                func.upper(Booking.apaleo_reservation_id) == ref,
            )
        )
        .order_by(Booking.planned_check_in, Booking.created_at)
    )
    found = list(rows.scalars().all())
    if not found:
        now = time.time()
        for k in keys:
            _misses[k].append(now)
        return None
    # One booking number can hold several reservations: prefer the one that is still ahead.
    return next((b for b in found if b.status in (CHECKED_IN, RESERVED)), found[-1])
