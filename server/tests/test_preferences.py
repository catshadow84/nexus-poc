import pytest

from server.auth import issue_guest_token
from server.booking_service import check_in

STAFF_KEY = "test-staff-key-0123456789-0123456789"

PREFS = {
    "light": {"power": "on", "brightness": 40, "color": "warm"},
    "central_ac": {"target_c": 21.0, "mode": "cool"},
    "curtain": {"open_pct": 50},
    "bose": {"power": "on", "volume": 20, "playing": True},
}


@pytest.fixture(autouse=True)
def auth_env(monkeypatch):
    monkeypatch.setenv("STAFF_API_KEY", STAFF_KEY)
    monkeypatch.delenv("AUTH_DISABLED", raising=False)


async def headers_for(session, booking) -> dict:
    token = await issue_guest_token(session, booking)
    await session.commit()
    return {"Authorization": f"Bearer {token}"}


async def test_a_guest_saves_how_they_want_the_room(client, session, make_booking):
    booking = await make_booking()
    headers = await headers_for(session, booking)

    response = await client.put(
        f"/guests/{booking.guest_id}/preferences", json={"preferences": PREFS}, headers=headers
    )
    assert response.status_code == 200
    assert response.json()["preferences"] == PREFS

    again = await client.get(f"/guests/{booking.guest_id}", headers=headers)
    assert again.json()["preferences"] == PREFS


async def test_the_saved_settings_are_applied_at_check_in(session, make_booking, published):
    booking = await make_booking(preferences=PREFS)
    before = len(published)
    result = await check_in(session, booking)
    assert set(result["applied_devices"]) == {"light", "central_ac", "curtain", "bose"}
    assert len(published) > before


async def test_a_guest_cannot_change_another_guests_settings(client, session, make_booking):
    mine = await make_booking(room_id="room1")
    theirs = await make_booking(room_id="room2")
    headers = await headers_for(session, mine)
    response = await client.put(
        f"/guests/{theirs.guest_id}/preferences", json={"preferences": PREFS}, headers=headers
    )
    assert response.status_code == 404


async def test_front_desk_can_set_them_for_a_guest(client, make_booking):
    booking = await make_booking()
    response = await client.put(
        f"/guests/{booking.guest_id}/preferences",
        json={"preferences": {"curtain": {"open_pct": 100}}},
        headers={"Authorization": f"Bearer {STAFF_KEY}"},
    )
    assert response.status_code == 200


@pytest.mark.parametrize(
    "bad",
    [
        {"door": {"locked": False}},  # a guest cannot pre-open the door
        {"toaster": {"power": "on"}},
        {"light": "on"},
        {"central_ac": {"target_c": "hot", "mode": "cool"}},
        {"curtain": {"open_pct": 500}},
    ],
)
async def test_unknown_or_invalid_settings_are_refused(client, session, make_booking, bad):
    booking = await make_booking()
    headers = await headers_for(session, booking)
    response = await client.put(
        f"/guests/{booking.guest_id}/preferences", json={"preferences": bad}, headers=headers
    )
    assert response.status_code == 422


async def test_saving_replaces_the_old_settings(client, session, make_booking):
    booking = await make_booking(preferences=PREFS)
    headers = await headers_for(session, booking)
    response = await client.put(
        f"/guests/{booking.guest_id}/preferences",
        json={"preferences": {"curtain": {"open_pct": 10}}},
        headers=headers,
    )
    assert response.json()["preferences"] == {"curtain": {"open_pct": 10}}
