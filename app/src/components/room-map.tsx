import { useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { Alert, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { api } from '@/lib/api';
import { brand, font } from '@/lib/brand';
import { nightsBetween, prettyDate } from '@/lib/dates';
import type { StaffRole } from '@/lib/session';
import { Button } from '@/components/ui';

/** What GET /staff/rooms returns (server/dashboard.py, room_grid). */
export type Status = 'occupied' | 'arriving' | 'booked' | 'departed' | 'canceled' | 'free';
export type Clean = 'dirty' | 'cleaning' | 'clean' | 'inspected';
export type Cell = {
  room_id: string;
  number: string;
  room_type: string;
  clean_state: Clean;
  open_issues: number;
  status: Status;
  departing: boolean;
  // only the front desk and managers get the guest
  guest: { booking_id: string; guest_name: string; arrival: string | null; departure: string | null } | null;
  next_arrival: string | null;
};
export type Grid = {
  day: string;
  floors: { floor: number; rooms: Cell[] }[];
  summary: Record<Status | 'departing', number>;
};

/**
 * What the colours mean. Each role gets the view that fits its work:
 * the front desk sees bookings, housekeeping sees cleaning, maintenance sees
 * issues. Managers can switch between them.
 */
export type Lens = 'bookings' | 'cleaning' | 'issues';

export const LENSES: { key: Lens; label: string }[] = [
  { key: 'bookings', label: 'Bookings' },
  { key: 'cleaning', label: 'Cleaning' },
  { key: 'issues', label: 'Issues' },
];

export function lensFor(role: StaffRole): Lens {
  if (role === 'housekeeping') return 'cleaning';
  if (role === 'maintenance') return 'issues';
  return 'bookings';
}

export type Look = { label: string; short: string; color: string };

export const STATUS: Record<Status, Look> = {
  occupied: { label: 'Checked in', short: 'In', color: brand.info },
  arriving: { label: 'Arriving today', short: 'Due', color: brand.amber },
  booked: { label: 'Reserved, not here yet', short: 'Late', color: '#8A5CC2' },
  departed: { label: 'Checked out today', short: 'Out', color: '#7A8794' },
  canceled: { label: 'Canceled for tonight', short: 'Canc.', color: brand.danger },
  free: { label: 'Open', short: 'Open', color: brand.ok },
};

export const CLEAN: Record<Clean, Look> = {
  dirty: { label: 'Dirty', short: 'Dirty', color: brand.danger },
  cleaning: { label: 'Being cleaned', short: 'Cleaning', color: brand.amber },
  clean: { label: 'Clean', short: 'Clean', color: brand.ok },
  inspected: { label: 'Inspected', short: 'Checked', color: brand.info },
};

const NO_ISSUE: Look = { label: 'No open issues', short: 'OK', color: '#AEB9C4' };
const ISSUE: Look = { label: 'Open issue', short: 'Issue', color: brand.danger };

/** The colour and label of a room under a lens. */
export function look(c: Cell, lens: Lens): Look {
  if (lens === 'cleaning') return CLEAN[c.clean_state] ?? CLEAN.clean;
  if (lens === 'issues') return c.open_issues > 0 ? ISSUE : NO_ISSUE;
  return STATUS[c.status] ?? STATUS.free;
}

export function legend(lens: Lens): Look[] {
  if (lens === 'cleaning') return Object.values(CLEAN);
  if (lens === 'issues') return [ISSUE, NO_ISSUE];
  return Object.values(STATUS);
}

/** "#12805C" → a light tint of it for a tile's background. */
export function tint(hex: string) {
  return `${hex}22`;
}

/** The rooms, floor by floor, coloured for the lens. */
export function RoomMap({
  grid,
  lens,
  compact = false,
  showExtras = false,
  filter,
  onOpen,
}: {
  grid: Grid;
  lens: Lens;
  compact?: boolean;
  /** managers: also a cleaning dot and the issue count on every tile */
  showExtras?: boolean;
  filter?: (c: Cell) => boolean;
  onOpen: (c: Cell) => void;
}) {
  // Compact tiles share a row evenly: a floor of 10 rooms is one row when there is
  // room and two rows of 5 otherwise, never a lone room on a second row. The row is
  // measured, so this holds on any screen.
  const [rowWidth, setRowWidth] = useState(0);
  const GAP = 6;
  const perRow = rowWidth >= 10 * 50 + 9 * GAP ? 10 : 5;
  const tileWidth = rowWidth ? Math.floor((rowWidth - GAP * (perRow - 1)) / perRow) : 0;
  const share = tileWidth ? { width: Math.min(tileWidth, 96) } : { width: 52 };
  const measure = (e: LayoutChangeEvent) => {
    const w = Math.floor(e.nativeEvent.layout.width);
    if (w && w !== rowWidth) setRowWidth(w);
  };
  const floors = grid.floors
    .map((f) => ({ ...f, rooms: filter ? f.rooms.filter(filter) : f.rooms }))
    .filter((f) => f.rooms.length);
  if (!floors.length) {
    return <Text style={[styles.small, { marginTop: 12 }]}>No rooms match.</Text>;
  }
  return (
    <View style={{ gap: compact ? 10 : 16 }}>
      {floors.map(({ floor, rooms }) => (
        <View key={floor} style={compact ? styles.floorRow : undefined}>
          <Text style={compact ? styles.floorTag : styles.floorTitle}>
            {compact ? `F${floor}` : `Floor ${floor}`}
          </Text>
          <View
            style={[styles.tiles, compact && { flex: 1, gap: GAP }]}
            onLayout={compact ? measure : undefined}
          >
            {rooms.map((c) => (
              <Tile
                key={c.room_id}
                c={c}
                lens={lens}
                compact={compact}
                showExtras={showExtras}
                style={compact ? share : undefined}
                onPress={() => onOpen(c)}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function Tile({
  c,
  lens,
  compact,
  showExtras,
  style,
  onPress,
}: {
  c: Cell;
  lens: Lens;
  compact: boolean;
  showExtras: boolean;
  style?: object;
  onPress: () => void;
}) {
  const l = look(c, lens);
  const clean = CLEAN[c.clean_state] ?? CLEAN.clean;
  // Under the cleaning and issue lenses, still say whether someone is in the room.
  const who =
    lens === 'bookings'
      ? null
      : c.status === 'occupied'
        ? c.departing
          ? 'Leaving'
          : 'Guest in'
        : c.status === 'arriving' || c.status === 'booked'
          ? 'Due'
          : null;
  const second =
    lens === 'bookings'
      ? c.departing
        ? 'Leaves'
        : !compact && c.guest
          ? c.guest.guest_name.split(' ')[0]
          : l.short
      : lens === 'issues' && c.open_issues > 1
        ? `${c.open_issues} issues`
        : l.short;
  const a11y = [
    `Room ${c.number}`,
    c.room_type,
    STATUS[c.status]?.label,
    c.departing ? 'leaving today' : null,
    clean.label,
    c.open_issues ? `${c.open_issues} open issue${c.open_issues === 1 ? '' : 's'}` : null,
    c.guest?.guest_name,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={[
        compact ? styles.chipTile : styles.tile,
        { backgroundColor: tint(l.color), borderColor: l.color },
        style,
      ]}
    >
      <View style={styles.tileTop}>
        <Text style={[compact ? styles.chipNumber : styles.tileNumber]}>{c.number}</Text>
        {showExtras && lens !== 'cleaning' && (
          <View style={[compact ? styles.cornerDot : styles.dot, { backgroundColor: clean.color }]} />
        )}
      </View>
      <Text style={[compact ? styles.chipLabel : styles.tileLabel, { color: l.color }]} numberOfLines={1}>
        {second}
      </Text>
      {!compact && <Text style={styles.tileType} numberOfLines={1}>{c.room_type}</Text>}
      {(who || (showExtras && lens !== 'issues' && c.open_issues > 0)) && (
        <Text style={compact ? styles.chipExtra : styles.tileExtra} numberOfLines={1}>
          {who}
          {who && showExtras && lens !== 'issues' && c.open_issues > 0 ? ' · ' : ''}
          {showExtras && lens !== 'issues' && c.open_issues > 0 ? `⚠ ${c.open_issues}` : ''}
        </Text>
      )}
    </Pressable>
  );
}

export function Legend({ lens, extras = false }: { lens: Lens; extras?: boolean }) {
  return (
    <View style={styles.legend}>
      {legend(lens).map((l) => (
        <View key={l.label} style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: tint(l.color), borderColor: l.color }]} />
          <Text style={styles.small}>{l.label}</Text>
        </View>
      ))}
      {extras && lens !== 'cleaning' && <Text style={styles.small}>· dot = cleaning</Text>}
      {extras && lens !== 'issues' && <Text style={styles.small}>· ⚠ = open issue</Text>}
    </View>
  );
}

/** Counts for the lens, in legend order: "12 Checked in · 3 Arriving today …". */
export function counts(grid: Grid, lens: Lens): { look: Look; n: number }[] {
  const cells = grid.floors.flatMap((f) => f.rooms);
  return legend(lens).map((l) => ({ look: l, n: cells.filter((c) => look(c, lens) === l).length }));
}

/** A room's details, with what this role can do there. */
export function RoomSheet({
  c,
  role,
  onClose,
  onChanged,
}: {
  c: Cell | null;
  role: StaffRole;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const desk = role === 'front_desk' || role === 'manager';
  const cleans = desk || role === 'housekeeping';

  function go(href: Href) {
    onClose();
    router.push(href);
  }

  async function setClean(state: Clean) {
    if (!c) return;
    setBusy(true);
    try {
      await api(`/housekeeping/rooms/${c.room_id}/status`, { method: 'POST', body: { state } });
      onChanged();
      onClose();
    } catch (e: any) {
      Alert.alert('That did not work', e.message ?? 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  const nights =
    c?.guest?.arrival && c.guest.departure ? nightsBetween(c.guest.arrival, c.guest.departure) : null;
  const status = c ? STATUS[c.status] ?? STATUS.free : null;
  const clean = c ? CLEAN[c.clean_state] ?? CLEAN.clean : null;

  return (
    <Modal visible={c != null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close">
        {c && status && clean && (
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={styles.sheetTitle}>Room {c.number}</Text>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
                <Text style={{ color: brand.muted, fontSize: 22 }}>×</Text>
              </Pressable>
            </View>
            <Text style={styles.small}>{c.room_type}</Text>

            <View style={styles.chips}>
              <Pill look={c.departing ? { ...status, label: 'Leaving today' } : status} />
              <Pill look={clean} />
              {c.open_issues > 0 && (
                <Pill look={{ ...ISSUE, label: `${c.open_issues} open issue${c.open_issues === 1 ? '' : 's'}` }} />
              )}
            </View>

            {c.guest && (
              <View style={styles.guestBox}>
                <Text style={styles.guestName}>{c.guest.guest_name}</Text>
                {c.guest.arrival && c.guest.departure && (
                  <Text style={styles.small}>
                    {prettyDate(c.guest.arrival)} → {prettyDate(c.guest.departure)}
                    {nights != null ? ` · ${nights} night${nights === 1 ? '' : 's'}` : ''}
                  </Text>
                )}
              </View>
            )}
            {(c.status === 'free' || c.status === 'departed' || c.status === 'canceled') && (
              <Text style={[styles.small, { marginTop: 12 }]}>
                {c.next_arrival ? `Next arrival ${prettyDate(c.next_arrival)}.` : 'No upcoming reservations.'}
              </Text>
            )}

            <View style={{ gap: 8, marginTop: 16 }}>
              {desk && c.guest && (
                <Button
                  label="Open the reservation"
                  onPress={() => go({ pathname: '/reservation', params: { id: c.guest!.booking_id } })}
                />
              )}
              {cleans && (
                <View style={styles.cleanRow}>
                  {c.clean_state !== 'cleaning' && c.clean_state !== 'clean' && c.clean_state !== 'inspected' && (
                    <Button small kind="ghost" label="Start cleaning" disabled={busy} onPress={() => setClean('cleaning')} />
                  )}
                  {(c.clean_state === 'dirty' || c.clean_state === 'cleaning') && (
                    <Button small label="Mark clean" disabled={busy} onPress={() => setClean('clean')} />
                  )}
                  {desk && c.clean_state === 'clean' && (
                    <Button small kind="ghost" label="Mark inspected" disabled={busy} onPress={() => setClean('inspected')} />
                  )}
                  {desk && c.clean_state !== 'dirty' && (
                    <Button small kind="ghost" label="Mark dirty" disabled={busy} onPress={() => setClean('dirty')} />
                  )}
                </View>
              )}
              {role !== 'housekeeping' && (
                <Button
                  kind="ghost"
                  label="Room controls"
                  onPress={() => go({ pathname: '/', params: { controls: '1', room: c.room_id } })}
                />
              )}
              <Button
                kind="ghost"
                label={c.open_issues > 0 ? 'Issues and reporting' : 'Report an issue'}
                onPress={() => go({ pathname: '/maintenance', params: { room_id: c.room_id } })}
              />
            </View>
          </Pressable>
        )}
      </Pressable>
    </Modal>
  );
}

export function Pill({ look: l }: { look: Look }) {
  return (
    <View style={[styles.pill, { backgroundColor: tint(l.color), borderColor: l.color }]}>
      <Text style={[styles.pillText, { color: brand.text }]}>{l.label}</Text>
    </View>
  );
}

// In a browser window the sheet is a box in the middle instead of rising from the bottom edge.
const web = Platform.OS === 'web';

const styles = StyleSheet.create({
  small: { color: brand.muted, fontSize: 13, fontFamily: font.regular },
  floorTitle: { color: brand.text, fontSize: 16, fontFamily: font.heading, marginBottom: 8 },
  floorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  floorTag: {
    width: 26,
    color: brand.muted,
    fontSize: 12,
    fontFamily: font.semibold,
    paddingTop: 12,
  },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    width: 104,
    minHeight: 88,
    borderRadius: 12,
    borderWidth: 1.5,
    padding: 10,
  },
  chipTile: {
    minHeight: 50,
    borderRadius: 10,
    borderWidth: 1.5,
    paddingHorizontal: 6,
    paddingVertical: 5,
  },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileNumber: { color: brand.text, fontSize: 18, fontFamily: font.heading },
  chipNumber: { color: brand.text, fontSize: 14, fontFamily: font.heading },
  tileLabel: { fontSize: 13, fontFamily: font.semibold, marginTop: 4 },
  chipLabel: { fontSize: 10, fontFamily: font.semibold, marginTop: 1 },
  tileType: { color: brand.muted, fontSize: 12, fontFamily: font.regular, marginTop: 2 },
  tileExtra: { color: brand.text, fontSize: 12, fontFamily: font.semibold, marginTop: 2 },
  chipExtra: { color: brand.text, fontSize: 9, fontFamily: font.semibold, marginTop: 1 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  cornerDot: { position: 'absolute', top: -1, right: -2, width: 7, height: 7, borderRadius: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatch: { width: 12, height: 12, borderRadius: 3, borderWidth: 1.5 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,35,56,0.45)',
    justifyContent: web ? 'center' : 'flex-end',
    padding: web ? 16 : 0,
  },
  sheet: {
    backgroundColor: brand.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomLeftRadius: web ? 20 : 0,
    borderBottomRightRadius: web ? 20 : 0,
    padding: 20,
    paddingBottom: web ? 20 : 32,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  sheetTitle: { color: brand.text, fontSize: 22, fontFamily: font.display },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  pill: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 12, fontFamily: font.semibold },
  guestBox: { marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: brand.surfaceSoft },
  guestName: { color: brand.text, fontSize: 16, fontFamily: font.semibold },
  cleanRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
