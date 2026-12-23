from collections import Counter
from datetime import date, datetime, timedelta

import pytest
from sqlalchemy import func, select

from server.models import Booking, Guest, Room
from server.seed_rooms import build_catalog, seed_rooms


def test_catalog_has_40_unique_rooms():
    rooms = build_catalog()
    assert len(rooms) == 40
    assert len({r["id"] for r in rooms}) == 40
    assert len({r["number"] for r in rooms}) == 40
    assert Counter(r["floor"] for r in rooms) == {1: 10, 2: 10, 3: 10, 4: 10}


def test_every_room_is_smart_and_101_102_keep_their_old_ids():
    rooms = build_catalog()
    by_number = {r["number"]: r for r in rooms}
    assert by_number["101"]["id"] == "room1"
    assert by_number["102"]["id"] == "room2"
    assert by_number["408"]["id"] == "408"
    assert all(r["has_devices"] and "smart_controls" in r["amenities"] for r in rooms)


def test_the_simulator_plays_exactly_the_catalog_rooms():
    import importlib.util
    from pathlib import Path

    path = Path(__file__).resolve().parents[2] / "simulator" / "simulator.py"
    spec = importlib.util.spec_from_file_location("simulator_under_test", path)
    sim = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sim)
    assert list(sim.ROOMS) == [r["id"] for r in build_catalog()]


def test_catalog_has_a_mix_to_filter_on():
    rooms = build_catalog()
    assert {r["room_type"] for r in rooms} == {"Single", "Double", "Twin", "Junior Suite", "Suite"}
    assert {r["view"] for r in rooms} == {"sea", "city", "garden"}
    suites = [r for r in rooms if r["room_type"] == "Suite"]
    assert all("living_room" in r["amenities"] for r in suites)
    assert all(r["floor"] == 4 for r in suites)


async def test_seed_adds_then_updates_without_duplicates(session):
    assert await seed_rooms(session) == (40, 0)
    assert await seed_rooms(session) == (0, 40)
    count = await session.scalar(select(func.count()).select_from(Room))
    assert count == 40
    room = await session.get(Room, "room1")
    assert room.number == "101" and room.has_devices


# ---------- GET /rooms/catalog ----------

ARRIVAL = date.today() + timedelta(days=30)
DEPARTURE = ARRIVAL + timedelta(days=2)


def offer(rate_id, room_type, amount, guarantee="PM6Hold"):
    return {
        "ratePlan": {"id": rate_id, "name": rate_id},
        "unitGroup": {"name": room_type},
        "totalGrossAmount": {"amount": amount, "currency": "EUR"},
        "minGuaranteeType": guarantee,
    }


class CatalogApaleo:
    """Apaleo sells Double (two rates), Twin and Suite; not Single or Junior Suite."""

    property_id = "TEST"

    def __init__(self):
        self.calls = []
        self.created = 0

    async def create_booking(self, offer, arrival, departure, adults, first, last, email):
        self.created += 1
        n = self.created
        return {"id": f"BK{n}", "reservationIds": [{"id": f"BK{n}-1"}]}

    async def get_offers(self, property_id, arrival, departure, adults):
        self.calls.append((arrival, departure, adults))
        return [
            offer("DBL-FLEX", "Double", 240.0),
            offer("DBL-SAVER", "Double", 200.0),
            offer("TWN", "Twin", 220.0),
            offer("STE-PREPAY", "Suite", 500.0, guarantee="Prepayment"),
            offer("STE", "Suite", 600.0),
        ]


@pytest.fixture
async def catalog(session, monkeypatch):
    await seed_rooms(session)
    fake = CatalogApaleo()
    monkeypatch.setattr("server.main.get_client", lambda: fake)
    return fake


async def get_catalog(client, **params):
    query = {"arrival": ARRIVAL.isoformat(), "departure": DEPARTURE.isoformat(), **params}
    return await client.get("/rooms/catalog", params=query)


async def test_shows_only_types_apaleo_sells(client, catalog):
    data = (await get_catalog(client)).json()
    assert {r["room_type"] for r in data["rooms"]} == {"Double", "Twin", "Suite"}
    # 4 floors: Double 4+5+5+5 = 19, Twin 8, Suite 3
    assert data["total"] == 30
    assert data["options"]["types"] == ["Double", "Suite", "Twin"]
    assert catalog.calls == [(ARRIVAL.isoformat(), DEPARTURE.isoformat(), 2)]


async def test_price_is_the_cheapest_bookable_offer(client, catalog):
    rooms = {r["number"]: r for r in (await get_catalog(client)).json()["rooms"]}
    assert rooms["102"]["price"] == 200.0
    assert [o["rate_plan_id"] for o in rooms["102"]["offers"]] == ["DBL-SAVER", "DBL-FLEX"]
    # The prepay suite rate is cheaper but cannot be booked yet, so it goes last.
    assert rooms["408"]["price"] == 600.0
    assert rooms["408"]["offers"][-1]["rate_plan_id"] == "STE-PREPAY"


async def test_filters(client, catalog):
    data = (await get_catalog(client, type="Double,Twin", view="sea", floor="3,4")).json()
    numbers = [r["number"] for r in data["rooms"]]
    assert numbers == ["302", "303", "304", "305", "402", "403", "404", "405"]
    assert data["total"] == 8
    assert data["available"] == 30  # every free room, before the filters
    # options describe every free room, not just the filtered ones
    assert data["options"]["floors"] == [1, 2, 3, 4]

    data = (await get_catalog(client, amenity="balcony,living_room")).json()
    assert data["total"] == 0
    data = (await get_catalog(client, amenity="living_room")).json()
    assert [r["number"] for r in data["rooms"]] == ["408", "409", "410"]


async def test_guests_hide_small_rooms(client, catalog):
    data = (await get_catalog(client, adults=3)).json()
    assert {r["room_type"] for r in data["rooms"]} == {"Suite"}


async def test_sorting(client, catalog):
    async def numbers(sort):
        return [r["number"] for r in (await get_catalog(client, sort=sort)).json()["rooms"]]

    by_price = await numbers("price_asc")
    assert by_price[0] == "102" and by_price[-1] == "410"
    by_price_desc = await numbers("price_desc")
    assert by_price_desc[:3] == ["408", "409", "410"]
    assert (await numbers("size_desc"))[0] == "410"  # corner suite, 52 m2
    assert await numbers("number_asc") == sorted(by_price)
    floors = [n[0] for n in await numbers("floor_asc")]
    assert floors == sorted(floors)

    assert (await get_catalog(client, sort="cheapest")).status_code == 422


async def test_booked_rooms_are_hidden_only_when_dates_overlap(client, session, catalog):
    guest = Guest(name="Taken", email="taken@example.com")
    session.add(guest)
    await session.flush()
    start = datetime.combine(ARRIVAL, datetime.min.time())
    session.add_all([
        # overlaps the search: hides room 102 (id room2)
        Booking(guest_id=guest.id, room_id="room2", status="RESERVED",
                planned_check_in=start + timedelta(days=1),
                planned_check_out=start + timedelta(days=4)),
        # ends the day the search starts: room 103 stays free
        Booking(guest_id=guest.id, room_id="103", status="RESERVED",
                planned_check_in=start - timedelta(days=2), planned_check_out=start),
        # canceled: does not block 104
        Booking(guest_id=guest.id, room_id="104", status="CANCELED",
                planned_check_in=start, planned_check_out=start + timedelta(days=2)),
    ])
    await session.commit()

    ids = {r["id"] for r in (await get_catalog(client)).json()["rooms"]}
    assert "room2" not in ids
    assert {"103", "104"} <= ids


async def test_bad_requests(client, catalog):
    assert (await get_catalog(client, floor="two")).status_code == 422
    past = {"arrival": "2020-01-01", "departure": "2020-01-03"}
    assert (await client.get("/rooms/catalog", params=past)).status_code == 422


# ---------- POST /bookings/apaleo with a picked room ----------


async def book_room(client, session, room_id, rate="DBL-SAVER", adults=2, n=1, **wish):
    guest = Guest(name=f"Guest {n}", email=f"pick{n}@example.com")
    session.add(guest)
    await session.commit()
    body = {
        "guest_id": guest.id,
        "arrival": ARRIVAL.isoformat(),
        "departure": DEPARTURE.isoformat(),
        "adults": adults,
        "rate_plan_id": rate,
        **wish,
    }
    if room_id is not None:
        body["room_id"] = room_id
    return await client.post("/bookings/apaleo", json=body)


async def test_guest_gets_the_room_they_picked(client, session, catalog):
    response = await book_room(client, session, "305")
    assert response.status_code == 200, response.text
    booking = await session.get(Booking, response.json()["id"])
    assert booking.room_id == "305"
    assert booking.total_cents == 20000

    # and the catalog no longer offers it for those dates
    ids = {r["id"] for r in (await get_catalog(client)).json()["rooms"]}
    assert "305" not in ids


async def test_a_taken_room_is_refused_before_apaleo(client, session, catalog):
    assert (await book_room(client, session, "305", n=1)).status_code == 200
    response = await book_room(client, session, "305", n=2)
    assert response.status_code == 409
    assert "305" in response.json()["detail"]
    assert catalog.created == 1  # no orphan reservation in Apaleo


@pytest.mark.parametrize(
    "room_id, rate, adults, status",
    [
        ("999", "DBL-SAVER", 2, 404),  # no such room
        ("306", "DBL-SAVER", 2, 409),  # 306 is a Twin, the rate is for a Double
        ("408", "STE", 5, 409),  # a suite sleeps 4 (and adults must be <= 6)
    ],
)
async def test_a_room_that_does_not_fit_is_refused(client, session, catalog, room_id, rate, adults, status):
    response = await book_room(client, session, room_id, rate=rate, adults=adults)
    assert response.status_code == status, response.text
    assert catalog.created == 0


async def test_no_room_picked_gets_a_room_of_the_booked_type(client, session, catalog):
    # A Double rate: 102 (room2) is the Double with devices, so it goes first.
    first = await book_room(client, session, None, n=1)
    assert first.status_code == 200, first.text
    assert (await session.get(Booking, first.json()["id"])).room_id == "room2"
    # then the next Double without a sea view
    second = await book_room(client, session, None, n=2)
    assert (await session.get(Booking, second.json()["id"])).room_id == "103"
    # a Suite rate gets a Suite
    suite = await book_room(client, session, None, rate="STE", n=3)
    assert (await session.get(Booking, suite.json()["id"])).room_id == "408"


async def test_booking_by_type_stops_when_the_type_is_full(client, session, catalog):
    for n in range(3):  # the three suites
        assert (await book_room(client, session, None, rate="STE", n=n)).status_code == 200
    response = await book_room(client, session, None, rate="STE", n=9)
    assert response.status_code == 409
    assert "Suite" in response.json()["detail"]
    assert catalog.created == 3  # the fourth never reached Apaleo


async def booked_room(session, response):
    assert response.status_code == 200, response.text
    booking = await session.get(Booking, response.json()["id"])
    return await session.get(Room, booking.room_id)


async def test_the_room_given_has_the_view_and_balcony_asked_for(client, session, catalog):
    sea = await booked_room(session, await book_room(client, session, None, n=1, views=["sea"]))
    assert (sea.room_type, sea.view) == ("Double", "sea")
    balcony = await booked_room(
        session, await book_room(client, session, None, n=2, amenities=["balcony"])
    )
    assert balcony.room_type == "Double" and "balcony" in balcony.amenities
    both = await booked_room(
        session,
        await book_room(client, session, None, n=3, views=["sea", "city"], amenities=["balcony"]),
    )
    assert both.view in ("sea", "city") and "balcony" in both.amenities
    assert len({sea.id, balcony.id, both.id}) == 3


async def test_sea_view_and_balcony_rooms_are_given_last(client, session, catalog):
    given = []
    for n in range(19 + 1):  # every Double, to guests who asked for nothing
        response = await book_room(client, session, None, n=n)
        if response.status_code == 409:
            break
        given.append(await booked_room(session, response))
    extras = [(r.view == "sea") + ("balcony" in r.amenities) for r in given]
    assert extras == sorted(extras) and set(extras) == {0, 1, 2}
    # all of them were given in the end: nobody is refused to save a room
    assert len(given) == 19


async def test_reception_sees_what_the_guest_asked_for(client, session, catalog, monkeypatch):
    key = "test-staff-key-0123456789-0123456789"
    monkeypatch.setenv("STAFF_API_KEY", key)
    staff = {"Authorization": f"Bearer {key}"}

    async def page(response):
        assert response.status_code == 200, response.text
        r = await client.get(f"/staff/bookings/{response.json()['id']}", headers=staff)
        assert r.status_code == 200, r.text
        return r.json()

    asked = await book_room(client, session, None, n=1, views=["sea"], amenities=["balcony"])
    assert (await page(asked))["wishes"] == {"views": ["sea"], "amenities": ["balcony"]}
    plain = await book_room(client, session, None, n=2)
    assert (await page(plain))["wishes"] is None
    # an endless list is refused, not stored
    assert (await book_room(client, session, None, n=3, views=["sea"] * 11)).status_code == 422


async def test_a_sea_view_wish_does_not_use_up_a_balcony(client, session, catalog):
    sea = await booked_room(session, await book_room(client, session, None, n=1, views=["sea"]))
    assert sea.view == "sea" and "balcony" not in sea.amenities


async def test_a_wish_that_cannot_be_met_is_refused_before_apaleo(client, session, catalog):
    found = (await get_types(client, view="sea", amenity="balcony")).json()["types"]
    [left] = [t["rooms_left"] for t in found if t["room_type"] == "Double"]
    wish = {"views": ["sea"], "amenities": ["balcony"]}
    for n in range(left):  # every one the search counted can be booked
        assert (await book_room(client, session, None, n=n, **wish)).status_code == 200
    response = await book_room(client, session, None, n=99, **wish)
    assert response.status_code == 409
    assert "Double with what you asked for" in response.json()["detail"]
    assert catalog.created == left
    # other Doubles are still free for guests without that wish
    assert (await book_room(client, session, None, n=100)).status_code == 200


# ---------- GET /rooms/types ----------


async def get_types(client, **params):
    query = {"arrival": ARRIVAL.isoformat(), "departure": DEPARTURE.isoformat(), **params}
    return await client.get("/rooms/types", params=query)


async def test_types_list_one_entry_per_type_apaleo_sells(client, catalog):
    data = (await get_types(client)).json()
    assert [t["room_type"] for t in data["types"]] == ["Double", "Twin", "Suite"]  # by price
    by_type = {t["room_type"]: t for t in data["types"]}
    double = by_type["Double"]
    assert double["rooms_left"] == 19
    assert double["price"] == 200.0 and double["currency"] == "EUR"
    assert [o["rate_plan_id"] for o in double["offers"]] == ["DBL-SAVER", "DBL-FLEX"]
    assert (double["size_min"], double["size_max"]) == (22, 26)  # corner rooms are bigger
    assert double["views"] == ["city", "garden", "sea"] and double["max_guests"] == 2
    assert "minibar" in double["amenities"] and "balcony" in double["some_rooms_have"]
    assert by_type["Suite"]["rooms_left"] == 3
    assert data["available"] == 3


async def test_types_count_only_rooms_that_match_and_are_free(client, session, catalog):
    data = (await get_types(client, view="sea", amenity="balcony")).json()
    # balconies: sea-view rooms on floors 3 and 4 -> Doubles 302-305 and 402-405
    assert [(t["room_type"], t["rooms_left"]) for t in data["types"]] == [("Double", 8)]
    assert data["available"] == 3  # before filters
    assert "garden" in data["options"]["views"]

    guest = Guest(name="Taken", email="taken-ste@example.com")
    session.add(guest)
    await session.flush()
    start = datetime.combine(ARRIVAL, datetime.min.time())
    session.add(Booking(guest_id=guest.id, room_id="408", status="RESERVED",
                        planned_check_in=start, planned_check_out=start + timedelta(days=2)))
    await session.commit()
    suite = next(t for t in (await get_types(client)).json()["types"] if t["room_type"] == "Suite")
    assert suite["rooms_left"] == 2


async def test_rooms_left_never_exceeds_what_apaleo_has(client, catalog, monkeypatch):
    original = catalog.get_offers

    async def few_units(*args):
        offers = await original(*args)
        for o in offers:
            if o["unitGroup"]["name"] == "Twin":
                o["availableUnits"] = 2
        return offers

    monkeypatch.setattr(catalog, "get_offers", few_units)
    twin = next(t for t in (await get_types(client)).json()["types"] if t["room_type"] == "Twin")
    assert twin["rooms_left"] == 2  # 8 free in our catalog, but Apaleo has 2


async def test_types_sorting_and_guests(client, catalog):
    async def order(**params):
        return [t["room_type"] for t in (await get_types(client, **params)).json()["types"]]

    assert await order(sort="price_desc") == ["Suite", "Twin", "Double"]
    assert (await order(sort="size_desc"))[0] == "Suite"
    assert await order(adults=3) == ["Suite"]
    assert (await get_types(client, sort="cheapest")).status_code == 422


# ---------- GET /rooms/catalog/{room_id} ----------


async def get_room(client, room_id, **params):
    query = {"arrival": ARRIVAL.isoformat(), "departure": DEPARTURE.isoformat(), **params}
    return await client.get(f"/rooms/catalog/{room_id}", params=query)


async def test_one_free_room_with_its_offers(client, catalog):
    response = await get_room(client, "408")
    assert response.status_code == 200, response.text
    room = response.json()
    assert room["number"] == "408" and room["room_type"] == "Suite"
    assert room["price"] == 600.0
    assert [o["rate_plan_id"] for o in room["offers"]] == ["STE", "STE-PREPAY"]
    assert "living_room" in room["amenities"]


async def test_one_room_that_cannot_be_offered(client, session, catalog):
    assert (await get_room(client, "999")).status_code == 404
    assert (await get_room(client, "room1")).status_code == 409  # 101, a Single: none sold here
    assert (await get_room(client, "305", adults=3)).status_code == 409  # a Double sleeps 2

    guest = Guest(name="Taken", email="taken305@example.com")
    session.add(guest)
    await session.flush()
    start = datetime.combine(ARRIVAL, datetime.min.time())
    session.add(Booking(guest_id=guest.id, room_id="305", status="RESERVED",
                        planned_check_in=start, planned_check_out=start + timedelta(days=2)))
    await session.commit()
    response = await get_room(client, "305")
    assert response.status_code == 409
    assert "305" in response.json()["detail"]
