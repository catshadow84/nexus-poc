"""NORA for people who have not checked in (server/nora_concierge.py)."""

import pytest

from server import hotel, nora_concierge, nora_llm, places
from server.booking_service import check_in
from server.tests.test_nora_llm import FakeClaude, text, tool
from server.tests.test_rooms_catalog import ARRIVAL, DEPARTURE, catalog  # noqa: F401 (fixture)


@pytest.fixture
def claude(monkeypatch):
    fake = FakeClaude()
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test-secret")
    monkeypatch.setattr(nora_llm, "post_messages", fake)
    return fake


def search(**extra):
    return {"arrival": ARRIVAL.isoformat(), "departure": DEPARTURE.isoformat(), "adults": 2, **extra}


async def chat(client, message, headers=None, session_id="phone-1"):
    response = await client.post(
        "/nora/chat", json={"session_id": session_id, "message": message}, headers=headers or {}
    )
    assert response.status_code == 200, response.text
    return response.json()


async def test_anyone_can_ask_for_rooms_and_gets_cards(client, claude, catalog):
    claude.queue = [tool("find_rooms", search()), text("A Double is cheapest at 200 EUR.")]
    out = await chat(client, "a room for two, 12 to 14 Jan")
    assert out["mode"] == "concierge" and out["engine"] == "claude"
    assert out["reply"] == "A Double is cheapest at 200 EUR."
    [action] = out["actions"]
    assert action["tool"] == "room_options"
    result = action["result"]
    assert (result["arrival"], result["nights"], result["adults"]) == (ARRIVAL.isoformat(), 2, 2)
    double = result["types"][0]
    assert double["room_type"] == "Double"
    assert double["total"] == 200.0 and double["per_night"] == 100.0
    assert double["rate"]["rate_plan_id"] == "DBL-SAVER" and double["rate"]["total"] == 200.0
    assert "wifi" not in double["extras"]


async def test_wishes_become_filters(client, claude, catalog):
    claude.queue = [
        tool("find_rooms", search(views=["sea"], amenities=["balcony"])),
        text("Sea view with a balcony: a Double."),
    ]
    out = await chat(client, "sea view and a balcony please")
    result = out["actions"][0]["result"]
    assert [(t["room_type"], t["rooms_left"]) for t in result["types"]] == [("Double", 8)]
    # the cards pass the wishes on to the booking
    assert (result["views"], result["amenities"]) == (["sea"], ["balcony"])


async def test_the_concierge_has_no_room_tools(client, claude, catalog, published):
    before = len(published)
    claude.queue = [tool("set_light", {"power": "on"}), text("I can't do that before check-in.")]
    out = await chat(client, "turn on the light in room 101")
    assert out["actions"] == []
    offered = {t["name"] for t in claude.payloads[0]["tools"]}
    assert offered == {"find_rooms", "find_places"}
    second_call = claude.payloads[1]["messages"][-1]["content"][0]
    assert second_call["is_error"] and "unknown tool" in second_call["content"]
    assert published[before:] == []  # nothing reached a room


async def test_bad_dates_go_back_to_the_model_not_the_guest(client, claude, catalog):
    claude.queue = [
        tool("find_rooms", {"arrival": "2020-01-01", "departure": "2020-01-03", "adults": 2}),
        text("Those dates are in the past. Which dates do you mean?"),
    ]
    out = await chat(client, "rooms for 1 jan 2020")
    result = claude.payloads[1]["messages"][-1]["content"][0]
    assert result["is_error"] and "past" in result["content"]
    assert out["actions"] == []
    assert catalog.calls == []  # never reached Apaleo


async def test_searches_per_message_are_capped(client, claude, catalog):
    claude.queue = [tool("find_rooms", search(), call_id=f"t{i}") for i in range(4)] + [text("Done.")]
    out = await chat(client, "compare lots of dates")
    assert len(catalog.calls) == nora_concierge.MAX_SEARCHES
    assert len(out["actions"]) == nora_concierge.MAX_SEARCHES
    last = claude.payloads[4]["messages"][-1]["content"][0]
    assert last["is_error"] and "at most" in last["content"]


async def test_hotel_facts_are_in_the_prompt_and_gaps_are_marked(monkeypatch):
    real = hotel.profile()
    gap = {**real, "phone": None, "facts": {**real["facts"], "parking": None}}
    monkeypatch.setattr(hotel, "profile", lambda: gap)
    prompt = nora_concierge.system_prompt()
    assert '"parking": "not known' in prompt
    assert '"phone": "not known' in prompt
    assert real["facts"]["pets"] in prompt
    assert "Never guess hotel facts" in prompt


async def test_the_prompt_knows_the_hotel_and_today(claude, catalog):
    prompt = nora_concierge.system_prompt()
    assert "Beirut" in prompt
    assert hotel.local_now().strftime("%d %B %Y") in prompt
    assert "Never give discounts" in prompt


async def test_the_prompt_makes_nora_search_again_for_every_answer_about_rooms(claude, catalog):
    # Room cards come only from a find_rooms call in the same reply: quoting an
    # earlier search left the guest with "the cards below" and no cards.
    prompt = nora_concierge.system_prompt()
    assert "Call find_rooms again every time you present rooms" in prompt
    assert 'Never point to cards ("the cards below") unless you called find_rooms' in prompt


async def test_each_caller_has_an_hourly_limit(client, claude, catalog, monkeypatch):
    monkeypatch.setenv("NORA_GUEST_MAX_PER_HOUR", "2")
    claude.queue = [text("Hi!"), text("Hi again!")]
    assert (await chat(client, "hello"))["engine"] == "claude"
    assert (await chat(client, "hello", session_id="phone-2"))["engine"] == "claude"
    out = await chat(client, "hello", session_id="phone-3")  # same caller, new session id
    assert out["engine"] == "limit" and claude.queue == []


async def test_all_anonymous_chats_share_a_limit(claude, catalog, monkeypatch, session):
    monkeypatch.setenv("NORA_GUEST_MAX_TOTAL_PER_HOUR", "2")
    claude.queue = [text("a"), text("b")]

    async def ask(caller):
        return await nora_concierge.handle_message(
            session, "hi", caller=caller, session_id="s", offers=None
        )

    assert (await ask("ip:1"))["engine"] == "claude"
    assert (await ask("ip:2"))["engine"] == "claude"
    assert (await ask("ip:3"))["engine"] == "limit"


async def test_without_claude_simple_facts_still_work(client, catalog):
    assert "15:00" in (await chat(client, "when is check-in?"))["reply"]
    assert "Check availability" in (await chat(client, "any rooms next week?"))["reply"]


async def test_long_messages_are_refused(client):
    response = await client.post("/nora/chat", json={"session_id": "s", "message": "x" * 1001})
    assert response.status_code == 422


async def test_checked_in_guests_still_get_the_room_nora(
    client, session, make_booking, claude, published
):
    from server.tests.test_auth import guest_headers

    booking = await make_booking(room_id="room1")
    await check_in(session, booking)
    headers = await guest_headers(session, booking)
    claude.queue = [tool("set_light", {"power": "on"}), text("Light on.")]
    out = await chat(client, "light on", headers=headers)
    assert out.get("mode") != "concierge"
    assert [a["tool"] for a in out["actions"]] == ["set_light"]


# ---------- places (Google faked) ----------

PLACE = {
    "name": "Test Fish House",
    "type": "Seafood restaurant",
    "address": "1 Test Street, Beirut",
    "rating": 4.6,
    "ratings": 812,
    "open_now": True,
    "phone": "+961 1 000 000",
    "maps_url": "https://maps.google.com/?cid=1",
    "distance_km": 1.2,
}


@pytest.fixture
def google(monkeypatch):
    calls = []

    async def fake_search(query, open_now=False):
        calls.append((query, open_now))
        return [PLACE]

    monkeypatch.setenv("GOOGLE_PLACES_API_KEY", "test-key")
    monkeypatch.setattr(places, "search", fake_search)
    return calls


async def test_nora_recommends_places_as_cards(client, claude, catalog, google):
    claude.queue = [
        tool("find_places", {"query": "seafood restaurant", "open_now": True}),
        text("Test Fish House is 1.2 km away and open now."),
    ]
    out = await chat(client, "a good seafood place open now?")
    assert google == [("seafood restaurant", True)]
    [action] = out["actions"]
    assert action["tool"] == "place_options"
    assert action["result"]["places"] == [PLACE]
    assert action["result"]["source"] == "Google Maps"


async def test_without_a_key_nora_says_places_are_not_available(client, claude, catalog, monkeypatch):
    monkeypatch.delenv("GOOGLE_PLACES_API_KEY", raising=False)
    claude.queue = [tool("find_places", {"query": "museum"}), text("That's coming soon.")]
    out = await chat(client, "any museums?")
    assert out["actions"] == []
    result = claude.payloads[1]["messages"][-1]["content"][0]
    assert result["is_error"] and "not available yet" in result["content"]


async def test_place_searches_per_message_are_capped(client, claude, catalog, google):
    claude.queue = [
        tool("find_places", {"query": f"cafe {i}"}, call_id=f"p{i}") for i in range(3)
    ] + [text("Here you go.")]
    out = await chat(client, "cafes, bars, everything")
    assert len(google) == nora_concierge.MAX_PLACE_SEARCHES
    assert len(out["actions"]) == nora_concierge.MAX_PLACE_SEARCHES


async def test_the_prompt_forbids_places_from_memory(claude, catalog):
    prompt = nora_concierge.system_prompt()
    assert "only places it returned" in prompt
    assert "Never name, describe or rate places from your own memory" in prompt
