import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

// Initialize rate limiter (requires Upstash Redis)
const ratelimit = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  ? new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(100, '1 m'),
      analytics: true,
    })
  : null;

const authRatelimit = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  ? new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(5, '1 m'),
    })
  : null;

export async function middleware(request: NextRequest) {
 // The Windows app runs this same site on the person's own computer: no account, no rate limits, no network.
 if (process.env.FL_DESKTOP === '1') return NextResponse.next();

 const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
 // (the 3D Lab shows a second copy of itself inside itself to compare two runs: that page alone may be framed, and only by this site)
 const ownFrame = request.nextUrl.pathname === '/create';
 const csp = [
  "default-src 'self'",
  `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "worker-src 'self' blob:",
  ownFrame ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
 ].join('; ');
const requestHeaders = new Headers(request.headers);
requestHeaders.set('x-nonce', nonce);
// Next.js stamps the scripts of a page with the nonce it finds in the policy on the REQUEST, so the policy goes on the request as well as on
// the answer. With it on the answer alone the scripts carry no nonce where the host does not copy it across, and the browser then refuses
// every one of them: the page stays as it was sent, and the 3D Lab stood on "Starting physics" for ever.
requestHeaders.set('Content-Security-Policy', csp);
// Who a request is from is decided by its sign-in alone (lib/auth/require.ts). A header that claims to name the user is never passed on.
requestHeaders.delete('x-user-id');

// The request as it is passed on to the page: with the nonce and the policy, and with its cookies as they stand at that moment.
const passOn = () => {
  const cookie = request.headers.get('cookie');
  if (cookie === null) requestHeaders.delete('cookie'); else requestHeaders.set('cookie', cookie);
  return NextResponse.next({ request: { headers: requestHeaders } });
};
let response = passOn();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          request.cookies.set({ name, value, ...options });
          response = passOn();
          response.cookies.set({ name, value, ...options });
        },
        remove(name: string, options: CookieOptions) {
          request.cookies.set({ name, value: '', ...options });
          response = passOn();
          response.cookies.set({ name, value: '', ...options });
        },
      },
    }
  );

  // Refresh session
  await supabase.auth.getSession();

  // Rate limiting
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'anonymous';
  const path = request.nextUrl.pathname;

  // Auth endpoints: strict rate limiting
  if (path.startsWith('/api/auth/') || path === '/auth/login' || path === '/auth/signup') {
    if (authRatelimit) {
      const { success, reset } = await authRatelimit.limit(`auth:${ip}`);
      if (!success) {
        return new NextResponse('Too Many Requests', {
          status: 429,
          headers: { 'Retry-After': String(Math.ceil((reset - Date.now()) / 1000)) },
        });
      }
    }
  }

  // Simulation start: rate limit
  if (path === '/api/simulations/start' || path === '/simulations/start') {
    if (ratelimit) {
      const { success, reset } = await ratelimit.limit(`sim_start:${ip}`);
      if (!success) {
        return new NextResponse('Simulation queue full', {
          status: 429,
          headers: { 'Retry-After': String(Math.ceil((reset - Date.now()) / 1000)) },
        });
      }
    }
  }

  // General API rate limiting
  if (path.startsWith('/api/') && ratelimit) {
    const { success, reset } = await ratelimit.limit(`api:${ip}`);
    if (!success) {
      return new NextResponse('Too Many Requests', {
        status: 429,
        headers: { 'Retry-After': String(Math.ceil((reset - Date.now()) / 1000)) },
      });
    }
  }

  // Security headers
  response.headers.set('X-Frame-Options', ownFrame ? 'SAMEORIGIN' : 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');

  // CSP (the same policy, with the same nonce, that went on the request above)
  response.headers.set('Content-Security-Policy', csp);

  // Pass client IP to headers for downstream use
  response.headers.set('x-client-ip', ip);
  response.headers.set('x-client-ua', request.headers.get('user-agent') || 'unknown');

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|wasm)$).*)',
  ],
};
