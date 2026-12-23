import { useEffect, useState, type ReactNode } from 'react';
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { api } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/brand';
import { clearToken, getStaff, type StaffSession } from '@/lib/session';
import { MENU } from '@/lib/staff-work';
import { A } from '@/site/link';
import './site.css';

const LINKS = [
  { href: '/search', label: 'Rooms' },
  { href: '/nora', label: 'Ask NORA' },
  { href: '/bookings', label: 'My trips' },
  { href: '/profile', label: 'Profile' },
];

// The pages guests use. Staff pages have a menu at the side instead.
const GUEST_PAGES = [
  '/',
  '/search',
  '/nora',
  '/bookings',
  '/profile',
  '/room',
  '/reserve',
  '/booked',
  '/booking',
  '/trips',
  '/prepare',
  '/services',
  '/summary',
  '/signin',
];
const STAFF_TOO = ['/', '/summary', '/services', '/nora'];

/** The website around every guest page: a header with links, above the page itself. */
export function SiteShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { controls } = useGlobalSearchParams<{ controls?: string }>();
  const [open, setOpen] = useState(false);
  const [staff, setStaff] = useState<StaffSession | null>(null);

  useEffect(() => {
    setOpen(false);
    getStaff().then(setStaff);
  }, [path]);

  // Staff open room controls and bills on pages guests also use.
  const guest = GUEST_PAGES.includes(path) && !controls && !(staff && STAFF_TOO.includes(path));
  const side = staff && !guest;

  return (
    <div className={side ? 'site with-side' : 'site'}>
      {guest && (
        <header className="site-head">
          <div className="site-wrap site-head-row">
            <A href="/search" className="site-logo" aria-label="NEXUS Beirut, home">
              nexus<span>.</span>
            </A>
            <button
              type="button"
              className="site-menu"
              aria-expanded={open}
              aria-controls="site-nav"
              onClick={() => setOpen(!open)}
            >
              {open ? 'Close' : 'Menu'}
            </button>
            <nav id="site-nav" className={open ? 'site-nav open' : 'site-nav'} aria-label="Main">
              {LINKS.map((l) => (
                <A
                  key={l.href}
                  href={l.href}
                  aria-current={path === l.href ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  {l.label}
                </A>
              ))}
            </nav>
          </div>
        </header>
      )}
      {side && <StaffMenu staff={staff} path={path} open={open} setOpen={setOpen} />}
      <div className="site-page">{children}</div>
    </div>
  );
}

/** Every staff page this role can open, always one click away. */
function StaffMenu(p: {
  staff: StaffSession;
  path: string;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const here = p.path === '/reservation' ? '/reservations' : p.path;

  async function signOut() {
    try {
      await api('/staff/logout', { method: 'POST' });
    } catch {
      // signing out here is enough if the server cannot be reached
    }
    await clearToken();
    // A full page load, so Back cannot show the pages (and guests) of the person who left.
    window.location.replace('/signin');
  }

  return (
    <header className="side">
      <div className="side-top">
        <A href="/staff-home" className="site-logo" aria-label="NEXUS staff, home">
          nexus<span>.</span>
        </A>
        <button
          type="button"
          className="site-menu"
          aria-expanded={p.open}
          aria-controls="staff-nav"
          onClick={() => p.setOpen(!p.open)}
        >
          {p.open ? 'Close' : 'Menu'}
        </button>
      </div>
      <div id="staff-nav" className={p.open ? 'side-menu open' : 'side-menu'}>
        <nav aria-label="Staff">
          {[{ title: 'Today', href: '/staff-home' }, ...MENU[p.staff.role]].map((m) => (
            <A
              key={m.href}
              href={m.href}
              aria-current={here === m.href.split('?')[0] ? 'page' : undefined}
              onClick={() => p.setOpen(false)}
            >
              {m.title}
            </A>
          ))}
        </nav>
        <div className="side-me">
          <strong>{p.staff.name}</strong>
          <span>{ROLE_LABEL[p.staff.role]}</span>
          <button type="button" onClick={signOut}>
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
