import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { APALEO_TIMEOUT_MS, api } from '@/lib/api';
import { light } from '@/lib/brand';
import { addDays, money, nightsBetween, prettyDate, toIso } from '@/lib/dates';
import { BASIC_AMENITIES, amenityLabel, catalogPhoto, heroPhoto, viewLabel } from '@/lib/rooms';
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

type Offer = {
  rate_plan_id: string;
  room_type: string | null;
  rate_plan: string | null;
  total_amount: number;
  currency: string;
  guarantee: string | null;
  available_units: number | null;
  bookable: boolean;
};

type CatalogRoom = {
  id: string;
  number: string;
  floor: number;
  room_type: string;
  beds: string;
  max_guests: number;
  size_m2: number;
  view: string;
  amenities: string[];
  photo_key: string | null;
  has_devices: boolean;
  price: number;
  currency: string;
  offers: Offer[]; // cheapest bookable first
};

type Catalog = { rooms: CatalogRoom[]; total: number; available: number; options: FilterOptions };

// What the shown results were searched for. Filters, sorting and Reserve use these,
// not the date picker, which the guest may have changed since.
type Searched = { start: string; end: string; adults: number; nights: number };

export default function SearchScreen() {
  const [start, setStart] = useState<string | null>(addDays(toIso(new Date()), 30));
  const [end, setEnd] = useState<string | null>(addDays(toIso(new Date()), 32));
  const [adults, setAdults] = useState(2);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [rooms, setRooms] = useState<CatalogRoom[] | null>(null);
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
      setRooms(null);
      setLoading(true);
    } else {
      setRefining(true);
    }
    try {
      const data = await api<Catalog>(
        `/rooms/catalog?arrival=${q.start}&departure=${q.end}&adults=${q.adults}&${filterQuery(f, so)}`,
        { timeoutMs: APALEO_TIMEOUT_MS },
      );
      if (id !== lastRequest.current) return; // a newer search or filter change won
      setSearched(q);
      setRooms(data.rooms);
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
    setFilters(NO_FILTERS); // new dates or guests: start from every free room
    load({ start, end, adults, nights }, NO_FILTERS, sort, true);
  }

  function refine(f: Filters, so: Sort) {
    if (!searched) return;
    setFilters(f);
    setSort(so);
    load(searched, f, so, false);
  }

  function reserve(room: CatalogRoom, o: Offer) {
    if (!searched) return;
    router.push({
      pathname: '/reserve',
      params: {
        arrival: searched.start,
        departure: searched.end,
        nights: String(searched.nights),
        adults: String(searched.adults),
        rate_plan_id: o.rate_plan_id,
        room_type: room.room_type,
        room_id: room.id,
        room_number: room.number,
        rate_plan: o.rate_plan ?? '',
        total: String(o.total_amount),
        currency: o.currency,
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

      {rooms && available === 0 && (
        <GBanner tone="info" text="No rooms are free for these dates and guests. Try other dates." />
      )}
      {rooms && available > 0 && rooms.length === 0 && (
        <GBanner tone="info" text="No free room matches these filters. Remove one to see more." />
      )}

      {searched && rooms && rooms.length > 0 && (
        <Text style={styles.resultsTitle}>
          {activeFilterCount(filters) > 0 ? `${rooms.length} of ${available}` : rooms.length} room
          {rooms.length === 1 && !activeFilterCount(filters) ? '' : 's'} free · {searched.nights} night
          {searched.nights === 1 ? '' : 's'} · {searched.adults} adult{searched.adults === 1 ? '' : 's'}
          {refining ? '  ·  updating…' : ''}
        </Text>
      )}

      {rooms?.map((room) => {
        const offer = room.offers.find((o) => o.bookable);
        const perNight = room.price / Math.max(searched?.nights ?? 1, 1);
        const extras = room.amenities.filter((a) => !BASIC_AMENITIES.has(a)).slice(0, 3);
        return (
          <GCard key={room.id} style={{ padding: 0, opacity: refining ? 0.6 : 1 }}>
            <Image
              source={catalogPhoto(room.photo_key, room.room_type)}
              style={styles.roomPhoto}
              resizeMode="cover"
            />
            <View style={{ padding: 16 }}>
              <View style={styles.titleRow}>
                <Text style={styles.roomTitle}>{room.room_type}</Text>
                <Text style={styles.roomNumber}>
                  Room {room.number} · Floor {room.floor}
                </Text>
              </View>
              <Text style={styles.facts}>
                {room.beds} · {room.size_m2} m² · {viewLabel(room.view)} · up to {room.max_guests}{' '}
                guest{room.max_guests === 1 ? '' : 's'}
              </Text>

              {extras.length > 0 && (
                <View style={styles.chips}>
                  {extras.map((a) => (
                    <Text key={a} style={styles.chip}>
                      {amenityLabel(a)}
                    </Text>
                  ))}
                </View>
              )}

              <View style={styles.priceRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rateTotal}>{money(room.price, room.currency)}</Text>
                  <Text style={styles.rateNote}>
                    {money(perNight, room.currency)} / night · {offer?.rate_plan ?? 'Standard rate'}
                  </Text>
                </View>
                <View style={{ width: 150 }}>
                  <PrimaryButton
                    label={offer ? 'Reserve' : 'Card needed'}
                    onPress={() => offer && reserve(room, offer)}
                    disabled={!offer}
                  />
                </View>
              </View>
            </View>
          </GCard>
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
  resultsTitle: { color: light.muted, fontSize: 14, fontWeight: '600', marginTop: 16 },
  roomPhoto: { width: '100%', height: 170 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  roomTitle: { color: light.ink, fontSize: 20, fontWeight: '800' },
  roomNumber: { color: light.muted, fontSize: 13, fontWeight: '700' },
  facts: { color: light.muted, fontSize: 14, marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: {
    color: light.navy,
    backgroundColor: light.soft,
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  rateTotal: { color: light.ink, fontSize: 18, fontWeight: '800' },
  rateNote: { color: light.muted, fontSize: 12, marginTop: 2 },
});