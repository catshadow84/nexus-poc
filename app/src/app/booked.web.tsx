import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { money, prettyDate } from '@/lib/dates';
import { getTrips, selectTrip } from '@/lib/session';
import { roomLabel } from '@/components/ui';
import { A } from '@/site/link';
import { plural } from '@/site/photo';

type Booking = {
  id: string;
  room_id: string;
  status: string;
  apaleo_booking_id: string | null;
  planned_check_in: string | null;
  planned_check_out: string | null;
  total_cents: number | null;
  currency: string | null;
};

/**
 * "You're booked" on the website. The booking is read from the server with the key saved in this
 * browser, so the guest's name and email never appear in the page's address.
 */
export default function BookedPage() {
  const p = useLocalSearchParams<{
    booking_id?: string;
    room_type?: string;
    rate_plan?: string;
    adults?: string;
    cancellation?: string;
    wish?: string;
  }>();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [guest, setGuest] = useState<{ name: string; email: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const trip = (await getTrips()).find((t) => t.bookingId === p.booking_id);
      if (!trip) {
        if (alive) setError('This booking is not saved in this browser.');
        return;
      }
      try {
        const b = await api<Booking>(`/bookings/${trip.bookingId}`, { token: trip.token });
        if (alive) setBooking(b);
      } catch (e: any) {
        if (alive) setError(e.message ?? 'Could not load your booking.');
        return;
      }
      api<{ name: string; email: string }>(`/guests/${trip.guestId}`, { token: trip.token })
        .then((g) => alive && setGuest(g))
        .catch(() => {}); // the page works without the name
    })();
    return () => {
      alive = false;
    };
  }, [p.booking_id]);

  async function openTrip() {
    const trip = (await getTrips()).find((t) => t.bookingId === p.booking_id);
    if (trip) await selectTrip(trip);
    router.navigate('/trips');
  }

  const first = guest?.name.trim().split(/\s+/)[0];
  const rows = booking
    ? ([
        ['Booking number', booking.apaleo_booking_id],
        ['Your room', [p.room_type, roomLabel(booking.room_id)].filter(Boolean).join(', ')],
        ['You asked for', p.wish],
        ['Check-in', booking.planned_check_in && prettyDate(booking.planned_check_in.slice(0, 10))],
        ['Checkout', booking.planned_check_out && prettyDate(booking.planned_check_out.slice(0, 10))],
        ['Guests', p.adults && plural(Number(p.adults) || 1, 'adult')],
        ['Rate', p.rate_plan],
        [
          'Total, to pay at the hotel',
          booking.total_cents != null && booking.currency
            ? money(booking.total_cents / 100, booking.currency)
            : null,
        ],
        ['Cancellation', p.cancellation],
      ].filter(([, v]) => v) as [string, string][])
    : [];

  return (
    <div className="home">
      <Head>
        <title>Your booking, NEXUS Beirut</title>
      </Head>
      {error ? (
        <main className="site-wrap room-lost">
          <h1>We can't show this booking</h1>
          <p>{error}</p>
          <A href="/bookings" className="btn">
            My trips
          </A>
        </main>
      ) : !booking ? (
        <main className="site-wrap room-lost">
          <p role="status">Loading your booking…</p>
        </main>
      ) : booking.status !== 'RESERVED' ? (
        <main className="site-wrap room-lost">
          <h1>This booking has changed</h1>
          <p>Open it in My trips to see where it stands.</p>
          <button type="button" className="btn" onClick={openTrip}>
            Open my trip
          </button>
        </main>
      ) : (
        <main>
          <section className="done">
            <div className="site-wrap">
              <h1>{first ? `You're booked, ${first}` : "You're booked"}</h1>
              <p>
                {guest && `Booked for ${guest.name} (${guest.email}). `}
                Keep your booking number in case you contact the hotel.
              </p>
            </div>
          </section>
          <div className="site-wrap done-cols">
            <section>
              <h2>Your stay</h2>
              <dl className="done-list">
                {rows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="done-actions">
                <button type="button" className="btn" onClick={openTrip}>
                  Open my trip
                </button>
                <A href="/search" className="pill">
                  Back to rooms
                </A>
              </div>
            </section>
            <section>
              <h2>What happens next</h2>
              <dl className="know">
                <div>
                  <dt>Open it on your phone</dt>
                  <dd>
                    In the NEXUS app, go to Trips and enter your booking number and email. It is also saved
                    under My trips in this browser, where you can cancel it.
                  </dd>
                </div>
                <div>
                  <dt>On the day you arrive</dt>
                  <dd>
                    Check in from Trips to get your door code. Reception can also check you in with your
                    booking number.
                  </dd>
                </div>
                <div>
                  <dt>Questions before then?</dt>
                  <dd>
                    <A href="/nora" className="text-link">
                      Ask NORA
                    </A>{' '}
                    about the hotel or your stay.
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </main>
      )}
    </div>
  );
}
