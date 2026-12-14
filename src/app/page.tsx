'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/auth/client';
import { SignInForm, SignUpForm, MFASection, TermsAcceptance } from '@/components/auth/AuthForm';

export default function Home() {
  const [user, setUser] = useState<{ email?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSignUp, setIsSignUp] = useState(false);
  const [showMFA, setShowMFA] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const router = useRouter();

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

  const handleSignIn = async (email: string, password: string) => {
    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    if (data.user) router.push('/dashboard');
  };

  const handleSignUp = async (email: string, password: string, fullName: string) => {
    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    if (error) throw new Error(error.message);
    alert('Check your email to confirm your account.');
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (user) {
    return <DashboardRedirect />;
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8">
        <div>
          <h1 className="text-center text-3xl font-bold text-gray-900">framework-labs</h1>
          <p className="mt-2 text-center text-gray-600">Architecture Simulation Platform</p>
        </div>

        <div className="bg-white py-8 px-6 shadow sm:rounded-lg">
          {showTerms ? (
            <TermsAcceptance onAccept={() => { setShowTerms(false); setIsSignUp(true); }} />
          ) : showMFA ? (
            <MFASection onClose={() => setShowMFA(false)} />
          ) : isSignUp ? (
            <SignUpForm
              onSubmit={handleSignUp}
              onSwitch={() => { setIsSignUp(false); setShowTerms(true); }}
            />
          ) : (
            <SignInForm
              onSubmit={handleSignIn}
              onSwitch={() => setIsSignUp(true)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function DashboardRedirect() {
  // This component will redirect to dashboard
  // In practice, this would be handled by the router
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
    </div>
  );
}