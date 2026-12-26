'use client';

import { useEffect } from 'react';

/** Fires a single fire-and-forget beacon per page load for the admin stats
 *  dashboard. No cookies, no tracking across visits -- just a path + the
 *  country/region Vercel already attaches to the request. */
export default function PageViewTracker() {
  useEffect(() => {
    if (navigator.userAgent.includes('FrameworkLabsDesktop')) return;
    const body = JSON.stringify({ path: window.location.pathname });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/track', new Blob([body], { type: 'application/json' }));
      } else {
        fetch('/track', { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {});
      }
    } catch {
      /* tracking is never worth breaking the page over */
    }
  }, []);

  return null;
}
