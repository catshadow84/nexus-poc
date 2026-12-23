import math
from .find_booking import TooManyTries, find_booking
from .nora import handle_message
from . import bookings_list, dashboard, hotel, mailer, nora_concierge
from .rooms import (
    RoomNotBookable, assign_room, check_picked_room, has_catalog, pick_room_of_type,
    room_catalog, room_types,
)
from .scenes import apply_scene, list_scenes
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import BackgroundTasks, Depends

from .db import get_session, SessionLocal
from .models import Guest, Booking, Room, ServiceOrder, WebhookEvent
from .schemas import (
    GuestCreate, GuestOut, BookingCreate, BookingOut, BookingDetailOut, ChatIn, ApaleoBookingCreate, FindBookingIn, OfferOut, BookingCreatedOut, CatalogOut, CatalogRoomOut, CatalogSort, RoomTypesOut, TypeSort, OrderIn, GuestUpdate, PreferencesUpdate,
)
from .booking_service import (
    get_guest, get_booking, check_in, check_in_opens, check_out, stay_ended,
    RESERVED, CHECKED_IN, CHECKED_OUT, CANCELED,
)
from fastapi import WebSocket, WebSocketDisconnect
from .broadcast import broadcaster
import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware

from .mqtt_bus import bus
from .state import get_store, all_stores
from .devices import get_registry
from .timeutil import utcnow
import os
import secrets
from sqlalchemy.exc import IntegrityError
from .apaleo_sync import process_event
from datetime import date, datetime, time as dtime, timedelta

from .apaleo import (
    ApaleoError, close_client, extract_ids, get_client, simplify_offer, split_name, validate_stay,
)

from .auth import (
    Principal, auth_disabled, can_access_room, get_principal, issue_guest_token,
    optional_principal, owned_booking, principal_from_token, require_staff, room_access, has_role, require_role,
)

from .nora_tools import MENU, tool_create_service_order
from .staff_routes import router as staff_router
from .ops_routes import router as ops_router
from .energy_routes import router as energy_router

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if auth_disabled():
        logging.warning("AUTH_DISABLED=1: every endpoint is open. Development only!")
    await bus.start()

    async def handle_state(topic: str, payload: dict):
        # topic: nexus/{room}/{device}/state
        parts = topic.split("/")
        if len(parts) != 4 or parts[3] != "state":
            return
        room_id, device_id = parts[1], parts[2]
        if device_id not in get_store(room_id).room.devices:
            return  # for example an old retained message from a device we no longer use        
        reported = payload.get("reported", {})
        get_store(room_id).set_reported(device_id, reported)
        logging.info("state updated room=%s %s -> %s", room_id, device_id, reported)
        await broadcaster.broadcast(
            room_id,
            {"type": "state", "data": get_store(room_id).snapshot()},
        )

    await bus.subscribe("nexus/+/+/state", handle_state)

    yield

    await close_client()
    await bus.stop()


app = FastAPI(lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(staff_router)
app.include_router(ops_router)
app.include_router(energy_router)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/hotel")
def hotel_profile():
    """The hotel's public facts for the app (name, times, policies). Fields the hotel has
    not filled in yet are left out, never guessed."""
    p = hotel.profile()
    facts = {k: v for k, v in (p.get("facts") or {}).items() if v}
    out = {k: v for k, v in p.items() if v is not None and not k.startswith("_") and k != "facts"}
    return {**out, "facts": facts}


@app.get("/rooms/{room_id}/state")
def room_state(room_id: str = Depends(room_access)):
    return get_store(room_id).snapshot()

@app.post("/rooms/{room_id}/device/{device}/command")
async def command(device: str, value: dict, room_id: str = Depends(room_access)):
    registry = get_registry(room_id)
    store = get_store(room_id)
    try:
        dev = registry.get(device)
    except KeyError:
        raise HTTPException(404, f"unknown device {device}")

    try:
        cmd = dev.make_command(value)
    except Exception as e:
        raise HTTPException(422, str(e))

    store.set_desired(device, cmd.value, cmd.id)
    topic = f"{dev.topic_base}/command"
    await bus.publish(topic, cmd.model_dump(mode="json"))
    await broadcaster.broadcast(room_id, {"type": "state", "data": store.snapshot()})

    return {
        "ok": True,
        "command_id": str(cmd.id),
        "topic": topic,
        "value": cmd.value,
    }

@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket, room_id: str = "room1"):
    await ws.accept()
    if not auth_disabled():
        # The first message must be {"type": "auth", "token": "..."}.
        try:
            message = await asyncio.wait_for(ws.receive_json(), timeout=5)
            async with SessionLocal() as session:
                principal = await principal_from_token(session, str(message.get("token", "")))
                allowed = await can_access_room(session, principal, room_id)
        except (WebSocketDisconnect, asyncio.TimeoutError, HTTPException, ValueError, AttributeError):
            await ws.close(code=1008)
            return
        if not allowed:
            await ws.close(code=1008)
            return
    await broadcaster.register(room_id, ws)
    try:
        await ws.send_json({
            "type": "state",
            "data": get_store(room_id).snapshot(),
        })
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        await broadcaster.disconnect(room_id, ws)
    except Exception:
        await broadcaster.disconnect(room_id, ws)


# ---------- guests ----------


async def latest_guest(session: AsyncSession, email: str) -> Guest | None:
    """The newest record with this email. For staff only: guests must prove who they are."""
    found = await session.execute(
        select(Guest).where(Guest.email == email.lower()).order_by(Guest.created_at.desc()).limit(1)
    )
    return found.scalar_one_or_none()


@app.post("/guests", response_model=GuestOut)
async def create_guest(
    payload: GuestCreate,
    session: AsyncSession = Depends(get_session),
    principal: Principal | None = Depends(optional_principal),
):
    email = payload.email.lower()
    if principal is not None and has_role(principal, "front_desk"):
        guest = await latest_guest(session, email)
        if guest:
            guest.name = payload.name
            if payload.preferences:
                guest.preferences = payload.preferences
            await session.commit()
            await session.refresh(guest)
            return guest
    elif principal is not None and principal.guest_id:
        # Booking again from a device that already holds this guest's stay.
        guest = await get_guest(session, principal.guest_id)
        if guest and guest.email == email and guest.name == payload.name:
            return guest

    # Typing an email proves nothing, so never reveal or touch (or even hint at) a guest who
    # already uses it: this booking gets a record of its own.
    guest = Guest(
        name=payload.name,
        email=email,
        preferences=payload.preferences,
    )
    session.add(guest)
    await session.commit()
    await session.refresh(guest)
    return guest

@app.get("/guests/lookup")
async def lookup_guest(
    email: str,
    _: Principal = Depends(require_role("front_desk")),
    session: AsyncSession = Depends(get_session),
):
    guest = await latest_guest(session, email)
    if not guest:
        return {"found": False}

    stays_res = await session.execute(
        select(Booking)
        .join(Guest, Guest.id == Booking.guest_id)
        .where(Guest.email == guest.email)
        .where(Booking.status == "CHECKED_OUT")
        .order_by(Booking.actual_check_out.desc())
    )
    stays = list(stays_res.scalars().all())

    return {
        "found": True,
        "guest": {
            "id": guest.id,
            "name": guest.name,
            "email": guest.email,
            "preferences": guest.preferences,
        },
        "stay_count": len(stays),
        "last_stay": (
            stays[0].actual_check_out.isoformat() if stays and stays[0].actual_check_out else None
        ),
    }


@app.get("/guests/{guest_id}", response_model=GuestOut)
async def read_guest(
    guest_id: str,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
):
    if not (has_role(principal, "front_desk") or principal.guest_id == guest_id):
        raise HTTPException(404, "guest not found")
    g = await get_guest(session, guest_id)
    if not g:
        raise HTTPException(404, "guest not found")
    return g


# ---------- bookings ----------


@app.post("/bookings", response_model=BookingOut)
async def create_booking(
    payload: BookingCreate,
    _: Principal = Depends(require_role("front_desk")),
    session: AsyncSession = Depends(get_session),
):
    g = await get_guest(session, payload.guest_id)
    if not g:
        raise HTTPException(404, "guest not found")

    booking = Booking(
        guest_id=payload.guest_id,
        room_id=payload.room_id,
        status=RESERVED,
        planned_check_in=payload.planned_check_in,
        planned_check_out=payload.planned_check_out,
    )
    session.add(booking)
    await session.commit()
    await session.refresh(booking)
    return booking

@app.post("/webhooks/apaleo/{token}")
async def apaleo_webhook(
    token: str,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    expected = os.getenv("APALEO_WEBHOOK_TOKEN", "")
    if not expected or not secrets.compare_digest(token.encode(), expected.encode()):
        raise HTTPException(404, "Not found")  # reveal nothing about the endpoint

    try:
        payload = await request.json()
    except ValueError:
        raise HTTPException(400, "Invalid JSON")
    if not isinstance(payload, dict):
        raise HTTPException(400, "Invalid payload")

    topic = str(payload.get("topic", ""))
    if topic.lower() == "system":  # Apaleo's health check when subscribing
        return {"ok": True}

    event_id = payload.get("id")
    if event_id and await session.get(WebhookEvent, event_id):
        return {"ok": True, "duplicate": True}

    try:
        outcome = await process_event(session, get_client(), payload)
    except ApaleoError:
        logging.exception("Apaleo webhook processing failed")
        raise HTTPException(503, "Try again later")  # Apaleo will retry

    if event_id:
        session.add(WebhookEvent(
            id=event_id,
            topic=topic,
            type=str(payload.get("type", "")),
            entity_id=(payload.get("data") or {}).get("entityId"),
        ))
    try:
        await session.commit()
    except IntegrityError:  # the same event arrived twice at once
        await session.rollback()
        return {"ok": True, "duplicate": True}

    logging.info("Apaleo webhook %s/%s -> %s", topic, payload.get("type"), outcome)
    return {"ok": True}

@app.get("/offers", response_model=list[OfferOut])
async def list_offers(arrival: date, departure: date, adults: int = 2):
    try:
        validate_stay(arrival, departure, adults)
    except ValueError as e:
        raise HTTPException(422, str(e))
    client = get_client()
    try:
        offers = await client.get_offers(
            client.property_id, arrival.isoformat(), departure.isoformat(), adults
        )
    except ApaleoError:
        logging.exception("Apaleo offers request failed")
        raise HTTPException(502, "Booking provider unavailable")
    return [simplify_offer(o) for o in offers]


def _csv(value: str | None) -> set[str] | None:
    """'a, b' -> {'a', 'b'}; empty or missing -> None (no filter)."""
    items = {v.strip() for v in (value or "").split(",") if v.strip()}
    return items or None


async def _offers_for(arrival: date, departure: date, adults: int) -> list[dict]:
    """Simplified Apaleo offers for a stay, or an HTTP error the app can show."""
    try:
        validate_stay(arrival, departure, adults)
    except ValueError as e:
        raise HTTPException(422, str(e))
    client = get_client()
    try:
        offers = await client.get_offers(
            client.property_id, arrival.isoformat(), departure.isoformat(), adults
        )
    except ApaleoError:
        logging.exception("Apaleo offers request failed")
        raise HTTPException(502, "Booking provider unavailable")
    return [simplify_offer(o) for o in offers]


@app.get("/rooms/catalog", response_model=CatalogOut)
async def rooms_catalog(
    arrival: date,
    departure: date,
    adults: int = 2,
    type: str | None = None,
    view: str | None = None,
    floor: str | None = None,
    amenity: str | None = None,
    sort: CatalogSort = "price_asc",
    session: AsyncSession = Depends(get_session),
):
    """Free rooms for a stay, with prices from Apaleo. List filters take
    comma-separated values (type=Double,Twin); every amenity listed must be present."""
    try:
        floors = {int(f) for f in _csv(floor) or ()} or None
    except ValueError:
        raise HTTPException(422, "floor must be numbers, e.g. floor=2,3")
    offers = await _offers_for(arrival, departure, adults)
    return await room_catalog(
        session,
        offers,
        datetime.combine(arrival, dtime.min),
        datetime.combine(departure, dtime.min),
        adults,
        types=_csv(type),
        views=_csv(view),
        floors=floors,
        amenities=_csv(amenity),
        sort=sort,
    )


@app.get("/rooms/types", response_model=RoomTypesOut)
async def rooms_by_type(
    arrival: date,
    departure: date,
    adults: int = 2,
    view: str | None = None,
    amenity: str | None = None,
    sort: TypeSort = "price_asc",
    session: AsyncSession = Depends(get_session),
):
    """Free room types for a stay, with prices from Apaleo; the hotel picks the
    room when the guest books. view and amenity take comma-separated values."""
    offers = await _offers_for(arrival, departure, adults)
    return await room_types(
        session,
        offers,
        datetime.combine(arrival, dtime.min),
        datetime.combine(departure, dtime.min),
        adults,
        views=_csv(view),
        amenities=_csv(amenity),
        sort=sort,
    )


@app.get("/rooms/catalog/{room_id}", response_model=CatalogRoomOut)
async def catalog_room(
    room_id: str,
    arrival: date,
    departure: date,
    adults: int = 2,
    session: AsyncSession = Depends(get_session),
):
    """One room with its Apaleo offers for a stay. 404 if there is no such room,
    409 if it is taken, too small, or Apaleo does not sell its type for those dates."""
    room = await session.get(Room, room_id)
    if room is None:
        raise HTTPException(404, "That room does not exist")
    offers = await _offers_for(arrival, departure, adults)
    result = await room_catalog(
        session,
        offers,
        datetime.combine(arrival, dtime.min),
        datetime.combine(departure, dtime.min),
        adults,
        room_ids={room_id},
    )
    if not result["rooms"]:
        raise HTTPException(409, f"Room {room.number} is not available for these dates and guests")
    return result["rooms"][0]


@app.post("/bookings/apaleo", response_model=BookingCreatedOut)
async def create_apaleo_booking(
    payload: ApaleoBookingCreate,
    background: BackgroundTasks,
    session: AsyncSession = Depends(get_session),
    principal: Principal | None = Depends(optional_principal),
):
    guest = await get_guest(session, payload.guest_id)
    if not guest:
        raise HTTPException(404, "guest not found")
    # The new booking's token opens this guest's record, so once a guest has a booking only
    # that guest or the front desk may add another.
    known = principal is not None and (
        has_role(principal, "front_desk") or principal.guest_id == guest.id
    )
    if not known:
        booked = await session.execute(
            select(Booking.id).where(Booking.guest_id == guest.id).limit(1)
        )
        if booked.first():
            raise HTTPException(404, "guest not found")
    try:
        validate_stay(payload.arrival, payload.departure, payload.adults)
    except ValueError as e:
        raise HTTPException(422, str(e))

    client = get_client()
    arrival = payload.arrival.isoformat()
    departure = payload.departure.isoformat()

    # Look the offer up again ourselves: price and guarantee come from Apaleo.
    try:
        offers = await client.get_offers(
            client.property_id, arrival, departure, payload.adults
        )
    except ApaleoError:
        logging.exception("Apaleo offers request failed")
        raise HTTPException(502, "Booking provider unavailable")
    offer = next(
        (o for o in offers if o["ratePlan"]["id"] == payload.rate_plan_id), None
    )
    if offer is None:
        raise HTTPException(409, "That offer is no longer available")
    if offer.get("minGuaranteeType") == "Prepayment":
        raise HTTPException(409, "This rate needs payment, which is not supported yet")

    # Pick the room before touching Apaleo, so a full hotel never leaves an orphan reservation.
    arrival_dt = datetime.combine(payload.arrival, dtime.min)
    departure_dt = datetime.combine(payload.departure, dtime.min)
    room_type = (offer.get("unitGroup") or {}).get("name")
    wishes = None
    if payload.room_id:
        try:
            room_id = await check_picked_room(
                session, payload.room_id, room_type, payload.adults, arrival_dt, departure_dt
            )
        except RoomNotBookable as e:
            raise HTTPException(e.status, str(e))
    elif room_type and await has_catalog(session):
        # Booked by type: the hotel gives the guest a free room of that type.
        room_id = await pick_room_of_type(
            session, room_type, payload.adults, arrival_dt, departure_dt,
            views=set(payload.views), amenities=set(payload.amenities),
        )
        if room_id is None:
            wish = " with what you asked for" if payload.views or payload.amenities else ""
            raise HTTPException(409, f"No {room_type}{wish} is free for those dates any more")
        if payload.views or payload.amenities:
            wishes = {"views": payload.views, "amenities": payload.amenities}
    else:
        # No room catalog yet: the old list of assignable rooms.
        room_id = await assign_room(session, arrival_dt, departure_dt)
        if room_id is None:
            raise HTTPException(409, "No room is free for those dates")

    quoted = offer.get("totalGrossAmount") or {}
    total_cents = (
        round(float(quoted["amount"]) * 100) if quoted.get("amount") is not None else None
    )
    currency = quoted.get("currency") or None

    first_name, last_name = split_name(guest.name)
    try:
        result = await client.create_booking(
            offer, arrival, departure, payload.adults,
            first_name, last_name, guest.email,
        )
    except ApaleoError:
        logging.exception("Apaleo create booking failed")
        raise HTTPException(502, "Booking provider rejected the request")
    try:
        apaleo_booking_id, apaleo_reservation_id = extract_ids(result)
    except ApaleoError:
        logging.error("Apaleo booking CREATED but IDs not understood: %s", result)
        raise HTTPException(502, "Booking created but could not be recorded; contact staff")

    booking = Booking(
        guest_id=payload.guest_id,
        room_id=room_id,
        status=RESERVED,
        planned_check_in=arrival_dt,
        planned_check_out=departure_dt,
        apaleo_booking_id=apaleo_booking_id,
        apaleo_reservation_id=apaleo_reservation_id,
        total_cents=total_cents,
        currency=currency,
        wishes=wishes,
    )
    session.add(booking)
    try:
        guest_token = await issue_guest_token(session, booking)
        await session.commit()
    except Exception:
        logging.error(
            "Apaleo booking %s / reservation %s created but local save failed",
            apaleo_booking_id, apaleo_reservation_id,
        )
        raise
    await session.refresh(booking)
    room = await session.get(Room, room_id)
    # Sent after the answer, so a slow or failing email never holds up or undoes a booking.
    background.add_task(
        mailer.send_booking_confirmation,
        guest.email,
        booking.id,
        name=guest.name,
        reference=apaleo_booking_id,
        room=", ".join(filter(None, [room_type, room and f"room {room.number}"])),
        arrival=payload.arrival,
        departure=payload.departure,
        adults=payload.adults,
        rate=offer["ratePlan"].get("name"),
        total_cents=total_cents,
        currency=currency,
        cancellation=simplify_offer(offer)["cancellation"],
        cancellation_fee_from=simplify_offer(offer)["cancellation_fee_from"],
    )
    return BookingCreatedOut(
        **BookingOut.model_validate(booking).model_dump(), guest_token=guest_token
    )
@app.get("/bookings/active", response_model=BookingOut | None)
async def active_booking(
    room_id: str = "room1",
    session: AsyncSession = Depends(get_session),
    _: Principal = Depends(require_role("front_desk")),
):
    result = await session.execute(
        select(Booking)
        .where(Booking.room_id == room_id)
        .where(Booking.status == CHECKED_IN)
    )
    return result.scalars().first()

@app.get("/bookings/{booking_id}/summary")
async def booking_summary(
    b: Booking = Depends(owned_booking),
    session: AsyncSession = Depends(get_session),
):
    booking_id = b.id

    guest = await get_guest(session, b.guest_id)

    orders_res = await session.execute(
        select(ServiceOrder).where(ServiceOrder.booking_id == booking_id)
    )
    orders = list(orders_res.scalars().all())

    # nights: floor at 1 so demos look sane
    if b.actual_check_in:
        end = b.actual_check_out or utcnow()
        delta_days = (end - b.actual_check_in).total_seconds() / 86400
        nights = max(1, math.ceil(delta_days))
    else:
        nights = 1

    if b.total_cents is not None:
        # The price Apaleo quoted when the guest booked.
        if b.planned_check_in and b.planned_check_out:
            nights = max(1, (b.planned_check_out.date() - b.planned_check_in.date()).days)
        room_charge_cents = b.total_cents
        currency = b.currency or "USD"
    else:
        # Older bookings have no stored price: use the demo rate.
        ROOM_RATE_CENTS = 22000  # $220/night
        room_charge_cents = nights * ROOM_RATE_CENTS
        currency = "USD"
    orders_charge_cents = sum(o.unit_price_cents * o.quantity for o in orders)
    total_cents = room_charge_cents + orders_charge_cents

    # rough carbon estimate for the demo
    carbon_kg = round(nights * 8.0 + sum(o.quantity * 0.4 for o in orders), 2)

    return {
        "booking_id": b.id,
        "status": b.status,
        "guest": {
            "id": guest.id if guest else None,
            "name": guest.name if guest else None,
            "email": guest.email if guest else None,
        },
        "check_in": b.actual_check_in.isoformat() if b.actual_check_in else None,
        "check_out": b.actual_check_out.isoformat() if b.actual_check_out else None,
        "nights": nights,
        "room_charge_cents": room_charge_cents,
        "orders": [
            {
                "id": o.id,
                "item": o.item,
                "quantity": o.quantity,
                "unit_price_cents": o.unit_price_cents,
                "line_total_cents": o.unit_price_cents * o.quantity,
                "status": o.status,
            }
            for o in orders
        ],
        "orders_total_cents": orders_charge_cents,
        "total_cents": total_cents,
        "carbon_kg": carbon_kg,
        "currency": currency,
    }

@app.get("/bookings/{booking_id}", response_model=BookingDetailOut)
async def read_booking(b: Booking = Depends(owned_booking)):
    out = BookingDetailOut.model_validate(b)
    out.stay_ended = stay_ended(b)
    out.check_in_open = check_in_opens(b) is None and not out.stay_ended
    return out


@app.get("/bookings", response_model=list[BookingOut])
async def list_bookings(
    _: Principal = Depends(require_role("front_desk")),
    session: AsyncSession = Depends(get_session),
):
    result = await session.execute(select(Booking).order_by(Booking.created_at.desc()))
    return list(result.scalars().all())


# ---------- check in / out ----------

@app.post("/bookings/{booking_id}/checkin")
async def do_check_in(
    b: Booking = Depends(owned_booking),
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
):
    try:
        result = await check_in(session, b, by_guest=not principal.is_staff)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "booking_id": b.id, "status": b.status, **result}


@app.post("/bookings/{booking_id}/checkout")
async def do_check_out(
    b: Booking = Depends(owned_booking),
    session: AsyncSession = Depends(get_session),
):
    try:
        result = await check_out(session, b)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "booking_id": b.id, "status": b.status, **result}


@app.post("/bookings/find", response_model=BookingCreatedOut)
async def open_booking_elsewhere(
    payload: FindBookingIn,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    """Open a booking on another device with its number and the guest's email."""
    caller = request.client.host if request.client else "unknown"
    try:
        booking = await find_booking(session, payload.reference, payload.email, caller)
    except TooManyTries:
        raise HTTPException(429, "Too many tries. Please wait an hour or ask the hotel.")
    if booking is None:
        raise HTTPException(404, "No booking matches that number and email.")
    token = await issue_guest_token(session, booking, revoke_older=False)
    await session.commit()
    return BookingCreatedOut(
        **BookingOut.model_validate(booking).model_dump(), guest_token=token
    )


@app.post("/bookings/{booking_id}/token")
async def reissue_token(
    b: Booking = Depends(owned_booking),
    _: Principal = Depends(require_role("front_desk")),
    session: AsyncSession = Depends(get_session),
):
    """Staff only: issue a fresh guest token. Older tokens stop working."""
    token = await issue_guest_token(session, b)
    await session.commit()
    return {"booking_id": b.id, "guest_token": token}

@app.post("/bookings/{booking_id}/cancel")
async def cancel_booking(
    b: Booking = Depends(owned_booking),
    session: AsyncSession = Depends(get_session),
):
    if b.status != RESERVED:
        raise HTTPException(400, "Only a reservation that has not been checked in can be canceled")
    if b.apaleo_reservation_id:
        try:
            await get_client().cancel_reservation(b.apaleo_reservation_id)
        except ApaleoError:
            logging.exception("Apaleo cancel failed")
            raise HTTPException(502, "The booking provider could not cancel the reservation")
    b.status = CANCELED
    await session.commit()
    return {"ok": True, "booking_id": b.id, "status": b.status}


@app.get("/menu")
def menu(_: Principal = Depends(get_principal)):
    return {"items": [{"item": k, "price_cents": v} for k, v in MENU.items()]}


@app.post("/bookings/{booking_id}/orders")
async def place_order(
    payload: OrderIn,
    b: Booking = Depends(owned_booking),
    session: AsyncSession = Depends(get_session),
):
    if b.status != CHECKED_IN:
        raise HTTPException(400, "Services can only be ordered during the stay")
    item = payload.item.strip().lower()
    if item not in MENU:
        raise HTTPException(422, f"Unknown item. Choose from: {', '.join(MENU)}")
    return await tool_create_service_order(
        session, item=item, quantity=payload.quantity, booking_id=b.id
    )

def _booking_row(b: Booking, g: Guest) -> dict:
    return {
        "booking_id": b.id,
        "status": b.status,
        "room_id": b.room_id,
        "guest_name": g.name,
        "guest_email": g.email,
        "arrival": b.planned_check_in.date().isoformat() if b.planned_check_in else None,
        "departure": b.planned_check_out.date().isoformat() if b.planned_check_out else None,
        "reservation": b.apaleo_reservation_id,
    }


@app.get("/staff/overview")
async def staff_overview(
    day: date | None = None,
    _: Principal = Depends(require_role("front_desk")),
    session: AsyncSession = Depends(get_session),
):
    day = day or utcnow().date()
    start = datetime.combine(day, dtime.min)
    end = start + timedelta(days=1)
    base = select(Booking, Guest).join(Guest, Guest.id == Booking.guest_id)

    arrivals = await session.execute(
        base.where(Booking.status == RESERVED)
        .where(Booking.planned_check_in >= start, Booking.planned_check_in < end)
    )
    in_house = await session.execute(base.where(Booking.status == CHECKED_IN))
    departures = await session.execute(
        base.where(Booking.status == CHECKED_IN)
        .where(Booking.planned_check_out >= start, Booking.planned_check_out < end)
    )
    return {
        "day": day.isoformat(),
        "arrivals": [_booking_row(b, g) for b, g in arrivals.all()],
        "in_house": [_booking_row(b, g) for b, g in in_house.all()],
        "departures": [_booking_row(b, g) for b, g in departures.all()],
    }


@app.get("/staff/today")
async def staff_today(
    day: date | None = None,
    _: Principal = Depends(require_role("front_desk")),
    session: AsyncSession = Depends(get_session),
):
    """The front desk dashboard: today's arrivals and departures, in house, tonight's
    occupancy, rooms to clean and open issues. day defaults to the hotel's own date."""
    return await dashboard.today(session, day or hotel.local_now().date())


@app.get("/staff/rooms")
async def staff_rooms(
    day: date | None = None,
    principal: Principal = Depends(require_role("front_desk", "housekeeping", "maintenance")),
    session: AsyncSession = Depends(get_session),
):
    """The room grid: every catalog room by floor, with what is happening in it
    today, its cleaning state and open issues. day defaults to the hotel's own date.
    Every staff role sees the grid; only the front desk and managers see guests."""
    grid = await dashboard.room_grid(session, day or hotel.local_now().date())
    if not has_role(principal, "front_desk"):
        for floor in grid["floors"]:
            for cell in floor["rooms"]:
                cell["guest"] = None
    return grid


@app.get("/staff/bookings")
async def staff_bookings(
    view: bookings_list.View = "upcoming",
    q: str = Query("", max_length=80),
    offset: int = Query(0, ge=0),
    _: Principal = Depends(require_role("front_desk")),
    session: AsyncSession = Depends(get_session),
):
    """The bookings list: upcoming, in_house, past, canceled or all, with an
    optional search by name, email or reservation id. 50 per page."""
    return await bookings_list.list_bookings(
        session, hotel.local_now().date(), view=view, q=q, offset=offset
    )


@app.get("/staff/bookings/{booking_id}")
async def staff_booking(
    booking_id: str,
    _: Principal = Depends(require_role("front_desk")),
    session: AsyncSession = Depends(get_session),
):
    page = await bookings_list.booking_page(session, booking_id)
    if page is None:
        raise HTTPException(404, "booking not found")
    return page


@app.get("/staff/search")
async def staff_search(
    q: str,
    _: Principal = Depends(require_role("front_desk")),
    session: AsyncSession = Depends(get_session),
):
    term = q.strip().replace("%", "").replace("_", "")
    if len(term) < 2:
        raise HTTPException(422, "Type at least 2 characters")
    like = f"%{term.lower()}%"
    result = await session.execute(
        select(Booking, Guest)
        .join(Guest, Guest.id == Booking.guest_id)
        .where(
            or_(
                func.lower(Guest.name).like(like),
                func.lower(Guest.email).like(like),
                func.lower(Booking.apaleo_reservation_id).like(like),
                Booking.id.like(f"{term}%"),
            )
        )
        .order_by(Booking.created_at.desc())
        .limit(50)
    )
    return [_booking_row(b, g) for b, g in result.all()]


@app.patch("/guests/{guest_id}", response_model=GuestOut)
async def update_guest(
    guest_id: str,
    payload: GuestUpdate,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
):
    if not (has_role(principal, "front_desk") or principal.guest_id == guest_id):
        raise HTTPException(404, "guest not found")
    g = await get_guest(session, guest_id)
    if not g:
        raise HTTPException(404, "guest not found")
    g.name = payload.name.strip()
    await session.commit()
    await session.refresh(g)
    return g

PREFERENCE_DEVICES = ("light", "central_ac", "curtain", "bose")


@app.put("/guests/{guest_id}/preferences", response_model=GuestOut)
async def set_preferences(
    guest_id: str,
    payload: PreferencesUpdate,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
):
    """How the guest wants the room. Applied when they check in, so it can be set before arrival."""
    if not (has_role(principal, "front_desk") or principal.guest_id == guest_id):
        raise HTTPException(404, "guest not found")
    g = await get_guest(session, guest_id)
    if not g:
        raise HTTPException(404, "guest not found")
    registry = get_registry("room1")
    clean: dict = {}
    for key, value in payload.preferences.items():
        if key not in PREFERENCE_DEVICES or not isinstance(value, dict):
            raise HTTPException(422, f"Unknown room setting: {key}")
        try:
            registry.get(key).validate(value)
        except Exception:
            raise HTTPException(422, f"Invalid value for {key}")
        clean[key] = value
    g.preferences = clean
    await session.commit()
    await session.refresh(g)
    return g


@app.get("/scenes")
def get_scenes():
    return {"scenes": list_scenes()}


@app.post("/rooms/{room_id}/scenes/{name}")
async def run_scene(name: str, room_id: str = Depends(room_access)):
    try:
        applied = await apply_scene(room_id, name)
    except KeyError:
        raise HTTPException(404, f"unknown scene {name}")
    return {"ok": True, "scene": name, "applied_devices": applied}

@app.get("/rooms")
def list_rooms(_: Principal = Depends(require_role("front_desk", "housekeeping", "maintenance"))):
    return {"rooms": list(all_stores().keys())}


@app.post("/nora/chat")
async def nora_chat(
    payload: ChatIn,
    request: Request,
    principal: Principal | None = Depends(optional_principal),
    session: AsyncSession = Depends(get_session),
):
    """NORA. Front desk and checked-in guests get the in-stay NORA (room, orders,
    bill); everyone else, signed in or not, gets the concierge (rooms and hotel facts)."""
    booking_id = payload.booking_id
    if principal is None or not has_role(principal, "front_desk"):
        own = principal.booking_id if principal else None
        if booking_id not in (None, own):
            raise HTTPException(403, "Not your booking")
        booking = await get_booking(session, own) if own else None
        if not booking or booking.status != CHECKED_IN:
            caller = (
                f"guest:{principal.guest_id}"
                if principal and principal.guest_id
                else f"ip:{request.client.host if request.client else 'unknown'}"
            )
            return await nora_concierge.handle_message(
                session,
                payload.message,
                caller=caller,
                session_id=payload.session_id,
                offers=_offers_for,
            )
        booking_id = own
    return await handle_message(
        session,
        payload.session_id,
        payload.message,
        booking_id=booking_id,
        room_id=payload.room_id,
    )