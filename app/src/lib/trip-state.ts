/**
 * Where a guest's booking stands: its status, or ENDED when they never checked in and the stay
 * is over (the server's stay_ended). Reception still sees such a booking as Reserved.
 */
export function tripState(b: { status: string; stay_ended?: boolean }): string {
  return b.status === 'RESERVED' && b.stay_ended ? 'ENDED' : b.status;
}
