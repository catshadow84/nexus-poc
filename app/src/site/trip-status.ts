/** Booking status in the guest's words. */
export const TRIP_STATUS: Record<string, { label: string; hint: string }> = {
  RESERVED: { label: 'Upcoming', hint: 'Check in on the day you arrive to get your door code.' },
  CHECKED_IN: { label: 'Checked in', hint: 'Your room is ready. Enjoy your stay.' },
  CHECKED_OUT: { label: 'Completed', hint: 'Thank you for staying with us.' },
  ENDED: { label: 'Ended', hint: '' }, // never checked in; see lib/trip-state.ts
  CANCELED: { label: 'Canceled', hint: 'This reservation was canceled.' },
  NO_SHOW: { label: 'No-show', hint: 'This reservation was marked as a no-show.' },
};
