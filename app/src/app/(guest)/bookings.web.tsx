import { useCallback, useId, useState, type FormEvent } from 'react';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { nightsBetween, prettyDate } from '@/lib/dates';
import { findBooking } from '@/lib/find-booking';
import { getTrips, removeTrip, type StoredTrip } from '@/lib/session';
import { tripState } from '@/lib/trip-state';
import { roomLabel } from '@/components/ui';
import { A } from '@/site/link';
import { plural } from '@/site/photo';
import { TRIP_STATUS } from '@/site/trip-status';

type Booking = {
  id: string;
  room_id: string;
  status: string;
  planned_check_in: string | null;
  planned_check_out: string | null;
  stay_ended?: boolean;
};
type Item = { trip: StoredTrip; booking: Booking | null; gone: boolean };

const SECTIONS = [
  { title: 'Staying now', statuses: ['CHECKED_IN'] },
  { title: 'Upcoming', statuses: ['RESERVED'] },
  { title: 'Past and canceled', statuses: ['CHECKED_OUT', 'ENDED', 'CANCELED', 'NO_SHOW'] },
];

/** My trips on the website: the bookings saved in this browser, and a way to open any other. */
export default function MyTripsPage() {
  const focused = useIsFocused();
  const [items, setItems] = useState<Item[] | null>(null);

  const load = useCallback(async () => {
    const trips = await getTrips();
    setItems(
      await Promise.all(
        trips.map(async (trip): Promise<Item> => {
          try {
            const booking = await api<Booking>(`/bookings/${trip.bookingId}`, { token: trip.token });
            return { trip, booking, gone: false };
          } catch (e: any) {
            return { trip, booking: null, gone: e.status === 401 || e.status === 404 };
          }
        }),
      ),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const broken = (items ?? []).filter((i) => !i.booking);

  return (
    <div className="home">
      {focused && (
        <Head>
          <title>My trips, NEXUS Beirut</title>
        </Head>
      )}
      <main className="site-wrap room-page">
        <h1>My trips</h1>
        <div className="room-cols">
          <div className="room-main">
            {items === null && <p role="status">Loading your trips…</p>}
            {items?.length === 0 && (
              <section>
                <h2>No trips saved here yet</h2>
                <p className="room-line">
                  When you book in this browser, your stay appears here. If you booked on your phone or
                  another computer, open it with your booking number.
                </p>
                <A href="/search" className="btn trips-cta">
                  See rooms
                </A>
              </section>
            )}
            {SECTIONS.map(({ title, statuses }) => {
              const rows = (items ?? [])
                .flatMap((i) => (i.booking && statuses.includes(tripState(i.booking)) ? [i.booking] : []))
                .sort((a, b) => {
                  const order = (a.planned_check_in ?? '').localeCompare(b.planned_check_in ?? '');
                  return statuses.includes('CANCELED') ? -order : order;
                });
              if (!rows.length) return null;
              return (
                <section key={title}>
                  <h2>{title}</h2>
                  <ul className="trip-list">
                    {rows.map((b) => {
                      const from = b.planned_check_in?.slice(0, 10);
                      const to = b.planned_check_out?.slice(0, 10);
                      return (
                        <li key={b.id}>
                          <A href={`/trips?booking_id=${b.id}`}>
                            <span>
                              <strong>
                                {from && to ? `${prettyDate(from)} to ${prettyDate(to)}` : 'Dates not set'}
                              </strong>
                              <span className="room-line">
                                {roomLabel(b.room_id)}
                                {from && to ? `, ${plural(nightsBetween(from, to), 'night')}` : ''}
                              </span>
                            </span>
                            <span className={`tag ${tripState(b).toLowerCase()}`}>
                              {TRIP_STATUS[tripState(b)]?.label ?? b.status}
                            </span>
                          </A>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
            {broken.length > 0 && (
              <section>
                <h2>Could not open</h2>
                {broken.map(({ trip, gone }) => (
                  <div className="note trip-broken" key={trip.bookingId}>
                    <p>
                      {gone
                        ? 'The saved access to one booking has ended. Open it again with your booking number.'
                        : 'One booking could not be loaded. Check your connection and try again.'}
                    </p>
                    <button
                      type="button"
                      className="pill"
                      onClick={async () => {
                        if (gone) await removeTrip(trip.bookingId);
                        await load();
                      }}
                    >
                      {gone ? 'Remove from this list' : 'Try again'}
                    </button>
                  </div>
                ))}
              </section>
            )}
          </div>
          <FindBooking />
        </div>
      </main>
    </div>
  );
}

function FindBooking() {
  const id = useId(); // two copies of this page can be open behind each other
  const [reference, setReference] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function find(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const found = await findBooking(reference, email);
      setReference('');
      setEmail('');
      router.push({ pathname: '/trips', params: { booking_id: found } });
    } catch (err: any) {
      setError(err.message ?? 'Could not look for your booking. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="book find" onSubmit={find} noValidate aria-label="Find my booking">
      <h2>Find my booking</h2>
      <p className="room-line">For a stay you booked on your phone or another computer.</p>
      <div className="field">
        <label htmlFor={`${id}ref`}>Booking number</label>
        <input
          id={`${id}ref`}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={64}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}email`}>Email used for the booking</label>
        <input
          id={`${id}email`}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      {error && (
        <p className="wrong" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn" disabled={busy}>
        {busy ? 'Looking…' : 'Find booking'}
      </button>
    </form>
  );
}
