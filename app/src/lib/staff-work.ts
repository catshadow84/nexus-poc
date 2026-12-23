import { brand } from '@/lib/brand';
import type { StaffRole } from '@/lib/session';
import type { Cell, Look } from '@/components/room-map';

// What the staff pages share between the phone app and the website.

export type StaffLink = { title: string; text: string; href: string };

const FRONT: StaffLink = { title: 'Front desk', text: 'Arrivals, departures, check-in and check-out', href: '/staff' };
const BOOKINGS: StaffLink = { title: 'Reservations', text: 'Search every booking: upcoming, in house, past', href: '/reservations' };
const GRID: StaffLink = { title: 'Room grid', text: 'All 40 rooms by floor: who is in, cleaning, issues', href: '/room-grid' };
const ROOMS: StaffLink = { title: 'Housekeeping', text: 'Which rooms are dirty, being cleaned or ready', href: '/housekeeping' };
const ISSUES: StaffLink = { title: 'Maintenance issues', text: 'Report and track problems in rooms', href: '/maintenance' };
const CONTROLS: StaffLink = { title: 'Room controls', text: 'Lights, air conditioning, music and the door', href: '/?controls=1' };
const ENERGY: StaffLink = { title: 'Energy savings', text: 'What eco mode at check-out saves', href: '/energy' };
const TEAM: StaffLink = { title: 'Team', text: 'Staff accounts and roles', href: '/team' };

export const MENU: Record<StaffRole, StaffLink[]> = {
  front_desk: [FRONT, BOOKINGS, GRID, ROOMS, ISSUES, CONTROLS],
  housekeeping: [ROOMS, GRID, ISSUES],
  maintenance: [ISSUES, GRID, CONTROLS],
  manager: [FRONT, BOOKINGS, GRID, ROOMS, ISSUES, CONTROLS, ENERGY, TEAM],
};

/** What GET /staff/today returns (server/dashboard.py). */
export type TodayRow = {
  booking_id: string;
  status: string;
  room_id: string;
  guest_name: string;
  arrival: string | null;
  departure: string | null;
};
export type Today = {
  day: string;
  rooms_total: number;
  arrivals: { total: number; arrived: number; rows: TodayRow[] };
  departures: { total: number; left: number; rows: TodayRow[] };
  in_house: number;
  tonight: { rooms_booked: number; occupancy_pct: number };
  housekeeping: { dirty: number; cleaning: number; clean: number; inspected: number };
  open_issues: number;
};

/** Who last touched each room, from GET /housekeeping/rooms. */
export type Touch = { room_id: string; updated_at: string | null; updated_by: string | null };

/** What the guest situation means for cleaning, most urgent first. */
export function situation(c: Cell): { rank: number; text: string } {
  if (c.status === 'arriving' || c.status === 'booked') {
    return { rank: 0, text: 'Guest arriving today: clean this first' };
  }
  if (c.status === 'occupied' && c.departing) {
    return { rank: 2, text: 'Guest leaves today: clean after checkout' };
  }
  if (c.status === 'occupied') return { rank: 3, text: 'Guest in: service when they are out' };
  if (c.status === 'departed') return { rank: 1, text: 'Guest checked out today: free to clean' };
  return { rank: 1, text: 'Empty: free to clean' };
}

export type IssueStatus = 'open' | 'in_progress' | 'resolved';
export type Issue = {
  id: string;
  room_id: string;
  title: string;
  details: string;
  status: IssueStatus;
  reported_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

export const ISSUE_LOOK: Record<IssueStatus, Look> = {
  open: { label: 'Open', short: 'Open', color: brand.danger },
  in_progress: { label: 'In progress', short: 'Working', color: brand.amber },
  resolved: { label: 'Resolved', short: 'Done', color: brand.ok },
};
export const ISSUE_STATUSES: IssueStatus[] = ['open', 'in_progress', 'resolved'];
export const ISSUE_NEXT: Record<IssueStatus, { status: IssueStatus; label: string; primary?: boolean }[]> = {
  open: [
    { status: 'in_progress', label: 'Start work' },
    { status: 'resolved', label: 'Resolve', primary: true },
  ],
  in_progress: [
    { status: 'resolved', label: 'Resolve', primary: true },
    { status: 'open', label: 'Back to open' },
  ],
  resolved: [{ status: 'open', label: 'Reopen' }],
};
/** Common problems, one tap to fill in the title. */
export const QUICK_ISSUES = [
  'AC not cooling',
  'Water leak',
  'Light not working',
  'Door lock problem',
  'TV or speaker not working',
  'Blocked drain',
];
