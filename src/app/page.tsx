import LoginScreen from '@/components/auth/LoginScreen';

// A CSP nonce is per-request (middleware mints a fresh one every time), so
// this page can't be statically prerendered at build time — a static page
// would be frozen with a single nonce baked in from the build, which would
// never match the one the browser is actually told to allow.
export const dynamic = 'force-dynamic';

export default function Home() {
  return <LoginScreen />;
}
