import { useCallback, useState } from 'react';
import { api } from '@/lib/api';
import { prettyDate } from '@/lib/dates';
import { getStaff, type StaffRole } from '@/lib/session';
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
import { DeskPage, Problem, useDeskData } from '@/site/desk';

const FILTERS: [string, (c: Cell) => boolean][] = [
  ['All', () => true],
  ['Checked in', (c) => c.status === 'occupied'],
  ['Arriving', (c) => c.status === 'arriving' || c.status === 'booked'],
  ['Leaving', (c) => c.departing || c.status === 'departed'],
  ['Open', (c) => ['free', 'departed', 'canceled'].includes(c.status)],
  ['To clean', (c) => c.clean_state === 'dirty' || c.clean_state === 'cleaning'],
  ['Issues', (c) => c.open_issues > 0],
];

export default function RoomGridPage() {
  const get = useCallback(async () => {
    const [grid, staff] = await Promise.all([api<Grid>('/staff/rooms'), getStaff()]);
    return { grid, role: staff?.role ?? ('front_desk' as StaffRole) };
  }, []);
  const { data, error, reload } = useDeskData(get, 30000);
  const [chosen, setChosen] = useState<Lens | null>(null);
  const [filter, setFilter] = useState(0);
  const [open, setOpen] = useState<Cell | null>(null);

  const cells = data ? data.grid.floors.flatMap((f) => f.rooms) : [];
  const manager = data?.role === 'manager';
  const lens = chosen ?? (data ? lensFor(data.role) : 'bookings');

  return (
    <DeskPage title="Room grid" sub={data ? `${prettyDate(data.grid.day)}, updated every 30 seconds` : undefined}>
      <Problem text={error} />
      {!data && !error && <p role="status">Loading the rooms…</p>}
      {data && (
        <>
          <div className="desk-bar" role="group" aria-label="Show">
            {FILTERS.map(([label, test], i) => (
              <button
                key={label}
                type="button"
                className="pill"
                aria-pressed={filter === i}
                onClick={() => setFilter(i)}
              >
                {label} {cells.filter(test).length}
              </button>
            ))}
            {manager && (
              <label className="desk-pick">
                Colour by
                <select value={lens} onChange={(e) => setChosen(e.target.value as Lens)}>
                  {LENSES.map((l) => (
                    <option key={l.key} value={l.key}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <section>
            <RoomMap
              grid={data.grid}
              lens={lens}
              showExtras={manager}
              filter={FILTERS[filter][1]}
              onOpen={setOpen}
            />
            <div className="desk-legend">
              <Legend lens={lens} extras={manager} />
            </div>
          </section>
          <RoomSheet c={open} role={data.role} onClose={() => setOpen(null)} onChanged={reload} />
        </>
      )}
    </DeskPage>
  );
}
