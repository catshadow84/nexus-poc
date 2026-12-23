import type { Hotel } from '@/lib/rooms';
import { A } from '@/site/link';

export function SiteFooter({ hotel }: { hotel: Hotel | null }) {
  return (
    <footer className="site-foot">
      <div className="site-wrap site-foot-row">
        <div>
          <p className="site-logo">
            nexus<span>.</span>
          </p>
          <p>{hotel?.name ?? 'NEXUS Beirut'}, Lebanon</p>
        </div>
        <nav aria-label="Your stay">
          <h2>Your stay</h2>
          <A href="/search">Rooms</A>
          <A href="/bookings">My trips</A>
          <A href="/nora">Ask NORA</A>
        </nav>
        <nav aria-label="Hotel team">
          <h2>Hotel team</h2>
          <A href="/signin">Staff sign in</A>
        </nav>
      </div>
    </footer>
  );
}
