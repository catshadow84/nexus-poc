import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APALEO_TIMEOUT_MS, api } from '@/lib/api';
import { font, light } from '@/lib/brand';
import { money, prettyDate } from '@/lib/dates';
import { cancellationLine, roomPhoto, wishFrom, wishLabel } from '@/lib/rooms';
import { addTrip } from '@/lib/session';
import { GBanner, GField } from '@/components/guest-ui';
import { Icon } from '@/components/icons';

type Created = {
  id: string;
  guest_id: string;
  guest_token: string;
  room_id: string;
  apaleo_booking_id: string | null;
};

const MAX_WIDTH = 680;

/** Checkout: the stay, who is coming, the price, the cancellation rule, then Confirm. */
export default function ReserveScreen() {
  const p = useLocalSearchParams<{
    arrival: string;
    departure: string;
    nights: string;
    adults: string;
    rate_plan_id: string;
    room_type: string;
    room_id?: string;
    rate_plan: string;
    total: string;
    currency: string;
    cancellation?: string;
    cancellation_fee_from?: string;
    view?: string; // what the guest filtered on
    amenity?: string;
  }>();
  const wish = wishLabel(p);
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nights = Math.max(Number(p.nights) || 1, 1);
  const adults = Number(p.adults) || 1;
  const totalNum = Number(p.total);
  const currency = p.currency ?? '';
  const total = money(totalNum, currency);
  const perNight = money(totalNum / nights, currency);
  const cancel = cancellationLine(p.cancellation, p.cancellation_fee_from);

  async function confirm() {
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName) {
      setError('Please enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const guest = await api<{ id: string }>('/guests', {
        method: 'POST',
        body: { name: cleanName, email: cleanEmail },
      });
      const booking = await api<Created>('/bookings/apaleo', {
        method: 'POST',
        timeoutMs: APALEO_TIMEOUT_MS,
        body: {
          guest_id: guest.id,
          room_id: p.room_id || undefined,
          arrival: p.arrival,
          departure: p.departure,
          adults,
          rate_plan_id: p.rate_plan_id,
          ...wishFrom(p),
        },
      });
      await addTrip({ bookingId: booking.id, guestId: booking.guest_id, token: booking.guest_token });
      router.replace({
        pathname: '/booked',
        params: {
          booking_id: booking.id,
          reference: booking.apaleo_booking_id ?? '',
          room_id: booking.room_id,
          room_type: p.room_type,
          rate_plan: p.rate_plan,
          arrival: p.arrival,
          departure: p.departure,
          adults: String(adults),
          total: p.total,
          currency,
          name: cleanName,
          email: cleanEmail,
          cancellation: cancel.text,
          wish,
        },
      });
    } catch (e: any) {
      setError(e.message ?? 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 130 }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.page}>
          {/* ---- HEADER ---- */}
          <View style={styles.header}>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={styles.back}
            >
              <Icon.Back size={16} />
            </Pressable>
            <Text style={styles.headerTitle}>Confirm and book</Text>
            <View style={{ width: 40 }} />
          </View>
          <Steps />

          {/* ---- YOUR STAY ---- */}
          <View style={styles.stay}>
            <Image source={roomPhoto(p.room_type)} style={styles.thumb} resizeMode="cover" />
            <View style={{ flex: 1 }}>
              <Text style={styles.stayTitle}>{p.room_type}</Text>
              <Text style={styles.muted}>NEXUS Beirut · {p.rate_plan || 'Standard'} rate</Text>
              <Text style={styles.stayDates}>
                {prettyDate(p.arrival)} – {prettyDate(p.departure)}
              </Text>
              <Text style={styles.muted}>
                {nights} night{nights === 1 ? '' : 's'} · {adults} adult{adults === 1 ? '' : 's'}
              </Text>
            </View>
          </View>

          <View style={styles.divider} />

          {/* ---- WHO ---- */}
          <Text style={styles.h2}>Who's checking in?</Text>
          <Text style={[styles.muted, { marginBottom: 6 }]}>
            Your key arrives in the app. We use your email only for this booking.
          </Text>
          <GField
            label="Full name"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
          />
          <GField
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
          />

          <View style={styles.divider} />

          {/* ---- PRICE ---- */}
          <Text style={styles.h2}>Price details</Text>
          <View style={{ marginTop: 12, gap: 10 }}>
            <Row label={`${perNight} × ${nights} night${nights === 1 ? '' : 's'}`} value={total} />
            <Row label="Taxes and fees" value="Included" />
          </View>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total ({currency})</Text>
            <Text style={styles.totalLabel}>{total}</Text>
          </View>
          <View style={styles.payNote}>
            <Icon.Check size={16} color={light.accent} />
            <Text style={styles.payNoteText}>Nothing to pay now. You pay at the hotel.</Text>
          </View>

          <View style={styles.divider} />

          {/* ---- POLICIES ---- */}
          <Text style={styles.h2}>Cancellation policy</Text>
          <Text style={[styles.body, cancel.free && { color: light.accent }]}>{cancel.text}</Text>

          <View style={styles.divider} />

          <Text style={styles.h2}>Your room</Text>
          <Text style={styles.body}>
            The hotel gives you a {p.room_type} {wish && `with your wishes (${wish}) `}when you book. You'll see the room number on the
            next screen, and your key in Trips on the day you arrive.
          </Text>

          <Text style={styles.fine}>
            By selecting Confirm booking, you agree to the hotel's house rules and the cancellation
            policy above.
          </Text>

          {error && <GBanner text={error} />}
        </View>
      </ScrollView>

      {/* ---- CONFIRM BAR ---- */}
      <View style={[styles.bar, { paddingBottom: insets.bottom + 12 }]}>
        <Pressable
          onPress={confirm}
          disabled={busy}
          accessibilityRole="button"
          style={[styles.confirm, busy && { opacity: 0.6 }]}
        >
          <Text style={styles.confirmText}>{busy ? 'Booking…' : `Confirm booking · ${total}`}</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

/** Your room ✓ — Your details — Done */
function Steps() {
  const items = ['Your room', 'Your details', 'Done'];
  return (
    <View style={styles.steps} accessibilityLabel="Step 2 of 3: your details">
      {items.map((label, i) => {
        const done = i === 0;
        const now = i === 1;
        return (
          <View key={label} style={styles.step}>
            <View style={[styles.dot, done && styles.dotDone, now && styles.dotNow]}>
              {done ? (
                <Icon.Check size={12} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <Text style={[styles.dotText, now && { color: '#FFFFFF' }]}>{i + 1}</Text>
              )}
            </View>
            <Text style={[styles.stepText, (done || now) && { color: light.ink }]}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  page: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: light.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: light.ink, fontSize: 17, fontFamily: font.semibold },
  steps: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18, marginBottom: 22 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: light.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotDone: { backgroundColor: light.accent, borderColor: light.accent },
  dotNow: { backgroundColor: light.ink, borderColor: light.ink },
  dotText: { color: light.muted, fontSize: 11, fontFamily: font.semibold },
  stepText: { color: light.muted, fontSize: 13, fontFamily: font.medium },
  stay: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  thumb: { width: 96, height: 96, borderRadius: 12 },
  stayTitle: { color: light.ink, fontSize: 18, fontFamily: font.heading },
  stayDates: { color: light.ink, fontSize: 14, fontFamily: font.medium, marginTop: 8 },
  muted: { color: light.muted, fontSize: 14, fontFamily: font.regular, marginTop: 2 },
  divider: { height: 1, backgroundColor: light.hairline, marginVertical: 22 },
  h2: { color: light.ink, fontSize: 19, fontFamily: font.heading },
  body: { color: light.ink, fontSize: 15, fontFamily: font.regular, marginTop: 8, lineHeight: 22 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  rowLabel: { color: light.ink, fontSize: 15, fontFamily: font.regular },
  rowValue: { color: light.ink, fontSize: 15, fontFamily: font.regular },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: light.hairline,
  },
  totalLabel: { color: light.ink, fontSize: 16, fontFamily: font.bold },
  payNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    backgroundColor: light.accentSoft,
    borderRadius: 12,
    padding: 12,
  },
  payNoteText: { color: light.accentInk, fontSize: 14, fontFamily: font.medium },
  fine: { color: light.muted, fontSize: 12, fontFamily: font.regular, marginTop: 24, lineHeight: 18 },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: light.hairline,
  },
  confirm: {
    width: '100%',
    maxWidth: MAX_WIDTH - 40,
    alignSelf: 'center',
    height: 52,
    borderRadius: 12,
    backgroundColor: light.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: { color: '#FFFFFF', fontSize: 16, fontFamily: font.semibold },
});
