'use client';

import { useState, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';

export default function Home() {
  const [user, setUser] = useState<{ email?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    const supabase = createClient();

    try {
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        alert('Check your email to confirm your account.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    }
  }

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
  }

  if (loading) return <div style={styles.center}>Loading…</div>;

  return (
    <main style={styles.main}>
      <h1 style={styles.title}>framework-labs</h1>
      <p style={styles.subtitle}>Next.js 14 + Supabase starter</p>

      {user ? (
        <div style={styles.card}>
          <p style={styles.welcome}>Signed in as <strong>{user.email}</strong></p>
          <button onClick={handleSignOut} style={styles.buttonSecondary}>
            Sign Out
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} style={styles.form}>
          <h2 style={styles.formTitle}>{isSignUp ? 'Create Account' : 'Sign In'}</h2>

          {error && <p style={styles.error}>{error}</p>}

          <div style={styles.field}>
            <label htmlFor="email" style={styles.label}>Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              style={styles.input}
            />
          </div>

          <div style={styles.field}>
            <label htmlFor="password" style={styles.label}>Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              style={styles.input}
            />
          </div>

          <button type="submit" style={styles.button}>
            {isSignUp ? 'Create Account' : 'Sign In'}
          </button>

          <p style={styles.toggle}>
            {isSignUp ? 'Already have an account?' : "Don't have an account?"}{' '}
            <button
              type="button"
              onClick={() => setIsSignUp(!isSignUp)}
              style={styles.link}
            >
              {isSignUp ? 'Sign In' : 'Sign Up'}
            </button>
          </p>
        </form>
      )}

      <footer style={styles.footer}>
        <p>Deployed on Vercel • Database on Supabase</p>
      </footer>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  main: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '2rem',
    gap: '1.5rem',
  },
  title: { fontSize: '2.5rem', fontWeight: 700, margin: 0 },
  subtitle: { color: 'hsl(var(--muted-foreground))', margin: 0 },
  card: {
    background: 'hsl(var(--card))',
    border: '1px solid hsl(var(--border))',
    borderRadius: '0.75rem',
    padding: '1.5rem',
    width: '100%',
    maxWidth: '400px',
    textAlign: 'center',
  },
  welcome: { margin: '0 0 1rem' },
  form: {
    background: 'hsl(var(--card))',
    border: '1px solid hsl(var(--border))',
    borderRadius: '0.75rem',
    padding: '1.5rem',
    width: '100%',
    maxWidth: '400px',
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  formTitle: { margin: '0 0 0.5rem', fontSize: '1.25rem' },
  error: {
    color: 'hsl(var(--destructive))',
    fontSize: '0.875rem',
    margin: 0,
    textAlign: 'center',
  },
  field: { display: 'flex', flexDirection: 'column', gap: '0.375rem' },
  label: { fontSize: '0.875rem', fontWeight: 500 },
  input: {
    padding: '0.625rem 0.875rem',
    borderRadius: '0.375rem',
    border: '1px solid hsl(var(--input))',
    background: 'hsl(var(--background))',
    color: 'hsl(var(--foreground))',
    fontSize: '1rem',
    outline: 'none',
  },
  button: {
    marginTop: '0.5rem',
    padding: '0.625rem 1rem',
    borderRadius: '0.375rem',
    background: 'hsl(var(--primary))',
    color: 'hsl(var(--primary-foreground))',
    fontWeight: 600,
    border: 'none',
    cursor: 'pointer',
    fontSize: '1rem',
  },
  buttonSecondary: {
    marginTop: '0.5rem',
    padding: '0.5rem 1rem',
    borderRadius: '0.375rem',
    background: 'hsl(var(--secondary))',
    color: 'hsl(var(--secondary-foreground))',
    fontWeight: 500,
    border: '1px solid hsl(var(--border))',
    cursor: 'pointer',
  },
  toggle: { margin: 0, textAlign: 'center', fontSize: '0.875rem' },
  link: {
    background: 'none',
    border: 'none',
    color: 'hsl(var(--primary))',
    fontWeight: 500,
    cursor: 'pointer',
    padding: 0,
    fontSize: '0.875rem',
  },
  footer: { marginTop: '2rem', color: 'hsl(var(--muted-foreground))', fontSize: '0.875rem' },
  center: { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' },
};