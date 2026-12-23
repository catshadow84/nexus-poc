import logging
from datetime import date, datetime, time as dtime
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from . import hotel
from .models import Booking, Guest
from .state import get_store
from .devices import get_registry
from .mqtt_bus import bus
from .broadcast import broadcaster
from .door_access import checkout_hour, issue_door_pin, revoke_door_pin
from .ops import mark_room_dirty
from .timeutil import utcnow

log = logging.getLogger("booking")


# statuses
RESERVED = "RESERVED"
CHECKED_IN = "CHECKED_IN"
CHECKED_OUT = "CHECKED_OUT"
CANCELED = "CANCELED"
NO_SHOW = "NO_SHOW"
LEGACY_DEVICE_IDS = {"thermostat": "central_ac"}


# ---------- helpers ----------


async def _apply_preferences(room_id: str, guest: Guest) -> list[str]:
    applied = []
    store = get_store(room_id)
    registry = get_registry(room_id)
    for device_id, value in (guest.preferences or {}).items():
        try:
            device_id = LEGACY_DEVICE_IDS.get(device_id, device_id)
            dev = registry.get(device_id)
            cmd = dev.make_command(value)
        except Exception as e:
            log.warning("skip pref %s: %s", device_id, e)
            continue

        store.set_desired(device_id, cmd.value, cmd.id)
        await bus.publish(f"{dev.topic_base}/command", cmd.model_dump(mode="json"))
        applied.append(device_id)

    await broadcaster.broadcast(room_id, {"type": "state", "data": store.snapshot()})
    return applied


async def _reset_room(room_id: str) -> None:
    defaults = {
        "light": {"power": "off", "brightness": 0, "color": "neutral"},
        "central_ac": {"target_c": 26.0, "mode": "eco"},
        "curtain": {"open_pct": 0},
        "bose": {"power": "off", "volume": 20, "playing": False},
        "door": {"locked": True},
    }
    store = get_store(room_id)
    registry = get_registry(room_id)
    for device_id, value in defaults.items():
        try:
            dev = registry.get(device_id)
            cmd = dev.make_command(value)
        except Exception as e:
            log.warning("skip reset %s: %s", device_id, e)
            continue
        store.set_desired(device_id, cmd.value, cmd.id)
        await bus.publish(f"{dev.topic_base}/command", cmd.model_dump(mode="json"))

    await broadcaster.broadcast(room_id, {"type": "state", "data": store.snapshot()})


# ---------- public API ----------


async def get_guest(session: AsyncSession, guest_id: str) -> Guest | None:
    result = await session.execute(select(Guest).where(Guest.id == guest_id))
    return result.scalar_one_or_none()


async def get_booking(session: AsyncSession, booking_id: str) -> Booking | None:
    result = await session.execute(select(Booking).where(Booking.id == booking_id))
    return result.scalar_one_or_none()


def check_in_opens(booking: Booking) -> date | None:
    """The arrival day, while it is still ahead (by the hotel's own calendar).

    None means a guest may check in now. A booking without dates is never held back.
    """
    if booking.planned_check_in is None:
        return None
    arrival = booking.planned_check_in.date()
    return arrival if arrival > hotel.local_now().date() else None


def stay_ended(booking: Booking) -> bool:
    """True from check-out time on the departure day, by the hotel's own clock.

    A guest who arrives after midnight on a one-night stay can still check in. A booking
    without dates never ends by itself.
    """
    if booking.planned_check_out is None:
        return False
    end = datetime.combine(booking.planned_check_out.date(), dtime(checkout_hour()))
    return hotel.local_now().replace(tzinfo=None) >= end


async def check_in(session: AsyncSession, booking: Booking, by_guest: bool = False) -> dict:
    """Check a booking in. Guests can do it from their arrival day until check-out time on the
    departure day; reception can always do it."""
    if booking.status == CHECKED_IN:
        raise ValueError("Booking already checked in")
    if booking.status in (CANCELED, NO_SHOW):
        raise ValueError("Booking was canceled")
    if booking.status == CHECKED_OUT:
        raise ValueError("Cannot re-check-in a completed booking")
    opens = check_in_opens(booking) if by_guest else None
    if opens:
        raise ValueError(
            f"Check-in opens on your arrival day, {opens:%a} {opens.day} {opens:%b}. "
            "If you arrive earlier, please ask reception."
        )
    if by_guest and stay_ended(booking):
        raise ValueError("This stay has already ended. Please ask reception for help.")
    # guard: room must be free
    occupied = await session.execute(
        select(Booking)
        .where(Booking.room_id == booking.room_id)
        .where(Booking.status == CHECKED_IN)
        .where(Booking.id != booking.id)
    )
    if occupied.scalars().first():
        raise ValueError(f"Room {booking.room_id} is occupied")
    booking.status = CHECKED_IN
    booking.actual_check_in = utcnow()

    guest = await get_guest(session, booking.guest_id)
    applied = await _apply_preferences(booking.room_id, guest) if guest else []
    door = await issue_door_pin(booking)

    await session.commit()
    return {"applied_devices": applied, **door}


async def check_out(session: AsyncSession, booking: Booking) -> dict:
    if booking.status != CHECKED_IN:
        raise ValueError("Booking is not checked in")

    booking.status = CHECKED_OUT
    booking.actual_check_out = utcnow()
    await _reset_room(booking.room_id)
    await revoke_door_pin(booking)
    await mark_room_dirty(session, booking.room_id)
    await session.commit()
    return {"reset": True}