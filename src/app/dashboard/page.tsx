'use client';

import { useAuth } from '@/lib/auth/client';
import { ProjectList, ProjectDetail, SimulationDetail } from '@/components/projects/ProjectDashboard';
import { MFASection, SessionsSection, APIKeysSection, ProfileForm, TermsAcceptance } from '@/components/auth/AuthForm';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

type Section = 'projects' | 'simulations' | 'profile' | 'mfa' | 'sessions' | 'api-keys' | 'terms';
const SECTIONS: Section[] = ['projects', 'simulations', 'profile', 'mfa', 'sessions', 'api-keys', 'terms'];

export default function Dashboard() {
  // useSearchParams needs a Suspense boundary around it in the App Router.
  return (
    <Suspense fallback={null}>
      <DashboardInner />
    </Suspense>
  );
}

function DashboardInner() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Lets links like /dashboard?section=profile (the homepage's "Settings"
  // shortcut for a signed-in user) land directly on that tab.
  const requested = searchParams.get('section') as Section | null;
  const initialSection: Section = requested && SECTIONS.includes(requested) ? requested : 'projects';
  const [activeSection, setActiveSection] = useState<Section>(initialSection);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (!user) {
    router.push('/');
    return null;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Sidebar */}
      <div className="flex min-h-screen">
        <aside className="w-64 bg-white border-r hidden md:block">
          <div className="p-6 border-b">
            <h1 className="text-xl font-bold text-blue-600">framework-labs</h1>
          </div>
          <nav className="p-4 space-y-1">
            <button
              onClick={() => router.push('/create')}
              className="w-full text-left px-4 py-2 rounded-lg transition-colors flex items-center gap-3 text-gray-600 hover:bg-gray-50"
            >
              <span>🧱</span>
              <span>3D Lab</span>
            </button>
            {[
              { id: 'projects', label: 'Projects', icon: '📁' },
              { id: 'simulations', label: 'Simulations', icon: '🔬' },
              { id: 'profile', label: 'Profile', icon: '👤' },
              { id: 'mfa', label: 'Security', icon: '🔐' },
              { id: 'sessions', label: 'Sessions', icon: '💻' },
              { id: 'api-keys', label: 'API Keys', icon: '🔑' },
            ].map(item => (
              <button
                key={item.id}
                onClick={() => setActiveSection(item.id as any)}
                className={`w-full text-left px-4 py-2 rounded-lg transition-colors flex items-center gap-3 ${
                  activeSection === item.id
                    ? 'bg-blue-50 text-blue-600 font-medium'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                <span>{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
          <div className="absolute bottom-0 left-0 right-0 p-4 border-t">
            <button onClick={() => signOut()} className="w-full px-4 py-2 text-red-600 hover:bg-red-50 rounded flex items-center gap-2">
              <span>🚪</span>
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 p-8">
          {activeSection === 'projects' && <ProjectList />}
          {activeSection === 'simulations' && <SimulationList />}
          {activeSection === 'profile' && <ProfileForm />}
          {activeSection === 'mfa' && <MFASection />}
          {activeSection === 'sessions' && <SessionsSection />}
          {activeSection === 'api-keys' && <APIKeysSection />}
        </main>
      </div>
    </div>
  );
}

async function signOut() {
  const supabase = (await import('@/lib/auth/client')).createClient();
  await supabase.auth.signOut();
}

// Placeholder components for sections not fully implemented yet
function SimulationList() {
  return (
    <div className="max-w-4xl">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">Simulations</h1>
        <button className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">New Simulation</button>
      </div>
      <p className="text-gray-500">Simulation history and management coming soon...</p>
    </div>
  );
}