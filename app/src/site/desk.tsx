import { useCallback, useRef, useState, type ReactNode } from 'react';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { prettyDate } from '@/lib/dates';
import { StaffBell } from '@/components/staff-bell';
import { roomLabel } from '@/components/ui';
import { Confirm } from '@/site/confirm';
import { A } from '@/site/link';

/** The frame of every staff page on the website: title, alerts, then the page. */
export function DeskPage(p: { title: string; sub?: string; children: ReactNode }) {
  const focused = useIsFocused();
  return (
    <div className="home">
      {focused && (
        <Head>
          <title>{`${p.title}, NEXUS staff`}</title>
        </Head>
      )}
      <main className="desk">
        <div className="desk-head">
          <div>
            <h1>{p.title}</h1>
            {p.sub && <p>{p.sub}</p>}
          </div>
          <StaffBell />
        </div>
        {p.children}
      </main>
    </div>
  );
}

/**
 * Data for a staff page: loaded when the page is shown, again when `get` changes, and every
 * `every` ms while the page is open. Late answers to an earlier question are ignored.
 */
export function useDeskData<T>(get: () => Promise<T>, every = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const next = await get();
      if (ticket !== latest.current) return;
      setData(next);
      setError(null);
    } catch (e: any) {
      if (ticket !== latest.current) return;
      if (e.status === 401) router.replace('/signin');
      else if (e.status === 403) setError('Your role cannot see this page.');
      else setError(e.message ?? 'Could not load this page.');
    }
  }, [get]);

  useFocusEffect(
    useCallback(() => {
      reload();
      const timer = every ? setInterval(reload, every) : undefined;
      return () => {
        clearInterval(timer);
        latest.current++;
      };
    }, [reload, every]),
  );

  return { data, error, reload };
}

/** One change at a time: which one is running, and what went wrong with the last one. */
export function useDeskAction(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const running = useRef(false);

  async function act(run: () => Promise<unknown>): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setFailed(null);
    try {
      await run();
      await reload();
      return true;
    } catch (e: any) {
      setFailed(e.message ?? 'That did not work. Please try again.');
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, failed, act };
}

export function Problem({ text }: { text: string | null }) {
  return text ? (
    <p className="note desk-problem" role="alert">
      {text}
    </p>
  ) : null;
}

/** A state with its colour: the word carries the meaning, the dot helps the eye. */
export function Dot({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="dot">
      <i style={{ background: color }} />
      {children}
    </span>
  );
}

/** A wide table that scrolls inside itself on a narrow screen. */
export function Table(p: { label: string; heads: string[]; children: ReactNode }) {
  return (
    <div className="table" role="region" aria-label={p.label} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {p.heads.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{p.children}</tbody>
      </table>
    </div>
  );
}

export const BOOKING_TAG: Record<string, string> = {
  RESERVED: 'Reserved',
  CHECKED_IN: 'In house',
  CHECKED_OUT: 'Checked out',
  CANCELED: 'Canceled',
  NO_SHOW: 'No-show',
};

export function BookingTag({ status }: { status: string }) {
  return <span className={`tag ${status.toLowerCase()}`}>{BOOKING_TAG[status] ?? status}</span>;
}

export function stay(arrival: string | null, departure: string | null) {
  return arrival && departure ? `${prettyDate(arrival)} to ${prettyDate(departure)}` : 'No dates';
}

export type Desk = {
  booking_id: string;
  status: string;
  guest_name: string;
  room_id: string;
  arrival: string | null;
  departure: string | null;
};
type Step = 'checkin' | 'checkout' | 'cancel';

/** The next steps of a booking. Check-out and canceling cannot be undone, so they ask first. */
export function BookingActions(p: {
  b: Desk;
  busy: boolean;
  act: (run: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [asking, setAsking] = useState<'checkout' | 'cancel' | null>(null);
  const { b } = p;
  const go = (step: Step) => {
    setAsking(null);
    p.act(() => api(`/bookings/${b.booking_id}/${step}`, { method: 'POST' }));
  };
  const who = `${b.guest_name}, ${roomLabel(b.room_id)}`;
  return (
    <div className="acts">
      {b.status === 'RESERVED' && (
        <>
          <button type="button" className="btn" disabled={p.busy} onClick={() => go('checkin')}>
            Check in
          </button>
          <button type="button" className="pill" disabled={p.busy} onClick={() => setAsking('cancel')}>
            Cancel
          </button>
        </>
      )}
      {b.status === 'CHECKED_IN' && (
        <>
          <button type="button" className="btn" disabled={p.busy} onClick={() => setAsking('checkout')}>
            Check out
          </button>
          <A href={`/services?booking_id=${b.booking_id}`} className="pill">
            Add service
          </A>
        </>
      )}
      {asking === 'checkout' && (
        <Confirm
          title="Check out this guest?"
          text={`${who}. The room goes to eco mode, the door code stops working and the room is marked dirty.`}
          keep="Not yet"
          go="Check out"
          onKeep={() => setAsking(null)}
          onGo={() => go('checkout')}
        />
      )}
      {asking === 'cancel' && (
        <Confirm
          title="Cancel this reservation?"
          text={`${who}, ${stay(b.arrival, b.departure)}. It is also canceled in Apaleo.`}
          keep="Keep it"
          go="Cancel reservation"
          onKeep={() => setAsking(null)}
          onGo={() => go('cancel')}
        />
      )}
    </div>
  );
}
