"""Places near the hotel from Google Places (Text Search, New), for NORA's recommendations.

Rules from Google's Places policies that shape this module:
- Results are shown with the text "Google Maps" next to them (the app does this).
- Names, addresses and other content are not stored: every question is a fresh search.
  Only the place id may be kept, and we don't need to keep it.

Cost: rating, opening hours and phone number are Enterprise fields, so every search is
billed as Text Search Enterprise (1,000 free searches a month, then paid). NORA may search
at most MAX_PLACE_SEARCHES times per message, on top of her hourly limits.

The key is GOOGLE_PLACES_API_KEY in .env, used only here on the server. Without it,
NORA says recommendations are not available yet.
"""

import math
import os

import httpx

from . import hotel

URL = "https://places.googleapis.com/v1/places:searchText"
FIELDS = ",".join(
    [
        "places.id",
        "places.displayName",
        "places.formattedAddress",
        "places.primaryTypeDisplayName",
        "places.location",
        "places.googleMapsUri",
        "places.rating",
        "places.userRatingCount",
        "places.currentOpeningHours.openNow",
        "places.internationalPhoneNumber",
    ]
)
RADIUS_M = 5000.0  # bias results to about 5 km around the hotel
PAGE_SIZE = 5


class PlacesError(Exception):
    pass


def enabled() -> bool:
    return bool(os.getenv("GOOGLE_PLACES_API_KEY"))


def _km(a_lat: float, a_lng: float, b_lat: float, b_lng: float) -> float:
    """Straight-line distance (haversine)."""
    r = 6371.0
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = p2 - p1, math.radians(b_lng - a_lng)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def simplify(place: dict, origin: dict | None) -> dict:
    """The fields the app and NORA need from one Google place."""
    loc = place.get("location") or {}
    distance = None
    if origin and "latitude" in loc and "longitude" in loc:
        distance = round(_km(origin["lat"], origin["lng"], loc["latitude"], loc["longitude"]), 1)
    hours = place.get("currentOpeningHours") or {}
    return {
        "name": (place.get("displayName") or {}).get("text"),
        "type": (place.get("primaryTypeDisplayName") or {}).get("text"),
        "address": place.get("formattedAddress"),
        "rating": place.get("rating"),
        "ratings": place.get("userRatingCount"),
        "open_now": hours.get("openNow"),
        "phone": place.get("internationalPhoneNumber"),
        "maps_url": place.get("googleMapsUri"),
        "distance_km": distance,
    }


async def search(
    query: str,
    *,
    open_now: bool = False,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[dict]:
    """Places matching query (e.g. "seafood restaurant"), near the hotel, best first."""
    key = os.getenv("GOOGLE_PLACES_API_KEY")
    if not key:
        raise PlacesError("Place recommendations are not set up yet")
    query = query.strip()[:120]
    if not query:
        raise PlacesError("Say what kind of place to look for")
    origin = (hotel.profile().get("location") or {})
    body: dict = {
        "textQuery": query,
        "pageSize": PAGE_SIZE,
        "languageCode": "en",
        "regionCode": (os.getenv("PLACES_REGION_CODE") or "LB"),
    }
    if "lat" in origin and "lng" in origin:
        body["locationBias"] = {
            "circle": {
                "center": {"latitude": origin["lat"], "longitude": origin["lng"]},
                "radius": RADIUS_M,
            }
        }
    if open_now:
        body["openNow"] = True
    async with httpx.AsyncClient(timeout=15, transport=transport) as http:
        r = await http.post(
            URL,
            json=body,
            headers={"X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS},
        )
    if r.status_code != 200:
        raise PlacesError(f"Google Places answered {r.status_code}")
    places = r.json().get("places") or []
    return [simplify(p, origin if "lat" in origin else None) for p in places]
