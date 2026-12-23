import type { ReactNode } from 'react';

/** The website's header lives in site-shell.web.tsx. The phone app has tabs instead. */
export function SiteShell({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
