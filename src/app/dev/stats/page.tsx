import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import './stats.css';

// Real security boundary: only your own admin-flagged account gets this
// page, checked server-side on every request. The one exception is local
// development (`npm run dev` on your own machine), which can never be true
// on the deployed site -- Vercel always builds and runs with
// NODE_ENV=production, so this branch is structurally impossible to hit in
// production, whoever or whatever is making the request.
async function canViewStats() {
  if (process.env.NODE_ENV !== 'production') return true;

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const admin = createAdminClient();
  const { data: profile } = await admin.from('profiles').select('is_admin').eq('id', user.id).single();
  return !!profile?.is_admin;
}

export default async function StatsPage() {
  if (!(await canViewStats())) redirect('/');

  const admin = createAdminClient();

  const [{ count: totalViews }, { count: totalUsers }, { count: totalProjects }, { count: totalSimulations }, { data: recentViews }] =
    await Promise.all([
      admin.from('page_views').select('*', { count: 'exact', head: true }),
      admin.from('profiles').select('*', { count: 'exact', head: true }),
      admin.from('project_drafts').select('*', { count: 'exact', head: true }),
      admin.from('simulation_jobs').select('*', { count: 'exact', head: true }),
      admin.from('page_views').select('country, region').order('created_at', { ascending: false }).limit(2000),
    ]);

  const byRegion = new Map<string, number>();
  for (const row of recentViews ?? []) {
    const key = row.country ? `${row.country}${row.region ? ` (${row.region})` : ''}` : 'Unknown';
    byRegion.set(key, (byRegion.get(key) ?? 0) + 1);
  }
  const topRegions = Array.from(byRegion.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  return (
    <main className="stats-page">
      <h1>Internal stats</h1>
      <p className="stats-note">Visible only to your admin account (or locally in dev). Nobody else sees this page.</p>

      <div className="stats-grid">
        <div className="stat-card">
          <span className="stat-label">Income</span>
          <span className="stat-value">$0</span>
          <span className="stat-sub">No billing provider connected yet</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Page views (all time)</span>
          <span className="stat-value">{totalViews ?? 0}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Signed-up users</span>
          <span className="stat-value">{totalUsers ?? 0}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Saved projects</span>
          <span className="stat-value">{totalProjects ?? 0}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Simulations run</span>
          <span className="stat-value">{totalSimulations ?? 0}</span>
        </div>
      </div>

      <h2>Views by region</h2>
      <p className="stats-note">From the last {recentViews?.length ?? 0} recorded views.</p>
      {topRegions.length === 0 ? (
        <p className="stats-note">No views recorded yet.</p>
      ) : (
        <ul className="region-list">
          {topRegions.map(([region, count]) => (
            <li key={region}>
              <span>{region}</span>
              <span>{count}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
