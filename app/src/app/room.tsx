import { useEffect, useState } from 'react';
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
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { APALEO_TIMEOUT_MS, api } from '@/lib/api';
import { font, light } from '@/lib/brand';
import { money, prettyDate } from '@/lib/dates';
import {
  allPhotos,
  amenityLabel,
  cancellationLine,
  catalogPhoto,
  Hotel,
  Offer,
  RoomType,
  sizeRange,
  viewsLabel,
  wishFrom,
  wishLabel,
  wishParams,
  wishQuery,
} from '@/lib/rooms';
import { getItem, setItem } from '@/lib/storage';
import { GBanner, GhostButton } from '@/components/guest-ui';
import { Icon } from '@/components/icons';

const SAVED_KEY = 'nexus.saved-types'; // same list as the Explore hearts
const FEW_LEFT = 3;
const MAX_WIDTH = 680;
const AMENITIES_SHOWN = 6;


/**
 * One room type for one stay, like a listing page: photos, what the room is, its rates from
 * Apaleo with their cancellation rules, and a Reserve bar. The hotel picks the room.
 */
export default function RoomTypeScreen() {
  const p = useLocalSearchParams<{
    room_type: string;
    arrival: string;
    departure: string;
    adults: string;
    nights: string;
    view?: string; // what the guest filtered on
    amenity?: string;
  }>();
  const wish = wishLabel(p);
  const wishes = wishQuery(p);
  const nights = Math.max(Number(p.nights) || 1, 1);
  const adults = Number(p.adults) || 1;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const photoW = Math.min(width, MAX_WIDTH);

  const [type, setType] = useState<RoomType | null>(null);
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [page, setPage] = useState(0);
  const [allAmenities, setAllAmenities] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    setGone(false);
    setError(null);
    api<{ types: RoomType[] }>(
      `/rooms/types?arrival=${p.arrival}&departure=${p.departure}&adults=${adults}&sort=price_asc${wishes}`,
      { timeoutMs: APALEO_TIMEOUT_MS },
    )
      .then((r) => {
        if (!alive) return;
        const t = r.types.find((x) => x.room_type === p.room_type);
        if (!t) {
          setGone(true);
          return;
        }
        setType(t);
        setPicked(t.offers.find((o) => o.bookable)?.rate_plan_id ?? null);
      })
      .catch((e: any) => alive && setError(e.message ?? 'Could not load this room.'));
    api<Hotel>('/hotel')
      .then((h) => alive && setHotel(h))
      .catch(() => {}); // "Good to know" is simply left out
    getItem(SAVED_KEY).then((raw) => {
      try {
        if (alive && raw) setSaved((JSON.parse(raw) as string[]).includes(p.room_type));
      } catch {
        // ignore a broken list
      }
    });
    return () => {
      alive = false;
    };
  }, [p.room_type, p.arrival, p.departure, adults, wishes]);

  async function toggleSaved() {
    let list: string[] = [];
    try {
      list = JSON.parse((await getItem(SAVED_KEY)) ?? '[]');
    } catch {
      list = [];
    }
    const next = saved ? list.filter((t) => t !== p.room_type) : [...list, p.room_type];
    setSaved(!saved);
    await setItem(SAVED_KEY, JSON.stringify(next));
  }

  const chosen: Offer | undefined = type?.offers.find((o) => o.rate_plan_id === picked);

  function reserve() {
    if (!type || !chosen) return;
    router.push({
      pathname: '/reserve',
      params: {
        arrival: p.arrival,
        departure: p.departure,
        nights: String(nights),
        adults: String(adults),
        rate_plan_id: chosen.rate_plan_id,
        room_type: type.room_type,
        rate_plan: chosen.rate_plan ?? 'Standard rate',
        total: String(chosen.total_amount),
        currency: chosen.currency,
        cancellation: chosen.cancellation ?? '',
        cancellation_fee_from: chosen.cancellation_fee_from ?? '',
        ...wishParams(wishFrom(p)),
      },
    });
  }

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    setPage(Math.round(e.nativeEvent.contentOffset.x / photoW));
  }

  const first = type ? catalogPhoto(type.photo_key, type.room_type) : allPhotos[0];
  const photos = [first, ...allPhotos.filter((x) => x !== first)];
  const amenities = type?.amenities ?? [];
  const shownAmenities = allAmenities ? amenities : amenities.slice(0, AMENITIES_SHOWN);

  const highlights: { title: string; text: string; icon: React.ReactNode }[] = [
    {
      title: 'Your phone is your key',
      text: 'Check in in the app and open your door with your phone. No queue at the desk.',
      icon: <Icon.Key size={26} strokeWidth={1.6} />,
    },
    {
      title: 'A smart room',
      text: 'Lights, air conditioning, curtains and speaker from the app, or just ask NORA.',
      icon: <Icon.Sparkle size={26} strokeWidth={1.6} />,
    },
  ];
  if (type?.amenities.includes('living_room')) {
    highlights.push({
      title: 'Room to spread out',
      text: `A separate living room, for up to ${type.max_guests} guests.`,
      icon: <Icon.Trips size={26} strokeWidth={1.6} />,
    });
  } else if (type?.amenities.includes('balcony')) {
    highlights.push({
      title: 'Your own balcony',
      text: 'Step outside for some fresh air.',
      icon: <Icon.Sun size={26} strokeWidth={1.6} />,
    });
  }

  const facts = hotel?.facts ?? {};
  const goodToKnow = [
    hotel?.check_in_from && { label: 'Check-in', text: `From ${hotel.check_in_from}, with your phone` },
    hotel?.check_out_by && { label: 'Checkout', text: `By ${hotel.check_out_by}` },
    facts.breakfast && { label: 'Breakfast', text: facts.breakfast },
    facts.parking && { label: 'Parking', text: facts.parking },
  ].filter(Boolean) as { label: string; text: string }[];

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <View style={{ width: photoW, alignSelf: 'center' }}>
          {/* ---- GALLERY ---- */}
          <View style={{ width: photoW, height: 300, backgroundColor: light.soft }}>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onScroll={onScroll}
              scrollEventThrottle={32}
            >
              {photos.map((ph, i) => (
                <Image
                  key={i}
                  source={ph}
                  style={{ width: photoW, height: 300 }}
                  resizeMode="cover"
                  accessibilityLabel={`${p.room_type}, photo ${i + 1} of ${photos.length}`}
                />
              ))}
            </ScrollView>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={[styles.round, { top: insets.top + 12, left: 16 }]}
            >
              <Icon.Back size={16} />
            </Pressable>
            <Pressable
              onPress={toggleSaved}
              accessibilityRole="button"
              accessibilityLabel={saved ? 'Remove from saved' : 'Save'}
              accessibilityState={{ selected: saved }}
              style={[styles.round, { top: insets.top + 12, right: 16 }]}
            >
              <Icon.Heart size={17} fill={saved ? light.accent : 'none'} color={saved ? light.accent : light.ink} />
            </Pressable>
            <View style={styles.counter}>
              <Text style={styles.counterText}>
                {page + 1} / {photos.length}
              </Text>
            </View>
          </View>

          <View style={styles.body}>
            <Text style={styles.h1}>{p.room_type}</Text>

            {error && <GBanner text={error} />}
            {gone && (
              <>
                <GBanner
                  tone="info"
                  text={`No ${p.room_type}${wish && ` with your wishes (${wish})`} is free for these dates and guests any more. Please pick another room.`}
                />
                <View style={{ marginTop: 12, gap: 10 }}>
                  <GhostButton label="Back to rooms" onPress={() => router.back()} />
                  {!!wish && (
                    <GhostButton
                      label={`See any ${p.room_type}`}
                      onPress={() => router.setParams({ view: undefined, amenity: undefined })}
                    />
                  )}
                </View>
              </>
            )}
            {!type && !error && !gone && (
              <View>
                <View style={[styles.skel, { width: '70%', marginTop: 10 }]} />
                <View style={[styles.skel, { width: '50%', marginTop: 8 }]} />
              </View>
            )}

            {type && (
              <>
                <Text style={styles.sub}>NEXUS Beirut · {viewsLabel(type.views)}</Text>
                <Text style={styles.facts}>
                  {sizeRange(type.size_min, type.size_max)} · {type.beds} · Sleeps {type.max_guests}
                </Text>
                {!!wish && (
                  <Text style={styles.facts}>You asked for: {wish}. Your room will have it.</Text>
                )}
                {type.rooms_left <= FEW_LEFT && (
                  <View style={styles.warn}>
                    <Icon.Info size={14} color={light.warnInk} />
                    <Text style={styles.warnText}>Only {type.rooms_left} left for your dates</Text>
                  </View>
                )}

                <View style={styles.divider} />
                <View style={{ gap: 18 }}>
                  {highlights.map((h) => (
                    <View key={h.title} style={{ flexDirection: 'row', gap: 16 }}>
                      <View style={{ width: 28, paddingTop: 2 }}>{h.icon}</View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.hlTitle}>{h.title}</Text>
                        <Text style={styles.hlText}>{h.text}</Text>
                      </View>
                    </View>
                  ))}
                </View>

                <View style={styles.divider} />
                <Text style={styles.h2}>What this room offers</Text>
                <View style={styles.amenGrid}>
                  {shownAmenities.map((a) => (
                    <View key={a} style={styles.amen}>
                      <Icon.Check size={18} color={light.accent} />
                      <Text style={styles.amenText}>{amenityLabel(a)}</Text>
                    </View>
                  ))}
                </View>
                {type.some_rooms_have.length > 0 && (
                  <Text style={styles.someHave}>
                    Some rooms also have: {type.some_rooms_have.map(amenityLabel).join(', ')}
                  </Text>
                )}
                {amenities.length > AMENITIES_SHOWN && (
                  <View style={{ marginTop: 16 }}>
                    <GhostButton
                      label={allAmenities ? 'Show fewer' : `Show all ${amenities.length} amenities`}
                      onPress={() => setAllAmenities(!allAmenities)}
                    />
                  </View>
                )}

                <View style={styles.divider} />
                <Text style={styles.h2}>Choose your rate</Text>
                <Text style={styles.sub}>
                  {prettyDate(p.arrival)} – {prettyDate(p.departure)} · {nights} night
                  {nights === 1 ? '' : 's'} · {adults} adult{adults === 1 ? '' : 's'}
                </Text>
                <View style={{ gap: 12, marginTop: 16 }}>
                  {type.offers.map((o) => (
                    <RateCard
                      key={o.rate_plan_id}
                      offer={o}
                      nights={nights}
                      on={o.rate_plan_id === picked}
                      onPress={() => setPicked(o.rate_plan_id)}
                    />
                  ))}
                </View>

                {goodToKnow.length > 0 && (
                  <>
                    <View style={styles.divider} />
                    <Text style={styles.h2}>Good to know</Text>
                    <View style={{ gap: 14, marginTop: 14 }}>
                      {goodToKnow.map((g) => (
                        <View key={g.label}>
                          <Text style={styles.hlTitle}>{g.label}</Text>
                          <Text style={styles.hlText}>{g.text}</Text>
                        </View>
                      ))}
                    </View>
                  </>
                )}
              </>
            )}
          </View>
        </View>
      </ScrollView>

      {/* ---- RESERVE BAR ---- */}
      {type && (
        <View style={[styles.bar, { paddingBottom: insets.bottom + 12 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.barTotal}>
              <Text style={{ fontFamily: font.bold }}>
                {chosen ? money(chosen.total_amount, chosen.currency) : '—'}
              </Text>{' '}
              total
            </Text>
            <Text style={styles.barSub} numberOfLines={1}>
              {prettyDate(p.arrival)} – {prettyDate(p.departure)} · {chosen?.rate_plan ?? 'Pick a rate'}
            </Text>
          </View>
          <Pressable
            onPress={reserve}
            disabled={!chosen}
            accessibilityRole="button"
            style={[styles.reserve, !chosen && { opacity: 0.4 }]}
          >
            <Text style={styles.reserveText}>Reserve</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function RateCard({
  offer: o,
  nights,
  on,
  onPress,
}: {
  offer: Offer;
  nights: number;
  on: boolean;
  onPress: () => void;
}) {
  const { free, text: rule } = cancellationLine(o.cancellation, o.cancellation_fee_from);
  return (
    <Pressable
      onPress={onPress}
      disabled={!o.bookable}
      accessibilityRole="radio"
      accessibilityState={{ checked: on, disabled: !o.bookable }}
      style={[styles.rate, on && styles.rateOn, !o.bookable && { opacity: 0.5 }]}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.rateName}>{o.rate_plan ?? 'Standard rate'}</Text>
        <Text style={[styles.rateRule, free && { color: light.accent }]}>{rule}</Text>
        <Text style={styles.ratePay}>
          {o.bookable ? 'Pay at the hotel' : 'Needs online payment · coming soon'}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={styles.rateTotal}>{money(o.total_amount, o.currency)}</Text>
        <Text style={styles.ratePer}>{money(o.total_amount / nights, o.currency)} / night</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  round: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 1px 6px rgba(0, 0, 0, 0.15)',
  },
  counter: {
    position: 'absolute',
    right: 14,
    bottom: 28,
    backgroundColor: 'rgba(21,25,28,0.75)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  counterText: { color: '#FFFFFF', fontSize: 12, fontFamily: font.semibold },
  body: {
    marginTop: -16,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  h1: { color: light.ink, fontSize: 26, fontFamily: font.display, letterSpacing: -0.4 },
  sub: { color: light.muted, fontSize: 15, fontFamily: font.regular, marginTop: 4 },
  facts: { color: light.ink, fontSize: 15, fontFamily: font.regular, marginTop: 10 },
  warn: {
    marginTop: 12,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: light.warnSoft,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  warnText: { color: light.warnInk, fontSize: 13, fontFamily: font.semibold },
  divider: { height: 1, backgroundColor: light.hairline, marginVertical: 22 },
  hlTitle: { color: light.ink, fontSize: 15, fontFamily: font.semibold },
  hlText: { color: light.muted, fontSize: 14, fontFamily: font.regular, marginTop: 2, lineHeight: 20 },
  h2: { color: light.ink, fontSize: 20, fontFamily: font.heading },
  amenGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, marginTop: 16 },
  amen: { width: '50%', flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 8 },
  amenText: { color: light.ink, fontSize: 15, fontFamily: font.regular, flexShrink: 1 },
  someHave: { color: light.muted, fontSize: 13, fontFamily: font.regular, marginTop: 14 },
  rate: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: light.line,
    backgroundColor: '#FFFFFF',
  },
  rateOn: { borderWidth: 2, borderColor: light.ink, padding: 15 },
  rateName: { color: light.ink, fontSize: 16, fontFamily: font.semibold },
  rateRule: { color: light.muted, fontSize: 14, fontFamily: font.regular, marginTop: 6 },
  ratePay: { color: light.muted, fontSize: 14, fontFamily: font.regular, marginTop: 2 },
  rateTotal: { color: light.ink, fontSize: 17, fontFamily: font.bold },
  ratePer: { color: light.muted, fontSize: 12, fontFamily: font.regular, marginTop: 2 },
  skel: { height: 14, borderRadius: 7, backgroundColor: light.soft },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: light.hairline,
  },
  barTotal: { color: light.ink, fontSize: 17, fontFamily: font.regular },
  barSub: {
    color: light.muted,
    fontSize: 13,
    fontFamily: font.regular,
    marginTop: 2,
    textDecorationLine: 'underline',
  },
  reserve: {
    height: 50,
    paddingHorizontal: 28,
    borderRadius: 12,
    backgroundColor: light.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reserveText: { color: '#FFFFFF', fontSize: 16, fontFamily: font.semibold },
});
