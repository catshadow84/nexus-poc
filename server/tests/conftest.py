import itertools

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from server import booking_service, devices, mailer, nora_concierge, nora_llm, state, ttlock
from server.booking_service import RESERVED
from server.db import Base
from server.models import Booking, Guest
import httpx

@pytest_asyncio.fixture
async def session(tmp_path):
    """A fresh, empty SQLite database in a temp folder for every test."""
    db_file = (tmp_path / "test.db").as_posix()
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as s:
        yield s
    await engine.dispose()


@pytest.fixture(autouse=True)
def published(monkeypatch):
    """Replace the MQTT bus with a fake that records what would have been sent."""
    sent = []

    async def fake_publish(topic, payload):
        sent.append((topic, payload))

    monkeypatch.setattr(booking_service.bus, "publish", fake_publish)
    state._stores.clear()
    devices._registries.clear()
    return sent


@pytest.fixture(autouse=True)
def door_is_simulated(monkeypatch):
    """Tests must never talk to a real TT Lock, even if .env has the credentials."""
    monkeypatch.setenv("TTLOCK_MODE", "sim")
    monkeypatch.delenv("TTLOCK_LOCK_IDS", raising=False)
    monkeypatch.delenv("ASSIGNABLE_ROOMS", raising=False)
    monkeypatch.delenv("CHECKOUT_HOUR", raising=False)
    monkeypatch.delenv("HOTEL_TIMEZONE", raising=False)
    ttlock.reset_ttlock()
    yield
    ttlock.reset_ttlock()


@pytest.fixture(autouse=True)
def no_real_email(monkeypatch):
    """Tests must never send a real email, even if .env has a Resend key."""

    def refuse(request):
        raise AssertionError("a test tried to call the real Resend API")

    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    monkeypatch.delenv("EMAIL_FROM", raising=False)
    monkeypatch.setattr(mailer, "transport", httpx.MockTransport(refuse))


@pytest.fixture(autouse=True)
def no_real_claude(monkeypatch):
    """Tests must never call the real Anthropic API, even if .env has a key."""
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("NORA_MODE", raising=False)
    monkeypatch.delenv("NORA_MODEL", raising=False)
    monkeypatch.delenv("NORA_MAX_PER_HOUR", raising=False)
    monkeypatch.delenv("NORA_GUEST_MAX_PER_HOUR", raising=False)
    monkeypatch.delenv("NORA_GUEST_MAX_TOTAL_PER_HOUR", raising=False)

    async def refuse(payload):
        raise AssertionError("a test tried to call the real Anthropic API")

    monkeypatch.setattr(nora_llm, "post_messages", refuse)
    nora_llm.reset_memory()
    nora_concierge.reset_memory()
    yield
    nora_llm.reset_memory()
    nora_concierge.reset_memory()


@pytest.fixture
def make_booking(session):
    """Returns a function that creates a guest plus a RESERVED booking."""
    counter = itertools.count(1)

    async def _make(room_id="room1", preferences=None):
        n = next(counter)
        guest = Guest(
            name=f"Guest {n}",
            email=f"guest{n}@example.com",
            preferences=preferences or {},
        )
        session.add(guest)
        await session.commit()
        booking = Booking(guest_id=guest.id, room_id=room_id, status=RESERVED)
        session.add(booking)
        await session.commit()
        return booking

    return _make

@pytest_asyncio.fixture
async def client(session):
    """An HTTP client for the real app, wired to the temporary test database."""
    from server.db import get_session
    from server.main import app

    async def override():
        yield session

    app.dependency_overrides[get_session] = override
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()