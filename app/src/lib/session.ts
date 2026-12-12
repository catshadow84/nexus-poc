import { deleteItem, getItem, setItem } from '@/lib/storage';

const TOKEN_KEY = 'nexus.token';
const TRIP_KEY = 'nexus.trip';
const STAFF_KEY = 'nexus.staff';
const TRIPS_KEY = 'nexus.trips';

// ---------- first-launch intro (kept when signing out) ----------

const WELCOME_KEY = 'nexus.welcome-seen';

export async function hasSeenWelcome(): Promise<boolean> {
  return (await getItem(WELCOME_KEY)) === '1';
}

export async function markWelcomeSeen(): Promise<void> {
  await setItem(WELCOME_KEY, '1');
}

// ---------- token (guest token, staff session token, or the old shared staff key) ----------

let cachedToken: string | null | undefined; // undefined = not loaded yet

export async function getToken(): Promise<string | null> {
  if (cachedToken !== undefined) return cachedToken;
  cachedToken = await getItem(TOKEN_KEY);
  return cachedToken;
}

export async function setToken(token: string): Promise<void> {
  cachedToken = token;
  await setItem(TOKEN_KEY, token);
}

/** The current login stopped working (for example a 401). Other saved bookings stay in the list. */
export async function clearActiveSession(): Promise<void> {
  cachedToken = null;
  await deleteItem(TOKEN_KEY);
  await clearTrip();
  await clearStaff();
}

/** Sign out completely: token, every saved booking, and the staff profile. */
export async function clearToken(): Promise<void> {
  await clearActiveSession();
  await deleteItem(TRIPS_KEY);
}

// ---------- guest trip ----------

export type Trip = { bookingId: string; guestId: string };
let cachedTrip: Trip | null | undefined;

export async function getTrip(): Promise<Trip | null> {
  if (cachedTrip !== undefined) return cachedTrip;
  try {
    const raw = await getItem(TRIP_KEY);
    cachedTrip = raw ? (JSON.parse(raw) as Trip) : null;
  } catch {
    cachedTrip = null;
  }
  return cachedTrip;
}

/** A trip means this phone is a guest's, so any staff profile is dropped. */
export async function setTrip(trip: Trip): Promise<void> {
  cachedTrip = trip;
  await setItem(TRIP_KEY, JSON.stringify(trip));
  await clearStaff();
}

export async function clearTrip(): Promise<void> {
  cachedTrip = null;
  await deleteItem(TRIP_KEY);
}

// ---------- all the bookings saved on this phone ----------

export type StoredTrip = Trip & { token: string };

export async function getTrips(): Promise<StoredTrip[]> {
  try {
    const raw = await getItem(TRIPS_KEY);
    const list = raw ? (JSON.parse(raw) as StoredTrip[]) : [];
    if (list.length) return list;
  } catch {
    // fall through to the single trip below
  }
  // A phone from before this list existed: one booking, with its token stored apart.
  const trip = await getTrip();
  const token = await getToken();
  return trip && token ? [{ ...trip, token }] : [];
}

/** Make this booking the one the rest of the app talks about. */
export async function selectTrip(trip: StoredTrip): Promise<void> {
  await setToken(trip.token);
  await setTrip({ bookingId: trip.bookingId, guestId: trip.guestId });
}

/** Save a new booking on this phone and make it the current one. */
export async function addTrip(trip: StoredTrip): Promise<void> {
  const rest = (await getTrips()).filter((t) => t.bookingId !== trip.bookingId);
  await setItem(TRIPS_KEY, JSON.stringify([trip, ...rest]));
  await selectTrip(trip);
}

export async function removeTrip(bookingId: string): Promise<void> {
  const rest = (await getTrips()).filter((t) => t.bookingId !== bookingId);
  await setItem(TRIPS_KEY, JSON.stringify(rest));
  const current = await getTrip();
  if (current?.bookingId === bookingId) await clearActiveSession();
}

// ---------- staff profile (who is signed in, and their role) ----------

export type StaffRole = 'front_desk' | 'housekeeping' | 'maintenance' | 'manager';
export type StaffSession = { role: StaffRole; name: string; username: string };
let cachedStaff: StaffSession | null | undefined;

export async function getStaff(): Promise<StaffSession | null> {
  if (cachedStaff !== undefined) return cachedStaff;
  try {
    const raw = await getItem(STAFF_KEY);
    cachedStaff = raw ? (JSON.parse(raw) as StaffSession) : null;
  } catch {
    cachedStaff = null;
  }
  return cachedStaff;
}

export async function setStaff(staff: StaffSession): Promise<void> {
  cachedStaff = staff;
  await setItem(STAFF_KEY, JSON.stringify(staff));
  await clearTrip();
}

export async function clearStaff(): Promise<void> {
  cachedStaff = null;
  await deleteItem(STAFF_KEY);
}
