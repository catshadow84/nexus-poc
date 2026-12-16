"""The hotel's own facts (name, city, times, policies), read from a JSON profile.

One file per hotel: server/hotel.json by default, or the file HOTEL_PROFILE names.
A null value means "not known yet"; NORA must say so instead of guessing.
"""

import json
import os
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

DEFAULT_PROFILE = Path(__file__).with_name("hotel.json")


@lru_cache(maxsize=1)
def profile() -> dict:
    path = Path(os.getenv("HOTEL_PROFILE", "").strip() or DEFAULT_PROFILE)
    with path.open(encoding="utf-8") as f:
        data = json.load(f)
    data.pop("_note", None)
    return data


def local_now() -> datetime:
    """The time at the hotel, so "tomorrow" means the hotel's tomorrow."""
    return datetime.now(ZoneInfo(profile().get("timezone") or "UTC"))


def public_info() -> dict:
    """What a guest may know: everything in the profile except where null fields are
    replaced by an explicit marker the model cannot mistake for an answer."""
    p = profile()
    unknown = "not known: tell the guest you don't have this information"
    facts = {k: (v if v is not None else unknown) for k, v in (p.get("facts") or {}).items()}
    location = p.get("location") or {}
    return {
        "name": p.get("name"),
        "city": p.get("city"),
        "country": p.get("country"),
        "address": p.get("address") or unknown,
        "check_in_from": p.get("check_in_from") or unknown,
        "check_out_by": p.get("check_out_by") or unknown,
        "phone": p.get("phone") or unknown,
        "email": p.get("email") or unknown,
        "languages": p.get("languages") or [],
        "location_is_exact": not location.get("approximate", True),
        "facts": facts,
    }


def contact_line() -> str:
    """How a guest reaches the hotel, as far as the profile knows."""
    p = profile()
    ways = [w for w in (p.get("phone"), p.get("email")) if w]
    return " or ".join(ways) if ways else "the front desk"
