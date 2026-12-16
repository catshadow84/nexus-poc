import { useEffect, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '@/lib/api';
import { font, light } from '@/lib/brand';
import { money, prettyDate } from '@/lib/dates';
import { catalogPhoto, sizeRange } from '@/lib/rooms';
import { getTrip } from '@/lib/session';
import { Icon } from '@/components/icons';

type Action = { tool: string; result?: any };

type Message = {
  role: 'user' | 'nora';
  text: string;
  actions?: Action[];
};

/** One room type NORA found (see _card in server/nora_concierge.py). */
type RoomCard = {
  room_type: string;
  rooms_left: number;
  beds: string;
  sleeps: number;
  size_m2: [number, number];
  photo_key: string | null;
  currency: string;
  total: number;
  per_night: number;
  rate: { rate_plan_id: string; name: string | null; total: number } | null;
};

type RoomOptions = {
  arrival: string;
  departure: string;
  nights: number;
  adults: number;
  types: RoomCard[];
};

/** One place NORA found on Google Maps (see simplify in server/places.py). */
type Place = {
  name: string | null;
  type: string | null;
  address: string | null;
  rating: number | null;
  ratings: number | null;
  open_now: boolean | null;
  phone: string | null;
  maps_url: string | null;
  distance_km: number | null;
};

// Before or without a stay: finding a room and questions about the hotel.
const BEFORE_STAY = [
  'A room for two this weekend',
  'Sea view, 3 nights next month',
  'Is breakfast included?',
  'Seafood near the hotel',
  'Airport transfer?',
  'Can I park at the hotel?',
];

// Checked in: the room, orders, bill and checkout.
const DURING_STAY = [
  "I'm cold",
  'Goodnight',
  'Order a coffee',
  'Menu',
  "What's my bill?",
  'Check me out',
];

const ACTION_LABEL: Record<string, string> = {
  set_light: 'Light updated',
  set_central_ac: 'Air conditioning updated',
  set_thermostat: 'Air conditioning updated',
  set_bose: 'Music updated',
  set_curtain: 'Curtain updated',
  create_service_order: 'Order placed',
  checkout: 'Checked out',
};

function actionLines(actions?: Action[]): string[] {
  const seen = new Set<string>();
  for (const a of actions ?? []) {
    if (a.tool === 'room_options' || a.tool === 'place_options') continue; // shown as cards
    seen.add(ACTION_LABEL[a.tool] ?? a.tool);
  }
  return [...seen];
}

function roomOptions(actions?: Action[]): RoomOptions[] {
  return (actions ?? [])
    .filter((a) => a.tool === 'room_options' && a.result?.types?.length)
    .map((a) => a.result as RoomOptions);
}

function placeLists(actions?: Action[]): Place[][] {
  return (actions ?? [])
    .filter((a) => a.tool === 'place_options' && a.result?.places?.length)
    .map((a) => a.result.places as Place[]);
}

const HELLO_BEFORE =
  "Hi, I'm NORA, the concierge at NEXUS Beirut. Tell me your dates and who's coming, and I'll find you a room with live prices. I can also answer questions about the hotel.";

export default function NoraScreen() {
  const params = useLocalSearchParams<{ room_id?: string; from?: string }>();
  const roomId = params.room_id ?? 'room1';
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState<Message[]>([{ role: 'nora', text: HELLO_BEFORE }]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [guestName, setGuestName] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [staying, setStaying] = useState(false); // checked in: NORA runs the room
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    // Opened from a room: whoever is in it. From the tab: the guest's own trip, if any
    // (the server answers for that booking whatever room_id the app sends).
    type B = { id?: string; guest_id?: string; status?: string } | null;
    const lookup: Promise<B> = params.room_id
      ? api<B>(`/bookings/active?room_id=${roomId}`)
      : getTrip().then((trip) => (trip ? api<B>(`/bookings/${trip.bookingId}`) : null));
    lookup
      .then(async (b) => {
        if (!b || !b.id || !b.guest_id) return;
        setBookingId(b.id);
        const inStay = b.status === 'CHECKED_IN' || !!params.room_id;
        setStaying(inStay);
        const g = await api<{ name: string }>(`/guests/${b.guest_id}`);
        setGuestName(g.name);
        const first = g.name.split(' ')[0];
        setMessages([
          {
            role: 'nora',
            text: inStay
              ? `Hi ${first}, welcome back. Ask me to change the room, order something, show your bill or check you out.`
              : `Hi ${first}, I'm NORA. Your room is booked. Ask me about the hotel, or about another stay.`,
          },
        ]);
      })
      .catch(() => {
        // NORA still works without the name; she just will not greet the guest by it
      });
  }, [roomId]);

  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    return () => clearTimeout(t);
  }, [messages, busy]);

  async function send(raw?: string) {
    const text = (raw ?? input).trim();
    if (!text || busy) return;
    setInput('');
    setMessages((m) => [...m, { role: 'user', text }]);
    setBusy(true);
    try {
      const data = await api<{
        reply?: string;
        actions?: Action[];
        booking_id?: string | null;
        guest_name?: string | null;
      }>('/nora/chat', {
        method: 'POST',
        timeoutMs: 60000, // NORA may check live prices more than once
        body: { session_id: 'demo', message: text, booking_id: bookingId, room_id: roomId },
      });
      setMessages((m) => [
        ...m,
        { role: 'nora', text: data.reply ?? 'Sorry, I have no answer for that.', actions: data.actions },
      ]);
      if (data.guest_name && !guestName) setGuestName(data.guest_name);
      if (data.actions?.some((a) => a.tool === 'checkout')) {
        // The server tells us which booking was checked out, so this works even
        // when the screen could not look the booking up when it opened.
        const id = data.booking_id ?? bookingId ?? (await getTrip())?.bookingId;
        if (id) setTimeout(() => router.replace(`/summary?booking_id=${id}`), 800);
      }
    } catch (e: any) {
      setMessages((m) => [
        ...m,
        { role: 'nora', text: e.message ?? 'I could not reach the server. Please try again.' },
      ]);
    } finally {
      setBusy(false);
    }
  }

  const last = messages[messages.length - 1];
  const askedToConfirm = last?.role === 'nora' && /yes, check me out/i.test(last.text);
  const chips = askedToConfirm
    ? ['Yes, check me out', 'No, stay']
    : staying
      ? DURING_STAY
      : BEFORE_STAY;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {/* ---- HEADER ---- */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        {params.from === 'room' ? (
          <Pressable
            onPress={() => router.back()}
            style={styles.back}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Icon.Back size={16} />
          </Pressable>
        ) : null}
        <View style={styles.avatar}>
          <Icon.Sparkle size={20} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>NORA</Text>
          <Text style={styles.subtitle}>
            {staying ? 'Your room and stay' : 'Concierge · live prices from the hotel'}
          </Text>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={styles.thread}
        keyboardShouldPersistTaps="handled"
      >
        {messages.map((m, i) => {
          const lines = actionLines(m.actions);
          const options = roomOptions(m.actions);
          const placeSets = placeLists(m.actions);
          return (
            <View key={i}>
              <View style={[styles.bubble, m.role === 'user' ? styles.userBubble : styles.noraBubble]}>
                <Text style={m.role === 'user' ? styles.userText : styles.noraText}>{m.text}</Text>
                {lines.length > 0 && (
                  <View style={{ marginTop: 8, gap: 4 }}>
                    {lines.map((l) => (
                      <View key={l} style={styles.doneRow}>
                        <Icon.Check size={14} color={light.accent} />
                        <Text style={styles.doneText}>{l}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
              {options.map((o, j) => (
                <RoomCards key={j} options={o} />
              ))}
              {placeSets.map((p, j) => (
                <PlaceCards key={`p${j}`} places={p} />
              ))}
            </View>
          );
        })}
        {busy && (
          <View style={[styles.bubble, styles.noraBubble, styles.typing]}>
            <View style={styles.typingDot} />
            <View style={[styles.typingDot, { opacity: 0.6 }]} />
            <View style={[styles.typingDot, { opacity: 0.3 }]} />
          </View>
        )}
      </ScrollView>

      {/* ---- SUGGESTIONS ---- */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsRow}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}
        keyboardShouldPersistTaps="handled"
      >
        {chips.map((c) => (
          <Pressable
            key={c}
            onPress={() => (c === 'No, stay' ? send('No, I will stay') : send(c))}
            disabled={busy}
            style={[styles.chip, busy && { opacity: 0.4 }]}
            accessibilityRole="button"
          >
            <Text style={styles.chipText}>{c}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* ---- INPUT ---- */}
      <View style={[styles.inputRow, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder={staying ? 'Ask NORA about your room…' : 'Ask NORA, e.g. a room for 2 in March'}
          placeholderTextColor={light.faint}
          onSubmitEditing={() => send()}
          returnKeyType="send"
          maxLength={1000}
          accessibilityLabel="Message to NORA"
        />
        <Pressable
          style={[styles.sendBtn, (!input.trim() || busy) && { opacity: 0.35 }]}
          onPress={() => send()}
          disabled={!input.trim() || busy}
          accessibilityRole="button"
          accessibilityLabel="Send"
        >
          <Icon.Send size={18} color="#FFFFFF" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

/** The room types NORA found, as cards to swipe through. A card opens the room's page. */
function RoomCards({ options: o }: { options: RoomOptions }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.cardsHead}>
        {prettyDate(o.arrival)} – {prettyDate(o.departure)} · {o.adults} adult
        {o.adults === 1 ? '' : 's'}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 12, paddingRight: 20 }}
        style={{ marginHorizontal: -20, paddingLeft: 20 }}
      >
        {o.types.map((t) => {
          const open = () =>
            router.push({
              pathname: '/room',
              params: {
                room_type: t.room_type,
                arrival: o.arrival,
                departure: o.departure,
                nights: String(o.nights),
                adults: String(o.adults),
              },
            });
          return (
            <Pressable
              key={t.room_type}
              onPress={open}
              accessibilityRole="button"
              accessibilityLabel={`${t.room_type}, ${money(t.total, t.currency)} total`}
              style={styles.card}
            >
              <Image
                source={catalogPhoto(t.photo_key, t.room_type)}
                style={styles.cardPhoto}
                resizeMode="cover"
              />
              {t.rooms_left <= 3 && (
                <View style={styles.leftBadge}>
                  <Text style={styles.leftText}>Only {t.rooms_left} left</Text>
                </View>
              )}
              <View style={{ padding: 12 }}>
                <Text style={styles.cardTitle}>{t.room_type}</Text>
                <Text style={styles.cardMeta} numberOfLines={1}>
                  {sizeRange(t.size_m2[0], t.size_m2[1])} · {t.beds} · Sleeps {t.sleeps}
                </Text>
                <Text style={styles.cardPrice}>
                  <Text style={{ fontFamily: font.bold }}>{money(t.per_night, t.currency)}</Text>
                  <Text style={styles.cardMeta}> night · {money(t.total, t.currency)} total</Text>
                </Text>
                <View style={styles.cardBtn}>
                  <Text style={styles.cardBtnText}>{t.rate ? 'See room' : 'See details'}</Text>
                </View>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Places from Google Maps, with Directions and Call. Google requires the "Google Maps" credit. */
function PlaceCards({ places }: { places: Place[] }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 12, paddingRight: 20 }}
        style={{ marginHorizontal: -20, paddingLeft: 20 }}
      >
        {places.map((p, i) => (
          <View key={`${p.name}-${i}`} style={[styles.card, styles.placeCard]}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {p.name ?? 'Place'}
            </Text>
            <Text style={styles.cardMeta} numberOfLines={1}>
              {[p.type, p.distance_km != null ? `${p.distance_km} km away` : null]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <View style={styles.placeFacts}>
              {p.rating != null && (
                <Text style={styles.placeRating}>
                  ★ {p.rating.toFixed(1)}
                  {p.ratings ? <Text style={styles.cardMeta}> ({p.ratings})</Text> : null}
                </Text>
              )}
              {p.open_now != null && (
                <Text style={[styles.placeOpen, !p.open_now && { color: light.danger }]}>
                  {p.open_now ? 'Open now' : 'Closed now'}
                </Text>
              )}
            </View>
            {p.address ? (
              <Text style={styles.cardMeta} numberOfLines={2}>
                {p.address}
              </Text>
            ) : null}
            <View style={styles.placeBtns}>
              {p.maps_url ? (
                <Pressable
                  onPress={() => Linking.openURL(p.maps_url!)}
                  accessibilityRole="link"
                  accessibilityLabel={`Directions to ${p.name}`}
                  style={[styles.cardBtn, { flex: 1, marginTop: 0 }]}
                >
                  <Text style={styles.cardBtnText}>Directions</Text>
                </Pressable>
              ) : null}
              {p.phone ? (
                <Pressable
                  onPress={() => Linking.openURL(`tel:${p.phone!.replace(/[^+\d]/g, '')}`)}
                  accessibilityRole="button"
                  accessibilityLabel={`Call ${p.name}`}
                  style={[styles.callBtn, { flex: 1 }]}
                >
                  <Text style={styles.callText}>Call</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ))}
      </ScrollView>
      <Text style={styles.attribution} numberOfLines={1}>
        Google Maps
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: light.hairline,
  },
  back: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: light.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: light.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: light.ink, fontSize: 17, fontFamily: font.heading },
  subtitle: { color: light.muted, fontSize: 13, fontFamily: font.regular, marginTop: 1 },
  thread: {
    padding: 20,
    paddingBottom: 8,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  bubble: { paddingVertical: 11, paddingHorizontal: 14, borderRadius: 18, marginBottom: 10, maxWidth: '85%' },
  userBubble: { backgroundColor: light.ink, alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  noraBubble: { backgroundColor: light.grey, alignSelf: 'flex-start', borderBottomLeftRadius: 6 },
  userText: { color: '#FFFFFF', fontSize: 15, lineHeight: 21, fontFamily: font.regular },
  noraText: { color: light.ink, fontSize: 15, lineHeight: 21, fontFamily: font.regular },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  doneText: { color: light.accentInk, fontSize: 13, fontFamily: font.semibold },
  typing: { flexDirection: 'row', gap: 5, paddingVertical: 15 },
  typingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: light.muted },
  cardsHead: { color: light.muted, fontSize: 12, fontFamily: font.medium, marginBottom: 8 },
  card: {
    width: 230,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: light.line,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  cardPhoto: { width: '100%', height: 130 },
  leftBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  leftText: { color: light.ink, fontSize: 11, fontFamily: font.semibold },
  cardTitle: { color: light.ink, fontSize: 16, fontFamily: font.heading },
  cardMeta: { color: light.muted, fontSize: 13, fontFamily: font.regular, marginTop: 2 },
  cardPrice: { color: light.ink, fontSize: 15, marginTop: 8 },
  cardBtn: {
    marginTop: 10,
    height: 38,
    borderRadius: 10,
    backgroundColor: light.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBtnText: { color: '#FFFFFF', fontSize: 14, fontFamily: font.semibold },
  placeCard: { padding: 14, gap: 4 },
  placeFacts: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  placeRating: { color: light.ink, fontSize: 14, fontFamily: font.semibold },
  placeOpen: { color: light.accent, fontSize: 13, fontFamily: font.semibold },
  placeBtns: { flexDirection: 'row', gap: 8, marginTop: 10 },
  callBtn: {
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: light.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callText: { color: light.ink, fontSize: 14, fontFamily: font.semibold },
  // Google's rule: plain "Google Maps", #5E5E5E, 12-16 sp, weight 400, one line, not translated.
  attribution: { color: '#5E5E5E', fontSize: 12, fontWeight: '400', marginTop: 6 },
  chipsRow: { flexGrow: 0, paddingVertical: 8 },
  chip: {
    borderWidth: 1,
    borderColor: light.line,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  chipText: { color: light.ink, fontSize: 14, fontFamily: font.medium },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: light.hairline,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: light.grey,
    color: light.ink,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    fontSize: 15,
    fontFamily: font.regular,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: light.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
