import { useCallback, useState } from 'react';
import { api } from '@/lib/api';
import { prettyDate } from '@/lib/dates';
import { getStaff, type StaffSession } from '@/lib/session';
import type { Today, TodayRow } from '@/lib/staff-work';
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
import { roomLabel } from '@/components/ui';
import { BookingTag, DeskPage, Problem, useDeskData } from '@/site/desk';
import { A } from '@/site/link';

/** Today at the hotel. The desk sees guests and numbers; everyone sees the rooms. */
export default function StaffHomePage() {
  const get = useCallback(async () => {
    const staff = await getStaff();
    if (!staff) throw Object.assign(new Error('Please sign in.'), { status: 401 });
    const desk = staff.role === 'front_desk' || staff.role === 'manager';
    const [grid, today] = await Promise.all([
      api<Grid>('/staff/rooms'),
      desk ? api<Today>('/staff/today') : null,
    ]);
    return { staff, grid, today };
  }, []);
  const { data, error, reload } = useDeskData<{
    staff: StaffSession;
    grid: Grid;
    today: Today | null;
  }>(get, 30000);

  return (
    <DeskPage title="Today" sub={data ? prettyDate(data.grid.day) : undefined}>
      <Problem text={error} />
      {!data && !error && <p role="status">Loading today…</p>}
      {data?.today && <Numbers t={data.today} />}
      {data && (
        <div className={data.today ? 'desk-cols' : undefined}>
          <Rooms grid={data.grid} staff={data.staff} reload={reload} />
          {data.today && (
            <div>
              <People title="Arriving today" empty="No arrivals today." group={data.today.arrivals} />
              <People title="Leaving today" empty="No departures today." group={data.today.departures} />
            </div>
          )}
        </div>
      )}
    </DeskPage>
  );
}

function Numbers({ t }: { t: Today }) {
  const toClean = t.housekeeping.dirty + t.housekeeping.cleaning;
  const list = [
    ['/staff', 'Arrivals', t.arrivals.total, `${t.arrivals.arrived} checked in`],
    ['/staff', 'Departures', t.departures.total, `${t.departures.left} checked out`],
    ['/reservations?view=in_house', 'In house', t.in_house, 'stays checked in'],
    [
      '/room-grid',
      'Tonight',
      `${t.tonight.occupancy_pct}%`,
      `${t.tonight.rooms_booked} of ${t.rooms_total} rooms`,
    ],
    ['/housekeeping', 'To clean', toClean, `${t.rooms_total - toClean} rooms ready`],
    ['/maintenance', 'Open issues', t.open_issues, 'to fix'],
  ] as const;
  return (
    <ul className="numbers">
      {list.map(([href, label, n, note]) => (
        <li key={label}>
          <A href={href}>
            <span>{label}</span>
            <strong>{n}</strong>
            <span>{note}</span>
          </A>
        </li>
      ))}
    </ul>
  );
}

function Rooms(p: { grid: Grid; staff: StaffSession; reload: () => void }) {
  const [lens, setLens] = useState<Lens>(lensFor(p.staff.role));
  const [open, setOpen] = useState<Cell | null>(null);
  const manager = p.staff.role === 'manager';
  return (
    <section>
      <div className="desk-bar">
        <h2>Rooms</h2>
        {manager &&
          LENSES.map((l) => (
            <button
              key={l.key}
              type="button"
              className="pill"
              aria-pressed={lens === l.key}
              onClick={() => setLens(l.key)}
            >
              {l.label}
            </button>
          ))}
        <A href="/room-grid" className="text-link">
          Full view
        </A>
      </div>
      <RoomMap grid={p.grid} lens={lens} compact showExtras={manager} onOpen={setOpen} />
      <div className="desk-legend">
        <Legend lens={lens} extras={manager} />
      </div>
      <RoomSheet c={open} role={p.staff.role} onClose={() => setOpen(null)} onChanged={p.reload} />
    </section>
  );
}

function People(p: { title: string; empty: string; group: { total: number; rows: TodayRow[] } }) {
  const more = p.group.total - p.group.rows.length;
  return (
    <section>
      <h2>{p.title}</h2>
      {p.group.total === 0 && <p className="room-line">{p.empty}</p>}
      <ul className="trip-list">
        {p.group.rows.map((r) => (
          <li key={r.booking_id}>
            <A href={`/reservation?id=${r.booking_id}`}>
              <span>
                <strong>{r.guest_name}</strong>
                {roomLabel(r.room_id)}
              </span>
              <BookingTag status={r.status} />
            </A>
          </li>
        ))}
      </ul>
      {more > 0 && (
        <A href="/staff" className="text-link">
          {more} more at the front desk
        </A>
      )}
    </section>
  );
}
