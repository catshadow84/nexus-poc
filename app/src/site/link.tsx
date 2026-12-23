import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { router, type Href } from 'expo-router';

/** A real web link: opens without a page reload, and Ctrl/middle click still opens a new tab. */
export function A({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  function click(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    router.navigate(href as Href);
  }
  return <a href={href} onClick={click} {...rest} />;
}
