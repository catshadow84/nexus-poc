import { useCallback, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { api } from '@/lib/api';
import { brand, font } from '@/lib/brand';
import { nightsBetween, prettyDate } from '@/lib/dates';
import { Banner, Button, Chip, Header, Screen } from '@/components/ui';

/** What GET /staff/rooms returns (server/dashboard.py, room_grid). */
type Status = 'occupied' | 'arriving' | 'booked' | 'free';
type Clean = 'dirty' | 'cleaning' | 'clean' | 'inspected';
type Cell = {
  room_id: string;
  number: string;
  room_type: string;
  clean_state: Clean;
  open_issues: number;
  status: Status;
  departing: boolean;
  guest: { booking_id: string; guest_name: string; arrival: string | null; departure: string | null } | null;
  next_arrival: string | null;
};
type Grid = {
  day: string;
  floors: { floor: number; rooms: Cell[] }[];
  summary: Record<Status | 'departing', number>;
};

type Filter = 'all' | 'occupied' | 'arriving' | 'departing' | 'free' | 'dirty' | 'issues';

const STATUS: Record<Status, { label: string; color: string }> = {
  occupied: { label: 'Occupied', color: brand.info },
  arriving: { label: 'Arriving', color: brand.amber },
  booked: { label: 'Booked, not here yet', color: brand.amber },
  free: { label: 'Free', color: brand.ok },
};

const CLEAN: Record<Clean, { label: string; color: string }> = {
  dirty: { label: 'Dirty', color: brand.danger },
  cleaning: { label: 'Being cleaned', color: brand.warn },
  clean: { label: 'Clean', color: brand.ok },
  inspected: { label: 'Inspected', color: brand.ok },
};

function matches(c: Cell, f: Filter): boolean {
  switch (f) {
    case 'all':
      return true;
    case 'occupied':
      return c.status === 'occupied';
    case 'arriving':
      return c.status === 'arriving' || c.status === 'booked';
    case 'departing':
      return c.departing;
    case 'free':
      return c.status === 'free';
    case 'dirty':
      return c.clean_state === 'dirty' || c.clean_state === 'cleaning';
    case 'issues':
      return c.open_issues > 0;
  }
}

export default function RoomGridScreen() {
  const [grid, setGrid] = useState<Grid | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<Cell | null>(null);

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
      load();
      const timer = setInterval(load, 30000);
      return () => clearInterval(timer);
    }, [load]),
  );

  const cells = grid ? grid.floors.flatMap((f) => f.rooms) : [];
  const count = (f: Filter) => cells.filter((c) => matches(c, f)).length;
  const FILTERS: { key: Filter; label: string; tone: 'neutral' | 'info' | 'warn' | 'ok' | 'danger' }[] = [
    { key: 'all', label: `All ${cells.length}`, tone: 'neutral' },
    { key: 'occupied', label: `Occupied ${count('occupied')}`, tone: 'info' },
    { key: 'arriving', label: `Arriving ${count('arriving')}`, tone: 'warn' },
    { key: 'departing', label: `Leaving ${count('departing')}`, tone: 'warn' },
    { key: 'free', label: `Free ${count('free')}`, tone: 'ok' },
    { key: 'dirty', label: `To clean ${count('dirty')}`, tone: 'danger' },
    { key: 'issues', label: `Issues ${count('issues')}`, tone: 'danger' },
  ];

  return (
    <Screen>
      <Header
        title="Rooms"
        subtitle={grid ? `Today, ${prettyDate(grid.day)} · updates every 30 seconds` : undefined}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff-home'))}
      />
      {error && <Banner text={error} />}
      {!grid && !error && <Text style={{ color: brand.muted }}>Loading rooms…</Text>}

      {grid && (
        <>
          <View style={styles.filters}>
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

          <View style={styles.legend}>
            <Legend color={brand.info} label="Occupied" />
            <Legend color={brand.amber} label="Arriving" />
            <Legend color={brand.ok} label="Free" />
            <Text style={styles.legendText}>· dot = cleaning · ⚠ = open issue</Text>
          </View>

          {grid.floors.map(({ floor, rooms }) => {
            const shown = rooms.filter((c) => matches(c, filter));
            if (!shown.length) return null;
            return (
              <View key={floor} style={{ marginTop: 16 }}>
                <Text style={styles.floor}>Floor {floor}</Text>
                <View style={styles.tiles}>
                  {shown.map((c) => (
                    <Tile key={c.room_id} c={c} onPress={() => setOpen(c)} />
                  ))}
                </View>
              </View>
            );
          })}
          {cells.length > 0 && !cells.some((c) => matches(c, filter)) && (
            <Text style={[styles.legendText, { marginTop: 16 }]}>No rooms match this filter.</Text>
          )}
        </>
      )}

      <RoomSheet c={open} onClose={() => setOpen(null)} />
    </Screen>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function Tile({ c, onPress }: { c: Cell; onPress: () => void }) {
  const s = STATUS[c.status];
  const clean = CLEAN[c.clean_state] ?? CLEAN.clean;
  const label = [
    `Room ${c.number}`,
    c.room_type,
    s.label,
    c.departing ? 'leaving today' : null,
    clean.label,
    c.open_issues ? `${c.open_issues} open issue${c.open_issues === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Pressable
      onPress={onPress}
      style={[styles.tile, { borderTopColor: s.color }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.tileTop}>
        <Text style={styles.tileNumber}>{c.number}</Text>
        <View style={[styles.cleanDot, { backgroundColor: clean.color }]} />
      </View>
      <Text style={styles.tileType} numberOfLines={1}>
        {c.room_type}
      </Text>
      <Text style={[styles.tileStatus, { color: c.status === 'free' ? brand.muted : brand.text }]} numberOfLines={1}>
        {c.departing ? 'Leaving' : c.status === 'free' ? 'Free' : c.guest?.guest_name.split(' ')[0]}
      </Text>
      {c.open_issues > 0 && <Text style={styles.issue}>⚠ {c.open_issues}</Text>}
    </Pressable>
  );
}

function RoomSheet({ c, onClose }: { c: Cell | null; onClose: () => void }) {
  function go(href: Href) {
    onClose();
    router.push(href);
  }
  const nights =
    c?.guest?.arrival && c.guest.departure ? nightsBetween(c.guest.arrival, c.guest.departure) : null;
  return (
    <Modal visible={c != null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close">
        {c && (
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={styles.sheetTitle}>Room {c.number}</Text>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
                <Text style={{ color: brand.muted, fontSize: 22 }}>×</Text>
              </Pressable>
            </View>
            <Text style={styles.legendText}>{c.room_type}</Text>

            <View style={[styles.filters, { marginTop: 12 }]}>
              <Chip
                label={c.departing ? 'Leaving today' : STATUS[c.status].label}
                tone={c.status === 'free' ? 'ok' : c.status === 'occupied' ? 'info' : 'warn'}
              />
              <Chip
                label={(CLEAN[c.clean_state] ?? CLEAN.clean).label}
                tone={c.clean_state === 'dirty' ? 'danger' : c.clean_state === 'cleaning' ? 'warn' : 'ok'}
              />
              {c.open_issues > 0 && (
                <Chip label={`${c.open_issues} open issue${c.open_issues === 1 ? '' : 's'}`} tone="danger" />
              )}
            </View>

            {c.guest && (
              <View style={styles.guestBox}>
                <Text style={styles.guestName}>{c.guest.guest_name}</Text>
                {c.guest.arrival && c.guest.departure && (
                  <Text style={styles.legendText}>
                    {prettyDate(c.guest.arrival)} → {prettyDate(c.guest.departure)}
                    {nights != null ? ` · ${nights} night${nights === 1 ? '' : 's'}` : ''}
                  </Text>
                )}
              </View>
            )}
            {c.status === 'free' && (
              <Text style={[styles.legendText, { marginTop: 12 }]}>
                {c.next_arrival ? `Next arrival ${prettyDate(c.next_arrival)}.` : 'No upcoming reservations.'}
              </Text>
            )}

            <View style={{ gap: 8, marginTop: 16 }}>
              {c.guest && (
                <Button
                  label="Open the reservation"
                  onPress={() => go({ pathname: '/reservation', params: { id: c.guest!.booking_id } })}
                />
              )}
              <Button
                kind="ghost"
                label="Room controls"
                onPress={() => go({ pathname: '/', params: { controls: '1', room: c.room_id } })}
              />
              <Button kind="ghost" label="Housekeeping" onPress={() => go('/housekeeping')} />
              <Button
                kind="ghost"
                label="Report an issue"
                onPress={() => go({ pathname: '/maintenance', params: { room_id: c.room_id } })}
              />
            </View>
          </Pressable>
        )}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 14 },
  legendText: { color: brand.muted, fontSize: 13, fontFamily: font.regular },
  floor: { color: brand.text, fontSize: 16, fontFamily: font.heading, marginBottom: 8 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    width: 104,
    minHeight: 88,
    backgroundColor: brand.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: brand.border,
    borderTopWidth: 5,
    padding: 10,
  },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileNumber: { color: brand.text, fontSize: 18, fontFamily: font.heading },
  cleanDot: { width: 10, height: 10, borderRadius: 5 },
  tileType: { color: brand.muted, fontSize: 12, fontFamily: font.regular, marginTop: 2 },
  tileStatus: { fontSize: 13, fontFamily: font.semibold, marginTop: 4 },
  issue: { color: brand.danger, fontSize: 12, fontFamily: font.semibold, marginTop: 2 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,35,56,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: brand.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  sheetTitle: { color: brand.text, fontSize: 22, fontFamily: font.display },
  guestBox: {
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: brand.surfaceSoft,
  },
  guestName: { color: brand.text, fontSize: 16, fontFamily: font.semibold },
});
