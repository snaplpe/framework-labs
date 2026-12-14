'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { createClient } from '@/lib/supabase/client';
import ThemeToggle from '@/components/theme/ThemeToggle';
import './login.css';

const SimPanel = dynamic(() => import('@/components/three/SimPanel'), { ssr: false });

type Mode = 'signin' | 'signup' | 'forgot';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      <path d="M12 2.5 20 7v10l-8 4.5L4 17V7z" />
      <path d="M12 12 4 7M12 12l8-5M12 12v9.5" />
    </svg>
  );
}

function Icon({ name }: { name: 'learn' | 'create' | 'test' | 'debug' }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      {name === 'learn' && <path {...p} d="M3 8.5 12 4l9 4.5-9 4.5zM7 11v4.5c0 1 2.2 2.5 5 2.5s5-1.5 5-2.5V11" />}
      {name === 'create' && <path {...p} d="M12 3 3 8v8l9 5 9-5V8zM12 12 3 8M12 12l9-4M12 12v9" />}
      {name === 'test' && <path {...p} d="M4 20h16M6 20V10M12 20V4M18 20v-7" />}
      {name === 'debug' && <path {...p} d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3M8 11l2 2 4-4" />}
    </svg>
  );
}

type SessionUser = { name: string; email: string; lastSignIn: string | null };

function greetingFor(d: Date) {
  const h = d.getHours();
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  if (h < 21) return 'Good evening';
  return 'Good night';
}

function timeAgo(iso: string | null) {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 2) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function initialsFor(name: string) {
  const letters = name
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean);
  return (letters[0] || '?').toUpperCase() + (letters.length > 1 ? letters[letters.length - 1].toUpperCase() : '');
}

export default function LoginScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [authUser, setAuthUser] = useState<SessionUser | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // If someone is already signed in, stay right here -- just swap the sign-in
  // card for shortcuts, instead of bouncing them straight to the dashboard.
  // Never block the screen on this.
  useEffect(() => {
    let cancelled = false;
    try {
      createClient()
        .auth.getSession()
        .then(({ data }) => {
          if (cancelled || !data.session) return;
          const u = data.session.user;
          setAuthUser({
            name: (u.user_metadata?.full_name as string | undefined) || u.email || 'there',
            email: u.email || '',
            lastSignIn: u.last_sign_in_at ?? null,
          });
          // Let them see the familiar split screen for a beat, like the demo
          // just finished loading for them, then slide it away so the
          // welcome-back panel has the whole screen to itself.
          setTimeout(() => {
            if (!cancelled) setCollapsed(true);
          }, 650);
        })
        .catch(() => {});
    } catch {
      /* Supabase not configured: the form still renders and reports it on submit */
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await createClient().auth.signOut();
    } catch {
      /* ignore */
    } finally {
      setAuthUser(null);
      setCollapsed(false);
      setSigningOut(false);
    }
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setError('');
    setInfo('');
    setShow(false);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const mail = email.trim();
    if (!EMAIL_RE.test(mail)) return setError('Enter a valid email address.');
    if (mode !== 'forgot' && !password) return setError('Enter your password.');
    if (mode === 'signup') {
      if (!name.trim()) return setError('Tell us what to call you.');
      if (password.length < 8) return setError('Use at least 8 characters for your password.');
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const origin = window.location.origin;

      if (mode === 'signin') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (err) throw err;
        router.push('/dashboard');
        return;
      }
      if (mode === 'signup') {
        const { error: err } = await supabase.auth.signUp({
          email: mail,
          password,
          options: { data: { full_name: name.trim() }, emailRedirectTo: `${origin}/auth/callback` },
        });
        if (err) throw err;
        setInfo('Check your email to confirm your account, then sign in.');
        setPassword('');
        return;
      }
      const { error: err } = await supabase.auth.resetPasswordForEmail(mail, {
        redirectTo: `${origin}/auth/password/reset-password`,
      });
      if (err) throw err;
      setInfo('If an account exists for that email, a reset link is on its way.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/invalid login/i.test(msg)) setError('That email and password do not match.');
      else if (/email not confirmed/i.test(msg)) setError('Confirm your email first. Check your inbox for the link.');
      else if (/already registered/i.test(msg)) setError('An account with that email already exists. Try signing in.');
      else if (/supabase|url|key|fetch|network/i.test(msg)) setError('We could not reach the sign-in service. Try again in a moment.');
      else setError(msg || 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'signin' ? 'Welcome back' : mode === 'signup' ? 'Create your account' : 'Reset your password';
  const sub =
    mode === 'signin'
      ? 'Sign in to pick up where you left off.'
      : mode === 'signup'
        ? 'Free to start. Build your first structure in minutes.'
        : 'Enter your email and we will send you a link to choose a new password.';
  const cta = mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link';

  return (
    <div className={`login ${authUser ? 'is-authed' : ''} ${collapsed ? 'is-collapsed' : ''}`}>
      <aside className="login-brand">
        <div className="login-logo">
          <Logo size={26} />
          Framework Labs
        </div>
        <div className="login-main">
          <div className="login-hero">
            <h1>Learn architecture by building it.</h1>
            <p>Start with simple structures, see how weight finds its way to the ground, then build whatever you can imagine.</p>
            <ul className="login-points">
              <li>
                <span className="badge">
                  <Icon name="learn" />
                </span>
                <div>
                  <strong>Learn</strong>
                  <span>Guided lessons that explain why structures stand.</span>
                </div>
              </li>
              <li>
                <span className="badge">
                  <Icon name="create" />
                </span>
                <div>
                  <strong>Create</strong>
                  <span>A free 3D sandbox for towers, bridges and whole cities.</span>
                </div>
              </li>
              <li>
                <span className="badge">
                  <Icon name="test" />
                </span>
                <div>
                  <strong>Test</strong>
                  <span>Test designs against realistic simulations.</span>
                </div>
              </li>
              <li>
                <span className="badge">
                  <Icon name="debug" />
                </span>
                <div>
                  <strong>Debug</strong>
                  <span>Find and fix structural mistakes.</span>
                </div>
              </li>
            </ul>
          </div>
          <SimPanel />
        </div>
        <div className="login-foot">&copy; {new Date().getFullYear()} Framework Labs</div>
      </aside>

      <main className="login-panel">
        {authUser && (
          <div className="blueprint-grid" aria-hidden>
            <span className="corner tl" />
            <span className="corner tr" />
            <span className="corner bl" />
            <span className="corner br" />
          </div>
        )}

        <div className="login-top">
          <ThemeToggle />
        </div>

        <div className="login-card">
          <div className="login-mobile-brand">
            <Logo size={24} />
            <span>Framework Labs</span>
          </div>

          {authUser ? (
            <div className="welcome-back">
              <div className="wb-head">
                <div className="wb-avatar" aria-hidden>
                  <svg className="wb-ring" viewBox="0 0 64 64">
                    <circle cx="32" cy="32" r="29" />
                  </svg>
                  <span>{initialsFor(authUser.name)}</span>
                </div>
                <div>
                  <p className="wb-eyebrow">
                    {greetingFor(new Date())}
                    {authUser.lastSignIn && <> · last signed in {timeAgo(authUser.lastSignIn)}</>}
                  </p>
                  <h2>Welcome back, {authUser.name.split(' ')[0]}</h2>
                </div>
              </div>
              <p className="sub">Pick up where you left off.</p>

              <div className="quick-actions">
                <button type="button" style={{ ['--i' as string]: 0 }} className="quick-action primary" onClick={() => router.push('/dashboard')}>
                  <span className="badge">
                    <Icon name="create" />
                  </span>
                  <div>
                    <strong>Dashboard</strong>
                    <span>Your projects, simulations and account, all in one place.</span>
                  </div>
                  <svg className="quick-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
                <button type="button" style={{ ['--i' as string]: 1 }} className="quick-action" onClick={() => router.push('/dashboard?section=projects')}>
                  <span className="badge">
                    <Icon name="test" />
                  </span>
                  <div>
                    <strong>Recent project</strong>
                    <span>Jump back into what you were building.</span>
                  </div>
                  <svg className="quick-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
                <button type="button" style={{ ['--i' as string]: 2 }} className="quick-action" onClick={() => router.push('/dashboard?section=profile')}>
                  <span className="badge">
                    <Icon name="debug" />
                  </span>
                  <div>
                    <strong>Settings</strong>
                    <span>Profile, security and API keys.</span>
                  </div>
                  <svg className="quick-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
              </div>

              <button type="button" className="link-btn signout" onClick={signOut} disabled={signingOut}>
                Not {authUser.name.split(' ')[0]}? {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          ) : mode === 'forgot' ? (
            <button type="button" className="link-btn back" onClick={() => switchMode('signin')}>
              &larr; Back to sign in
            </button>
          ) : (
            <div className="seg" role="tablist" aria-label="Account">
              <button type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => switchMode('signin')}>
                Sign in
              </button>
              <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => switchMode('signup')}>
                Create account
              </button>
            </div>
          )}

          {!authUser && (
          <>
          <h2>{title}</h2>
          <p className="sub">{sub}</p>

          <div aria-live="polite">
            {error && <p className="notice error">{error}</p>}
            {info && <p className="notice ok">{info}</p>}
          </div>

          <form onSubmit={submit} noValidate>
            {mode === 'signup' && (
              <div className="field">
                <label htmlFor="name">Your name</label>
                <div className="input-wrap">
                  <input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex Rivera" />
                </div>
              </div>
            )}

            <div className="field">
              <label htmlFor="email">Email</label>
              <div className="input-wrap">
                <input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div className="field">
                <div className="row">
                  <label htmlFor="password">Password</label>
                  {mode === 'signin' && (
                    <button type="button" className="link-btn" onClick={() => switchMode('forgot')}>
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="input-wrap">
                  <input
                    id="password"
                    type={show ? 'text' : 'password'}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    className="has-action"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                  />
                  <button type="button" className="reveal" onClick={() => setShow((s) => !s)} aria-pressed={show}>
                    {show ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
            )}

            <button className="submit" type="submit" disabled={busy}>
              {busy ? 'One moment…' : cta}
            </button>
          </form>

          {mode === 'signup' && <p className="fineprint">By creating an account you agree to the terms of use and privacy policy.</p>}
          </>
          )}
        </div>
      </main>
    </div>
  );
}
