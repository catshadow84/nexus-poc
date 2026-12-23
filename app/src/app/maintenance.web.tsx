import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { api } from '@/lib/api';
import { prettyDate } from '@/lib/dates';
import { getStaff } from '@/lib/session';
import {
  ISSUE_LOOK,
  ISSUE_NEXT,
  ISSUE_STATUSES,
  QUICK_ISSUES,
  type Issue,
  type IssueStatus,
} from '@/lib/staff-work';
import { Legend, RoomMap, type Grid } from '@/components/room-map';
import { ago } from '@/components/ui';
import { DeskPage, Dot, Problem, Table, useDeskAction, useDeskData } from '@/site/desk';

type Filter = 'todo' | IssueStatus;
const inList = (i: Issue, f: Filter) => (f === 'todo' ? i.status !== 'resolved' : i.status === f);

export default function MaintenancePage() {
  const { room_id } = useLocalSearchParams<{ room_id?: string }>();
  const get = useCallback(async () => {
    const [issues, grid, staff] = await Promise.all([
      api<Issue[]>('/maintenance/issues?status=all'),
      api<Grid>('/staff/rooms'),
      getStaff(),
    ]);
    return { issues, grid, role: staff?.role };
  }, []);
  const { data, error, reload } = useDeskData(get, 15000);
  const { busy, failed, act } = useDeskAction(reload);
  const [filter, setFilter] = useState<Filter>('todo');
  const [room, setRoom] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);

  // Opened from a room: its issues first, ready to report one more.
  useEffect(() => {
    if (room_id) setRoom(room_id);
  }, [room_id]);

  const cells = data ? data.grid.floors.flatMap((f) => f.rooms) : [];
  const numberOf = (id: string) => cells.find((c) => c.room_id === id)?.number ?? id;
  const here = (data?.issues ?? []).filter((i) => !room || i.room_id === room);
  const shown = here
    .filter((i) => inList(i, filter))
    .sort(
      (a, b) =>
        ISSUE_STATUSES.indexOf(a.status) - ISSUE_STATUSES.indexOf(b.status) ||
        b.created_at.localeCompare(a.created_at),
    );
  const canFix = data?.role === 'maintenance' || data?.role === 'front_desk' || data?.role === 'manager';

  return (
    <DeskPage
      title="Maintenance"
      sub={data ? `${prettyDate(data.grid.day)}, updated every 15 seconds` : undefined}
    >
      <Problem text={failed ?? error} />
      {!data && !error && <p role="status">Loading the issues…</p>}
      {data && (
        <>
          <section>
            <RoomMap
              grid={data.grid}
              lens="issues"
              compact
              onOpen={(c) => setRoom(room === c.room_id ? null : c.room_id)}
            />
            <div className="desk-legend">
              <Legend lens="issues" />
            </div>
          </section>
          <section>
            <div className="desk-bar">
              {(['todo', ...ISSUE_STATUSES] as Filter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  className="pill"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                >
                  {f === 'todo' ? 'To fix' : ISSUE_LOOK[f].label} {here.filter((i) => inList(i, f)).length}
                </button>
              ))}
              <label className="desk-pick">
                Room
                <select value={room ?? ''} onChange={(e) => setRoom(e.target.value || null)}>
                  <option value="">All rooms</option>
                  {cells.map((c) => (
                    <option key={c.room_id} value={c.room_id}>
                      {c.number}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn desk-end" onClick={() => setReporting(true)}>
                Report an issue
              </button>
            </div>
            {shown.length === 0 ? (
              <p className="room-line">
                {filter === 'todo'
                  ? `Nothing to fix${room ? ` in Room ${numberOf(room)}` : ''}.`
                  : 'No issues in this state.'}
              </p>
            ) : (
              <Table
                label="Issues"
                heads={['Issue', 'Room', 'State', 'Reported', ...(canFix ? ['Next step'] : [])]}
              >
                {shown.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <strong>{i.title}</strong>
                      {i.details && <small>{i.details}</small>}
                    </td>
                    <td>Room {numberOf(i.room_id)}</td>
                    <td>
                      <Dot color={ISSUE_LOOK[i.status].color}>{ISSUE_LOOK[i.status].label}</Dot>
                      {i.status !== 'open' && i.updated_by && (
                        <small>
                          {ago(i.updated_at)} by {i.updated_by}
                        </small>
                      )}
                    </td>
                    <td>
                      {ago(i.created_at)}
                      {i.reported_by && <small>by {i.reported_by}</small>}
                    </td>
                    {canFix && (
                      <td>
                        <div className="acts">
                          {ISSUE_NEXT[i.status].map((n) => (
                            <button
                              key={n.status}
                              type="button"
                              className={n.primary ? 'btn' : 'pill'}
                              disabled={busy}
                              onClick={() =>
                                act(() =>
                                  api(`/maintenance/issues/${i.id}`, {
                                    method: 'PATCH',
                                    body: { status: n.status },
                                  }),
                                )
                              }
                            >
                              {n.label}
                            </button>
                          ))}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </Table>
            )}
          </section>
          {reporting && (
            <Report grid={data.grid} room={room} onClose={() => setReporting(false)} onSent={reload} />
          )}
        </>
      )}
    </DeskPage>
  );
}

function Report(p: { grid: Grid; room: string | null; onClose: () => void; onSent: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [room, setRoom] = useState(p.room ?? '');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!room) return setError('Choose the room.');
    if (title.trim().length < 3) return setError('Say what is wrong in a few words.');
    setBusy(true);
    setError(null);
    try {
      await api('/maintenance/issues', {
        method: 'POST',
        body: { room_id: room, title: title.trim(), details: details.trim() },
      });
      p.onSent();
      p.onClose();
    } catch (err: any) {
      setError(err.message ?? 'Could not send the report. Please try again.');
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="ask form-box" aria-labelledby={`${id}-h`} onClose={p.onClose}>
      <h2 id={`${id}-h`}>Report an issue</h2>
      <form onSubmit={send}>
        <p className="field">
          <label htmlFor={`${id}-room`}>Room</label>
          <select id={`${id}-room`} value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">Choose a room</option>
            {p.grid.floors.map((f) => (
              <optgroup key={f.floor} label={`Floor ${f.floor}`}>
                {f.rooms.map((c) => (
                  <option key={c.room_id} value={c.room_id}>
                    {c.number}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </p>
        <p className="field">
          <label htmlFor={`${id}-title`}>What is wrong?</label>
          <input
            id={`${id}-title`}
            list={`${id}-common`}
            value={title}
            autoComplete="off"
            onChange={(e) => setTitle(e.target.value)}
          />
        </p>
        <datalist id={`${id}-common`}>
          {QUICK_ISSUES.map((q) => (
            <option key={q} value={q} />
          ))}
        </datalist>
        <p className="field">
          <label htmlFor={`${id}-more`}>Details (optional)</label>
          <textarea id={`${id}-more`} rows={3} value={details} onChange={(e) => setDetails(e.target.value)} />
        </p>
        {error && (
          <p className="wrong" role="alert">
            {error}
          </p>
        )}
        <div>
          <button type="button" className="pill" onClick={p.onClose}>
            Close
          </button>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? 'Sending…' : 'Send report'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
