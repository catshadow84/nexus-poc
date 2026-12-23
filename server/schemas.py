from pydantic import BaseModel, Field, EmailStr, field_validator
from typing import Annotated, Literal, Optional
from uuid import UUID, uuid4
from datetime import datetime, timezone, date
from .timeutil import utcnow


DeviceId = Literal["light", "central_ac", "bose", "curtain", "door"]


class CommandPayload(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    action: Literal["set"] = "set"
    value: dict
    issued_at: datetime = Field(default_factory=utcnow)


class ReportedState(BaseModel):
    id: UUID
    reported: dict
    reported_at: datetime = Field(default_factory=utcnow)


class LightValue(BaseModel):
    power: Literal["on", "off"]
    brightness: int = Field(ge=0, le=100)
    color: Literal["warm", "neutral", "cool"]


class CentralAcValue(BaseModel):
    target_c: float = Field(ge=10, le=32)
    mode: Literal["cool", "heat", "auto", "off", "eco"]


class BoseValue(BaseModel):
    power: Literal["on", "off"]
    volume: int = Field(ge=0, le=100)
    playing: bool = False

class CurtainValue(BaseModel):
    open_pct: int = Field(ge=0, le=100)


class DeviceState(BaseModel):
    desired: Optional[dict] = None
    reported: Optional[dict] = None
    last_command_id: Optional[UUID] = None
    last_updated: Optional[datetime] = None


class RoomState(BaseModel):
    room_id: str
    devices: dict[str, DeviceState] = {}


class GuestCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    preferences: dict = Field(default_factory=dict)


class GuestOut(BaseModel):
    id: str
    name: str
    email: str
    preferences: dict
    created_at: datetime

    model_config = {"from_attributes": True}


class BookingCreate(BaseModel):
    guest_id: str
    room_id: str = "room1"
    planned_check_in: Optional[datetime] = None
    planned_check_out: Optional[datetime] = None
    
    @field_validator("planned_check_in", "planned_check_out")
    @classmethod
    def to_naive_utc(cls, value):
        """The database stores naive UTC times, so convert aware ones."""
        if value is not None and value.tzinfo is not None:
            value = value.astimezone(timezone.utc).replace(tzinfo=None)
        return value


class BookingOut(BaseModel):
    id: str
    guest_id: str
    room_id: str
    status: str
    apaleo_booking_id: Optional[str] = None
    apaleo_reservation_id: Optional[str] = None
    planned_check_in: Optional[datetime] = None
    planned_check_out: Optional[datetime] = None
    actual_check_in: Optional[datetime] = None
    actual_check_out: Optional[datetime] = None
    created_at: datetime

    model_config = {"from_attributes": True}

class BookingDetailOut(BookingOut):
    """One booking for its owner (or the front desk): adds the money and the door code."""

    total_cents: Optional[int] = None
    currency: Optional[str] = None
    door_pin: Optional[str] = None
    door_pin_expires: Optional[datetime] = None
    check_in_open: bool = True  # False: the arrival day is still ahead, or the stay is over
    stay_ended: bool = False  # True: past check-out time on the departure day


class BookingCreatedOut(BookingOut):
    guest_token: str

class ChatIn(BaseModel):
    session_id: str = Field(min_length=1, max_length=64)
    message: str = Field(min_length=1, max_length=1000)
    booking_id: str | None = None
    room_id: str = "room1"



class OfferOut(BaseModel):
    rate_plan_id: str
    room_type: Optional[str] = None
    rate_plan: Optional[str] = None
    total_amount: float
    currency: str
    guarantee: Optional[str] = None
    available_units: Optional[int] = None
    bookable: bool
    cancellation: Optional[str] = None  # the rate's rule, in Apaleo's words
    cancellation_fee_from: Optional[str] = None  # ISO time the fee starts, hotel offset


CatalogSort = Literal["price_asc", "price_desc", "size_desc", "floor_asc", "number_asc"]


class CatalogRoomOut(BaseModel):
    id: str
    number: str
    floor: int
    room_type: str
    beds: str
    max_guests: int
    size_m2: int
    view: str
    amenities: list[str]
    photo_key: Optional[str] = None
    has_devices: bool
    price: float  # the cheapest Apaleo offer for this room's type
    currency: str
    offers: list[OfferOut]


class CatalogOptions(BaseModel):
    types: list[str]
    views: list[str]
    floors: list[int]
    amenities: list[str]


class CatalogOut(BaseModel):
    rooms: list[CatalogRoomOut]
    total: int
    available: int  # free rooms before filters
    options: CatalogOptions


TypeSort = Literal["price_asc", "price_desc", "size_desc"]


class RoomTypeOut(BaseModel):
    room_type: str
    rooms_left: int
    beds: str
    max_guests: int
    size_min: int
    size_max: int
    views: list[str]
    amenities: list[str]  # in every room of the type
    some_rooms_have: list[str]
    photo_key: Optional[str] = None
    price: float  # the cheapest bookable Apaleo offer, for the whole stay
    currency: str
    offers: list[OfferOut]


class RoomTypeOptions(BaseModel):
    views: list[str]
    amenities: list[str]


class RoomTypesOut(BaseModel):
    types: list[RoomTypeOut]
    total: int
    available: int  # free types before filters
    options: RoomTypeOptions


class ApaleoBookingCreate(BaseModel):
    guest_id: str
    room_id: Optional[str] = None  # a room from /rooms/catalog; empty = the server picks
    arrival: date
    departure: date
    adults: int = 2
    rate_plan_id: str
    # What the guest asked for, as in /rooms/types: one of these views, all of these amenities.
    # Used when the server picks the room.
    views: list[Annotated[str, Field(max_length=40)]] = Field([], max_length=10)
    amenities: list[Annotated[str, Field(max_length=40)]] = Field([], max_length=20)


class FindBookingIn(BaseModel):
    reference: str = Field(min_length=1, max_length=64)  # Apaleo booking or reservation number
    email: EmailStr


class OrderIn(BaseModel):
    item: str
    quantity: int = Field(1, ge=1, le=10)

class GuestUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class PreferencesUpdate(BaseModel):
    preferences: dict

class DoorValue(BaseModel):
    locked: bool