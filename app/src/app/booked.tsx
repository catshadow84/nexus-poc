import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, light } from '@/lib/brand';
import { money, prettyDate } from '@/lib/dates';
import { roomLabel } from '@/components/ui';
import { GhostButton, PrimaryButton } from '@/components/guest-ui';
import { Icon } from '@/components/icons';

/** "Your booking is confirmed": shown once, straight after Confirm booking. */
export default function BookedScreen() {
  const p = useLocalSearchParams<{
    booking_id: string;
    reference?: string;
    room_id: string;
    room_type: string;
    rate_plan?: string;
    arrival: string;
    departure: string;
    adults: string;
    total: string;
    currency: string;
    name: string;
    email: string;
    cancellation?: string;
    wish?: string;
  }>();
  const insets = useSafeAreaInsets();
  const adults = Number(p.adults) || 1;
  const firstName = (p.name ?? '').trim().split(/\s+/)[0];

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 40, paddingBottom: insets.bottom + 30 }}
      >
        <View style={styles.page}>
          <View style={styles.badge}>
            <Icon.Check size={30} color="#FFFFFF" strokeWidth={2.6} />
          </View>
          <Text style={styles.title}>
            {firstName ? `You're booked, ${firstName}!` : "You're booked!"}
          </Text>
          <Text style={styles.sub}>
            Booked for {p.name} ({p.email}). Keep your booking number in case you call the hotel.
          </Text>

          <View style={styles.card}>
            {p.reference ? <Line label="Booking number" value={p.reference} strong /> : null}
            <Line label="Your room" value={`${p.room_type} · ${roomLabel(p.room_id)}`} strong />
            {p.wish ? <Line label="You asked for" value={p.wish} /> : null}
            <Line label="Check-in" value={prettyDate(p.arrival)} />
            <Line label="Checkout" value={prettyDate(p.departure)} />
            <Line label="Guests" value={`${adults} adult${adults === 1 ? '' : 's'}`} />
            {p.rate_plan ? <Line label="Rate" value={p.rate_plan} /> : null}
            <View style={styles.sep} />
            <Line label="Total, to pay at the hotel" value={money(Number(p.total), p.currency)} strong />
            {p.cancellation ? <Text style={styles.note}>{p.cancellation}</Text> : null}
          </View>

          <Text style={styles.h2}>What happens next</Text>
          <Next
            icon={<Icon.Trips size={20} />}
            title="Your trip is in Trips"
            text="Your booking is saved on this phone. You can cancel there if your plans change."
          />
          <Next
            icon={<Icon.Key size={20} />}
            title="Check in from your phone"
            text="On the day, check in in the app and your phone opens your room."
          />
          <Next
            icon={<Icon.Sparkle size={20} />}
            title="Ask NORA anything"
            text="Questions about your stay, the hotel or Beirut, any time."
          />

          <View style={{ gap: 10, marginTop: 26 }}>
            <PrimaryButton label="View my trip" onPress={() => router.replace('/trips')} />
            <GhostButton label="Back to Explore" onPress={() => router.replace('/search')} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={[styles.lineValue, strong && { fontFamily: font.bold }]}>{value}</Text>
    </View>
  );
}

function Next({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <View style={styles.next}>
      <View style={styles.nextIcon}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={styles.nextTitle}>{title}</Text>
        <Text style={styles.nextText}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  page: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 20 },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: light.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: light.ink,
    fontSize: 28,
    fontFamily: font.display,
    letterSpacing: -0.4,
    marginTop: 20,
  },
  sub: { color: light.muted, fontSize: 15, fontFamily: font.regular, marginTop: 6, lineHeight: 22 },
  card: {
    marginTop: 24,
    borderWidth: 1,
    borderColor: light.line,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineLabel: { color: light.muted, fontSize: 15, fontFamily: font.regular },
  lineValue: {
    color: light.ink,
    fontSize: 15,
    fontFamily: font.medium,
    flexShrink: 1,
    textAlign: 'right',
  },
  sep: { height: 1, backgroundColor: light.hairline, marginVertical: 4 },
  note: { color: light.muted, fontSize: 13, fontFamily: font.regular },
  h2: { color: light.ink, fontSize: 19, fontFamily: font.heading, marginTop: 28 },
  next: { flexDirection: 'row', gap: 14, marginTop: 16 },
  nextIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: light.grey,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextTitle: { color: light.ink, fontSize: 15, fontFamily: font.semibold },
  nextText: { color: light.muted, fontSize: 14, fontFamily: font.regular, marginTop: 2, lineHeight: 20 },
});
