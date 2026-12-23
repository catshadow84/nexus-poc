import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/brand';
import type { StaffRole } from '@/lib/session';
import { DeskPage, Problem, Table, useDeskAction, useDeskData } from '@/site/desk';

type Account = { id: string; username: string; name: string; role: StaffRole; active: boolean };

export default function TeamPage() {
  const get = useCallback(() => api<Account[]>('/staff/accounts'), []);
  const { data, error, reload } = useDeskData(get);
  const { busy, failed, act } = useDeskAction(reload);
  const [adding, setAdding] = useState(false);

  return (
    <DeskPage title="Team" sub="Staff accounts and what each person can do.">
      <Problem text={failed ?? error} />
      {!data && !error && <p role="status">Loading the team…</p>}
      {data && (
        <>
          <div className="desk-bar">
            <button type="button" className="btn" onClick={() => setAdding(true)}>
              Add a person
            </button>
          </div>
          <section>
            <Table label="Team" heads={['Name', 'Username', 'Role', 'Account', 'Change']}>
              {data.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.name}</strong>
                  </td>
                  <td>{a.username}</td>
                  <td>{ROLE_LABEL[a.role]}</td>
                  <td>{a.active ? 'Active' : 'Deactivated'}</td>
                  <td>
                    <div className="acts">
                      <button
                        type="button"
                        className="pill"
                        aria-label={`${a.active ? 'Deactivate' : 'Reactivate'} ${a.name}`}
                        disabled={busy}
                        onClick={() =>
                          act(() =>
                            api(`/staff/accounts/${a.id}`, { method: 'PATCH', body: { active: !a.active } }),
                          )
                        }
                      >
                        {a.active ? 'Deactivate' : 'Reactivate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          </section>
          {adding && <AddPerson onClose={() => setAdding(false)} onAdded={reload} />}
        </>
      )}
    </DeskPage>
  );
}

function AddPerson(p: { onClose: () => void; onAdded: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [form, setForm] = useState({ name: '', username: '', role: 'front_desk', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });

  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api('/staff/accounts', {
        method: 'POST',
        body: { ...form, name: form.name.trim(), username: form.username.trim() },
      });
      p.onAdded();
      p.onClose();
    } catch (err: any) {
      setError(err.message ?? 'Could not create the account.');
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="ask form-box" aria-labelledby={`${id}-h`} onClose={p.onClose}>
      <h2 id={`${id}-h`}>Add a person</h2>
      <form onSubmit={create}>
        <p className="field">
          <label htmlFor={`${id}-n`}>Full name</label>
          <input id={`${id}-n`} required autoComplete="off" value={form.name} onChange={set('name')} />
        </p>
        <p className="field">
          <label htmlFor={`${id}-u`}>Username, letters and digits only</label>
          <input
            id={`${id}-u`}
            required
            autoComplete="off"
            autoCapitalize="none"
            value={form.username}
            onChange={set('username')}
          />
        </p>
        <p className="field">
          <label htmlFor={`${id}-r`}>Role</label>
          <select id={`${id}-r`} value={form.role} onChange={set('role')}>
            {Object.entries(ROLE_LABEL).map(([role, label]) => (
              <option key={role} value={role}>
                {label}
              </option>
            ))}
          </select>
        </p>
        <p className="field">
          <label htmlFor={`${id}-p`}>Password, at least 10 characters</label>
          <input
            id={`${id}-p`}
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            value={form.password}
            onChange={set('password')}
          />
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
            {busy ? 'Creating…' : 'Create account'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
