import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { api } from '@/lib/api';
import { brand, font } from '@/lib/brand';
import { prettyDate } from '@/lib/dates';
import { getStaff, type StaffRole } from '@/lib/session';
import { Banner, Chip, Header, Screen } from '@/components/ui';
import {
  Legend,
  LENSES,
  lensFor,
  RoomMap,
  RoomSheet,
  type Cell,
  type Grid,
  type Lens,
} from '@/components/room-map';
import { StaffBell } from '@/components/staff-bell';

type Filter = 'all' | 'occupied' | 'arriving' | 'departing' | 'open' | 'dirty' | 'issues';

function matches(c: Cell, f: Filter): boolean {
  switch (f) {
    case 'all':
      return true;
    case 'occupied':
      return c.status === 'occupied';
    case 'arriving':
      return c.status === 'arriving' || c.status === 'booked';
    case 'departing':
      return c.departing || c.status === 'departed';
    case 'open':
      return c.status === 'free' || c.status === 'departed' || c.status === 'canceled';
    case 'dirty':
      return c.clean_state === 'dirty' || c.clean_state === 'cleaning';
    case 'issues':
      return c.open_issues > 0;
  }
}

export default function RoomGridScreen() {
  const [role, setRole] = useState<StaffRole | null>(null);
  const [lens, setLens] = useState<Lens>('bookings');
  const [grid, setGrid] = useState<Grid | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<Cell | null>(null);
  const lensChosen = useRef(false); // start on the role's own view, once

  const load = useCallback(async () => {
    try {
      setGrid(await api<Grid>('/staff/rooms'));
      setError(null);
    } catch (e: any) {
      if (e.status === 401) {
        router.replace('/signin');
        return;
      }
      setError(e.status === 403 ? 'Your role cannot see the room grid.' : (e.message ?? 'Could not load rooms'));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      getStaff().then((s) => {
        if (!s) {
          router.replace('/signin');
          return;
        }
        setRole(s.role);
        if (!lensChosen.current) {
          lensChosen.current = true;
          setLens(lensFor(s.role));
        }
      });
      load();
      const timer = setInterval(load, 30000);
      return () => clearInterval(timer);
    }, [load]),
  );

  const cells = grid ? grid.floors.flatMap((f) => f.rooms) : [];
  const count = (f: Filter) => cells.filter((c) => matches(c, f)).length;
  const FILTERS: { key: Filter; label: string; tone: 'neutral' | 'info' | 'warn' | 'ok' | 'danger' }[] = [
    { key: 'all', label: `All ${cells.length}`, tone: 'neutral' },
    { key: 'occupied', label: `Checked in ${count('occupied')}`, tone: 'info' },
    { key: 'arriving', label: `Arriving ${count('arriving')}`, tone: 'warn' },
    { key: 'departing', label: `Leaving ${count('departing')}`, tone: 'warn' },
    { key: 'open', label: `Open ${count('open')}`, tone: 'ok' },
    { key: 'dirty', label: `To clean ${count('dirty')}`, tone: 'danger' },
    { key: 'issues', label: `Issues ${count('issues')}`, tone: 'danger' },
  ];
  const manager = role === 'manager';

  return (
    <Screen>
      <Header
        title="Rooms"
        right={<StaffBell />}
        subtitle={grid ? `Today, ${prettyDate(grid.day)} · updates every 30 seconds` : undefined}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff-home'))}
      />
      {error && <Banner text={error} />}
      {!grid && !error && <Text style={{ color: brand.muted }}>Loading rooms…</Text>}

      {grid && role && (
        <>
          {manager && (
            <View style={styles.row}>
              <Text style={styles.label}>Colour by</Text>
              {LENSES.map((l) => (
                <Chip
                  key={l.key}
                  label={l.label}
                  tone="info"
                  selected={lens === l.key}
                  onPress={() => setLens(l.key)}
                />
              ))}
            </View>
          )}

          <View style={[styles.row, { marginTop: 12 }]}>
            {FILTERS.map((f) => (
              <Chip
                key={f.key}
                label={f.label}
                tone={f.tone}
                selected={filter === f.key}
                onPress={() => setFilter(f.key)}
              />
            ))}
          </View>

          <View style={{ marginTop: 14, marginBottom: 8 }}>
            <Legend lens={lens} extras={manager} />
          </View>

          <RoomMap
            grid={grid}
            lens={lens}
            showExtras={manager}
            filter={(c) => matches(c, filter)}
            onOpen={setOpen}
          />
        </>
      )}

      {role && <RoomSheet c={open} role={role} onClose={() => setOpen(null)} onChanged={load} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  label: { color: brand.muted, fontSize: 13, fontFamily: font.semibold, marginRight: 2 },
});
