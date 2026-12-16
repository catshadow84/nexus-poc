import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { APALEO_TIMEOUT_MS, api } from '@/lib/api';
import { light } from '@/lib/brand';
import { addDays, money, nightsBetween, prettyDate, toIso } from '@/lib/dates';
import {
  BASIC_AMENITIES,
  RoomType,
  amenityLabel,
  catalogPhoto,
  heroPhoto,
  sizeRange,
  viewsLabel,
} from '@/lib/rooms';
import { hasSeenWelcome } from '@/lib/session';
import {
  Calendar,
  GBanner,
  GCard,
  GScreen,
  PrimaryButton,
  Stepper,
  TopBar,
} from '@/components/guest-ui';
import {
  FilterOptions,
  Filters,
  NO_FILTERS,
  RoomFilters,
  Sort,
  activeFilterCount,
  filterQuery,
} from '@/components/room-filters';

type TypesResult = { types: RoomType[]; total: number; available: number; options: FilterOptions };

// Below this many rooms left, the card says "Only N left".
const FEW_LEFT = 3;

// What the shown results were searched for. Filters, sorting and Reserve use these,
// not the date picker, which the guest may have changed since.
type Searched = { start: string; end: string; adults: number; nights: number };

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export default function SearchScreen() {
  const [start, setStart] = useState<string | null>(addDays(toIso(new Date()), 30));
  const [end, setEnd] = useState<string | null>(addDays(toIso(new Date()), 32));
  const [adults, setAdults] = useState(2);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [types, setTypes] = useState<RoomType[] | null>(null);
  const [available, setAvailable] = useState(0);
  const [options, setOptions] = useState<FilterOptions | null>(null);
  const [searched, setSearched] = useState<Searched | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<Sort>('price_asc');
  const [loading, setLoading] = useState(false);
  const [refining, setRefining] = useState(false);
  const lastRequest = useRef(0);
  const [error, setError] = useState<string | null>(null);

  // First time on this device: show the three intro slides.
  useEffect(() => {
    hasSeenWelcome().then((seen) => {
      if (!seen) router.replace('/welcome');
    });
  }, []);

  const nights = start && end ? nightsBetween(start, end) : 0;

  function changeDates(newStart: string | null, newEnd: string | null) {
    setStart(newStart);
    setEnd(newEnd);
    if (newStart && newEnd) setCalendarOpen(false);
  }

  async function load(q: Searched, f: Filters, so: Sort, fresh: boolean) {
    const id = ++lastRequest.current;
    setError(null);
    if (fresh) {
      setTypes(null);
      setLoading(true);
    } else {
      setRefining(true);
    }
    try {
      const data = await api<TypesResult>(
        `/rooms/types?arrival=${q.start}&departure=${q.end}&adults=${q.adults}&${filterQuery(f, so)}`,
        { timeoutMs: APALEO_TIMEOUT_MS },
      );
      if (id !== lastRequest.current) return; // a newer search or filter change won
      setSearched(q);
      setTypes(data.types);
      setAvailable(data.available);
      setOptions(data.options);
    } catch (e: any) {
      if (id === lastRequest.current) setError(e.message ?? 'Search failed. Is the server running?');
    } finally {
      if (id === lastRequest.current) {
        setLoading(false);
        setRefining(false);
      }
    }
  }

  function search() {
    if (!start || !end) return;
    setFilters(NO_FILTERS); // new dates or guests: start from every free type
    load({ start, end, adults, nights }, NO_FILTERS, sort, true);
  }

  function refine(f: Filters, so: Sort) {
    if (!searched) return;
    setFilters(f);
    setSort(so);
    load(searched, f, so, false);
  }

  // Until the room-type page exists (step 3.3), a card goes straight to Reserve
  // with its cheapest bookable rate. The hotel picks the room when it books.
  function openType(t: RoomType) {
    const offer = t.offers.find((o) => o.bookable);
    if (!searched || !offer) return;
    router.push({
      pathname: '/reserve',
      params: {
        arrival: searched.start,
        departure: searched.end,
        nights: String(searched.nights),
        adults: String(searched.adults),
        rate_plan_id: offer.rate_plan_id,
        room_type: t.room_type,
        rate_plan: offer.rate_plan ?? 'Standard rate',
        total: String(offer.total_amount),
        currency: offer.currency,
      },
    });
  }

  const whenLabel =
    start && end
      ? `${prettyDate(start)}  →  ${prettyDate(end)}  ·  ${nights} night${nights === 1 ? '' : 's'}`
      : start
        ? `${prettyDate(start)}  →  pick your departure`
        : 'Pick your arrival date';

  return (
    <GScreen>
      <TopBar
        right={
          <Pressable onPress={() => router.push('/signin')} accessibilityRole="button">
            <Text style={styles.staffLink}>Staff sign in</Text>
          </Pressable>
        }
      />

      <View style={styles.hero}>
        <Image source={heroPhoto} style={styles.heroImage} resizeMode="cover" />
        <View style={styles.heroShade} />
        <View style={styles.heroText}>
          <Text style={styles.heroTitle}>Book. Unlock. Stay.</Text>
          <Text style={styles.heroSub}>Your room and your keys, all in one app.</Text>
        </View>
      </View>

      <GCard>
        <Pressable
          onPress={() => setCalendarOpen(!calendarOpen)}
          accessibilityRole="button"
          style={styles.whenRow}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.small}>WHEN</Text>
            <Text style={styles.when}>{whenLabel}</Text>
          </View>
          <Text style={styles.caret}>{calendarOpen ? '▴' : '▾'}</Text>
        </Pressable>

        {calendarOpen && (
          <View style={{ marginTop: 8 }}>
            <Calendar start={start} end={end} onChange={changeDates} />
            <Text style={styles.hint}>Tap your arrival day, then your departure day. Up to 14 nights.</Text>
          </View>
        )}

        <View style={styles.divider} />
        <Stepper label="Adults" value={adults} min={1} max={6} onChange={setAdults} />

        <View style={{ marginTop: 12 }}>
          <PrimaryButton
            label={loading ? 'Searching…' : 'Check availability'}
            onPress={search}
            disabled={loading || !start || !end}
          />
        </View>
      </GCard>

      {loading && <ActivityIndicator style={{ marginTop: 24 }} color={light.navy} />}
      {error && <GBanner text={error} />}
      {searched && options && available > 0 && (
        <RoomFilters options={options} filters={filters} sort={sort} onChange={refine} />
      )}

      {types && available === 0 && (
        <GBanner tone="info" text="Nothing is free for these dates and guests. Try other dates." />
      )}
      {types && available > 0 && types.length === 0 && (
        <GBanner tone="info" text="No room type matches these filters. Remove one to see more." />
      )}

      {searched && types && types.length > 0 && (
        <Text style={styles.resultsTitle}>
          {plural(types.length, 'room type')} · {plural(searched.nights, 'night')} ·{' '}
          {plural(searched.adults, 'adult')}
          {refining ? '  ·  updating…' : ''}
        </Text>
      )}

      {types?.map((t) => {
        const offer = t.offers.find((o) => o.bookable);
        const total = offer?.total_amount ?? t.price;
        const perNight = total / Math.max(searched?.nights ?? 1, 1);
        // Only what every room of the type has: the hotel picks the room.
        const extras = t.amenities.filter((a) => !BASIC_AMENITIES.has(a)).slice(0, 4);
        return (
          <Pressable
            key={t.room_type}
            onPress={() => openType(t)}
            disabled={!offer}
            accessibilityRole="button"
            accessibilityLabel={`${t.room_type}, ${money(total, t.currency)} total`}
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
          >
            <View style={{ opacity: refining ? 0.6 : 1 }}>
              <View>
                <Image
                  source={catalogPhoto(t.photo_key, t.room_type)}
                  style={styles.typePhoto}
                  resizeMode="cover"
                />
                {t.rooms_left <= FEW_LEFT && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>Only {t.rooms_left} left</Text>
                  </View>
                )}
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.typeTitle}>{t.room_type}</Text>
                <Text style={styles.facts}>
                  {t.beds} · {sizeRange(t.size_min, t.size_max)} · sleeps {t.max_guests}
                </Text>
                <Text style={styles.facts}>{viewsLabel(t.views)}</Text>

                {extras.length > 0 && (
                  <Text style={styles.extras}>{extras.map(amenityLabel).join(' · ')}</Text>
                )}

                <View style={styles.priceRow}>
                  <Text style={styles.perNight}>
                    <Text style={styles.perNightAmount}>{money(perNight, t.currency)}</Text> night
                  </Text>
                  <Text style={styles.total}>{money(total, t.currency)} total</Text>
                </View>
                {!offer && (
                  <Text style={styles.cardOnly}>Needs a card. Real payments come later.</Text>
                )}
              </View>
            </View>
          </Pressable>
        );
      })}
    </GScreen>
  );
}

const styles = StyleSheet.create({
  staffLink: { color: light.muted, fontSize: 14, fontWeight: '600' },
  hero: { height: 220, borderRadius: 20, overflow: 'hidden' },
  heroImage: { width: '100%', height: 220 },
  heroShade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15,35,56,0.45)',
  },
  heroText: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 18 },
  heroTitle: { color: '#fff', fontSize: 30, fontWeight: '800' },
  heroSub: { color: '#E6EEF5', fontSize: 15, marginTop: 4 },
  whenRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  small: { color: light.muted, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  when: { color: light.ink, fontSize: 16, fontWeight: '700', marginTop: 4 },
  caret: { color: light.navy, fontSize: 18, paddingLeft: 12 },
  hint: { color: light.muted, fontSize: 13, marginTop: 8 },
  divider: { height: 1, backgroundColor: light.line, marginVertical: 12 },
  resultsTitle: { color: light.ink, fontSize: 17, fontWeight: '800', marginTop: 18 },
  card: {
    marginTop: 14,
    backgroundColor: light.card,
    borderRadius: 20,
    overflow: 'hidden',
    boxShadow: '0px 4px 12px rgba(15, 35, 56, 0.08)',
  },
  typePhoto: { width: '100%', height: 220 },
  badge: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  badgeText: { color: '#B42318', fontSize: 13, fontWeight: '700' },
  cardBody: { padding: 16 },
  typeTitle: { color: light.ink, fontSize: 20, fontWeight: '800' },
  facts: { color: light.muted, fontSize: 14, marginTop: 4 },
  extras: { color: light.ink, fontSize: 13, marginTop: 10 },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: light.line,
  },
  perNight: { color: light.muted, fontSize: 15 },
  perNightAmount: { color: light.ink, fontSize: 18, fontWeight: '800' },
  total: { color: light.muted, fontSize: 14, textDecorationLine: 'underline' },
  cardOnly: { color: light.muted, fontSize: 12, marginTop: 6 },
});