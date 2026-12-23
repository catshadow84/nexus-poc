import { prettyDate } from '@/lib/dates';
import { wishLabel, wishParams, type Wish } from '@/lib/rooms';

/** One row of GET /staff/bookings (server/bookings_list.py). */
export type BookingRow = {
  booking_id: string;
  status: string;
  guest_name: string;
  guest_email: string;
  room_id: string;
  room_number: string;
  room_type: string | null;
  floor: number | null;
  arrival: string | null;
  departure: string | null;
  nights: number | null;
  total_cents: number | null;
  currency: string | null;
  reservation: string | null;
  created_at: string;
};
export const STATUS: Record<string, { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' | 'info' }> = {
  RESERVED: { label: 'Reserved', tone: 'warn' },
  CHECKED_IN: { label: 'In house', tone: 'info' },
  CHECKED_OUT: { label: 'Checked out', tone: 'neutral' },
  CANCELED: { label: 'Canceled', tone: 'danger' },
  NO_SHOW: { label: 'No-show', tone: 'danger' },
};

export function stayLine(r: { arrival: string | null; departure: string | null; nights: number | null }) {
  if (!r.arrival || !r.departure) return 'No dates';
  const n = r.nights != null ? ` · ${r.nights} night${r.nights === 1 ? '' : 's'}` : '';
  return `${prettyDate(r.arrival)} → ${prettyDate(r.departure)}${n}`;
}

/** What the guest asked for when booking: "Sea view, Balcony", or null. */
export function askedFor(r: { wishes: Wish | null }): string | null {
  return (r.wishes && wishLabel(wishParams(r.wishes))) || null;
}

export function roomLine(r: { room_number: string; room_type: string | null }) {
  return `Room ${r.room_number}${r.room_type ? ` · ${r.room_type}` : ''}`;
}
