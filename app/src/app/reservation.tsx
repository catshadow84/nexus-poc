import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { api } from '@/lib/api';
import { brand, font } from '@/lib/brand';
import { money, prettyMoment } from '@/lib/dates';
import { askedFor, roomLine, STATUS, stayLine, type BookingRow } from '@/lib/reservations';
import type { Wish } from '@/lib/rooms';
import { Banner, Button, Chip, Header, Screen } from '@/components/ui';

/** GET /staff/bookings/{id} (server/bookings_list.py, booking_page). */
type Booking = BookingRow & {
  guest_id: string;
  past_stays: number;
  booking: string | null;
  wishes: Wish | null; // what the guest asked for when booking
  checked_in_at: string | null;
  checked_out_at: string | null;
  orders: { item: string; quantity: number; unit_price_cents: number; status: string; created_at: string }[];
  extras_cents: number;
};
type Action = 'checkin' | 'checkout' | 'cancel';

export default function ReservationScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [b, setB] = useState<Booking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) {
      setError('No reservation was chosen.');
      return;
    }
    try {
      setB(await api<Booking>(`/staff/bookings/${encodeURIComponent(id)}`));
      setError(null);
    } catch (e: any) {
      if (e.status === 401) {
        router.replace('/signin');
        return;
      }
      setError(e.status === 404 ? 'This reservation no longer exists.' : (e.message ?? 'Could not load it'));
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function perform(action: Action) {
    if (!b) return;
    setBusy(true);
    try {
      await api(`/bookings/${b.booking_id}/${action}`, { method: 'POST' });
      await load();
    } catch (e: any) {
      Alert.alert('That did not work', e.message ?? 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  function confirm(action: Action) {
    if (!b) return;
    if (action === 'checkin') {
      Alert.alert('Check in this guest?', `${b.guest_name}, ${roomLine(b)}. Their door code is created.`, [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Check in', onPress: () => perform('checkin') },
      ]);
    } else if (action === 'checkout') {
      Alert.alert(
        'Check out this guest?',
        `${b.guest_name}, ${roomLine(b)}. The room goes to eco mode, the door code stops working and the room is marked dirty.`,
        [
          { text: 'Not yet', style: 'cancel' },
          { text: 'Check out', onPress: () => perform('checkout') },
        ],
      );
    } else {
      Alert.alert(
        'Cancel this reservation?',
        `${b.guest_name}, ${stayLine(b)}. It is also canceled in Apaleo.`,
        [
          { text: 'Keep it', style: 'cancel' },
          { text: 'Cancel reservation', style: 'destructive', onPress: () => perform('cancel') },
        ],
      );
    }
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace('/reservations'));

  if (!b) {
    return (
      <Screen>
        <Header title="Reservation" onBack={back} />
        {error ? <Banner text={error} /> : <Text style={styles.muted}>Loading…</Text>}
      </Screen>
    );
  }

  const s = STATUS[b.status] ?? { label: b.status, tone: 'neutral' as const };
  const cur = b.currency ?? 'EUR';
  const stay = b.total_cents ?? 0;
  const void_ = b.status === 'CANCELED' || b.status === 'NO_SHOW';

  return (
    <Screen>
      <Header title={b.guest_name} subtitle={b.guest_email} onBack={back} />
      {error && <Banner text={error} />}

      <View style={styles.chips}>
        <Chip label={s.label} tone={s.tone} />
        {b.past_stays > 0 && (
          <Chip label={`Returning guest · ${b.past_stays} stay${b.past_stays === 1 ? '' : 's'}`} tone="ok" />
        )}
      </View>

      {/* ---- ACTIONS ---- */}
      {(b.status === 'RESERVED' || b.status === 'CHECKED_IN') && (
        <View style={styles.actions}>
          {b.status === 'RESERVED' && (
            <>
              <Button label="Check in" disabled={busy} onPress={() => confirm('checkin')} />
              <Button kind="danger" label="Cancel reservation" disabled={busy} onPress={() => confirm('cancel')} />
            </>
          )}
          {b.status === 'CHECKED_IN' && (
            <>
              <Button label="Check out" disabled={busy} onPress={() => confirm('checkout')} />
              <Button
                kind="ghost"
                label="Add a service"
                onPress={() => router.push({ pathname: '/services', params: { booking_id: b.booking_id } })}
              />
              <Button
                kind="ghost"
                label="Room controls"
                onPress={() => router.push({ pathname: '/', params: { controls: '1', room: b.room_id } })}
              />
            </>
          )}
        </View>
      )}

      {/* ---- STAY ---- */}
      <Section title="Stay">
        <Line label="Room" value={roomLine(b)} />
        {b.floor != null && <Line label="Floor" value={String(b.floor)} />}
        {askedFor(b) && <Line label="Asked for" value={askedFor(b)!} />}
        <Line label="Dates" value={stayLine(b)} />
        {b.checked_in_at && <Line label="Checked in" value={prettyMoment(b.checked_in_at)} />}
        {b.checked_out_at && <Line label="Checked out" value={prettyMoment(b.checked_out_at)} />}
      </Section>

      {/* ---- MONEY ---- */}
      <Section title={void_ ? 'Charges (nothing to pay: canceled)' : 'Charges'}>
        <Line label="Room (Apaleo quote)" value={b.total_cents != null ? money(stay / 100, cur) : 'Not known'} />
        {b.orders.map((o, i) => (
          <Line
            key={`${o.created_at}-${i}`}
            label={`${o.quantity} × ${o.item}${o.status !== 'placed' ? ` (${o.status})` : ''}`}
            value={money((o.quantity * o.unit_price_cents) / 100, cur)}
          />
        ))}
        {b.orders.length === 0 && <Line label="Extras" value="None" />}
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>{void_ ? 'Was quoted' : 'Total'}</Text>
          <Text style={styles.totalValue}>
            {b.total_cents == null
              ? b.extras_cents
                ? `${money(b.extras_cents / 100, cur)} + room`
                : 'Not known'
              : money((stay + b.extras_cents) / 100, cur)}
          </Text>
        </View>
      </Section>

      {/* ---- REFERENCES ---- */}
      <Section title="References">
        <Line label="Apaleo reservation" value={b.reservation ?? '—'} />
        {b.booking && <Line label="Apaleo booking" value={b.booking} />}
        <Line label="Booked" value={prettyMoment(b.created_at)} />
        <Line label="NEXUS id" value={b.booking_id.slice(0, 8)} />
      </Section>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue} selectable>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  muted: { color: brand.muted, fontSize: 14, fontFamily: font.regular },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { gap: 8, marginTop: 16 },
  section: {
    marginTop: 16,
    backgroundColor: brand.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: brand.border,
    padding: 16,
  },
  sectionTitle: { color: brand.text, fontSize: 16, fontFamily: font.heading, marginBottom: 6 },
  line: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: brand.border,
  },
  lineLabel: { color: brand.muted, fontSize: 14, fontFamily: font.regular, flexShrink: 1 },
  lineValue: { color: brand.text, fontSize: 14, fontFamily: font.semibold, textAlign: 'right', flexShrink: 1 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 2,
    borderTopWidth: 2,
    borderTopColor: brand.text,
  },
  totalLabel: { color: brand.text, fontSize: 15, fontFamily: font.heading },
  totalValue: { color: brand.text, fontSize: 15, fontFamily: font.heading },
});
