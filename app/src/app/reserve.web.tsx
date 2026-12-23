import { useEffect, useRef, useState, type FormEvent } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { APALEO_TIMEOUT_MS, api } from '@/lib/api';
import { money, nightsBetween, prettyDate } from '@/lib/dates';
import {
  cancellationLine,
  catalogPhoto,
  wishFrom,
  wishLabel,
  wishQuery,
  type Offer,
  type RoomType,
} from '@/lib/rooms';
import { addTrip } from '@/lib/session';
import { A } from '@/site/link';
import { photoUrl, plural } from '@/site/photo';

type Created = { id: string; guest_id: string; guest_token: string };
type Fault = { name?: string; email?: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Checkout on the website: the guest's details beside a summary of the stay. The price is asked
 * for again here, so an old or edited link never shows a wrong one.
 */
export default function CheckoutPage() {
  const p = useLocalSearchParams<{
    room_type?: string;
    rate_plan_id?: string;
    arrival?: string;
    departure?: string;
    adults?: string;
    total?: string; // the price seen on the room page, only to notice a change
    view?: string; // what the guest filtered on
    amenity?: string;
  }>();
  const wish = wishLabel(p);
  const wishes = wishQuery(p);
  const name = p.room_type ?? '';
  const arrival = p.arrival ?? '';
  const departure = p.departure ?? '';
  const adults = Number(p.adults) || 1;
  const nights = DAY.test(arrival) && DAY.test(departure) ? nightsBetween(arrival, departure) : 0;
  const valid = !!name && !!p.rate_plan_id && nights > 0;

  const [type, setType] = useState<RoomType | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [guest, setGuest] = useState({ name: '', email: '' });
  const [fault, setFault] = useState<Fault>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    if (!valid) return;
    let alive = true;
    setLoading(true);
    setLoadError(null);
    api<{ types: RoomType[] }>(
      `/rooms/types?arrival=${arrival}&departure=${departure}&adults=${adults}&sort=price_asc${wishes}`,
      { timeoutMs: APALEO_TIMEOUT_MS },
    )
      .then((r) => {
        if (!alive) return;
        const t = r.types.find((x) => x.room_type === name) ?? null;
        setType(t);
        setOffer(t?.offers.find((o) => o.bookable && o.rate_plan_id === p.rate_plan_id) ?? null);
      })
      .catch((e: any) => alive && setLoadError(e.message ?? 'Could not load the price.'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [valid, name, arrival, departure, adults, wishes, p.rate_plan_id, tries]);

  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (!offer || sending.current) return;
    const cleanName = guest.name.trim();
    const cleanEmail = guest.email.trim().toLowerCase();
    const wrong: Fault = {};
    if (!cleanName) wrong.name = 'Enter your full name.';
    if (!EMAIL.test(cleanEmail)) wrong.email = 'Enter a valid email address.';
    setFault(wrong);
    if (wrong.name || wrong.email) {
      document.getElementById(wrong.name ? 'guest-name' : 'guest-email')?.focus();
      return;
    }

    sending.current = true;
    setBusy(true);
    setError(null);
    let asked = false; // the hotel was asked to book
    try {
      const g = await api<{ id: string }>('/guests', {
        method: 'POST',
        body: { name: cleanName, email: cleanEmail },
      });
      asked = true;
      const booking = await api<Created>('/bookings/apaleo', {
        method: 'POST',
        timeoutMs: APALEO_TIMEOUT_MS,
        body: {
          guest_id: g.id,
          arrival,
          departure,
          adults,
          rate_plan_id: offer.rate_plan_id,
          ...wishFrom(p),
        },
      });
      await addTrip({
        bookingId: booking.id,
        guestId: booking.guest_id,
        token: booking.guest_token,
      });
      router.replace({
        pathname: '/booked',
        params: {
          booking_id: booking.id,
          room_type: name,
          rate_plan: offer.rate_plan ?? '',
          adults: String(adults),
          cancellation: cancellationLine(offer.cancellation, offer.cancellation_fee_from).text,
          wish,
        },
      });
    } catch (err: any) {
      setError(
        asked && err.status === 0
          ? 'The hotel did not answer in time, so your booking may or may not have gone through. Please ask the hotel before you try again, so you are not booked twice.'
          : (err.message ?? 'Something went wrong. Please try again.'),
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const query = `arrival=${arrival}&departure=${departure}&adults=${adults}`;

  if (!valid) {
    return (
      <div className="home">
        <main className="site-wrap room-lost">
          <h1>Choose a room first</h1>
          <p>This link is missing the room or the dates of your stay.</p>
          <A href="/search" className="btn">
            See all rooms
          </A>
        </main>
      </div>
    );
  }

  const cancel = offer && cancellationLine(offer.cancellation, offer.cancellation_fee_from);
  const seen = Number(p.total);
  const changed = !!offer && seen > 0 && Math.abs(seen - offer.total_amount) >= 0.01;

  return (
    <div className="home">
      <Head>
        <title>Confirm your booking, NEXUS Beirut</title>
      </Head>
      <main className="site-wrap room-page">
        <A href={`/room?room_type=${encodeURIComponent(name)}&${query}${wishes}`} className="crumb">
          ‹ Back to {name}
        </A>
        <h1>Confirm your booking</h1>

        <div className="room-cols checkout">
          <form className="room-main" onSubmit={confirm} noValidate>
            {loadError && (
              <div className="note" role="alert">
                <p>{loadError}</p>
                <button type="button" className="pill" onClick={() => setTries(tries + 1)}>
                  Try again
                </button>
              </div>
            )}
            {!loading && !loadError && !offer && (
              <div className="note" role="alert">
                <p>This room or rate is no longer free for your dates.</p>
                <A href={`/search?${query}`} className="pill">
                  See what is free
                </A>
              </div>
            )}
            {changed && (
              <p className="note" role="status">
                The price has changed since you chose this room. It is now{' '}
                {money(offer.total_amount, offer.currency)} (it was {money(seen, offer.currency)}).
              </p>
            )}

            <section>
              <h2>Who is checking in?</h2>
              <p className="room-line">We use your email only for this booking.</p>
              <div className="fields">
                <div className="field">
                  <label htmlFor="guest-name">Full name</label>
                  <input
                    id="guest-name"
                    name="name"
                    autoComplete="name"
                    value={guest.name}
                    aria-invalid={!!fault.name}
                    aria-describedby={fault.name ? 'guest-name-error' : undefined}
                    onChange={(e) => setGuest({ ...guest, name: e.target.value })}
                  />
                  {fault.name && <p id="guest-name-error">{fault.name}</p>}
                </div>
                <div className="field">
                  <label htmlFor="guest-email">Email</label>
                  <input
                    id="guest-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={guest.email}
                    aria-invalid={!!fault.email}
                    aria-describedby={fault.email ? 'guest-email-error' : undefined}
                    onChange={(e) => setGuest({ ...guest, email: e.target.value })}
                  />
                  {fault.email && <p id="guest-email-error">{fault.email}</p>}
                </div>
              </div>
            </section>

            <section>
              <h2>Cancellation</h2>
              <p className={cancel?.free ? 'free' : undefined}>
                {cancel ? cancel.text : loading ? 'Checking the rate…' : 'Not available'}
              </p>
            </section>

            <section>
              <h2>Payment</h2>
              <p>There is nothing to pay now. You pay at the hotel.</p>
            </section>

            <section>
              {error && (
                <p className="note" role="alert">
                  {error}
                </p>
              )}
              <button type="submit" className="btn" disabled={!offer || loading || busy}>
                {busy ? 'Booking your room…' : 'Confirm booking'}
              </button>
              <p className="book-note">
                By confirming, you agree to the cancellation rule above. The hotel picks a
                room {wish ? 'with what you asked for' : 'for you'}, and you see its number on the next page.
              </p>
            </section>
          </form>

          <aside className="book" aria-label="Your stay" aria-busy={loading}>
            {type && <img className="book-photo" src={photoUrl(catalogPhoto(type.photo_key, name))} alt="" />}
            <h2>{name}</h2>
            <p className="room-line">NEXUS Beirut</p>
            <dl className="book-sum book-stay">
              <div>
                <dt>Check-in</dt>
                <dd>{prettyDate(arrival)}</dd>
              </div>
              <div>
                <dt>Checkout</dt>
                <dd>{prettyDate(departure)}</dd>
              </div>
              <div>
                <dt>Guests</dt>
                <dd>{plural(adults, 'adult')}</dd>
              </div>
              {wish && (
                <div>
                  <dt>You asked for</dt>
                  <dd>{wish}</dd>
                </div>
              )}
              {offer && (
                <>
                  <div>
                    <dt>Rate</dt>
                    <dd>{offer.rate_plan ?? 'Standard rate'}</dd>
                  </div>
                  <div>
                    <dt>
                      {money(offer.total_amount / nights, offer.currency)} × {plural(nights, 'night')}
                    </dt>
                    <dd>{money(offer.total_amount, offer.currency)}</dd>
                  </div>
                  <div>
                    <dt>Taxes and fees</dt>
                    <dd>Included</dd>
                  </div>
                </>
              )}
              <div>
                <dt>Total</dt>
                <dd>{offer ? money(offer.total_amount, offer.currency) : loading ? 'Checking…' : 'Not available'}</dd>
              </div>
            </dl>
          </aside>
        </div>
      </main>
    </div>
  );
}
