"""Alerts for staff: housekeeping hears when a room needs cleaning,
maintenance when an issue is reported or reopened. Managers see every alert."""

from datetime import timedelta

from typing import TYPE_CHECKING

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

if TYPE_CHECKING:
    from .auth import Principal
from .models import StaffNotification, StaffNotificationSeen
from .timeutil import utcnow

# Which role hears about what. Managers see all of them.
ROLE_FOR_KIND = {"cleaning": "housekeeping", "issue": "maintenance"}
KEEP_FOR = timedelta(days=7)


def room_number(room_id: str) -> str:
    return {"room1": "101", "room2": "102"}.get(room_id, room_id)


def notify(session: AsyncSession, kind: str, room_id: str, title: str, body: str = "") -> None:
    """Queue an alert for the role that handles this kind of work. The caller commits."""
    session.add(
        StaffNotification(role=ROLE_FOR_KIND[kind], kind=kind, room_id=room_id, title=title, body=body)
    )


def notify_needs_cleaning(session: AsyncSession, room_id: str, by: str | None) -> None:
    reason = "Guest checked out" if by == "check-out" else f"Marked dirty by {by}" if by else ""
    notify(session, "cleaning", room_id, f"Room {room_number(room_id)} needs cleaning", reason)


def notify_issue(session: AsyncSession, room_id: str, title: str, by: str, reopened: bool = False) -> None:
    verb = "Reopened" if reopened else "Reported"
    notify(session, "issue", room_id, f"Room {room_number(room_id)}: {title}", f"{verb} by {by}")


def _roles_for(principal: "Principal") -> list[str] | None:
    """The roles whose alerts this person sees; None means all (managers)."""
    if principal.role == "manager":
        return None
    return [principal.role] if principal.role in ROLE_FOR_KIND.values() else []


async def for_staff(session: AsyncSession, principal: "Principal", limit: int = 30) -> dict:
    """This person's recent alerts, newest first, and how many are unread."""
    roles = _roles_for(principal)
    since = utcnow() - KEEP_FOR
    query = select(StaffNotification).where(StaffNotification.created_at >= since)
    if roles is not None:
        if not roles:
            return {"items": [], "unread": 0}
        query = query.where(StaffNotification.role.in_(roles))
    items = (
        await session.execute(query.order_by(StaffNotification.created_at.desc()).limit(limit))
    ).scalars().all()

    seen_at = None
    if principal.staff_id:
        row = await session.get(StaffNotificationSeen, principal.staff_id)
        seen_at = row.seen_at if row else None
    unread_q = select(func.count()).select_from(query.subquery())
    if seen_at is not None:
        unread_q = select(func.count()).select_from(
            query.where(StaffNotification.created_at > seen_at).subquery()
        )
    unread = (await session.execute(unread_q)).scalar_one() if principal.staff_id else 0

    return {
        "items": [
            {
                "id": n.id,
                "kind": n.kind,
                "room_id": n.room_id,
                "title": n.title,
                "body": n.body,
                "created_at": n.created_at.isoformat(),
                "unread": bool(principal.staff_id) and (seen_at is None or n.created_at > seen_at),
            }
            for n in items
        ],
        "unread": unread,
    }


async def mark_seen(session: AsyncSession, principal: "Principal") -> None:
    """Everything up to now counts as read. The caller commits."""
    if not principal.staff_id:
        return
    row = await session.get(StaffNotificationSeen, principal.staff_id)
    if row is None:
        session.add(StaffNotificationSeen(staff_id=principal.staff_id, seen_at=utcnow()))
    else:
        row.seen_at = utcnow()
