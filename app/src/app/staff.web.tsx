import { useCallback, useState, type FormEvent } from 'react';
import { router } from 'expo-router';
import { api } from '@/lib/api';
import { addDays, nightsBetween, prettyDate } from '@/lib/dates';
import { roomLabel } from '@/components/ui';
import {
  BookingActions,
  BookingTag,
  DeskPage,
  Problem,
  stay,
  Table,
  useDeskAction,
  useDeskData,
  type Desk,
} from '@/site/desk';
import { A } from '@/site/link';

type Row = Desk & { guest_email: string; reservation: string | null };
type Overview = { day: string; arrivals: Row[]; in_house: Row[]; departures: Row[] };

/** One day at the front desk: who comes, who is here, who leaves. */
export default function FrontDeskPage() {
  const [day, setDay] = useState(''); // empty: the hotel's today
  const [query, setQuery] = useState('');
  const get = useCallback(() => api<Overview>(`/staff/overview${day ? `?day=${day}` : ''}`), [day]);
  const { data, error, reload } = useDeskData(get, 30000);
  const { busy, failed, act } = useDeskAction(reload);

  function search(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q) router.navigate({ pathname: '/reservations', params: { view: 'all', q } });
  }

  const list = (title: string, rows: Row[], empty: string) => (
    <section>
      <h2>
        {title} <small>{rows.length}</small>
      </h2>
      {rows.length === 0 ? (
        <p className="room-line">{empty}</p>
      ) : (
        <Table label={title} heads={['Guest', 'Room', 'Stay', 'Reservation', 'Status', 'Next step']}>
          {rows.map((r) => (
            <tr key={r.booking_id}>
              <td>
                <A href={`/reservation?id=${r.booking_id}`} className="row-link">
                  {r.guest_name}
                </A>
                <small>{r.guest_email}</small>
              </td>
              <td>{roomLabel(r.room_id)}</td>
              <td>
                {stay(r.arrival, r.departure)}
                {r.arrival && r.departure && (
                  <small>
                    {nightsBetween(r.arrival, r.departure)} night
                    {nightsBetween(r.arrival, r.departure) === 1 ? '' : 's'}
                  </small>
                )}
              </td>
              <td>{r.reservation ?? 'None'}</td>
              <td>
                <BookingTag status={r.status} />
              </td>
              <td>
                <BookingActions b={r} busy={busy} act={act} />
              </td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );

  return (
    <DeskPage title="Front desk" sub="Arrivals, departures and guests in the house.">
      <div className="desk-bar">
        <button
          type="button"
          className="round"
          aria-label="Day before"
          disabled={!data}
          onClick={() => data && setDay(addDays(data.day, -1))}
        >
          ‹
        </button>
        <strong aria-live="polite">{data ? prettyDate(data.day) : 'Today'}</strong>
        <button
          type="button"
          className="round"
          aria-label="Day after"
          disabled={!data}
          onClick={() => data && setDay(addDays(data.day, 1))}
        >
          ›
        </button>
        {day && (
          <button type="button" className="pill" onClick={() => setDay('')}>
            Back to today
          </button>
        )}
        <form className="desk-search" role="search" onSubmit={search}>
          <input
            type="search"
            aria-label="Find a reservation"
            placeholder="Name, email or reservation number"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit" className="pill">
            Find
          </button>
        </form>
      </div>
      <Problem text={failed ?? error} />
      {!data && !error && <p role="status">Loading the day…</p>}
      {data && (
        <>
          {list('Arrivals', data.arrivals, 'Nobody arrives on this day.')}
          {list('In house', data.in_house, 'No guests are checked in.')}
          {list('Departures', data.departures, 'Nobody leaves on this day.')}
        </>
      )}
    </DeskPage>
  );
}
