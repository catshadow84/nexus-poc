import { api } from '@/lib/api';
import { addTrip } from '@/lib/session';

/** Open a booking made on another device: its number and email, then it is saved here too. */
export async function findBooking(reference: string, email: string): Promise<string> {
  const ref = reference.trim();
  const mail = email.trim().toLowerCase();
  if (!ref) throw new Error('Enter your booking number.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Error('Enter a valid email address.');
  const b = await api<{ id: string; guest_id: string; guest_token: string }>('/bookings/find', {
    method: 'POST',
    body: { reference: ref, email: mail },
  });
  await addTrip({ bookingId: b.id, guestId: b.guest_id, token: b.guest_token });
  return b.id;
}
