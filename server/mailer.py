"""Emails to guests, sent with Resend (https://resend.com/docs/api-reference/emails/send-email).

Needs RESEND_API_KEY and EMAIL_FROM in .env, used only here on the server. Without them no
email is sent and everything else works as before. A failed email never fails a booking: it
is written to the log, without the guest's address.

Never put a door code in an email.
"""

import asyncio
import logging
import os
import re
from datetime import date, datetime
from html import escape

import httpx

from . import hotel

log = logging.getLogger("mailer")

URL = "https://api.resend.com/emails"
RETRY_AFTER = (1.0, 4.0)  # seconds before the second and third try

transport: httpx.AsyncBaseTransport | None = None  # tests replace this


def enabled() -> bool:
    return bool(os.getenv("RESEND_API_KEY", "").strip() and os.getenv("EMAIL_FROM", "").strip())


async def send(to: str, subject: str, text: str, html: str, key: str) -> bool:
    """Send one email; True if Resend accepted it. Never raises.

    key names this email (for example booking-confirmation/<id>): Resend sends an email with
    the same key only once in 24 hours, so trying again cannot send it twice.
    """
    if not enabled():
        return False
    payload = {
        "from": os.environ["EMAIL_FROM"].strip(),
        "to": [to],
        "subject": subject,
        "text": text,
        "html": html,
    }
    reply_to = hotel.profile().get("email")
    if reply_to:
        payload["reply_to"] = reply_to
    headers = {
        "Authorization": f"Bearer {os.environ['RESEND_API_KEY'].strip()}",
        "Idempotency-Key": key,
        "User-Agent": "nexus-hotel/1.0",
    }
    problem = ""
    try:
        async with httpx.AsyncClient(timeout=15, transport=transport) as http:
            for wait in (*RETRY_AFTER, None):
                try:
                    r = await http.post(URL, json=payload, headers=headers)
                except httpx.TransportError as e:
                    problem = type(e).__name__
                else:
                    if r.is_success:
                        return True
                    problem = f"{r.status_code} {_error_name(r)}"
                    if r.status_code != 429 and r.status_code < 500:
                        break  # a wrong key or address stays wrong
                if wait is not None:
                    await asyncio.sleep(wait)
    except Exception as e:  # the booking is already made: nothing here may break it
        problem = type(e).__name__
    log.error("Email %s was not sent: %s", key, problem)
    return False


def _error_name(r: httpx.Response) -> str:
    """Resend's error type. Its message is left out of the log: it can hold an address."""
    try:
        return str(r.json().get("name") or "")
    except Exception:
        return ""


# ---------- booking confirmation ----------


def _day(d: date) -> str:
    return f"{d:%A} {d.day} {d:%B %Y}"


def _money(cents: int, currency: str) -> str:
    return f"{currency} {cents / 100:,.2f}"


def _greeting(name: str) -> str:
    """"Hello Sara,". Anyone can type any name and any email when booking, so a "name" that
    is not plainly one (a link, a sentence) is left out rather than mailed to a stranger."""
    first = (name.split() or [""])[0]
    return f"Hello {first}," if re.fullmatch(r"[^\W\d_]+(?:['’-][^\W\d_]+)*", first) and len(first) <= 30 else "Hello,"


def _cancellation(rule: str | None, fee_from: str | None) -> str | None:
    """Same wording as cancellationLine in app/src/lib/rooms.ts."""
    if rule and rule.strip().lower().startswith("free cancellation") and fee_from:
        try:
            t = datetime.fromisoformat(fee_from)
        except ValueError:
            return rule
        return f"Free cancellation until {t:%a} {t.day} {t:%b}, {t:%H:%M}"
    return rule


def booking_confirmation(
    *,
    name: str,
    reference: str,
    room: str,
    arrival: date,
    departure: date,
    adults: int,
    rate: str | None,
    total_cents: int | None,
    currency: str | None,
    cancellation: str | None = None,
    cancellation_fee_from: str | None = None,
) -> tuple[str, str, str]:
    """(subject, text, html) of the email a guest gets after booking."""
    p = hotel.profile()
    hotel_name = p.get("name") or "the hotel"
    arrive, leave = _day(arrival), _day(departure)
    if p.get("check_in_from"):
        arrive += f", from {p['check_in_from']}"
    if p.get("check_out_by"):
        leave += f", by {p['check_out_by']}"
    nights = (departure - arrival).days
    rows = [
        ("Booking number", reference),
        ("Room", room),
        ("Check-in", arrive),
        ("Checkout", leave),
        ("Stay", f"{nights} night{'s' if nights != 1 else ''}, {adults} adult{'s' if adults != 1 else ''}"),
        ("Rate", rate),
        (
            "Total, to pay at the hotel",
            _money(total_cents, currency) if total_cents is not None and currency else None,
        ),
        ("Cancellation", _cancellation(cancellation, cancellation_fee_from)),
        ("Address", p.get("address")),
        ("Phone", p.get("phone")),
    ]
    rows = [(label, str(value)) for label, value in rows if value]
    greeting = _greeting(name)
    intro = f"Your stay at {hotel_name} is booked."
    after = [
        "To see or cancel your booking, open Trips in the NEXUS app or My trips on our "
        "website and enter your booking number and this email address.",
        "On the day you arrive, check in there to get your door code. Reception can also check you in.",
        "If you did not make this booking, please tell the hotel. Keep your booking number private.",
    ]

    text = "\n".join(
        [greeting, "", intro, "", *(f"{label}: {value}" for label, value in rows), ""]
        + [line for part in after for line in (part, "")]
        + [hotel_name]
    )
    cells = "".join(
        '<tr><td style="padding:10px 16px 10px 0;border-bottom:1px solid #e4e7e7;color:#5c6666;'
        f'vertical-align:top">{escape(label)}</td>'
        '<td style="padding:10px 0;border-bottom:1px solid #e4e7e7;font-weight:600;text-align:right">'
        f"{escape(value)}</td></tr>"
        for label, value in rows
    )
    html = (
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px 16px;background:#ffffff;'
        'color:#14201f;font:16px/1.5 Arial,Helvetica,sans-serif">'
        '<div style="max-width:560px;margin:0 auto">'
        f'<p style="margin:0 0 24px;font-size:20px;font-weight:700">{escape(hotel_name)}</p>'
        '<h1 style="margin:0 0 16px;font-size:26px;line-height:1.25">Your booking is confirmed</h1>'
        f"<p>{escape(greeting)}<br>{escape(intro)}</p>"
        '<table role="presentation" width="100%" style="border-collapse:collapse;margin:16px 0 24px;'
        f'font-size:15px">{cells}</table>'
        + "".join(f"<p>{escape(part)}</p>" for part in after)
        + "</div></body></html>"
    )
    return f"Your booking at {hotel_name}: {reference}", text, html


async def send_booking_confirmation(to: str, booking_id: str, **details) -> bool:
    """Never raises: it runs after the booking is already made."""
    try:
        subject, text, html = booking_confirmation(**details)
    except Exception:
        log.exception("Could not write the confirmation of booking %s", booking_id)
        return False
    return await send(to, subject, text, html, key=f"booking-confirmation/{booking_id}")
