-- Internal dev/admin access: a flag on profiles that unlocks the stats
-- dashboard and dev tooling. Deliberately NOT settable through the public
-- API -- only here (a migration, run with elevated privileges) or directly
-- in the Supabase dashboard. Every write to `profiles` in this app already
-- goes through the service-role admin client (see src/lib/auth/actions.ts),
-- which ignores table/column grants entirely, so the revoke below is
-- defense-in-depth: it guarantees that even a future direct client-side
-- write could never flip this flag on itself.
alter table public.profiles add column if not exists is_admin boolean not null default false;

revoke update on public.profiles from authenticated;
grant update (full_name, preferred_language, timezone) on public.profiles to authenticated;
-- updated_at is set by the handle_updated_at trigger (see
-- 20240101000000_initial_schema.sql), so it doesn't need a client grant.

-- Grant this one account dev/admin access.
update public.profiles set is_admin = true where email = 'stage4cancer0001@gmail.com';

-- Lightweight, self-hosted traffic log for the stats dashboard: one row per
-- page view, just enough to show view counts and rough geography. No
-- cookies, no IP address stored, no third-party analytics involved.
create table if not exists public.page_views (
  id uuid primary key default gen_random_uuid(),
  path text not null,
  country text,
  region text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.page_views enable row level security;

-- No client policies at all: every insert and every read goes through the
-- service-role admin client (the /track route writes, the stats page
-- reads), so page_views is completely invisible to the public API.
