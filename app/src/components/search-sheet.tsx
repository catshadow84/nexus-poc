import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, light } from '@/lib/brand';
import { nightsBetween, prettyDate } from '@/lib/dates';
import { Icon } from '@/components/icons';
import { Calendar, Stepper } from '@/components/guest-ui';

export type Stay = { start: string; end: string; adults: number };

/**
 * Full-screen "When's your trip?" sheet the Explore search bar opens: a calendar, the guest
 * count and Show rooms. Changes only count when the guest presses Show rooms.
 */
export function SearchSheet({
  visible,
  stay,
  onClose,
  onDone,
}: {
  visible: boolean;
  stay: Stay;
  onClose: () => void;
  onDone: (stay: Stay) => void;
}) {
  const insets = useSafeAreaInsets();
  const [start, setStart] = useState<string | null>(stay.start);
  const [end, setEnd] = useState<string | null>(stay.end);
  const [adults, setAdults] = useState(stay.adults);

  // Each time it opens, start from what is searched now.
  useEffect(() => {
    if (visible) {
      setStart(stay.start);
      setEnd(stay.end);
      setAdults(stay.adults);
    }
  }, [visible, stay.start, stay.end, stay.adults]);

  const nights = start && end ? nightsBetween(start, end) : 0;
  const summary =
    start && end
      ? `${nights} night${nights === 1 ? '' : 's'} · ${prettyDate(start)} – ${prettyDate(end)}`
      : start
        ? 'Now pick your checkout day'
        : 'Pick your check-in day';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[s.root, { paddingTop: insets.top + 12 }]}>
        <View style={s.head}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={s.close}
          >
            <Icon.Close size={16} />
          </Pressable>
          <Text style={s.headTitle}>Your stay at NEXUS Beirut</Text>
        </View>

        <ScrollView contentContainerStyle={s.content}>
          <View style={s.card}>
            <Text style={s.h1}>When's your trip?</Text>
            <View style={s.dateRow}>
              <View style={[s.dateBox, !end && s.dateBoxOn]}>
                <Text style={s.dateLabel}>CHECK-IN</Text>
                <Text style={s.dateValue}>{start ? prettyDate(start) : 'Add date'}</Text>
              </View>
              <View style={[s.dateBox, !!start && !end && s.dateBoxOn]}>
                <Text style={s.dateLabel}>CHECKOUT</Text>
                <Text style={s.dateValue}>{end ? prettyDate(end) : 'Add date'}</Text>
              </View>
            </View>
            <View style={{ marginTop: 12 }}>
              <Calendar
                start={start}
                end={end}
                onChange={(a, b) => {
                  setStart(a);
                  setEnd(b);
                }}
              />
            </View>
            <Text style={s.summary}>{summary}</Text>
          </View>

          <View style={s.card}>
            <Stepper label="Adults" value={adults} min={1} max={6} onChange={setAdults} />
          </View>
        </ScrollView>

        <View style={[s.bar, { paddingBottom: insets.bottom + 12 }]}>
          <Pressable
            onPress={() => {
              setStart(null);
              setEnd(null);
              setAdults(2);
            }}
            accessibilityRole="button"
            style={{ paddingVertical: 12 }}
          >
            <Text style={s.clear}>Clear all</Text>
          </Pressable>
          <Pressable
            onPress={() => start && end && onDone({ start, end, adults })}
            disabled={!start || !end}
            accessibilityRole="button"
            style={[s.show, (!start || !end) && { opacity: 0.4 }]}
          >
            <Icon.Search size={18} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={s.showText}>Show rooms</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: light.grey },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: light.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headTitle: { color: light.ink, fontSize: 17, fontFamily: font.heading },
  content: {
    padding: 12,
    paddingBottom: 24,
    gap: 10,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  card: { backgroundColor: '#FFFFFF', borderRadius: 24, padding: 20 },
  h1: { color: light.ink, fontSize: 24, fontFamily: font.display },
  dateRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  dateBox: {
    flex: 1,
    borderWidth: 1,
    borderColor: light.line,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  dateBoxOn: { borderWidth: 2, borderColor: light.ink },
  dateLabel: { color: light.ink, fontSize: 11, fontFamily: font.bold, letterSpacing: 0.4 },
  dateValue: { color: light.ink, fontSize: 15, fontFamily: font.regular, marginTop: 2 },
  summary: { color: light.muted, fontSize: 13, fontFamily: font.regular, marginTop: 10 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: light.hairline,
  },
  clear: {
    color: light.ink,
    fontSize: 15,
    fontFamily: font.semibold,
    textDecorationLine: 'underline',
  },
  show: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 50,
    paddingHorizontal: 22,
    borderRadius: 12,
    backgroundColor: light.accent,
  },
  showText: { color: '#FFFFFF', fontSize: 16, fontFamily: font.semibold },
});
