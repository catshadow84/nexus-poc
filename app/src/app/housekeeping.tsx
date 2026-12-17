import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { api } from '@/lib/api';
import { brand } from '@/lib/brand';
import { prettyDate } from '@/lib/dates';
import { getStaff, type StaffRole } from '@/lib/session';
import { Banner, Button, Header, Screen, ago } from '@/components/ui';
import {
  CLEAN,
  Legend,
  Pill,
  RoomMap,
  RoomSheet,
  type Cell,
  type Clean,
  type Grid,
} from '@/components/room-map';
import { Empty, Section, StatRow, StatTile, WorkRow, ops } from '@/components/ops-ui';
import { StaffBell } from '@/components/staff-bell';

/** Who last touched each room, from GET /housekeeping/rooms. */
type Touch = { room_id: string; updated_at: string | null; updated_by: string | null };

type Filter = 'todo' | Clean;
const STATES: Clean[] = ['dirty', 'cleaning', 'clean', 'inspected'];

/** What the guest situation means for cleaning, most urgent first. */
function situation(c: Cell): { rank: number; text: string } {
  if (c.status === 'arriving' || c.status === 'booked') {
    return { rank: 0, text: 'Guest arriving today: clean this first' };
  }
  if (c.status === 'occupied' && c.departing) {
    return { rank: 2, text: 'Guest leaves today: clean after checkout' };
  }
  if (c.status === 'occupied') return { rank: 3, text: 'Guest in: service when they are out' };
  if (c.status === 'departed') return { rank: 1, text: 'Guest checked out today: free to clean' };
  return { rank: 1, text: 'Empty: free to clean' };
}

export default function HousekeepingScreen() {
  const [grid, setGrid] = useState<Grid | null>(null);
  const [touch, setTouch] = useState<Record<string, Touch>>({});
  const [role, setRole] = useState<StaffRole | null>(null);
  const [filter, setFilter] = useState<Filter>('todo');
  const [open, setOpen] = useState<Cell | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyRoom, setBusyRoom] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [g, hk] = await Promise.all([
        api<Grid>('/staff/rooms'),
        api<{ rooms: Touch[] }>('/housekeeping/rooms'),
      ]);
      setGrid(g);
      setTouch(Object.fromEntries(hk.rooms.map((r) => [r.room_id, r])));
      setError(null);
    } catch (e: any) {
      if (e.status === 401) {
        router.replace('/signin');
        return;
      }
      setError(e.status === 403 ? 'Your role cannot see this screen.' : (e.message ?? 'Could not load rooms'));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      getStaff().then((s) => setRole(s?.role ?? null));
      load();
      const timer = setInterval(load, 15000);
      return () => clearInterval(timer);
    }, [load]),
  );

  async function changeState(roomId: string, state: Clean) {
    setBusyRoom(roomId);
    setError(null);
    try {
      await api(`/housekeeping/rooms/${roomId}/status`, { method: 'POST', body: { state } });
      await load();
    } catch (e: any) {
      setError(e.message ?? 'Could not change the room');
    } finally {
      setBusyRoom(null);
    }
  }

  const supervisor = role === 'front_desk' || role === 'manager';
  const cells = grid ? grid.floors.flatMap((f) => f.rooms) : [];
  const count = (s: Clean) => cells.filter((c) => c.clean_state === s).length;
  const rooms = cells
    .filter((c) =>
      filter === 'todo' ? c.clean_state === 'dirty' || c.clean_state === 'cleaning' : c.clean_state === filter,
    )
    .sort(
      (a, b) =>
        situation(a).rank - situation(b).rank ||
        (a.clean_state === 'cleaning' ? 0 : 1) - (b.clean_state === 'cleaning' ? 0 : 1) ||
        a.number.localeCompare(b.number),
    );
  const listTitle = filter === 'todo' ? 'To do' : CLEAN[filter].label;

  return (
    <Screen>
      <Header
        title="Housekeeping"
        right={<StaffBell />}
        subtitle={grid ? `Today, ${prettyDate(grid.day)} · updates every 15 seconds` : undefined}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff-home'))}
      />

      {error && <Banner text={error} />}
      {!grid && !error && <Text style={{ color: brand.muted }}>Loading rooms…</Text>}

      {grid && (
        <>
          <StatRow>
            {STATES.map((s) => (
              <StatTile
                key={s}
                n={count(s)}
                label={CLEAN[s].label}
                color={CLEAN[s].color}
                selected={filter === s}
                onPress={() => setFilter(filter === s ? 'todo' : s)}
              />
            ))}
          </StatRow>

          <View style={ops.panel}>
            <View style={[ops.top, { marginBottom: 10 }]}>
              <Text style={ops.title}>Floors</Text>
              <Text style={ops.sub}>Tap a room for details</Text>
            </View>
            <RoomMap grid={grid} lens="cleaning" compact onOpen={setOpen} />
            <View style={{ marginTop: 10 }}>
              <Legend lens="cleaning" />
            </View>
          </View>

          <Section
            title={listTitle}
            note={filter === 'todo' ? `${rooms.length} room${rooms.length === 1 ? '' : 's'}` : 'Tap the tile again for To do'}
          />
          {rooms.length === 0 && (
            <Empty text={filter === 'todo' ? 'Every room is clean. Nice work.' : 'No rooms in this state.'} />
          )}

          {rooms.map((c) => {
            const t = touch[c.room_id];
            const busy = busyRoom === c.room_id;
            return (
              <WorkRow key={c.room_id} color={CLEAN[c.clean_state].color}>
                <View style={ops.top}>
                  <Text style={ops.title}>
                    Room {c.number} <Text style={ops.sub}>· {c.room_type}</Text>
                  </Text>
                  <Pill look={CLEAN[c.clean_state]} />
                </View>
                <Text style={ops.note}>{situation(c).text}</Text>
                {(t?.updated_at || c.open_issues > 0) && (
                  <Text style={ops.sub}>
                    {t?.updated_at ? `Updated ${ago(t.updated_at)}${t.updated_by ? ` by ${t.updated_by}` : ''}` : ''}
                    {t?.updated_at && c.open_issues > 0 ? ' · ' : ''}
                    {c.open_issues > 0
                      ? `⚠ ${c.open_issues} open issue${c.open_issues > 1 ? 's' : ''}`
                      : ''}
                  </Text>
                )}
                <View style={ops.actions}>
                  {c.clean_state === 'dirty' && (
                    <Button
                      small
                      kind="ghost"
                      label="Start cleaning"
                      disabled={busy}
                      onPress={() => changeState(c.room_id, 'cleaning')}
                    />
                  )}
                  {(c.clean_state === 'dirty' || c.clean_state === 'cleaning') && (
                    <Button
                      small
                      label="Mark clean"
                      disabled={busy}
                      onPress={() => changeState(c.room_id, 'clean')}
                    />
                  )}
                  {supervisor && c.clean_state === 'clean' && (
                    <Button
                      small
                      label="Mark inspected"
                      disabled={busy}
                      onPress={() => changeState(c.room_id, 'inspected')}
                    />
                  )}
                  {supervisor && c.clean_state !== 'dirty' && (
                    <Button
                      small
                      kind="ghost"
                      label="Mark dirty"
                      disabled={busy}
                      onPress={() => changeState(c.room_id, 'dirty')}
                    />
                  )}
                  <Button
                    small
                    kind="ghost"
                    label="Report issue"
                    onPress={() => router.push(`/maintenance?room_id=${c.room_id}` as Href)}
                  />
                </View>
              </WorkRow>
            );
          })}
        </>
      )}

      {role && <RoomSheet c={open} role={role} onClose={() => setOpen(null)} onChanged={load} />}
    </Screen>
  );
}
