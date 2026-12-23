import { useCallback, useState } from 'react';
import { api } from '@/lib/api';
import { prettyDate } from '@/lib/dates';
import { getStaff } from '@/lib/session';
import { situation, type Touch } from '@/lib/staff-work';
import {
  CLEAN,
  Legend,
  RoomMap,
  RoomSheet,
  type Cell,
  type Clean,
  type Grid,
} from '@/components/room-map';
import { ago } from '@/components/ui';
import { DeskPage, Dot, Problem, Table, useDeskAction, useDeskData } from '@/site/desk';
import { A } from '@/site/link';

type Filter = 'todo' | Clean;
const STATES: Clean[] = ['dirty', 'cleaning', 'clean', 'inspected'];
const inList = (c: Cell, f: Filter) =>
  f === 'todo' ? c.clean_state === 'dirty' || c.clean_state === 'cleaning' : c.clean_state === f;

export default function HousekeepingPage() {
  const get = useCallback(async () => {
    const [grid, hk, staff] = await Promise.all([
      api<Grid>('/staff/rooms'),
      api<{ rooms: Touch[] }>('/housekeeping/rooms'),
      getStaff(),
    ]);
    return { grid, role: staff?.role, touch: new Map(hk.rooms.map((r) => [r.room_id, r])) };
  }, []);
  const { data, error, reload } = useDeskData(get, 15000);
  const { busy, failed, act } = useDeskAction(reload);
  const [filter, setFilter] = useState<Filter>('todo');
  const [open, setOpen] = useState<Cell | null>(null);

  const cells = data ? data.grid.floors.flatMap((f) => f.rooms) : [];
  const supervisor = data?.role === 'front_desk' || data?.role === 'manager';
  const rooms = cells
    .filter((c) => inList(c, filter))
    .sort(
      (a, b) =>
        situation(a).rank - situation(b).rank ||
        (a.clean_state === 'cleaning' ? 0 : 1) - (b.clean_state === 'cleaning' ? 0 : 1) ||
        a.number.localeCompare(b.number),
    );
  const set = (c: Cell, state: Clean) =>
    act(() => api(`/housekeeping/rooms/${c.room_id}/status`, { method: 'POST', body: { state } }));

  return (
    <DeskPage
      title="Housekeeping"
      sub={data ? `${prettyDate(data.grid.day)}, updated every 15 seconds` : undefined}
    >
      <Problem text={failed ?? error} />
      {!data && !error && <p role="status">Loading the rooms…</p>}
      {data && (
        <>
          <section>
            <RoomMap grid={data.grid} lens="cleaning" compact onOpen={setOpen} />
            <div className="desk-legend">
              <Legend lens="cleaning" />
            </div>
          </section>
          <section>
            <div className="desk-bar" role="group" aria-label="Show">
              {(['todo', ...STATES] as Filter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  className="pill"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                >
                  {f === 'todo' ? 'To do' : CLEAN[f].label} {cells.filter((c) => inList(c, f)).length}
                </button>
              ))}
            </div>
            {rooms.length === 0 ? (
              <p className="room-line">
                {filter === 'todo' ? 'Every room is clean.' : 'No rooms in this state.'}
              </p>
            ) : (
              <Table label="Rooms" heads={['Room', 'State', 'Guest', 'Last change', 'Next step']}>
                {rooms.map((c) => {
                  const t = data.touch.get(c.room_id);
                  return (
                    <tr key={c.room_id}>
                      <td>
                        <strong>Room {c.number}</strong>
                        <small>{c.room_type}</small>
                      </td>
                      <td>
                        <Dot color={CLEAN[c.clean_state].color}>{CLEAN[c.clean_state].label}</Dot>
                      </td>
                      <td>
                        {situation(c).text}
                        {c.open_issues > 0 && (
                          <small>
                            {c.open_issues} open issue{c.open_issues === 1 ? '' : 's'}
                          </small>
                        )}
                      </td>
                      <td>
                        {t?.updated_at ? ago(t.updated_at) : 'None yet'}
                        {t?.updated_at && t.updated_by && <small>by {t.updated_by}</small>}
                      </td>
                      <td>
                        <div className="acts">
                          {(c.clean_state === 'dirty' || c.clean_state === 'cleaning') && (
                            <button
                              type="button"
                              className="btn"
                              disabled={busy}
                              onClick={() => set(c, 'clean')}
                            >
                              Mark clean
                            </button>
                          )}
                          {c.clean_state === 'dirty' && (
                            <button
                              type="button"
                              className="pill"
                              disabled={busy}
                              onClick={() => set(c, 'cleaning')}
                            >
                              Start cleaning
                            </button>
                          )}
                          {supervisor && c.clean_state === 'clean' && (
                            <button
                              type="button"
                              className="btn"
                              disabled={busy}
                              onClick={() => set(c, 'inspected')}
                            >
                              Mark inspected
                            </button>
                          )}
                          {supervisor && c.clean_state !== 'dirty' && (
                            <button
                              type="button"
                              className="pill"
                              disabled={busy}
                              onClick={() => set(c, 'dirty')}
                            >
                              Mark dirty
                            </button>
                          )}
                          <A href={`/maintenance?room_id=${c.room_id}`} className="pill">
                            Report issue
                          </A>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </section>
          {data.role && (
            <RoomSheet c={open} role={data.role} onClose={() => setOpen(null)} onChanged={reload} />
          )}
        </>
      )}
    </DeskPage>
  );
}
