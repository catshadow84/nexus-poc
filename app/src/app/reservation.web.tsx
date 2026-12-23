import { useCallback } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { api } from '@/lib/api';
import { money, prettyMoment } from '@/lib/dates';
import { askedFor, type BookingRow } from '@/lib/reservations';
import type { Wish } from '@/lib/rooms';
import { BookingActions, BookingTag, DeskPage, Problem, stay, useDeskAction, useDeskData } from '@/site/desk';
import { A } from '@/site/link';

/** GET /staff/bookings/{id} (server/bookings_list.py, booking_page). */
type Booking = BookingRow & {
  past_stays: number;
  booking: string | null;
  wishes: Wish | null; // what the guest asked for when booking
  checked_in_at: string | null;
  checked_out_at: string | null;
  orders: { item: string; quantity: number; unit_price_cents: number; status: string; created_at: string }[];
  extras_cents: number;
};

export default function ReservationPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const get = useCallback(async () => {
    if (!id) throw new Error('No reservation was chosen.');
    try {
      return await api<Booking>(`/staff/bookings/${encodeURIComponent(id)}`);
    } catch (e: any) {
      if (e.status === 404) throw new Error('This reservation no longer exists.');
      throw e;
    }
  }, [id]);
  const { data: b, error, reload } = useDeskData(get);
  const { busy, failed, act } = useDeskAction(reload);

  const all = (
    <A href="/reservations" className="crumb">
      ‹ All reservations
    </A>
  );
  if (!b) {
    return (
      <DeskPage title="Reservation">
        {all}
        <Problem text={error} />
        {!error && <p role="status">Loading the reservation…</p>}
      </DeskPage>
    );
  }

  const price = (cents: number) => money(cents / 100, b.currency ?? 'EUR');
  const off = b.status === 'CANCELED' || b.status === 'NO_SHOW';
  const active = b.status === 'RESERVED' || b.status === 'CHECKED_IN';
  const total =
    b.total_cents != null
      ? price(b.total_cents + b.extras_cents)
      : b.extras_cents
        ? `${price(b.extras_cents)} + room`
        : 'Not known';

  return (
    <DeskPage title={b.guest_name} sub={b.guest_email}>
      {all}
      <Problem text={failed ?? error} />
      <p className="trip-state">
        <BookingTag status={b.status} />
        {b.past_stays > 0 && `Returning guest, ${b.past_stays} earlier stay${b.past_stays === 1 ? '' : 's'}`}
      </p>
      {active && (
        <div className="desk-bar">
          <BookingActions b={b} busy={busy} act={act} />
          {b.status === 'CHECKED_IN' && (
            <A href={`/?controls=1&room=${b.room_id}`} className="pill">
              Room controls
            </A>
          )}
        </div>
      )}
      <div className="desk-half">
        <section>
          <h2>Stay</h2>
          <Lines
            rows={[
              ['Room', `Room ${b.room_number}${b.room_type ? `, ${b.room_type}` : ''}`],
              ['Floor', b.floor],
              ['Asked for', askedFor(b)],
              ['Dates', stay(b.arrival, b.departure)],
              ['Nights', b.nights],
              ['Checked in', b.checked_in_at && prettyMoment(b.checked_in_at)],
              ['Checked out', b.checked_out_at && prettyMoment(b.checked_out_at)],
            ]}
          />
          <h2>References</h2>
          <Lines
            rows={[
              ['Apaleo reservation', b.reservation ?? 'None'],
              ['Apaleo booking', b.booking],
              ['Booked', prettyMoment(b.created_at)],
            ]}
          />
        </section>
        <section>
          <h2>{off ? 'Charges, nothing to pay' : 'Charges'}</h2>
          <Lines
            rows={[
              ['Room, Apaleo quote', b.total_cents != null ? price(b.total_cents) : 'Not known'],
              ...b.orders.map(
                (o) =>
                  [
                    `${o.quantity} × ${o.item}${o.status !== 'placed' ? ` (${o.status})` : ''}`,
                    price(o.quantity * o.unit_price_cents),
                  ] as const,
              ),
              [off ? 'Was quoted' : 'Total', total],
            ]}
          />
        </section>
      </div>
    </DeskPage>
  );
}

function Lines({ rows }: { rows: (readonly [string, string | number | null])[] }) {
  return (
    <dl className="done-list">
      {rows.map(
        ([label, value], i) =>
          value != null && (
            <div key={`${label}-${i}`}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
