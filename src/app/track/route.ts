import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';

// A minimal, self-hosted page-view beacon: path + rough geography, nothing
// else. No cookies, no IP address, no user identity -- just enough for the
// admin stats page to show traffic and region. Always public (every visitor
// fires this, signed in or not); the data it writes to is only readable
// through the service-role client, never through the public API.
export async function POST(request: NextRequest) {
  const admin = createAdminClient();

  let path = '/';
  try {
    const body = await request.json();
    if (typeof body?.path === 'string') path = body.path.slice(0, 200);
  } catch {
    /* no body / not JSON: fall back to '/' */
  }

  // Vercel populates these at the edge for every request; they're absent in
  // local dev, which is fine -- the row just records country/region as null.
  const country = request.headers.get('x-vercel-ip-country');
  const region = request.headers.get('x-vercel-ip-country-region');

  try {
    await admin.from('page_views').insert({ path, country, region });
  } catch {
    /* best-effort: a dropped page view should never break the page */
  }

  return NextResponse.json({ ok: true });
}
