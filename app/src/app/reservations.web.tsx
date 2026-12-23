import { useCallback, useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { api } from '@/lib/api';
import { money } from '@/lib/dates';
import type { BookingRow } from '@/lib/reservations';
import { BookingTag, DeskPage, Problem, stay, Table, useDeskData } from '@/site/desk';
import { A } from '@/site/link';

const VIEWS = {
  upcoming: 'Upcoming',
  in_house: 'In house',
  past: 'Past',
  canceled: 'Canceled',
  all: 'All',
} as const;
type View = keyof typeof VIEWS;
type Page = { total: number; rows: BookingRow[] };
const SIZE = 50; // how many the server sends at once

export default function ReservationsPage() {
  const params = useLocalSearchParams<{ view?: string; q?: string }>();
  const [view, setView] = useState<View>('upcoming');
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [pages, setPages] = useState(1);

  // Opened with a search (from the front desk) or a view (from Today).
  useEffect(() => {
    if (params.view && params.view in VIEWS) setView(params.view as View);
    if (params.q !== undefined) {
      setTyped(params.q);
      setQuery(params.q);
    }
    setPages(1);
  }, [params.view, params.q]);

  // Search as they type, a moment after they stop.
  useEffect(() => {
    if (typed.trim() === query) return;
    const timer = setTimeout(() => {
      setQuery(typed.trim());
      setPages(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [typed, query]);

  const get = useCallback(async () => {
    const parts = await Promise.all(
      Array.from({ length: pages }, (_, i) =>
        api<Page>(`/staff/bookings?${new URLSearchParams({ view, q: query, offset: String(i * SIZE) })}`),
      ),
    );
    return { view, total: parts[0].total, rows: parts.flatMap((p) => p.rows) };
  }, [view, query, pages]);
  const { data, error } = useDeskData(get);

  return (
    <DeskPage title="Reservations" sub="Every booking made through NEXUS.">
      <div className="desk-bar">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <button
            key={v}
            type="button"
            className="pill"
            aria-pressed={view === v}
            onClick={() => {
              setView(v);
              setPages(1);
            }}
          >
            {VIEWS[v]}
          </button>
        ))}
        <div className="desk-search" role="search">
          <input
            type="search"
            aria-label="Search reservations"
            placeholder="Name, email or reservation number"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
      </div>
      <Problem text={error} />
      {!data && !error && <p role="status">Loading reservations…</p>}
      {data && (
        <section>
          <p className="room-line" role="status">
            {data.total === 0
              ? query
                ? 'No reservation matches that search.'
                : 'No reservations here.'
              : `${data.total} reservation${data.total === 1 ? '' : 's'}`}
          </p>
          {data.rows.length > 0 && (
            <Table label="Reservations" heads={['Guest', 'Room', 'Stay', 'Reservation', 'Status', 'Room price']}>
              {data.rows.map((r) => (
                <tr key={r.booking_id}>
                  <td>
                    <A href={`/reservation?id=${r.booking_id}`} className="row-link">
                      {r.guest_name}
                    </A>
                    <small>{r.guest_email}</small>
                  </td>
                  <td>
                    Room {r.room_number}
                    {r.room_type && <small>{r.room_type}</small>}
                  </td>
                  <td>
                    {stay(r.arrival, r.departure)}
                    {r.nights != null && (
                      <small>
                        {r.nights} night{r.nights === 1 ? '' : 's'}
                      </small>
                    )}
                  </td>
                  <td>{r.reservation ?? 'None'}</td>
                  <td>
                    <BookingTag status={r.status} />
                  </td>
                  <td className="num">
                    {r.total_cents != null && r.currency
                      ? money(r.total_cents / 100, r.currency)
                      : 'Not known'}
                  </td>
                </tr>
              ))}
            </Table>
          )}
          {data.rows.length < data.total && (
            <button type="button" className="pill desk-more" onClick={() => setPages(pages + 1)}>
              Show more ({data.total - data.rows.length} left)
            </button>
          )}
        </section>
      )}
    </DeskPage>
  );
}
