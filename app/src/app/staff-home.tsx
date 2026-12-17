import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { api } from '@/lib/api';
import { brand, font, ROLE_LABEL } from '@/lib/brand';
import { prettyDate } from '@/lib/dates';
import { clearToken, getStaff, type StaffRole, type StaffSession } from '@/lib/session';
import { Banner, Button, Chip, Header, Screen, layout, roomLabel } from '@/components/ui';
import {
  counts,
  Legend as MapLegend,
  LENSES,
  lensFor,
  RoomMap,
  RoomSheet,
  type Cell,
  type Grid,
  type Lens,
} from '@/components/room-map';
import { StaffBell } from '@/components/staff-bell';

type Item = { title: string; text: string; href: string };

const FRONT: Item = { title: 'Front desk', text: 'Arrivals, departures, check-in and check-out', href: '/staff' };
const BOOKINGS: Item = { title: 'Reservations', text: 'Search every booking: upcoming, in house, past', href: '/reservations' };
const GRID: Item = { title: 'Room grid', text: 'All 40 rooms by floor: who is in, cleaning, issues', href: '/room-grid' };
const ROOMS: Item = { title: 'Housekeeping', text: 'Which rooms are dirty, being cleaned or ready', href: '/housekeeping' };
const ISSUES: Item = { title: 'Maintenance issues', text: 'Report and track problems in rooms', href: '/maintenance' };
const CONTROLS: Item = { title: 'Room controls', text: 'Lights, air conditioning, music and the door', href: '/?controls=1' };
const ENERGY: Item = { title: 'Energy savings', text: 'What eco mode at check-out saves', href: '/energy' };
const TEAM: Item = { title: 'Team', text: 'Staff accounts and roles', href: '/team' };

const MENU: Record<StaffRole, Item[]> = {
  front_desk: [FRONT, BOOKINGS, GRID, ROOMS, ISSUES, CONTROLS],
  housekeeping: [ROOMS, GRID, ISSUES],
  maintenance: [ISSUES, GRID, CONTROLS],
  manager: [FRONT, BOOKINGS, GRID, ROOMS, ISSUES, CONTROLS, ENERGY, TEAM],
};

/** What GET /staff/today returns (server/dashboard.py). */
type Row = {
  booking_id: string;
  status: string;
  room_id: string;
  guest_name: string;
  arrival: string | null;
  departure: string | null;
};
type Today = {
  day: string;
  rooms_total: number;
  arrivals: { total: number; arrived: number; rows: Row[] };
  departures: { total: number; left: number; rows: Row[] };
  in_house: number;
  tonight: { rooms_booked: number; occupancy_pct: number };
  housekeeping: { dirty: number; cleaning: number; clean: number; inspected: number };
  open_issues: number;
};

const sees = (role: StaffRole) => role === 'front_desk' || role === 'manager';

export default function StaffHomeScreen() {
  const [staff, setStaffState] = useState<StaffSession | null>(null);
  const [today, setToday] = useState<Today | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setToday(await api<Today>('/staff/today'));
      setError(null);
    } catch (e: any) {
      setError(e.message ?? 'Could not load today.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      getStaff().then((s) => {
        if (!live) return;
        if (!s) {
          router.replace('/signin');
          return;
        }
        setStaffState(s);
        if (sees(s.role)) load();
      });
      return () => {
        live = false;
      };
    }, [load]),
  );

  async function signOut() {
    try {
      await api('/staff/logout', { method: 'POST' });
    } catch {
      // signing out locally is enough if the server cannot be reached
    }
    await clearToken();
    router.replace('/signin');
  }

  if (!staff) return <Screen><Text style={{ color: brand.muted }}>Loading…</Text></Screen>;

  const first = staff.name.split(' ')[0];
  const subtitle = today ? `${ROLE_LABEL[staff.role]} · Today, ${prettyDate(today.day)}` : ROLE_LABEL[staff.role];

  return (
    <Screen>
      <Header title={`Hi, ${first}`} subtitle={subtitle} right={<StaffBell />} />

      {sees(staff.role) && (
        <>
          {error && <Banner text={error} />}
          {!today && !error && <Text style={{ color: brand.muted }}>Loading today…</Text>}
          {today && <Dashboard t={today} onRefresh={load} />}
        </>
      )}

      <RoomsPanel role={staff.role} />

      <Text style={styles.section}>{sees(staff.role) ? 'Go to' : 'Your work'}</Text>
      <View style={styles.grid}>
        {MENU[staff.role].map((item) => (
          <Pressable
            key={item.title}
            style={styles.tile}
            accessibilityRole="button"
            onPress={() => router.push(item.href as Href)}
          >
            <Text style={styles.tileTitle}>{item.title}</Text>
            <Text style={styles.tileText}>{item.text}</Text>
          </Pressable>
        ))}
      </View>
      <View style={layout.gap}>
        <Button label="Sign out" kind="ghost" onPress={signOut} />
      </View>
    </Screen>
  );
}

function Dashboard({ t, onRefresh }: { t: Today; onRefresh: () => void }) {
  const hk = t.housekeeping;
  const ready = hk.clean + hk.inspected;
  return (
    <View style={{ gap: 14, marginBottom: 8 }}>
      {/* ---- NUMBERS ---- */}
      <View style={styles.stats}>
        <Stat
          label="Arrivals"
          value={String(t.arrivals.total)}
          note={t.arrivals.total ? `${t.arrivals.arrived} checked in` : 'None today'}
          href="/staff"
        />
        <Stat
          label="Departures"
          value={String(t.departures.total)}
          note={t.departures.total ? `${t.departures.left} checked out` : 'None today'}
          href="/staff"
        />
        <Stat label="In house" value={String(t.in_house)} note="guests checked in" href="/staff" />
        <Stat
          label="Tonight"
          value={`${t.tonight.occupancy_pct}%`}
          note={`${t.tonight.rooms_booked} of ${t.rooms_total} rooms booked`}
          href="/room-grid"
        />
      </View>

      {/* ---- ROOMS AND ISSUES ---- */}
      <View style={styles.stats}>
        <Pressable
          style={[styles.panel, { flexBasis: 320 }]}
          onPress={() => router.push('/housekeeping')}
          accessibilityRole="button"
          accessibilityLabel={`Housekeeping: ${hk.dirty} dirty, ${hk.cleaning} being cleaned, ${ready} ready`}
        >
          <Text style={styles.panelTitle}>Housekeeping</Text>
          <View style={styles.bar}>
            {hk.dirty > 0 && <View style={{ flex: hk.dirty, backgroundColor: brand.danger }} />}
            {hk.cleaning > 0 && <View style={{ flex: hk.cleaning, backgroundColor: brand.warn }} />}
            {ready > 0 && <View style={{ flex: ready, backgroundColor: brand.ok }} />}
          </View>
          <View style={styles.legend}>
            <Legend color={brand.danger} label={`${hk.dirty} dirty`} />
            <Legend color={brand.warn} label={`${hk.cleaning} cleaning`} />
            <Legend color={brand.ok} label={`${ready} ready`} />
          </View>
        </Pressable>
        <Pressable
          style={[styles.panel, { flexBasis: 200 }]}
          onPress={() => router.push('/maintenance')}
          accessibilityRole="button"
        >
          <Text style={styles.panelTitle}>Maintenance</Text>
          <Text style={[styles.statValue, t.open_issues > 0 && { color: brand.danger }]}>
            {t.open_issues}
          </Text>
          <Text style={styles.statNote}>open issue{t.open_issues === 1 ? '' : 's'}</Text>
        </Pressable>
      </View>

      {/* ---- WHO ---- */}
      <View style={styles.stats}>
        <People
          title="Arriving today"
          empty="No arrivals today."
          rows={t.arrivals.rows}
          more={t.arrivals.total - t.arrivals.rows.length}
        />
        <People
          title="Leaving today"
          empty="No departures today."
          rows={t.departures.rows}
          more={t.departures.total - t.departures.rows.length}
        />
      </View>

      <View style={{ alignSelf: 'flex-start' }}>
        <Button small kind="ghost" label="Refresh" onPress={onRefresh} />
      </View>
    </View>
  );
}

/** Every room by floor, coloured for this role's work (managers can switch). */
function RoomsPanel({ role }: { role: StaffRole }) {
  const [grid, setGrid] = useState<Grid | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lens, setLens] = useState<Lens>(lensFor(role));
  const [open, setOpen] = useState<Cell | null>(null);

  const load = useCallback(async () => {
    try {
      setGrid(await api<Grid>('/staff/rooms'));
      setError(null);
    } catch (e: any) {
      setError(e.message ?? 'Could not load the rooms.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, 30000);
      return () => clearInterval(timer);
    }, [load]),
  );

  const manager = role === 'manager';
  const title =
    lens === 'cleaning' ? 'Rooms · cleaning' : lens === 'issues' ? 'Rooms · issues' : 'Rooms · tonight';

  return (
    <View style={[styles.panel, { marginTop: 14 }]}>
      <View style={styles.panelHead}>
        <Text style={[styles.panelTitle, { marginBottom: 0 }]}>{title}</Text>
        <Pressable onPress={() => router.push('/room-grid')} accessibilityRole="link">
          <Text style={styles.link}>Full view ›</Text>
        </Pressable>
      </View>

      {manager && (
        <View style={styles.lenses}>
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

      {error && <Banner text={error} />}
      {!grid && !error && <Text style={styles.statNote}>Loading rooms…</Text>}
      {grid && (
        <>
          <View style={styles.countRow}>
            {counts(grid, lens)
              .filter((x) => x.n > 0)
              .map((x) => (
                <Text key={x.look.label} style={styles.countText}>
                  <Text style={{ color: x.look.color, fontFamily: font.heading }}>{x.n}</Text>{' '}
                  {x.look.label}
                </Text>
              ))}
          </View>
          <RoomMap grid={grid} lens={lens} compact showExtras={manager} onOpen={setOpen} />
          <View style={{ marginTop: 12 }}>
            <MapLegend lens={lens} extras={manager} />
          </View>
        </>
      )}
      <RoomSheet c={open} role={role} onClose={() => setOpen(null)} onChanged={load} />
    </View>
  );
}

function Stat({ label, value, note, href }: { label: string; value: string; note: string; href?: string }) {
  const body = (
    <>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statNote}>{note}</Text>
    </>
  );
  return href ? (
    <Pressable
      style={styles.stat}
      onPress={() => router.push(href as Href)}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}, ${note}`}
    >
      {body}
    </Pressable>
  ) : (
    <View style={styles.stat} accessibilityLabel={`${label}: ${value}, ${note}`}>
      {body}
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
      <Text style={styles.statNote}>{label}</Text>
    </View>
  );
}

const STATUS: Record<string, { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' }> = {
  RESERVED: { label: 'Expected', tone: 'warn' },
  CHECKED_IN: { label: 'In house', tone: 'ok' },
  CHECKED_OUT: { label: 'Left', tone: 'neutral' },
};

function People({ title, empty, rows, more }: { title: string; empty: string; rows: Row[]; more: number }) {
  return (
    <View style={[styles.panel, { flexBasis: 320 }]}>
      <Text style={styles.panelTitle}>{title}</Text>
      {rows.length === 0 && <Text style={styles.statNote}>{empty}</Text>}
      {rows.map((r) => {
        const s = STATUS[r.status] ?? { label: r.status, tone: 'neutral' as const };
        return (
          <Pressable
            key={r.booking_id}
            style={styles.person}
            onPress={() => router.push({ pathname: '/reservation', params: { id: r.booking_id } })}
            accessibilityRole="button"
            accessibilityLabel={`${r.guest_name}, ${roomLabel(r.room_id)}, ${s.label}`}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.personName} numberOfLines={1}>
                {r.guest_name}
              </Text>
              <Text style={styles.statNote}>{roomLabel(r.room_id)}</Text>
            </View>
            <Chip label={s.label} tone={s.tone} />
          </Pressable>
        );
      })}
      {(more > 0 || rows.length > 0) && (
        <Pressable onPress={() => router.push('/staff')} accessibilityRole="link" style={{ marginTop: 10 }}>
          <Text style={styles.link}>{more > 0 ? `${more} more at the front desk ›` : 'Open the front desk ›'}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stat: {
    flexGrow: 1,
    flexBasis: 150,
    backgroundColor: brand.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: brand.border,
    padding: 16,
  },
  statLabel: { color: brand.muted, fontSize: 13, fontFamily: font.semibold, letterSpacing: 0.3 },
  statValue: { color: brand.text, fontSize: 30, fontFamily: font.display, marginTop: 4 },
  statNote: { color: brand.muted, fontSize: 13, fontFamily: font.regular, marginTop: 2 },
  panel: {
    flexGrow: 1,
    backgroundColor: brand.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: brand.border,
    padding: 16,
  },
  panelTitle: { color: brand.text, fontSize: 16, fontFamily: font.heading, marginBottom: 10 },
  bar: {
    flexDirection: 'row',
    height: 12,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: brand.surfaceSoft,
  },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 10 },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: brand.border,
  },
  personName: { color: brand.text, fontSize: 15, fontFamily: font.semibold },
  link: { color: brand.info, fontSize: 14, fontFamily: font.semibold },
  panelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  lenses: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  countRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginBottom: 12 },
  countText: { color: brand.muted, fontSize: 13, fontFamily: font.regular },
  section: { color: brand.text, fontSize: 18, fontFamily: font.heading, marginTop: 18, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: {
    flexGrow: 1,
    flexBasis: 280,
    backgroundColor: brand.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: brand.border,
    padding: 18,
    minHeight: 100,
  },
  tileTitle: { color: brand.text, fontSize: 18, fontWeight: '700' },
  tileText: { color: brand.muted, marginTop: 6, lineHeight: 20 },
});
