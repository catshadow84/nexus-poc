import { useEffect, useRef, useState } from 'react';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { APALEO_TIMEOUT_MS, api } from '@/lib/api';
import { addDays, money, nightsBetween, prettyDate, toIso } from '@/lib/dates';
import {
  allPhotos,
  catalogPhoto,
  heroPhoto,
  sizeRange,
  viewsLabel,
  wishParams,
  type Hotel,
  type RoomType,
} from '@/lib/rooms';
import {
  NO_FILTERS,
  filterQuery,
  type FilterOptions,
  type Filters,
  type Sort,
} from '@/components/room-filters';
import type { Stay } from '@/components/search-sheet';
import { A } from '@/site/link';
import { photoUrl, plural } from '@/site/photo';
import { SiteFooter } from '@/site/site-footer';
import { StaySearch } from '@/site/stay-search';

type TypesResult = { types: RoomType[]; total: number; available: number; options: FilterOptions };
type View = 'all' | 'sea' | 'balcony';

const FEW_LEFT = 3; // below this many rooms left, the card says "Only N left"
const VIEWS: { key: View; label: string; filters: Filters }[] = [
  { key: 'all', label: 'All rooms', filters: NO_FILTERS },
  { key: 'sea', label: 'Sea view', filters: { views: ['sea'], amenities: [] } },
  { key: 'balcony', label: 'Balcony', filters: { views: [], amenities: ['balcony'] } },
];
// The hotel facts worth a line on the home page, in this order (from GET /hotel).
const FACTS: [string, string][] = [
  ['breakfast', 'Breakfast'],
  ['parking', 'Parking'],
  ['airport_transfer', 'Airport transfer'],
  ['early_check_in', 'Early check-in'],
  ['late_check_out', 'Late checkout'],
  ['children', 'Children'],
  ['pets', 'Pets'],
  ['accessibility', 'Accessibility'],
];

function RoomCard({ type: t, stay, filters }: { type: RoomType; stay: Stay; filters: Filters }) {
  const nights = nightsBetween(stay.start, stay.end);
  const query = new URLSearchParams({
    room_type: t.room_type,
    arrival: stay.start,
    departure: stay.end,
    nights: String(nights),
    adults: String(stay.adults),
    ...wishParams(filters),
  });
  return (
    <li>
      <A href={`/room?${query}`} className="room">
        <div className="room-photo">
          <img src={photoUrl(catalogPhoto(t.photo_key, t.room_type))} alt="" loading="lazy" />
          {t.rooms_left <= FEW_LEFT && <em>Only {t.rooms_left} left</em>}
        </div>
        <h3>{t.room_type}</h3>
        <p>
          {sizeRange(t.size_min, t.size_max)} · {t.beds} · sleeps {t.max_guests}
        </p>
        <p>{viewsLabel(t.views)}</p>
        <p className="room-price">
          <strong>{money(t.price / nights, t.currency)}</strong> a night
          <span>
            {money(t.price, t.currency)} for {plural(nights, 'night')}
          </span>
        </p>
      </A>
    </li>
  );
}

type Query = { arrival?: string; departure?: string; adults?: string };

/** The stay in the page's address, so a reload, a shared link and Back keep it. Null if unusable. */
function stayFrom(q: Query): Stay | null {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!q.arrival || !q.departure || !day.test(q.arrival) || !day.test(q.departure)) return null;
  const nights = nightsBetween(q.arrival, q.departure);
  const adults = Number(q.adults) || 2;
  if (q.arrival < toIso(new Date()) || nights < 1 || nights > 14 || adults > 6) return null;
  return { start: q.arrival, end: q.departure, adults };
}

/** The website's home page. The phone app's Explore screen is search.tsx. */
export default function HomePage() {
  const query = useLocalSearchParams<Query>();
  const [stay, setStay] = useState<Stay>(() => {
    const asked = stayFrom(query);
    if (asked) return asked;
    const today = toIso(new Date());
    return { start: addDays(today, 30), end: addDays(today, 32), adults: 2 };
  });
  const [view, setView] = useState<View>('all');
  const [sort, setSort] = useState<Sort>('price_asc');
  const [data, setData] = useState<TypesResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const focused = useIsFocused(); // this page stays open under the room page
  const lastRequest = useRef(0);
  const rooms = useRef<HTMLElement>(null);

  async function load(s: Stay, v: View, so: Sort) {
    const id = ++lastRequest.current;
    const filters = VIEWS.find((x) => x.key === v)!.filters;
    setLoading(true);
    setError(null);
    try {
      const next = await api<TypesResult>(
        `/rooms/types?arrival=${s.start}&departure=${s.end}&adults=${s.adults}&${filterQuery(filters, so)}`,
        { timeoutMs: APALEO_TIMEOUT_MS },
      );
      if (id === lastRequest.current) setData(next);
    } catch (e: any) {
      if (id !== lastRequest.current) return; // a newer search won
      setData(null);
      setError(e.message ?? 'Search failed. Please try again.');
    } finally {
      if (id === lastRequest.current) setLoading(false);
    }
  }

  useEffect(() => {
    load(stay, view, sort);
    api<Hotel>('/hotel')
      .then(setHotel)
      .catch(() => {}); // the page works without the hotel facts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coming back from a room with other dates: show those.
  useEffect(() => {
    const s = stayFrom(query);
    if (!s || (s.start === stay.start && s.end === stay.end && s.adults === stay.adults)) return;
    show(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.arrival, query.departure, query.adults]);

  function show(s: Stay) {
    setStay(s);
    setView('all');
    setData(null); // prices of other dates must not stay on screen
    load(s, 'all', sort);
  }

  function search(s: Stay) {
    show(s);
    router.setParams({ arrival: s.start, departure: s.end, adults: String(s.adults) });
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    rooms.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
  }

  const views = VIEWS.filter(
    (v) =>
      v.key === 'all' ||
      v.key === view ||
      (v.key === 'sea' && data?.options.views.includes('sea')) ||
      (v.key === 'balcony' && data?.options.amenities.includes('balcony')),
  );
  const facts = FACTS.filter(([key]) => hotel?.facts[key]);

  return (
    <div className="home">
      {focused && (
        <Head>
          <title>NEXUS Beirut: rooms and prices</title>
        </Head>
      )}
      <main>
        <section className="hero">
          <div className="hero-text">
            <h1>A hotel in Beirut where your phone opens the door</h1>
            <p>Book a room, check in from your phone and go straight up. There is no key card to collect.</p>
          </div>
          <img src={photoUrl(heroPhoto)} alt="A bright hotel room with a large bed and a seating area" />
          <div className="hero-search">
            <StaySearch key={Object.values(stay).join()} stay={stay} onSearch={search} />
          </div>
        </section>

        <section ref={rooms} id="rooms" className="site-wrap rooms" aria-busy={loading}>
          <div className="rooms-head">
            <div>
              <h2>Rooms for your dates</h2>
              <p>
                {prettyDate(stay.start)} to {prettyDate(stay.end)}, {plural(stay.adults, 'adult')}
              </p>
            </div>
            <div className="rooms-tools">
              <div role="group" aria-label="Filter rooms">
                {views.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    className="pill"
                    aria-pressed={view === v.key}
                    onClick={() => {
                      setView(v.key);
                      load(stay, v.key, sort);
                    }}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <label>
                Sort by
                <select
                  id="rooms-sort"
                  value={sort}
                  onChange={(e) => {
                    const so = e.target.value as Sort;
                    setSort(so);
                    load(stay, view, so);
                  }}
                >
                  <option value="price_asc">Lowest price</option>
                  <option value="price_desc">Highest price</option>
                  <option value="size_desc">Largest</option>
                </select>
              </label>
            </div>
          </div>

          {error && (
            <div className="note" role="alert">
              <p>{error}</p>
              <button type="button" className="pill" onClick={() => load(stay, view, sort)}>
                Try again
              </button>
            </div>
          )}
          {data && data.types.length === 0 && !loading && (
            <p className="note">
              {data.available === 0
                ? 'Nothing is free for these dates and guests. Try other dates.'
                : 'No room matches. Try All rooms.'}
            </p>
          )}
          {!data && loading && (
            <ul className="room-grid" aria-label="Loading rooms">
              {[0, 1, 2, 3].map((i) => (
                <li key={i} className="room-wait" />
              ))}
            </ul>
          )}
          {data && data.types.length > 0 && (
            <ul className={loading ? 'room-grid waiting' : 'room-grid'}>
              {data.types.map((t) => (
                <RoomCard
                  key={t.room_type}
                  type={t}
                  stay={stay}
                  filters={VIEWS.find((x) => x.key === view)!.filters}
                />
              ))}
            </ul>
          )}
        </section>

        <section className="stay-band">
          <div className="site-wrap stay-row">
            <img src={photoUrl(allPhotos[1])} alt="" loading="lazy" />
            <div>
              <h2>Everything in the room answers to your phone</h2>
              <dl>
                <dt>Unlock your door</dt>
                <dd>Check in on your phone and open your room with it. A door code works as a backup.</dd>
                <dt>Set the room your way</dt>
                <dd>Lights, air conditioning, curtains and music are on one screen.</dd>
                <dt>Order and settle up</dt>
                <dd>Ask for food and drinks, see your bill and check out without queuing.</dd>
              </dl>
            </div>
          </div>
        </section>

        <section className="nora-band">
          <div className="site-wrap nora-row">
            <div>
              <h2>Not sure which room? Ask NORA</h2>
              <p>Our concierge checks live prices and answers questions about the hotel, day or night.</p>
            </div>
            <A href="/nora" className="btn btn-light">
              Chat with NORA
            </A>
          </div>
        </section>

        {hotel && (
          <section className="site-wrap facts">
            <h2>Good to know</h2>
            <dl>
              {(hotel.check_in_from || hotel.check_out_by) && (
                <div>
                  <dt>Arrival and departure</dt>
                  <dd>
                    {hotel.check_in_from && `Check-in from ${hotel.check_in_from}. `}
                    {hotel.check_out_by && `Checkout by ${hotel.check_out_by}.`}
                  </dd>
                </div>
              )}
              {facts.map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{hotel.facts[key]}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </main>
      <SiteFooter hotel={hotel} />
    </div>
  );
}
