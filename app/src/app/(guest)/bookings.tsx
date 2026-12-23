import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { api } from '@/lib/api';
import { light } from '@/lib/brand';
import { nightsBetween, prettyDate } from '@/lib/dates';
import { findBooking } from '@/lib/find-booking';
import { heroPhoto } from '@/lib/rooms';
import { getTrips, removeTrip, selectTrip, type StoredTrip } from '@/lib/session';
import { tripState } from '@/lib/trip-state';
import { GBanner, GCard, GField, GScreen, PrimaryButton, TopBar } from '@/components/guest-ui';
import { roomLabel } from '@/components/ui';

type Booking = {
  id: string;
  room_id: string;
  status: string;
  planned_check_in: string | null;
  planned_check_out: string | null;
  stay_ended?: boolean;
};

type Item = { trip: StoredTrip; booking: Booking | null };

const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  RESERVED: { label: 'Upcoming', color: '#9A5B00', bg: '#FFF1D9' },
  CHECKED_IN: { label: 'Checked in', color: light.ok, bg: '#DDF3EA' },
  CHECKED_OUT: { label: 'Completed', color: light.muted, bg: light.soft },
  ENDED: { label: 'Ended', color: light.muted, bg: light.soft },
  CANCELED: { label: 'Canceled', color: light.danger, bg: light.dangerSoft },
  NO_SHOW: { label: 'No-show', color: light.danger, bg: light.dangerSoft },
};

const SECTIONS: { title: string; statuses: string[] }[] = [
  { title: 'Current stay', statuses: ['CHECKED_IN'] },
  { title: 'Upcoming', statuses: ['RESERVED'] },
  { title: 'Past', statuses: ['CHECKED_OUT', 'ENDED', 'CANCELED', 'NO_SHOW'] },
];

export default function BookingsScreen() {
  const [items, setItems] = useState<Item[] | null>(null);

  const load = useCallback(async () => {
    const trips = await getTrips();
    const loaded = await Promise.all(
      trips.map(async (trip): Promise<Item> => {
        try {
          // each booking is read with its own key, so several bookings can live on one phone
          return { trip, booking: await api<Booking>(`/bookings/${trip.bookingId}`, { token: trip.token }) };
        } catch {
          return { trip, booking: null };
        }
      }),
    );
    setItems(loaded);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function open(trip: StoredTrip) {
    await selectTrip(trip);
    router.push('/trips');
  }

  async function forget(trip: StoredTrip) {
    await removeTrip(trip.bookingId);
    await load();
  }

  const broken = (items ?? []).filter((i) => i.booking === null);

  return (
    <GScreen>
      <TopBar />
      <Text style={styles.title}>Your bookings</Text>

      {items === null && <ActivityIndicator style={{ marginTop: 32 }} color={light.navy} />}

      {items !== null && items.length === 0 && (
        <GCard>
          <Text style={styles.emptyTitle}>No bookings yet</Text>
          <Text style={styles.muted}>
            Your stays will appear here. After you book, you can check in, get your door code and set up
            your room.
          </Text>
          <View style={{ marginTop: 14 }}>
            <PrimaryButton label="Find a room" onPress={() => router.navigate('/search')} />
          </View>
        </GCard>
      )}

      {SECTIONS.map((section) => {
        const rows = (items ?? [])
          .filter((i) => i.booking && section.statuses.includes(tripState(i.booking)))
          .sort((a, b) => {
            const x = a.booking?.planned_check_in ?? '';
            const y = b.booking?.planned_check_in ?? '';
            return section.title === 'Past' ? y.localeCompare(x) : x.localeCompare(y);
          });
        if (rows.length === 0) return null;
        return (
          <View key={section.title} style={{ marginTop: 22 }}>
            <Text style={styles.section}>{section.title}</Text>
            {rows.map(({ trip, booking }) => {
              const b = booking as Booking;
              const status = STATUS[tripState(b)] ?? { label: b.status, color: light.muted, bg: light.soft };
              const arrive = b.planned_check_in?.slice(0, 10);
              const depart = b.planned_check_out?.slice(0, 10);
              const nights = arrive && depart ? nightsBetween(arrive, depart) : null;
              return (
                <Pressable key={trip.bookingId} onPress={() => open(trip)} accessibilityRole="button">
                  <GCard style={{ padding: 0, overflow: 'hidden' }}>
                    <Image source={heroPhoto} style={styles.photo} resizeMode="cover" />
                    <View style={{ padding: 14 }}>
                      <View style={[styles.chip, { backgroundColor: status.bg }]}>
                        <Text style={[styles.chipText, { color: status.color }]}>{status.label}</Text>
                      </View>
                      <Text style={styles.dates}>
                        {arrive && depart ? `${prettyDate(arrive)} → ${prettyDate(depart)}` : 'Dates not set'}
                      </Text>
                      <Text style={styles.muted}>
                        {roomLabel(b.room_id)}
                        {nights != null ? ` · ${nights} night${nights === 1 ? '' : 's'}` : ''}
                      </Text>
                    </View>
                  </GCard>
                </Pressable>
              );
            })}
          </View>
        );
      })}

      {broken.length > 0 && (
        <View style={{ marginTop: 22 }}>
          <Text style={styles.section}>Could not load</Text>
          {broken.map(({ trip }) => (
            <GCard key={trip.bookingId}>
              <Text style={styles.muted}>
                This booking could not be loaded. The server may be off, or the booking may no longer exist.
              </Text>
              <Pressable onPress={() => forget(trip)} accessibilityRole="button" style={{ marginTop: 10 }}>
                <Text style={styles.link}>Remove it from this phone</Text>
              </Pressable>
            </GCard>
          ))}
        </View>
      )}

      {items !== null && <FindBooking />}
    </GScreen>
  );
}

/** For a stay booked on the website or another phone. */
function FindBooking() {
  const [reference, setReference] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function find() {
    setBusy(true);
    setError(null);
    try {
      await findBooking(reference, email);
      setReference('');
      setEmail('');
      router.push('/trips');
    } catch (e: any) {
      setError(e.message ?? 'Could not look for your booking. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ marginTop: 22 }}>
      <Text style={styles.section}>Find my booking</Text>
      <GCard>
        <Text style={styles.muted}>For a stay you booked on the website or another phone.</Text>
        <GField
          label="Booking number"
          value={reference}
          onChangeText={setReference}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={64}
        />
        <GField
          label="Email used for the booking"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
        />
        {error && <GBanner text={error} />}
        <View style={{ marginTop: 14 }}>
          <PrimaryButton label={busy ? 'Looking…' : 'Find booking'} onPress={find} disabled={busy} />
        </View>
      </GCard>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: light.ink, fontSize: 30, fontWeight: '800' },
  section: { color: light.ink, fontSize: 18, fontWeight: '800' },
  emptyTitle: { color: light.ink, fontSize: 18, fontWeight: '800' },
  muted: { color: light.muted, fontSize: 14, lineHeight: 20, marginTop: 4 },
  photo: { width: '100%', height: 110 },
  chip: { alignSelf: 'flex-start', borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10 },
  chipText: { fontSize: 12, fontWeight: '800' },
  dates: { color: light.ink, fontSize: 17, fontWeight: '800', marginTop: 10 },
  link: { color: light.navy, fontSize: 14, fontWeight: '700' },
});
