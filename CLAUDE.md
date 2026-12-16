# NEXUS

Keyless hotel proof of concept: an Expo app (`app/`), a FastAPI backend (`server/`), Postgres, an MQTT room simulator (`simulator/`) and the NORA concierge. Apaleo is the booking system. Setup and run steps are in [README.md](README.md); product rules in [docs/DECISIONS.md](docs/DECISIONS.md); Apaleo setup in [docs/APALEO_SETUP.md](docs/APALEO_SETUP.md).

## How I like to work

- **Small steps, one at a time.** Big pieces of work are split into numbered steps (2.1, 2.2 …). Do one step, test it, report, then stop and wait. I answer with "Commit, start 2.x".
- **Test it yourself** before reporting: run the tests and try the change in the built-in browser. Say what you could not check (e.g. on a real phone).
- **Commit only when I say so.** Never push unless I ask.
- Reports are short and plain: what changed, how it was tested, what is not done.

## Commands (from the repository root, Windows)

| What | Command |
|---|---|
| Backend tests | `venv/Scripts/python -m pytest -q` (SQLite, no Postgres needed; ~75 s) |
| One test file | `venv/Scripts/python -m pytest -q server/tests/test_rooms_catalog.py` |
| App type check | `cd app && npx tsc --noEmit -p .` — **4 errors are the known baseline**; only new ones matter |
| Backend | `venv/Scripts/python -m uvicorn server.main:app --host 0.0.0.0 --port 8000 --reload` |
| Migrations | `venv/Scripts/python -m alembic upgrade head`; after editing `server/models.py`: `alembic revision --autogenerate -m "..."` and review the file |
| Seed the 40 rooms | `venv/Scripts/python -m server.seed_rooms` |
| Check Apaleo types | `venv/Scripts/python -m server.check_apaleo_types` (read-only) |

Do **not** run `npx expo lint`: the project has no ESLint set up and the command installs it, changing `package.json` and the lock file.

## Running things without breaking mine

- **My Expo dev server runs on port 8081. Never stop or restart it**; tell me when it needs `npx expo start -c` (after an `.env.local` change).
- To test in the browser, start your own: `cd app && CI=1 npx expo start --web --port 8082` in the background, open `http://localhost:8082`. Pages take 15–20 s the first time. `CI=1` turns off file watching: after editing app code, restart this server, or the browser keeps showing the old code.
- When done, stop it. On Windows stopping the task leaves `node` running: find the PID listening on 8082, check its command line contains `expo start --web --port 8082`, then stop that PID only.
- The backend usually already runs on 8000 with `--reload`; check `http://localhost:8000/health` before starting another. When you stop a backend you started, also stop its `multiprocessing` worker (a `python -c "from multiprocessing.spawn ..."` child): an orphaned worker keeps port 8000 open and silently answers with old code. `netstat -ano | findstr :8000` must show one listener.
- `app/.env.local` has `EXPO_PUBLIC_API_URL=auto`: the app uses the host Expo runs on, port 8000 (see `app/src/config.ts`). My Wi-Fi changes between campus and home; don't hard-code an IP.

## Code conventions

- **App:** Expo SDK 57, expo-router, React Native, TypeScript. Read the versioned docs at https://docs.expo.dev/versions/v57.0.0/ before using an Expo API (see `app/AGENTS.md`). Guest screens use the components in `app/src/components/guest-ui.tsx` and colours from `light`. Single quotes, trailing commas, 100-column lines. Never run Prettier with default settings (it switches to double quotes); if formatting, use `--single-quote --print-width 100 --trailing-comma all`.
- **Server:** FastAPI, async SQLAlchemy, Pydantic schemas in `server/schemas.py`, logic in modules like `server/rooms.py`, routes in `server/main.py`. Every behaviour change gets a test in `server/tests/` (fixtures `session`, `client` in `conftest.py`; Apaleo is faked).
- Apaleo calls can be slow on the first request: the app uses `APALEO_TIMEOUT_MS` (25 s) for them.
- Commit messages: a short summary line, a blank line, a few lines on what and why.

## Rules that must hold

- **Prices and availability come from Apaleo, never computed or hard-coded locally.** The rooms table holds room facts only.
- Rooms 101 and 102 have ids `room1`/`room2`: they are the simulator's rooms with devices.
- The Claude API key is used only by the backend; it never goes into the app.
- Reception can always override a room and check a guest in manually.
- docs/DECISIONS.md still says two unit groups (SMALL, BIG); the catalog now has five types (Single, Double, Twin, Junior Suite, Suite), all set up in Apaleo.

## Apaleo (sandbox property BER)

- The API key currently has **write** access (needed to set up rooms). Before real hotel data it must go back to read-only.
- Reading (offers, units) is fine. **Ask me before anything that creates or changes data in Apaleo** (a reservation, a unit, a rate plan). Cancel test reservations you make and say so.
- Bookable dates: 3 to 180 days ahead, until 17 Apr 2027. Good test stay: 12–14 Jan 2027.
- The dev database has active bookings in room1 and room2 for 11–13 Jan 2027.
