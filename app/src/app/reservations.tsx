import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { api } from '@/lib/api';
import { brand, font } from '@/lib/brand';
import { money } from '@/lib/dates';
import { roomLine, STATUS, stayLine, type BookingRow } from '@/lib/reservations';
import { Banner, Button, Chip, Field, Header, Screen } from '@/components/ui';

type Page = { view: ListView; total: number; offset: number; rows: BookingRow[] };
type ListView = 'upcoming' | 'in_house' | 'past' | 'canceled' | 'all';

const VIEWS: { key: ListView; label: string }[] = [
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'in_house', label: 'In house' },
  { key: 'past', label: 'Past' },
  { key: 'canceled', label: 'Canceled' },
  { key: 'all', label: 'All' },
];

export default function ReservationsScreen() {
  const [view, setView] = useState<ListView>('upcoming');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState<Page | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0); // ignore answers to searches the user has already changed

  const load = useCallback(async (v: ListView, q: string) => {
    const ticket = ++latest.current;
    try {
      const params = new URLSearchParams({ view: v, q: q.trim() });
      const next = await api<Page>(`/staff/bookings?${params}`);
      if (ticket !== latest.current) return;
      setPage(next);
      setError(null);
    } catch (e: any) {
      if (ticket !== latest.current) return;
      if (e.status === 401) {
        router.replace('/signin');
        return;
      }
      setError(e.status === 403 ? 'Your role cannot see reservations.' : (e.message ?? 'Could not load reservations'));
    }
  }, []);

  // Search as the user types, a moment after they stop.
  useEffect(() => {
    const timer = setTimeout(() => load(view, query), query ? 350 : 0);
    return () => clearTimeout(timer);
  }, [view, query, load]);

  // Coming back from a booking (after a check-in, say): show what changed, for the
  // filter and search the user has now (a ref, so this never reloads stale ones).
  const current = useRef({ view, query });
  current.current = { view, query };
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      load(current.current.view, current.current.query);
    }, [load]),
  );

  async function more() {
    if (!page) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({ view, q: query.trim(), offset: String(page.rows.length) });
      const next = await api<Page>(`/staff/bookings?${params}`);
      setPage({ ...next, rows: [...page.rows, ...next.rows] });
    } catch (e: any) {
      setError(e.message ?? 'Could not load more');
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <Screen>
      <Header
        title="Reservations"
        subtitle="Every booking made through NEXUS."
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff-home'))}
      />

      <Field
        label="Search"
        placeholder="Guest name, email or reservation number"
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel="Search reservations"
      />

      <View style={styles.views}>
        {VIEWS.map((v) => (
          <Chip
            key={v.key}
            label={view === v.key && page ? `${v.label} ${page.total}` : v.label}
            tone="info"
            selected={view === v.key}
            onPress={() => setView(v.key)}
          />
        ))}
      </View>

      {error && <Banner text={error} />}
      {!page && !error && <Text style={styles.muted}>Loading…</Text>}
      {page && page.rows.length === 0 && (
        <Text style={[styles.muted, { marginTop: 16 }]}>
          {query.trim() ? 'No reservation matches that search.' : 'No reservations here.'}
        </Text>
      )}

      <View style={{ gap: 10, marginTop: 14 }}>
        {page?.rows.map((r) => <Row key={r.booking_id} r={r} />)}
      </View>

      {page && page.rows.length < page.total && (
        <View style={{ marginTop: 14 }}>
          <Button
            kind="ghost"
            label={loadingMore ? 'Loading…' : `Show more (${page.total - page.rows.length} left)`}
            disabled={loadingMore}
            onPress={more}
          />
        </View>
      )}
    </Screen>
  );
}

function Row({ r }: { r: BookingRow }) {
  const s = STATUS[r.status] ?? { label: r.status, tone: 'neutral' as const };
  return (
    <Pressable
      style={styles.row}
      onPress={() => router.push({ pathname: '/reservation', params: { id: r.booking_id } })}
      accessibilityRole="button"
      accessibilityLabel={`${r.guest_name}, ${s.label}, ${roomLine(r)}, ${stayLine(r)}`}
    >
      <View style={styles.rowTop}>
        <Text style={styles.name} numberOfLines={1}>
          {r.guest_name}
        </Text>
        <Chip label={s.label} tone={s.tone} />
      </View>
      <Text style={styles.line}>{roomLine(r)}</Text>
      <Text style={styles.line}>{stayLine(r)}</Text>
      <View style={styles.rowBottom}>
        <Text style={styles.muted} numberOfLines={1}>
          {r.reservation ?? 'No Apaleo reservation'}
        </Text>
        {r.total_cents != null && r.currency && (
          <Text style={styles.total}>{money(r.total_cents / 100, r.currency)}</Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  views: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  muted: { color: brand.muted, fontSize: 13, fontFamily: font.regular, flexShrink: 1 },
  row: {
    backgroundColor: brand.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: brand.border,
    padding: 14,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, color: brand.text, fontSize: 16, fontFamily: font.semibold },
  line: { color: brand.text, fontSize: 14, fontFamily: font.regular, marginTop: 4 },
  rowBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 8,
  },
  total: { color: brand.text, fontSize: 15, fontFamily: font.heading },
});
