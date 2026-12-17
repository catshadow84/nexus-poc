import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { api } from '@/lib/api';
import { brand, font } from '@/lib/brand';
import { prettyDate } from '@/lib/dates';
import { getStaff, type StaffRole } from '@/lib/session';
import { Banner, Button, Chip, Field, Header, Screen, ago } from '@/components/ui';
import { Legend, Pill, RoomMap, type Cell, type Grid, type Look } from '@/components/room-map';
import { Empty, Section, StatRow, StatTile, WorkRow, ops } from '@/components/ops-ui';
import { StaffBell } from '@/components/staff-bell';

type IssueStatus = 'open' | 'in_progress' | 'resolved';
type Issue = {
  id: string;
  room_id: string;
  title: string;
  details: string;
  status: IssueStatus;
  reported_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

const LOOK: Record<IssueStatus, Look> = {
  open: { label: 'Open', short: 'Open', color: brand.danger },
  in_progress: { label: 'In progress', short: 'Working', color: brand.amber },
  resolved: { label: 'Resolved', short: 'Done', color: brand.ok },
};
const STATUSES: IssueStatus[] = ['open', 'in_progress', 'resolved'];
const NEXT: Record<IssueStatus, { status: IssueStatus; label: string; primary?: boolean }[]> = {
  open: [
    { status: 'in_progress', label: 'Start work' },
    { status: 'resolved', label: 'Resolve', primary: true },
  ],
  in_progress: [
    { status: 'resolved', label: 'Resolve', primary: true },
    { status: 'open', label: 'Back to open' },
  ],
  resolved: [{ status: 'open', label: 'Reopen' }],
};
/** Common problems, one tap to fill in the title. */
const QUICK = [
  'AC not cooling',
  'Water leak',
  'Light not working',
  'Door lock problem',
  'TV or speaker not working',
  'Blocked drain',
];

type Filter = 'todo' | IssueStatus;

export default function MaintenanceScreen() {
  const { room_id } = useLocalSearchParams<{ room_id?: string }>();
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [grid, setGrid] = useState<Grid | null>(null);
  const [role, setRole] = useState<StaffRole | null>(null);
  const [filter, setFilter] = useState<Filter>('todo');
  const [roomFilter, setRoomFilter] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(Boolean(room_id));
  const [room, setRoom] = useState('');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cells = grid ? grid.floors.flatMap((f) => f.rooms) : [];
  const numberOf = (id: string) => cells.find((c) => c.room_id === id)?.number ?? id.replace(/^room/, '');

  const load = useCallback(async () => {
    try {
      const [list, g] = await Promise.all([
        api<Issue[]>('/maintenance/issues?status=all'),
        api<Grid>('/staff/rooms'),
      ]);
      setIssues(list);
      setGrid(g);
      setError(null);
    } catch (e: any) {
      if (e.status === 401) {
        router.replace('/signin');
        return;
      }
      setError(e.status === 403 ? 'Your role cannot see this screen.' : (e.message ?? 'Could not load issues'));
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

  // Opened from a room ("Report an issue" on a room): fill in its number once the rooms load.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !room_id || !grid) return;
    prefilled.current = true;
    const n = grid.floors.flatMap((f) => f.rooms).find((c) => c.room_id === room_id)?.number;
    if (n) setRoom(n);
  }, [room_id, grid]);

  function startReport(number = '') {
    setRoom(number);
    setTitle('');
    setDetails('');
    setFormError(null);
    setFormOpen(true);
  }

  async function report() {
    const cell = cells.find((c) => c.number === room.trim());
    if (!cell) {
      setFormError('Enter a room number from the hotel, for example 203.');
      return;
    }
    if (title.trim().length < 3) {
      setFormError('Say what is wrong in a few words, or pick one of the common problems.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await api('/maintenance/issues', {
        method: 'POST',
        body: { room_id: cell.room_id, title: title.trim(), details: details.trim() },
      });
      setTitle('');
      setDetails('');
      setRoom('');
      setFormOpen(false);
      await load();
    } catch (e: any) {
      setFormError(e.message ?? 'Could not report the issue');
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(issue: Issue, status: IssueStatus) {
    setError(null);
    try {
      await api(`/maintenance/issues/${issue.id}`, { method: 'PATCH', body: { status } });
      await load();
    } catch (e: any) {
      setError(e.message ?? 'Could not change the issue');
    }
  }

  function openRoom(c: Cell) {
    setRoomFilter(roomFilter === c.room_id ? null : c.room_id);
    setFilter('todo');
  }

  const canManage = role === 'maintenance' || role === 'front_desk' || role === 'manager';
  const all = issues ?? [];
  const count = (s: IssueStatus) => all.filter((i) => i.status === s).length;
  const shown = all
    .filter((i) => (filter === 'todo' ? i.status !== 'resolved' : i.status === filter))
    .filter((i) => !roomFilter || i.room_id === roomFilter)
    .sort(
      (a, b) =>
        STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) ||
        b.created_at.localeCompare(a.created_at),
    );
  const listTitle = filter === 'todo' ? 'To fix' : LOOK[filter].label;

  return (
    <Screen>
      <Header
        title="Maintenance"
        right={<StaffBell />}
        subtitle={grid ? `Today, ${prettyDate(grid.day)} · updates every 15 seconds` : undefined}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff-home'))}
      />

      {error && <Banner text={error} />}
      {!issues && !error && <Text style={{ color: brand.muted }}>Loading issues…</Text>}

      {issues && grid && (
        <>
          <StatRow>
            {STATUSES.map((s) => (
              <StatTile
                key={s}
                n={count(s)}
                label={LOOK[s].label}
                color={LOOK[s].color}
                selected={filter === s}
                onPress={() => setFilter(filter === s ? 'todo' : s)}
              />
            ))}
          </StatRow>

          {formOpen ? (
            <View style={ops.panel}>
              <View style={ops.top}>
                <Text style={ops.title}>Report an issue</Text>
                <Pressable onPress={() => setFormOpen(false)} accessibilityRole="button">
                  <Text style={styles.link}>Close</Text>
                </Pressable>
              </View>
              <Field
                label="Room number"
                value={room}
                onChangeText={setRoom}
                placeholder="203"
                keyboardType="number-pad"
                maxLength={3}
              />
              <Text style={styles.label}>What is wrong?</Text>
              <View style={styles.quick}>
                {QUICK.map((q) => (
                  <Chip
                    key={q}
                    label={q}
                    tone="info"
                    selected={title === q}
                    onPress={() => setTitle(title === q ? '' : q)}
                  />
                ))}
              </View>
              <Field label="Or describe it" value={title} onChangeText={setTitle} placeholder="Shower drain blocked" />
              <Field
                label="Details (optional)"
                value={details}
                onChangeText={setDetails}
                placeholder="Where exactly, since when, anything tried"
                multiline
              />
              {formError && <Banner text={formError} />}
              <View style={{ marginTop: 12 }}>
                <Button label={busy ? 'Sending…' : 'Send report'} onPress={report} disabled={busy} />
              </View>
            </View>
          ) : (
            <View style={{ marginTop: 12 }}>
              <Button label="Report an issue" onPress={() => startReport()} />
            </View>
          )}

          <View style={ops.panel}>
            <View style={[ops.top, { marginBottom: 10 }]}>
              <Text style={ops.title}>Floors</Text>
              <Text style={ops.sub}>Tap a room to see its issues</Text>
            </View>
            <RoomMap grid={grid} lens="issues" compact onOpen={openRoom} />
            <View style={{ marginTop: 10 }}>
              <Legend lens="issues" />
            </View>
          </View>

          <Section
            title={roomFilter ? `${listTitle} · Room ${numberOf(roomFilter)}` : listTitle}
            note={`${shown.length} issue${shown.length === 1 ? '' : 's'}`}
          />
          {roomFilter && (
            <View style={styles.roomBar}>
              <Button small kind="ghost" label="Show all rooms" onPress={() => setRoomFilter(null)} />
              <Button
                small
                kind="ghost"
                label={`Report one in Room ${numberOf(roomFilter)}`}
                onPress={() => startReport(numberOf(roomFilter))}
              />
            </View>
          )}
          {shown.length === 0 && (
            <Empty
              text={
                filter === 'todo'
                  ? roomFilter
                    ? 'Nothing to fix in this room.'
                    : 'Nothing to fix. Every room is in order.'
                  : 'No issues in this state.'
              }
            />
          )}

          {shown.map((issue) => (
            <WorkRow key={issue.id} color={LOOK[issue.status].color}>
              <View style={ops.top}>
                <Text style={[ops.title, { flex: 1 }]}>{issue.title}</Text>
                <Pill look={LOOK[issue.status]} />
              </View>
              <Text style={ops.note}>Room {numberOf(issue.room_id)}</Text>
              <Text style={ops.sub}>
                Reported {ago(issue.created_at)}
                {issue.reported_by ? ` by ${issue.reported_by}` : ''}
                {issue.status !== 'open' && issue.updated_by
                  ? ` · ${issue.status === 'resolved' ? 'resolved' : 'updated'} ${ago(issue.updated_at)} by ${issue.updated_by}`
                  : ''}
              </Text>
              {issue.details ? <Text style={[ops.sub, { color: brand.text }]}>{issue.details}</Text> : null}
              {canManage && (
                <View style={ops.actions}>
                  {NEXT[issue.status].map((next) => (
                    <Button
                      key={next.status}
                      small
                      kind={next.primary ? 'primary' : 'ghost'}
                      label={next.label}
                      onPress={() => changeStatus(issue, next.status)}
                    />
                  ))}
                </View>
              )}
            </WorkRow>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  link: { color: brand.info, fontSize: 14, fontFamily: font.semibold },
  label: { color: brand.muted, fontSize: 13, fontFamily: font.semibold, marginTop: 14, marginBottom: 6 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roomBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
});
