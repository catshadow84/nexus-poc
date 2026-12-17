import pytest

from server.booking_service import check_in, check_out
from server.passwords import reset_throttle
from server.staff import create_staff

PASSWORD = "a long enough password"


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.delenv("AUTH_DISABLED", raising=False)
    monkeypatch.delenv("HOTEL_ROOMS", raising=False)
    reset_throttle()
    yield
    reset_throttle()


@pytest.fixture
def as_role(client, session):
    cache: dict[str, dict] = {}

    async def _headers(role: str) -> dict:
        if role not in cache:
            username = f"{role}-user".replace("_", "-")
            await create_staff(session, username, f"Test {role}", role, PASSWORD)
            response = await client.post("/staff/login", json={"username": username, "password": PASSWORD})
            assert response.status_code == 200
            cache[role] = {"Authorization": f"Bearer {response.json()['token']}"}
        return cache[role]

    return _headers


async def alerts(client, headers):
    response = await client.get("/staff/notifications", headers=headers)
    assert response.status_code == 200
    return response.json()


async def test_checkout_tells_housekeeping_the_room_needs_cleaning(client, session, make_booking, as_role):
    booking = await make_booking(room_id="room1")
    await check_in(session, booking)
    await check_out(session, booking)

    body = await alerts(client, await as_role("housekeeping"))
    assert body["unread"] == 1
    [item] = body["items"]
    assert item["kind"] == "cleaning"
    assert item["title"] == "Room 101 needs cleaning"
    assert item["body"] == "Guest checked out"
    assert item["unread"] is True
    # maintenance does not hear about cleaning
    assert (await alerts(client, await as_role("maintenance")))["items"] == []


async def test_marking_a_room_dirty_alerts_once_not_on_every_change(client, as_role):
    desk = await as_role("front_desk")
    for state in ("dirty", "dirty", "cleaning", "clean", "dirty"):
        r = await client.post("/housekeeping/rooms/room2/status", json={"state": state}, headers=desk)
        assert r.status_code == 200
    items = (await alerts(client, await as_role("housekeeping")))["items"]
    assert [i["title"] for i in items] == ["Room 102 needs cleaning"] * 2
    assert items[0]["body"] == "Marked dirty by Test front_desk"


async def test_a_reported_issue_alerts_maintenance_and_a_reopen_alerts_again(client, as_role):
    hk = await as_role("housekeeping")
    r = await client.post(
        "/maintenance/issues", json={"room_id": "room1", "title": "AC not cooling"}, headers=hk
    )
    assert r.status_code == 201
    issue_id = r.json()["id"]

    mt = await as_role("maintenance")
    [item] = (await alerts(client, mt))["items"]
    assert item["kind"] == "issue"
    assert item["title"] == "Room 101: AC not cooling"
    assert item["body"] == "Reported by Test housekeeping"
    assert (await alerts(client, hk))["items"] == []

    # Start work and resolve: no new alerts. Reopen: one more.
    for status in ("in_progress", "resolved", "open"):
        r = await client.patch(f"/maintenance/issues/{issue_id}", json={"status": status}, headers=mt)
        assert r.status_code == 200
    items = (await alerts(client, mt))["items"]
    assert len(items) == 2
    assert items[0]["body"] == "Reopened by Test maintenance"


async def test_managers_see_every_alert_and_front_desk_none(client, as_role):
    desk = await as_role("front_desk")
    await client.post("/housekeeping/rooms/room1/status", json={"state": "dirty"}, headers=desk)
    await client.post("/maintenance/issues", json={"room_id": "room2", "title": "Water leak"}, headers=desk)

    kinds = {i["kind"] for i in (await alerts(client, await as_role("manager")))["items"]}
    assert kinds == {"cleaning", "issue"}
    assert (await alerts(client, desk)) == {"items": [], "unread": 0}


async def test_opening_the_alerts_marks_them_read_for_that_person_only(client, as_role):
    desk = await as_role("front_desk")
    await client.post("/housekeeping/rooms/room1/status", json={"state": "dirty"}, headers=desk)
    hk = await as_role("housekeeping")
    manager = await as_role("manager")

    assert (await client.post("/staff/notifications/seen", headers=hk)).status_code == 204
    body = await alerts(client, hk)
    assert body["unread"] == 0
    assert body["items"][0]["unread"] is False
    # the manager has not opened theirs yet
    assert (await alerts(client, manager))["unread"] == 1

    await client.post("/housekeeping/rooms/room2/status", json={"state": "dirty"}, headers=desk)
    assert (await alerts(client, hk))["unread"] == 1


async def test_guests_cannot_read_staff_alerts(client, session, make_booking):
    from server.auth import issue_guest_token

    booking = await make_booking()
    token = await issue_guest_token(session, booking)
    await session.commit()
    r = await client.get("/staff/notifications", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403
