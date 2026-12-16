"""Google Places search (server/places.py), with Google faked."""

import json

import httpx
import pytest

from server import hotel, places

GOOGLE_PLACE = {
    "id": "abc",
    "displayName": {"text": "Test Fish House", "languageCode": "en"},
    "primaryTypeDisplayName": {"text": "Seafood restaurant"},
    "formattedAddress": "1 Test Street, Beirut",
    "location": {"latitude": 33.9028, "longitude": 35.5018},
    "googleMapsUri": "https://maps.google.com/?cid=1",
    "rating": 4.6,
    "userRatingCount": 812,
    "currentOpeningHours": {"openNow": True},
    "internationalPhoneNumber": "+961 1 000 000",
}


def google(status=200, body=None, seen=None):
    def handler(request: httpx.Request):
        if seen is not None:
            seen.append(request)
        return httpx.Response(status, json=body if body is not None else {"places": [GOOGLE_PLACE]})

    return httpx.MockTransport(handler)


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setenv("GOOGLE_PLACES_API_KEY", "test-key")


async def test_search_sends_key_fields_and_a_circle_around_the_hotel(key):
    seen = []
    found = await places.search("seafood restaurant", open_now=True, transport=google(seen=seen))
    [request] = seen
    assert str(request.url) == places.URL
    assert request.headers["X-Goog-Api-Key"] == "test-key"
    assert "places.rating" in request.headers["X-Goog-FieldMask"]
    body = json.loads(request.content)
    loc = hotel.profile()["location"]
    assert body["textQuery"] == "seafood restaurant"
    assert body["openNow"] is True and body["pageSize"] == places.PAGE_SIZE
    center = body["locationBias"]["circle"]["center"]
    assert center == {"latitude": loc["lat"], "longitude": loc["lng"]}
    [place] = found
    assert place["name"] == "Test Fish House" and place["type"] == "Seafood restaurant"
    assert (place["rating"], place["ratings"], place["open_now"]) == (4.6, 812, True)
    assert place["maps_url"] == "https://maps.google.com/?cid=1"
    assert place["distance_km"] == pytest.approx(1.0, abs=0.2)  # about 0.009 degrees north


async def test_missing_fields_become_none(key):
    body = {"places": [{"displayName": {"text": "X"}}]}
    found = await places.search("cafe", transport=google(body=body))
    assert found == [
        {
            "name": "X",
            "type": None,
            "address": None,
            "rating": None,
            "ratings": None,
            "open_now": None,
            "phone": None,
            "maps_url": None,
            "distance_km": None,
        }
    ]


async def test_no_results_is_an_empty_list(key):
    assert await places.search("unicorn shop", transport=google(body={})) == []


async def test_google_errors_raise(key):
    with pytest.raises(places.PlacesError, match="403"):
        await places.search("cafe", transport=google(status=403, body={"error": {}}))


async def test_without_a_key_nothing_is_sent(monkeypatch):
    monkeypatch.delenv("GOOGLE_PLACES_API_KEY", raising=False)
    seen = []
    with pytest.raises(places.PlacesError, match="not set up"):
        await places.search("cafe", transport=google(seen=seen))
    assert seen == [] and places.enabled() is False
