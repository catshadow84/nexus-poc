import { useCallback, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { APALEO_TIMEOUT_MS, api } from '@/lib/api';
import { groupPin, money, nightsBetween, prettyDate, prettyMoment } from '@/lib/dates';
import { heroPhoto } from '@/lib/rooms';
import { getTrip, getTrips, selectTrip } from '@/lib/session';
import { tripState } from '@/lib/trip-state';
import { roomLabel } from '@/components/ui';
import { Confirm } from '@/site/confirm';
import { A } from '@/site/link';
import { photoUrl, plural } from '@/site/photo';
import { TRIP_STATUS } from '@/site/trip-status';

type Booking = {
  id: string;
  room_id: string;
  status: string;
  planned_check_in: string | null;
  planned_check_out: string | null;
  apaleo_booking_id: string | null;
  door_pin: string | null;
  door_pin_expires: string | null;
  total_cents: number | null;
  currency: string | null;
  check_in_open?: boolean;
  stay_ended?: boolean;
};

const ASK = {
  cancel: {
    title: 'Cancel this reservation?',
    text: 'This cannot be undone. A cancellation fee may apply on some rates.',
    keep: 'Keep it',
    go: 'Cancel reservation',
  },
  checkout: {
    title: 'Check out now?',
    text: 'This ends your stay, stops your door code and takes you to your receipt.',
    keep: 'Stay',
    go: 'Check out',
  },
};

/** One stay on the website: ?booking_id=…, or the trip opened last. */
export default function TripPage() {
  const { booking_id } = useLocalSearchParams<{ booking_id?: string }>();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<keyof typeof ASK | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const id = booking_id ?? (await getTrip())?.bookingId;
    const trip = (await getTrips()).find((t) => t.bookingId === id);
    if (!trip) {
      router.replace('/bookings');
      return;
    }
    await selectTrip(trip); // the pages opened from here talk about this stay
    try {
      setBooking(await api<Booking>(`/bookings/${trip.bookingId}`, { token: trip.token }));
    } catch (e: any) {
      if (e.status === 401 || e.status === 404) router.replace('/bookings');
      else setError(e.message ?? 'Could not load your trip.');
    }
  }, [booking_id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function act(action: 'checkin' | 'cancel' | 'checkout') {
    if (!booking || busy) return;
    setAsk(null);
    setBusy(true);
    setError(null);
    try {
      await api(`/bookings/${booking.id}/${action}`, {
        method: 'POST',
        timeoutMs: APALEO_TIMEOUT_MS,
      });
      if (action === 'checkout') router.push(`/summary?booking_id=${booking.id}`);
      else await load();
    } catch (e: any) {
      setError(e.message ?? 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const from = booking?.planned_check_in?.slice(0, 10);
  const to = booking?.planned_check_out?.slice(0, 10);
  const status = booking && (TRIP_STATUS[booking.status] ?? { label: booking.status, hint: '' });
  const rows = booking
    ? ([
        ['Check-in', from && prettyDate(from)],
        ['Checkout', to && prettyDate(to)],
        ['Length', from && to && plural(nightsBetween(from, to), 'night')],
        ['Room', roomLabel(booking.room_id)],
        ['Booking number', booking.apaleo_booking_id],
        [
          'Room total',
          booking.total_cents != null &&
            booking.currency &&
            booking.status !== 'CANCELED' &&
            money(booking.total_cents / 100, booking.currency),
        ],
      ].filter(([, v]) => v) as [string, string][])
    : [];

  // Never checked in, and the stay is over: nothing left to do here but ask reception.
  const missed = !!booking && tripState(booking) === 'ENDED';

  return (
    <div className="home">
      <Head>
        <title>Your stay, NEXUS Beirut</title>
      </Head>
      <main className="site-wrap room-page">
        <A href="/bookings" className="crumb">
          ‹ My trips
        </A>
        {error && (
          <div className="note" role="alert">
            <p>{error}</p>
            <button type="button" className="pill" onClick={load}>
              Reload
            </button>
          </div>
        )}
        {!booking && !error && <p role="status">Loading your stay…</p>}
        {booking && status && (
          <>
            <h1>{from && to ? `${prettyDate(from)} to ${prettyDate(to)}` : 'Your stay'}</h1>
            <p className="trip-state">
              <span className={`tag ${missed ? 'checked_out' : booking.status.toLowerCase()}`}>
                {missed ? 'Ended' : status.label}
              </span>{' '}
              {!missed && status.hint}
            </p>
            <div className="room-cols">
              <div className="room-main">
                <img className="trip-photo" src={photoUrl(heroPhoto)} alt="" />
                <section>
                  <h2>Your booking</h2>
                  <dl className="done-list">
                    {rows.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              </div>
              <aside className="book trip-do" aria-label="Manage your stay">
                {missed && (
                  <>
                    <h2>This stay has ended</h2>
                    <p>You can't check in any more. Please ask reception if you need help.</p>
                  </>
                )}
                {booking.status === 'RESERVED' && !missed && (
                  <>
                    <h2>Before you arrive</h2>
                    {booking.check_in_open === false && from ? (
                      <p>
                        Check-in opens on {prettyDate(from)}. If you arrive earlier, please ask
                        reception.
                      </p>
                    ) : (
                      <button type="button" className="btn" disabled={busy} onClick={() => act('checkin')}>
                        {busy ? 'One moment…' : 'Check in'}
                      </button>
                    )}
                    <A href="/prepare" className="pill">
                      Prepare my room
                    </A>
                    <button type="button" className="pill" disabled={busy} onClick={() => setAsk('cancel')}>
                      Cancel reservation
                    </button>
                  </>
                )}
                {booking.status === 'CHECKED_IN' && (
                  <>
                    {booking.door_pin && (
                      <div className="door-code">
                        <h2>Your door code</h2>
                        <p>{groupPin(booking.door_pin)}</p>
                        {booking.door_pin_expires && (
                          <small>
                            Type it on the door keypad. It works until{' '}
                            {prettyMoment(booking.door_pin_expires)}.
                          </small>
                        )}
                      </div>
                    )}
                    <A href="/" className="btn">
                      Open room controls
                    </A>
                    <A href="/services" className="pill">
                      Order food and drinks
                    </A>
                    <A href="/nora" className="pill">
                      Ask NORA
                    </A>
                    <button type="button" className="pill" disabled={busy} onClick={() => setAsk('checkout')}>
                      {busy ? 'One moment…' : 'Check out'}
                    </button>
                  </>
                )}
                {booking.status === 'CHECKED_OUT' && (
                  <>
                    <h2>Your stay is complete</h2>
                    <A href={`/summary?booking_id=${booking.id}`} className="btn">
                      View receipt
                    </A>
                  </>
                )}
                {(booking.status === 'CANCELED' || booking.status === 'NO_SHOW') && (
                  <>
                    <h2>Planning another stay?</h2>
                    <A href="/search" className="btn">
                      See rooms
                    </A>
                  </>
                )}
              </aside>
            </div>
          </>
        )}
      </main>
      {ask && <Confirm {...ASK[ask]} onKeep={() => setAsk(null)} onGo={() => act(ask)} />}
    </div>
  );
}
