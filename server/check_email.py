"""Send one sample booking confirmation, to check the Resend settings in .env.

    venv/Scripts/python -m server.check_email you@example.com

Nothing is booked. With Resend's test sender (onboarding@resend.dev) only the address of your
own Resend account can receive it.
"""

import asyncio
import logging
import sys
import uuid
from datetime import date, timedelta
from pathlib import Path

from dotenv import load_dotenv

from . import mailer

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def main() -> int:
    if len(sys.argv) != 2 or "@" not in sys.argv[1]:
        print("Give the address to send to: python -m server.check_email you@example.com")
        return 2
    if not mailer.enabled():
        print("Email is off: set RESEND_API_KEY and EMAIL_FROM in .env first.")
        return 1
    logging.basicConfig(level=logging.ERROR, format="%(message)s")
    arrival = date.today() + timedelta(days=30)
    sent = asyncio.run(
        mailer.send_booking_confirmation(
            sys.argv[1],
            f"sample-{uuid.uuid4()}",
            name="Sample Guest",
            reference="SAMPLE",
            room="Double, room 202",
            arrival=arrival,
            departure=arrival + timedelta(days=2),
            adults=2,
            rate="Flexible",
            total_cents=22500,
            currency="EUR",
        )
    )
    print("Resend accepted the email. Check the inbox, and spam." if sent else "Not sent; see the line above.")
    return 0 if sent else 1


if __name__ == "__main__":
    sys.exit(main())
