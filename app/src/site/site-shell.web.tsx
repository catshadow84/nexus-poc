import { useEffect, useState, type ReactNode } from 'react';
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { getStaff } from '@/lib/session';
import { A } from '@/site/link';
import './site.css';

const LINKS = [
  { href: '/search', label: 'Rooms' },
  { href: '/nora', label: 'Ask NORA' },
  { href: '/bookings', label: 'My trips' },
  { href: '/profile', label: 'Profile' },
];

// The pages guests use. Staff pages keep their own header.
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
];

/** The website around every guest page: a header with links, above the page itself. */
export function SiteShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { controls } = useGlobalSearchParams<{ controls?: string }>();
  const [open, setOpen] = useState(false);
  const [staff, setStaff] = useState(false);

  useEffect(() => {
    setOpen(false);
    getStaff().then((s) => setStaff(Boolean(s)));
  }, [path]);

  // Staff open room controls and bills on pages guests also use.
  const guest = GUEST_PAGES.includes(path) && !controls && !(staff && ['/', '/summary', '/services', '/nora'].includes(path));

  return (
    <div className="site">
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
      <div className="site-page">{children}</div>
    </div>
  );
}
