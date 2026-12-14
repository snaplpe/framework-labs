'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import ThemeToggle from '@/components/theme/ThemeToggle';
import './login.css';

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

function Icon({ name }: { name: 'learn' | 'create' | 'test' }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      {name === 'learn' && <path {...p} d="M3 8.5 12 4l9 4.5-9 4.5zM7 11v4.5c0 1 2.2 2.5 5 2.5s5-1.5 5-2.5V11" />}
      {name === 'create' && <path {...p} d="M12 3 3 8v8l9 5 9-5V8zM12 12 3 8M12 12l9-4M12 12v9" />}
      {name === 'test' && <path {...p} d="M4 20h16M6 20V10M12 20V4M18 20v-7" />}
    </svg>
  );
}

function Blueprint() {
  // A simple frame: foundation, two columns, a beam, and an arrow for the load.
  const s = { fill: 'none', stroke: '#fff', strokeWidth: 3, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg className="login-blueprint" viewBox="0 0 620 420" aria-hidden>
      <g {...s}>
        <path d="M40 380h540M70 380V340h480v40" />
        <path d="M170 340V120M450 340V120M130 120h360v26H130z" />
        <path d="M310 40v50M290 70l20 22 20-22" />
        <path d="M170 340 450 146M450 340 170 146" opacity="0.5" strokeDasharray="8 10" />
      </g>
    </svg>
  );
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

  // If someone is already signed in, send them on. Never block the screen on this.
  useEffect(() => {
    let cancelled = false;
    try {
      createClient()
        .auth.getSession()
        .then(({ data }) => {
          if (!cancelled && data.session) router.replace('/dashboard');
        })
        .catch(() => {});
    } catch {
      /* Supabase not configured: the form still renders and reports it on submit */
    }
    return () => {
      cancelled = true;
    };
  }, [router]);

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
    <div className="login">
      <aside className="login-brand">
        <div className="login-logo">
          <Logo size={26} />
          Framework Labs
        </div>
        <Blueprint />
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
                <span>Check a design and see what to improve.</span>
              </div>
            </li>
          </ul>
        </div>
        <div className="login-foot">&copy; {new Date().getFullYear()} Framework Labs</div>
      </aside>

      <main className="login-panel">
        <div className="login-top">
          <ThemeToggle />
        </div>

        <div className="login-card">
          <div className="login-mobile-brand">
            <Logo size={24} />
            <span>Framework Labs</span>
          </div>

          {mode === 'forgot' ? (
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
        </div>
      </main>
    </div>
  );
}
