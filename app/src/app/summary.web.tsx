import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { money, prettyMoment } from '@/lib/dates';
import { getTrips } from '@/lib/session';
import { A } from '@/site/link';
import { plural } from '@/site/photo';

type Summary = {
  booking_id: string;
  status: string;
  guest: { name: string | null; email: string | null };
  check_in: string | null;
  check_out: string | null;
  nights: number;
  room_charge_cents: number;
  orders: { id: string; item: string; quantity: number; line_total_cents: number }[];
  total_cents: number;
  carbon_kg: number;
  currency: string;
};

/** The bill during a stay, and the receipt after it. */
export default function BillPage() {
  const { booking_id } = useLocalSearchParams<{ booking_id?: string }>();
  const [bill, setBill] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mine, setMine] = useState(false); // a guest's own trip, not staff looking at it

  useEffect(() => {
    if (!booking_id) {
      router.replace('/bookings');
      return;
    }
    let alive = true;
    setBill(null);
    setError(null);
    (async () => {
      // A guest may have several trips here: each is read with its own key.
      const trip = (await getTrips()).find((t) => t.bookingId === booking_id);
      try {
        const s = await api<Summary>(`/bookings/${booking_id}/summary`, { token: trip?.token });
        if (!alive) return;
        setMine(!!trip);
        setBill(s);
      } catch (e: any) {
        if (alive) setError(e.message ?? 'Please try again.');
      }
    })();
    return () => {
      alive = false;
    };
  }, [booking_id]);

  const done = bill?.status === 'CHECKED_OUT';
  const name = done ? 'Your receipt' : 'Your bill';
  const price = (cents: number) => money(cents / 100, bill?.currency ?? '');

  return (
    <div className="home">
      <Head>
        <title>{`${bill ? name : 'Your bill'}, NEXUS Beirut`}</title>
      </Head>
      <main className="site-wrap room-page bill">
        {mine ? (
          <A href={`/trips?booking_id=${booking_id}`} className="crumb">
            ‹ Your stay
          </A>
        ) : (
          <button
            type="button"
            className="crumb"
            onClick={() => (router.canGoBack() ? router.back() : router.replace('/bookings'))}
          >
            ‹ Back
          </button>
        )}
        {error && (
          <>
            <h1>We can't show this bill</h1>
            <p role="alert">{error}</p>
          </>
        )}
        {!bill && !error && <p role="status">Loading the bill…</p>}
        {bill && (
          <>
            <h1>{name}</h1>
            <p className="room-line">
              {done
                ? 'Thank you for staying with us.'
                : 'What your stay comes to so far. You pay at the hotel.'}
            </p>
            <dl className="done-list">
              {(
                [
                  ['Guest', bill.guest.name],
                  ['Checked in', bill.check_in && prettyMoment(bill.check_in)],
                  ['Checked out', bill.check_out && prettyMoment(bill.check_out)],
                ] as const
              ).map(
                ([label, value]) =>
                  value && (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ),
              )}
            </dl>
            <h2>Charges</h2>
            <dl className="done-list">
              <div>
                <dt>Room, {plural(bill.nights, 'night')}</dt>
                <dd>{price(bill.room_charge_cents)}</dd>
              </div>
              {bill.orders.map((o) => (
                <div key={o.id}>
                  <dt>
                    {o.quantity} × {o.item}
                  </dt>
                  <dd>{price(o.line_total_cents)}</dd>
                </div>
              ))}
              <div className="total">
                <dt>Total</dt>
                <dd>{price(bill.total_cents)}</dd>
              </div>
            </dl>
            <p className="room-line">
              Estimated carbon footprint of this stay: {bill.carbon_kg} kg CO₂e.
            </p>
            {mine && done && (
              <div className="done-actions">
                <A href="/search" className="btn">
                  Book another stay
                </A>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
