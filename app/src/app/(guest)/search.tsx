import { useEffect, useRef, useState } from 'react';
import {
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import { APALEO_TIMEOUT_MS, api } from '@/lib/api';
import { font, light } from '@/lib/brand';
import { addDays, money, nightsBetween, prettyDate, toIso } from '@/lib/dates';
import { RoomType, allPhotos, catalogPhoto, sizeRange, viewsLabel } from '@/lib/rooms';
import { getItem, setItem } from '@/lib/storage';
import { hasSeenWelcome } from '@/lib/session';
import { GBanner, GScreen, Wordmark } from '@/components/guest-ui';
import { Icon } from '@/components/icons';
import { SearchSheet, Stay } from '@/components/search-sheet';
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
const SAVED_KEY = 'nexus.saved-types';
const MAX_WIDTH = 680;

// What the shown results were searched for. Filters, sorting and Reserve use these.
type Searched = Stay & { nights: number };

// Quick filters under the search bar. Sea view and balcony ask the server; suites and
// families narrow the types it returned.
type Quick = 'all' | 'sea' | 'balcony' | 'suites' | 'families';
const QUICK: { key: Quick; label: string }[] = [
  { key: 'all', label: 'All rooms' },
  { key: 'sea', label: 'Sea view' },
  { key: 'balcony', label: 'Balcony' },
  { key: 'suites', label: 'Suites' },
  { key: 'families', label: 'For families' },
];

function quickFilters(q: Quick): Filters {
  if (q === 'sea') return { views: ['sea'], amenities: [] };
  if (q === 'balcony') return { views: [], amenities: ['balcony'] };
  return NO_FILTERS;
}

function quickKeeps(q: Quick, t: RoomType): boolean {
  if (q === 'suites') return t.room_type.toLowerCase().includes('suite');
  if (q === 'families') return t.max_guests >= 3;
  return true;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export default function SearchScreen() {
  const [stay, setStay] = useState<Stay>(() => {
    const today = toIso(new Date());
    return { start: addDays(today, 30), end: addDays(today, 32), adults: 2 };
  });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [types, setTypes] = useState<RoomType[] | null>(null);
  const [available, setAvailable] = useState(0);
  const [options, setOptions] = useState<FilterOptions | null>(null);
  const [searched, setSearched] = useState<Searched | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [quick, setQuick] = useState<Quick>('all');
  const [sort, setSort] = useState<Sort>('price_asc');
  const [loading, setLoading] = useState(false);
  const [refining, setRefining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string[]>([]);
  const lastRequest = useRef(0);

  // First time on this device: show the intro slides. Also load the saved (hearted) types.
  useEffect(() => {
    hasSeenWelcome().then((seen) => {
      if (!seen) router.replace('/welcome');
    });
    getItem(SAVED_KEY).then((raw) => {
      try {
        if (raw) setSaved(JSON.parse(raw));
      } catch {
        // a broken list is simply forgotten
      }
    });
  }, []);

  // Like a booking app: results show straight away for the default dates.
  useEffect(() => {
    search(stay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  function search(s: Stay) {
    setStay(s);
    setFilters(NO_FILTERS); // new dates or guests: start from every free type
    setQuick('all');
    load({ ...s, nights: nightsBetween(s.start, s.end) }, NO_FILTERS, sort, true);
  }

  function refine(f: Filters, so: Sort) {
    if (!searched) return;
    setFilters(f);
    setSort(so);
    setQuick('all');
    load(searched, f, so, false);
  }

  function pickQuick(q: Quick) {
    if (!searched) return;
    const f = quickFilters(q);
    setQuick(q);
    setFilters(f);
    load(searched, f, sort, false);
  }

  function toggleSaved(roomType: string) {
    const next = saved.includes(roomType)
      ? saved.filter((t) => t !== roomType)
      : [...saved, roomType];
    setSaved(next);
    setItem(SAVED_KEY, JSON.stringify(next));
  }

  // Until the room-type page exists (step 3.8), a card goes straight to Reserve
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

  const shown = (types ?? []).filter((t) => quickKeeps(quick, t));
  const quickChips = QUICK.filter(
    (q) =>
      q.key === quick ||
      q.key === 'all' ||
      (q.key === 'sea' && options?.views.includes('sea')) ||
      (q.key === 'balcony' && options?.amenities.includes('balcony')) ||
      (q.key === 'suites' && types?.some((t) => quickKeeps('suites', t))) ||
      (q.key === 'families' && types?.some((t) => quickKeeps('families', t))),
  );
  const count = activeFilterCount(filters);

  return (
    <GScreen>
      <View style={styles.top}>
        <Wordmark />
        <Pressable onPress={() => router.push('/signin')} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.staffLink}>Staff sign in</Text>
        </Pressable>
      </View>

      {/* ---- SEARCH BAR ---- */}
      <View style={styles.searchBar}>
        <Pressable
          onPress={() => setSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Change dates and guests"
          style={styles.searchMain}
        >
          <Icon.Search size={20} strokeWidth={2} />
          <View style={{ flex: 1 }}>
            <Text style={styles.searchTitle}>NEXUS Beirut</Text>
            <Text style={styles.searchSub} numberOfLines={1}>
              {prettyDate(stay.start)} – {prettyDate(stay.end)} · {plural(stay.adults, 'guest')}
            </Text>
          </View>
        </Pressable>
        <Pressable
          onPress={() => setFiltersOpen(!filtersOpen)}
          accessibilityRole="button"
          accessibilityLabel="Sort and filters"
          accessibilityState={{ expanded: filtersOpen }}
          style={[styles.slidersBtn, (filtersOpen || count > 0) && styles.slidersOn]}
        >
          <Icon.Sliders size={18} color={filtersOpen || count > 0 ? '#FFFFFF' : light.ink} />
        </Pressable>
      </View>

      {/* ---- QUICK FILTERS ---- */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        style={{ marginHorizontal: -16 }}
      >
        {quickChips.map((q) => {
          const on = quick === q.key && (q.key !== 'all' || count === 0);
          return (
            <Pressable
              key={q.key}
              onPress={() => pickQuick(q.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && { color: '#FFFFFF' }]}>{q.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {filtersOpen && options && (
        <RoomFilters options={options} filters={filters} sort={sort} onChange={refine} />
      )}

      {/* ---- NORA ---- */}
      <Pressable onPress={() => router.push('/nora')} accessibilityRole="button" style={styles.nora}>
        <View style={styles.noraBadge}>
          <Icon.Sparkle color="#FFFFFF" size={22} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.noraTitle}>Not sure which room?</Text>
          <Text style={styles.noraText}>Tell NORA what you need. She checks live prices for you.</Text>
        </View>
        <Icon.Forward size={18} color={light.accent} />
      </Pressable>

      {/* ---- RESULTS ---- */}
      {error && <GBanner text={error} />}

      {loading && (
        <View>
          <View style={[styles.skelLine, { width: '60%', marginTop: 28 }]} />
          {[0, 1].map((i) => (
            <View key={i} style={{ marginTop: 24 }}>
              <View style={styles.skelPhoto} />
              <View style={[styles.skelLine, { width: '40%', marginTop: 12 }]} />
              <View style={[styles.skelLine, { width: '70%', marginTop: 8 }]} />
            </View>
          ))}
        </View>
      )}

      {types && available === 0 && (
        <GBanner tone="info" text="Nothing is free for these dates and guests. Try other dates." />
      )}
      {types && available > 0 && shown.length === 0 && (
        <GBanner tone="info" text="No room type matches. Try All rooms." />
      )}

      {searched && shown.length > 0 && (
        <View style={{ marginTop: 28 }}>
          <Text style={styles.h1}>
            {shown.length === 1 ? '1 room type' : `${shown.length} room types`} for your stay
          </Text>
          <Text style={styles.sub}>
            Total for {plural(searched.nights, 'night')} · {plural(searched.adults, 'adult')}
            {refining ? ' · updating…' : ''}
          </Text>
        </View>
      )}

      {searched &&
        shown.map((t) => (
          <TypeCard
            key={t.room_type}
            type={t}
            nights={searched.nights}
            dimmed={refining}
            saved={saved.includes(t.room_type)}
            onSave={() => toggleSaved(t.room_type)}
            onOpen={() => openType(t)}
          />
        ))}

      <SearchSheet
        visible={sheetOpen}
        stay={stay}
        onClose={() => setSheetOpen(false)}
        onDone={(s) => {
          setSheetOpen(false);
          search(s);
        }}
      />
    </GScreen>
  );
}

function TypeCard({
  type: t,
  nights,
  dimmed,
  saved,
  onSave,
  onOpen,
}: {
  type: RoomType;
  nights: number;
  dimmed: boolean;
  saved: boolean;
  onSave: () => void;
  onOpen: () => void;
}) {
  const { width } = useWindowDimensions();
  const photoW = Math.min(width, MAX_WIDTH) - 32;
  const [page, setPage] = useState(0);
  const first = catalogPhoto(t.photo_key, t.room_type);
  const photos = [first, ...allPhotos.filter((p) => p !== first)];

  const offer = t.offers.find((o) => o.bookable);
  const total = offer?.total_amount ?? t.price;
  const perNight = total / Math.max(nights, 1);

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    setPage(Math.round(e.nativeEvent.contentOffset.x / photoW));
  }

  return (
    <View style={[styles.card, dimmed && { opacity: 0.6 }]}>
      <View style={[styles.photoBox, { width: photoW, height: photoW * 0.75 }]}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={32}
        >
          {photos.map((p, i) => (
            <Pressable
              key={i}
              onPress={onOpen}
              disabled={!offer}
              accessibilityRole="button"
              accessibilityLabel={`${t.room_type}, photo ${i + 1} of ${photos.length}`}
            >
              <Image source={p} style={{ width: photoW, height: photoW * 0.75 }} resizeMode="cover" />
            </Pressable>
          ))}
        </ScrollView>
        {t.rooms_left <= FEW_LEFT && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Only {t.rooms_left} left</Text>
          </View>
        )}
        <Pressable
          onPress={onSave}
          accessibilityRole="button"
          accessibilityLabel={saved ? `Remove ${t.room_type} from saved` : `Save ${t.room_type}`}
          accessibilityState={{ selected: saved }}
          hitSlop={6}
          style={styles.heart}
        >
          <Icon.Heart
            size={26}
            color="#FFFFFF"
            fill={saved ? light.accent : 'rgba(21,25,28,0.35)'}
          />
        </Pressable>
        <View style={styles.dots} pointerEvents="none">
          {photos.map((_, i) => (
            <View key={i} style={[styles.dot, i === page && styles.dotOn]} />
          ))}
        </View>
      </View>

      <Pressable
        onPress={onOpen}
        disabled={!offer}
        accessibilityRole="button"
        accessibilityLabel={`${t.room_type}, ${money(total, t.currency)} total`}
      >
        <View style={styles.titleRow}>
          <Text style={styles.typeTitle}>{t.room_type}</Text>
          <Text style={styles.size}>{sizeRange(t.size_min, t.size_max)}</Text>
        </View>
        <Text style={styles.facts}>
          {t.beds} · Sleeps {t.max_guests}
        </Text>
        <Text style={styles.facts}>{viewsLabel(t.views)}</Text>
        <Text style={styles.price}>
          <Text style={styles.priceStrong}>{money(perNight, t.currency)}</Text> night ·{' '}
          <Text style={styles.priceTotal}>{money(total, t.currency)} total</Text>
        </Text>
        {!offer && <Text style={styles.cardOnly}>Needs a card. Card payments come later.</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  staffLink: { color: light.muted, fontSize: 14, fontFamily: font.medium },
  searchBar: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingLeft: 18,
    paddingRight: 10,
    borderRadius: 32,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: light.hairline,
    boxShadow: '0px 2px 12px rgba(21, 25, 28, 0.12)',
  },
  searchMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  searchTitle: { color: light.ink, fontSize: 15, fontFamily: font.semibold },
  searchSub: { color: light.muted, fontSize: 13, fontFamily: font.regular, marginTop: 2 },
  slidersBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: light.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slidersOn: { backgroundColor: light.ink, borderColor: light.ink },
  chips: { gap: 8, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 2 },
  chip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: light.line,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: light.ink, borderColor: light.ink },
  chipText: { color: light.ink, fontSize: 13, fontFamily: font.semibold },
  nora: {
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 20,
    backgroundColor: light.accentSoft,
  },
  noraBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: light.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noraTitle: { color: light.ink, fontSize: 16, fontFamily: font.heading },
  noraText: { color: '#33504F', fontSize: 14, fontFamily: font.regular, marginTop: 3, lineHeight: 19 },
  h1: { color: light.ink, fontSize: 22, fontFamily: font.display, letterSpacing: -0.3 },
  sub: { color: light.muted, fontSize: 14, fontFamily: font.regular, marginTop: 2 },
  card: { marginTop: 24 },
  photoBox: { borderRadius: 18, overflow: 'hidden', backgroundColor: light.soft },
  badge: {
    position: 'absolute',
    top: 14,
    left: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  badgeText: { color: light.ink, fontSize: 13, fontFamily: font.semibold },
  heart: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dots: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 5,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)' },
  dotOn: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFFFFF' },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: 12,
  },
  typeTitle: { color: light.ink, fontSize: 17, fontFamily: font.heading },
  size: { color: light.muted, fontSize: 13, fontFamily: font.regular },
  facts: { color: light.muted, fontSize: 14, fontFamily: font.regular, marginTop: 3 },
  price: { color: light.ink, fontSize: 15, fontFamily: font.regular, marginTop: 8 },
  priceStrong: { fontFamily: font.bold },
  priceTotal: { color: light.muted, textDecorationLine: 'underline' },
  cardOnly: { color: light.muted, fontSize: 12, fontFamily: font.regular, marginTop: 6 },
  skelLine: { height: 14, borderRadius: 7, backgroundColor: light.soft },
  skelPhoto: { height: 240, borderRadius: 18, backgroundColor: light.soft },
});
