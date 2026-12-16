from server import hotel


async def test_hotel_route_gives_the_public_profile(client):
    r = await client.get("/hotel")
    assert r.status_code == 200
    body = r.json()
    assert body["name"] == hotel.profile()["name"]
    assert body["check_in_from"] and body["check_out_by"]
    assert "_note" not in body


async def test_hotel_route_leaves_out_unknown_fields(client, monkeypatch):
    monkeypatch.setattr(
        hotel,
        "profile",
        lambda: {"_note": "x", "name": "Test Hotel", "phone": None, "facts": {"parking": None, "wifi": "Free"}},
    )
    body = (await client.get("/hotel")).json()
    assert body == {"name": "Test Hotel", "facts": {"wifi": "Free"}}
