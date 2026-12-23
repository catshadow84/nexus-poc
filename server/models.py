from datetime import datetime
from uuid import uuid4

from sqlalchemy import Boolean, Integer, String, DateTime, ForeignKey, JSON, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base
from .timeutil import utcnow


class Guest(Base):
    __tablename__ = "guests"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid4())
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    # Not unique: anyone can type any email when booking, so an unproven one gets its own
    # record instead of opening the record of the person it belongs to.
    email: Mapped[str] = mapped_column(String, index=True, nullable=False)
    preferences: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    bookings: Mapped[list["Booking"]] = relationship(back_populates="guest")


class Booking(Base):
    __tablename__ = "bookings"
    __table_args__ = (
        UniqueConstraint("apaleo_reservation_id", name="uq_bookings_apaleo_reservation_id"),
    )
    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid4())
    )
    guest_id: Mapped[str] = mapped_column(ForeignKey("guests.id"), nullable=False)
    room_id: Mapped[str] = mapped_column(String, default="room1")
    status: Mapped[str] = mapped_column(String, default="RESERVED")
    apaleo_booking_id: Mapped[str | None] = mapped_column(String, nullable=True)
    apaleo_reservation_id: Mapped[str | None] = mapped_column(String, nullable=True)    
    planned_check_in: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    planned_check_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    actual_check_in: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    actual_check_out: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # What Apaleo quoted for the whole stay, in cents. None for older bookings.
    total_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    currency: Mapped[str | None] = mapped_column(String(3), nullable=True)

    # What the guest asked for and was given: {"views": [...], "amenities": [...]}, or None.
    wishes: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), nullable=True)

    # Door code written to the lock at check-in and removed at check-out.
    door_pin: Mapped[str | None] = mapped_column(String, nullable=True)
    door_pin_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    door_pin_expires: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    guest: Mapped[Guest] = relationship(back_populates="bookings")


class ServiceOrder(Base):
    __tablename__ = "service_orders"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid4())
    )
    booking_id: Mapped[str] = mapped_column(
        ForeignKey("bookings.id"), nullable=False
    )
    item: Mapped[str] = mapped_column(String, nullable=False)
    quantity: Mapped[int] = mapped_column(default=1)
    unit_price_cents: Mapped[int] = mapped_column(default=0)
    status: Mapped[str] = mapped_column(String, default="placed")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)



class WebhookEvent(Base):
    __tablename__ = "webhook_events"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    topic: Mapped[str] = mapped_column(String, nullable=False)
    type: Mapped[str] = mapped_column(String, nullable=False)
    entity_id: Mapped[str | None] = mapped_column(String, nullable=True)
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)



class AccessToken(Base):
    __tablename__ = "access_tokens"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid4())
    )
    token_hash: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    booking_id: Mapped[str] = mapped_column(ForeignKey("bookings.id"), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class StaffUser(Base):
    __tablename__ = "staff_users"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid4())
    )
    username: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    role: Mapped[str] = mapped_column(String, nullable=False)
    password_hash: Mapped[str] = mapped_column(String, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class StaffToken(Base):
    __tablename__ = "staff_tokens"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid4())
    )
    token_hash: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    staff_id: Mapped[str] = mapped_column(ForeignKey("staff_users.id"), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class RoomStatus(Base):
    """Housekeeping state of a room. A room with no row counts as clean."""

    __tablename__ = "room_statuses"

    room_id: Mapped[str] = mapped_column(String, primary_key=True)
    clean_state: Mapped[str] = mapped_column(String, default="clean")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_by: Mapped[str | None] = mapped_column(String, nullable=True)


class Issue(Base):
    """A maintenance issue reported for a room."""

    __tablename__ = "room_issues"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid4())
    )
    room_id: Mapped[str] = mapped_column(String, nullable=False)
    title: Mapped[str] = mapped_column(String, nullable=False)
    details: Mapped[str] = mapped_column(String, default="")
    status: Mapped[str] = mapped_column(String, default="open")
    reported_by: Mapped[str | None] = mapped_column(String, nullable=True)
    updated_by: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

class Room(Base):
    """One physical room in the hotel catalog.

    Describes what the room is, never what it costs: prices and availability
    come from Apaleo (see docs/DECISIONS.md). room_type must match the Apaleo
    unit group name, so a room can be joined with its offer.
    """

    __tablename__ = "rooms"

    # The id bookings, devices and doors use. Rooms 101 and 102 keep their old
    # ids "room1" and "room2"; every other room uses its number.
    id: Mapped[str] = mapped_column(String, primary_key=True)
    number: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    floor: Mapped[int] = mapped_column(Integer, nullable=False)
    room_type: Mapped[str] = mapped_column(String, nullable=False)
    beds: Mapped[str] = mapped_column(String, nullable=False)
    max_guests: Mapped[int] = mapped_column(Integer, nullable=False)
    size_m2: Mapped[int] = mapped_column(Integer, nullable=False)
    view: Mapped[str] = mapped_column(String, nullable=False)
    amenities: Mapped[list] = mapped_column(JSON, default=list)
    photo_key: Mapped[str | None] = mapped_column(String, nullable=True)
    has_devices: Mapped[bool] = mapped_column(Boolean, default=False)


class StaffNotification(Base):
    """An alert for one staff role: a room needs cleaning, an issue was reported."""

    __tablename__ = "staff_notifications"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid4())
    )
    role: Mapped[str] = mapped_column(String, nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String, nullable=False)  # cleaning | issue
    room_id: Mapped[str] = mapped_column(String, nullable=False)
    title: Mapped[str] = mapped_column(String, nullable=False)
    body: Mapped[str] = mapped_column(String, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class StaffNotificationSeen(Base):
    """When a staff member last opened their notifications: newer ones are unread."""

    __tablename__ = "staff_notification_seen"

    staff_id: Mapped[str] = mapped_column(ForeignKey("staff_users.id"), primary_key=True)
    seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
