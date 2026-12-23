import { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { APALEO_TIMEOUT_MS, api } from '@/lib/api';
import { money, nightsBetween, prettyDate } from '@/lib/dates';
import {
  allPhotos,
  amenityLabel,
  cancellationLine,
  catalogPhoto,
  sizeRange,
  viewsLabel,
  wishFrom,
  wishLabel,
  wishParams,
  wishQuery,
  type Hotel,
  type Offer,
  type RoomType,
} from '@/lib/rooms';
import type { Stay } from '@/components/search-sheet';
import { A } from '@/site/link';
import { photoUrl, plural } from '@/site/photo';
import { SiteFooter } from '@/site/site-footer';
import { StaySearch } from '@/site/stay-search';

const FEW_LEFT = 3;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function Rate({
  offer: o,
  nights,
  on,
  onPick,
}: {
  offer: Offer;
  nights: number;
  on: boolean;
  onPick: () => void;
}) {
  const { free, text } = cancellationLine(o.cancellation, o.cancellation_fee_from);
  return (
    <label className={o.bookable ? 'rate' : 'rate off'}>
      <input type="radio" name="rate" checked={on} disabled={!o.bookable} onChange={onPick} />
      <span className="rate-text">
        <strong>{o.rate_plan ?? 'Standard rate'}</strong>
        <span className={free ? 'free' : undefined}>{text}</span>
        <span>{o.bookable ? 'Pay at the hotel' : 'Needs online payment, coming soon'}</span>
      </span>
      <span className="rate-price">
        <strong>{money(o.total_amount, o.currency)}</strong>
        <span>{money(o.total_amount / nights, o.currency)} a night</span>
      </span>
    </label>
  );
}

/** One room type on the website: photos, details, rates, and a booking box at the side. */
export default function RoomPage() {
  const p = useLocalSearchParams<{
    room_type?: string;
    arrival?: string;
    departure?: string;
    adults?: string;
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
  const valid = !!name && nights > 0; // false for a link that lost its room or dates
  const stay: Stay = { start: arrival, end: departure, adults };

  const [type, setType] = useState<RoomType | null>(null);
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [photo, setPhoto] = useState(0);
  const viewer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!valid) return;
    let alive = true;
    setLoading(true);
    setGone(false);
    setError(null);
    setPicked(null); // no Reserve with the price of other dates
    api<{ types: RoomType[] }>(
      `/rooms/types?arrival=${arrival}&departure=${departure}&adults=${adults}&sort=price_asc${wishes}`,
      { timeoutMs: APALEO_TIMEOUT_MS },
    )
      .then((r) => {
        if (!alive) return;
        const t = r.types.find((x) => x.room_type === name);
        setGone(!t);
        if (!t) return; // the last details stay on screen, only the rates go
        setType(t);
        setPicked(t.offers.find((o) => o.bookable)?.rate_plan_id ?? null);
      })
      .catch((e: any) => alive && setError(e.message ?? 'Could not load this room.'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [valid, name, arrival, departure, adults, wishes, tries]);

  useEffect(() => {
    api<Hotel>('/hotel')
      .then(setHotel)
      .catch(() => {}); // "Good to know" is simply left out
  }, []);

  const current = type?.room_type === name ? type : null;
  const chosen = current?.offers.find((o) => o.rate_plan_id === picked);
  const ready = !!chosen && !loading && !gone && !error;

  function changeStay(s: Stay) {
    router.setParams({
      arrival: s.start,
      departure: s.end,
      adults: String(s.adults),
      nights: String(nightsBetween(s.start, s.end)),
    });
  }

  function dropWish() {
    router.setParams({ view: undefined, amenity: undefined });
  }

  function reserve() {
    if (!ready || !chosen) return;
    router.push({
      pathname: '/reserve',
      params: {
        room_type: name,
        rate_plan_id: chosen.rate_plan_id,
        arrival,
        departure,
        adults: String(adults),
        total: String(chosen.total_amount),
        ...wishParams(wishFrom(p)),
      },
    });
  }

  const first = current ? catalogPhoto(current.photo_key, name) : allPhotos[0];
  const photos = [first, ...allPhotos.filter((x) => x !== first)].map(photoUrl);
  const facts = hotel?.facts ?? {};
  const goodToKnow = [
    ['Check-in', hotel?.check_in_from && `From ${hotel.check_in_from}, with your phone`],
    ['Checkout', hotel?.check_out_by && `By ${hotel.check_out_by}`],
    ['Breakfast', facts.breakfast],
    ['Parking', facts.parking],
    ['Children', facts.children],
    ['Pets', facts.pets],
  ].filter(([, text]) => text);

  if (!valid) {
    return (
      <div className="home">
        <main className="site-wrap room-lost">
          <h1>Pick your dates first</h1>
          <p>This link is missing the room or the dates of your stay.</p>
          <A href="/search" className="btn">
            See all rooms
          </A>
        </main>
      </div>
    );
  }

  return (
    <div className="home">
      <Head>
        <title>{`${name} room, NEXUS Beirut`}</title>
      </Head>
      <main className="site-wrap room-page">
        <A
          href={`/search?arrival=${arrival}&departure=${departure}&adults=${adults}`}
          className="crumb"
        >
          ‹ All rooms
        </A>
        <h1>{name}</h1>
        <p className="room-line">
          {current
            ? `${sizeRange(current.size_min, current.size_max)}, ${current.beds}, sleeps ${current.max_guests}. ${viewsLabel(current.views)}.`
            : ' '}
        </p>

        <div className="gallery">
          {photos.map((src, i) => (
            <button
              key={src}
              type="button"
              aria-label={`Open photo ${i + 1} of ${photos.length}`}
              onClick={() => {
                setPhoto(i);
                viewer.current?.showModal();
              }}
            >
              <img src={src} alt="" />
            </button>
          ))}
        </div>

        <div className="room-cols">
          <div className="room-main">
            {gone && (
              <div className="note" role="status">
                <p>
                  No {name} {wish && `with your wishes (${wish}) `}is free for these dates and guests.
                  Change your dates, or look at the other rooms.
                </p>
                {wish && (
                  <button type="button" className="pill" onClick={dropWish}>
                    See any {name}
                  </button>
                )}
              </div>
            )}
            {error && (
              <div className="note" role="alert">
                <p>{error}</p>
                <button type="button" className="pill" onClick={() => setTries(tries + 1)}>
                  Try again
                </button>
              </div>
            )}

            {!gone && !error && (
              <section aria-busy={loading}>
                <h2>Choose your rate</h2>
                <p className="room-line">
                  {prettyDate(arrival)} to {prettyDate(departure)}, {plural(nights, 'night')},{' '}
                  {plural(adults, 'adult')}
                </p>
                {loading || !current ? (
                  <div className="rate-wait" role="status">
                    Checking prices…
                  </div>
                ) : (
                  <div className="rates" role="radiogroup" aria-label="Rates">
                    {current.offers.map((o) => (
                      <Rate
                        key={o.rate_plan_id}
                        offer={o}
                        nights={nights}
                        on={o.rate_plan_id === picked}
                        onPick={() => setPicked(o.rate_plan_id)}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {current && (
              <section>
                <h2>In the room</h2>
                <ul className="amenities">
                  {current.amenities.map((a) => (
                    <li key={a}>{amenityLabel(a)}</li>
                  ))}
                </ul>
                {current.some_rooms_have.length > 0 && (
                  <p className="room-line">
                    Some {name} rooms also have: {current.some_rooms_have.map(amenityLabel).join(', ')}.
                    The hotel picks your room.
                  </p>
                )}
              </section>
            )}

            <section>
              <h2>Your phone is the key</h2>
              <p>
                Check in on your phone and open the door with it. Lights, air conditioning, curtains
                and music are on the same screen, or ask NORA to change them for you.
              </p>
            </section>

            {goodToKnow.length > 0 && (
              <section>
                <h2>Good to know</h2>
                <dl className="know">
                  {goodToKnow.map(([label, text]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{text}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </div>

          <aside className="book" aria-label="Your booking">
            <p className="book-price">
              {ready ? (
                <>
                  <strong>{money(chosen.total_amount / nights, chosen.currency)}</strong> a night
                </>
              ) : gone ? (
                'Not available'
              ) : (
                'Your stay'
              )}
            </p>
            {current && !gone && !loading && current.rooms_left <= FEW_LEFT && (
              <p className="book-few">Only {current.rooms_left} left for your dates</p>
            )}
            <StaySearch auto stay={stay} onSearch={changeStay} />
            {wish && !gone && (
              <p className="book-note">
                You asked for: {wish}. Your room will have it.{' '}
                <button type="button" className="text-link" onClick={dropWish}>
                  Any {name} is fine
                </button>
              </p>
            )}
            {ready && (
              <dl className="book-sum">
                <div>
                  <dt>{chosen.rate_plan ?? 'Standard rate'}</dt>
                  <dd>{plural(nights, 'night')}</dd>
                </div>
                <div>
                  <dt>Total</dt>
                  <dd>{money(chosen.total_amount, chosen.currency)}</dd>
                </div>
              </dl>
            )}
            <button type="button" className="btn" disabled={!ready} onClick={reserve}>
              Reserve
            </button>
            {ready && (
              <p className="book-note">
                {cancellationLine(chosen.cancellation, chosen.cancellation_fee_from).text}
                <br />
                You pay at the hotel, nothing now.
              </p>
            )}
          </aside>
        </div>
      </main>
      <SiteFooter hotel={hotel} />

      <dialog
        ref={viewer}
        className="viewer"
        aria-label={`${name} photos`}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') setPhoto((photo + photos.length - 1) % photos.length);
          if (e.key === 'ArrowRight') setPhoto((photo + 1) % photos.length);
        }}
      >
        <img src={photos[photo]} alt={`${name}, photo ${photo + 1}`} />
        <div>
          <button
            type="button"
            className="pill"
            onClick={() => setPhoto((photo + photos.length - 1) % photos.length)}
          >
            Previous
          </button>
          <span>
            {photo + 1} of {photos.length}
          </span>
          <button type="button" className="pill" onClick={() => setPhoto((photo + 1) % photos.length)}>
            Next
          </button>
          <button type="button" className="pill" onClick={() => viewer.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </div>
  );
}
