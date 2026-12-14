-- Security Foundation: Core tables for auth, sessions, rate limiting, audit
-- Run this FIRST before any other migrations

-- Enable required extensions
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";
create extension if not exists "pg_trgm";  -- for fuzzy search on audit logs

-- ============================================
-- USER SESSIONS (device tracking, refresh rotation)
-- ============================================
create table public.user_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users on delete cascade not null,
  device_fingerprint text not null,
  device_name text,
  ip inet,
  user_agent text,
  refresh_token_hash text not null,  -- SHA-256 hash, never plaintext
  expires_at timestamptz not null,
  last_used_at timestamptz default now(),
  revoked_at timestamptz,
  created_at timestamptz default now()
);

create index on public.user_sessions (user_id, revoked_at) where revoked_at is null;
create index on public.user_sessions (device_fingerprint, user_id);

alter table public.user_sessions enable row level security;

create policy "Users can view own active sessions"
  on public.user_sessions for select
  using (auth.uid() = user_id and revoked_at is null);

create policy "Users can revoke own sessions"
  on public.user_sessions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and revoked_at is not null);

create policy "Service role full access"
  on public.user_sessions for all
  using (auth.role() = 'service_role');

-- ============================================
-- IDEMPOTENCY KEYS (prevent double-charge, replay attacks)
-- ============================================
create table public.idempotency_keys (
  key text primary key,  -- client-generated UUID
  user_id uuid references auth.users on delete cascade not null,
  response jsonb,  -- cached successful response
  created_at timestamptz default now(),
  expires_at timestamptz not null
);

create index on public.idempotency_keys (user_id, created_at desc);
create index on public.idempotency_keys (expires_at) where expires_at < now();

alter table public.idempotency_keys enable row level security;

create policy "Users can manage own idempotency keys"
  on public.idempotency_keys for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Service role full access"
  on public.idempotency_keys for all
  using (auth.role() = 'service_role');

-- ============================================
-- AUDIT LOG (append-only, immutable, 7-year retention)
-- ============================================
create table public.audit_log (
  id bigserial primary key,
  user_id uuid references auth.users on delete set null,
  action text not null,  -- 'project.create', 'simulation.start', 'export.download', etc.
  resource_type text,  -- 'project', 'simulation', 'user', 'team', 'billing'
  resource_id uuid,
  metadata jsonb default '{}',
  ip inet,
  user_agent text,
  created_at timestamptz default now()
);

-- Partition by month for performance + retention
-- (Run manually each month or via pg_cron)
-- create table public.audit_log_2024_01 partition of public.audit_log
--   for values from ('2024-01-01') to ('2024-02-01');

create index on public.audit_log (user_id, created_at desc);
create index on public.audit_log (resource_type, resource_id, created_at desc);
create index on public.audit_log (action, created_at desc);
create index on public.audit_log (created_at) where created_at > now() - interval '90 days';

-- No UPDATE/DELETE policies - append only
alter table public.audit_log enable row level security;

create policy "Users can view own audit log"
  on public.audit_log for select
  using (auth.uid() = user_id);

create policy "Service role can insert audit entries"
  on public.audit_log for insert
  with check (auth.role() = 'service_role');

create policy "Admins can view all audit log"
  on public.audit_log for select
  using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- ============================================
-- API RATE LIMITS (per-IP, per-user, per-endpoint)
-- ============================================
create table public.api_rate_limits (
  key text primary key,  -- format: "auth:ip:1.2.3.4" | "sim:user:uuid" | "api:ip:1.2.3.4"
  count int default 0,
  window_start timestamptz default now(),
  blocked_until timestamptz
);

create index on public.api_rate_limits (blocked_until) where blocked_until > now();

alter table public.api_rate_limits enable row level security;

create policy "Service role manages rate limits"
  on public.api_rate_limits for all
  using (auth.role() = 'service_role');

-- ============================================
-- PROJECT DRAFTS (auto-save, separate from published)
-- ============================================
create table public.project_drafts (
  project_id uuid references public.projects on delete cascade primary key,
  user_id uuid references auth.users on delete cascade not null,
  data jsonb not null,
  updated_at timestamptz default now(),
  expires_at timestamptz generated always as (updated_at + interval '7 days') stored
);

create index on public.project_drafts (user_id, updated_at desc);
create index on public.project_drafts (expires_at) where expires_at < now();

alter table public.project_drafts enable row level security;

create policy "Users manage own drafts"
  on public.project_drafts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Service role full access"
  on public.project_drafts for all
  using (auth.role() = 'service_role');

-- ============================================
-- SIMULATION JOBS (queue, cost control, status)
-- ============================================
create table public.simulation_jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects on delete cascade not null,
  user_id uuid references auth.users on delete cascade not null,
  scenario_id uuid references public.scenarios on delete set null,
  scenario_config jsonb not null,
  status text default 'pending' check (status in ('pending', 'queued', 'running', 'completed', 'failed', 'cancelled')),
  priority int default 0,
  estimated_cost_credits int,
  actual_cost_credits int,
  result jsonb,
  error text,
  worker_id text,
  idempotency_key text references public.idempotency_keys(key) on delete set null,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz default now()
);

create index on public.simulation_jobs (user_id, status, created_at desc);
create index on public.simulation_jobs (project_id, created_at desc);
create index on public.simulation_jobs (status, priority desc, created_at) where status in ('pending', 'queued');

alter table public.simulation_jobs enable row level security;

create policy "Users can view own simulation jobs"
  on public.simulation_jobs for select
  using (auth.uid() = user_id);

create policy "Users can create own simulation jobs"
  on public.simulation_jobs for insert
  with check (auth.uid() = user_id);

create policy "Users can cancel own pending jobs"
  on public.simulation_jobs for update
  using (auth.uid() = user_id and status in ('pending', 'queued'))
  with check (auth.uid() = user_id and status = 'cancelled');

create policy "Service role manages all jobs"
  on public.simulation_jobs for all
  using (auth.role() = 'service_role');

-- ============================================
-- TEAM INVITES (expiring, scoped, approval)
-- ============================================
create table public.team_invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references public.teams on delete cascade not null,
  email text not null,
  role text not null check (role in ('admin', 'engineer', 'viewer')),
  invited_by uuid references auth.users on delete cascade not null,
  token text not null unique,  -- 256-bit secure token
  status text default 'pending' check (status in ('pending', 'accepted', 'expired', 'revoked')),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz default now()
);

create index on public.team_invites (team_id, status);
create index on public.team_invites (email, status);
create index on public.team_invites (expires_at) where expires_at < now();

alter table public.team_invites enable row level security;

create policy "Team admins can manage invites"
  on public.team_invites for all
  using (
    exists (
      select 1 from public.team_members
      where team_id = team_invites.team_id
      and user_id = auth.uid()
      and role in ('owner', 'admin')
    )
  );

create policy "Anyone can view valid invite by token"
  on public.team_invites for select
  using (status = 'pending' and expires_at > now());

-- ============================================
-- SHARE LINKS (time-limited, permissioned)
-- ============================================
create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects on delete cascade not null,
  created_by uuid references auth.users on delete cascade not null,
  permission text not null check (permission in ('view', 'comment', 'edit')),
  token text not null unique,
  expires_at timestamptz,
  max_uses int,
  use_count int default 0,
  revoked_at timestamptz,
  created_at timestamptz default now()
);

create index on public.share_links (project_id, revoked_at) where revoked_at is null;
create index on public.share_links (expires_at) where expires_at < now();

alter table public.share_links enable row level security;

create policy "Project members can create share links"
  on public.share_links for insert
  with check (
    exists (
      select 1 from public.project_members
      where project_id = share_links.project_id
      and user_id = auth.uid()
      and role in ('owner', 'admin', 'engineer')
    )
  );

create policy "Project members can manage share links"
  on public.share_links for all
  using (
    exists (
      select 1 from public.project_members
      where project_id = share_links.project_id
      and user_id = auth.uid()
    )
  );

create policy "Anyone can access valid share link"
  on public.share_links for select
  using (revoked_at is null and (expires_at is null or expires_at > now()));

-- ============================================
-- API KEYS (scoped, rotatable, spend caps)
-- ============================================
create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users on delete cascade not null,
  name text not null,
  key_hash text not null,  -- SHA-256 of the key
  key_prefix text not null,  -- first 8 chars for identification
  scopes text[] not null default '{}',  -- ['projects:read', 'simulations:write', 'exports:read']
  projects uuid[],  -- null = all accessible projects
  monthly_spend_cap_cents int,
  current_month_spend_cents int default 0,
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz default now()
);

create index on public.api_keys (user_id, revoked_at) where revoked_at is null;

alter table public.api_keys enable row level security;

create policy "Users manage own API keys"
  on public.api_keys for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Service role validates API keys"
  on public.api_keys for select
  using (auth.role() = 'service_role');

-- ============================================
-- USER PROFILES EXTENSION (security fields)
-- ============================================
alter table public.profiles add column if not exists mfa_enabled boolean default false;
alter table public.profiles add column if not exists mfa_secret text;  -- encrypted TOTP secret
alter table public.profiles add column if not exists backup_codes text[];  -- hashed
alter table public.profiles add column if not exists webauthn_credentials jsonb default '[]';
alter table public.profiles add column if not exists password_changed_at timestamptz default now();
alter table public.profiles add column if not exists failed_login_attempts int default 0;
alter table public.profiles add column if not exists locked_until timestamptz;
alter table public.profiles add column if not exists last_login_at timestamptz;
alter table public.profiles add column if not exists last_login_ip inet;
alter table public.profiles add column if not exists email_verified_at timestamptz;
alter table public.profiles add column if not exists marketing_consent boolean default false;
alter table public.profiles add column if not exists terms_accepted_at timestamptz;
alter table public.profiles add column if not exists privacy_policy_accepted_at timestamptz;

-- ============================================
-- FUNCTIONS & TRIGGERS
-- ============================================

-- Updated_at trigger
create or replace function public.handle_updated_at()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end; $$;

create trigger handle_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

create trigger handle_updated_at
  before update on public.team_invites
  for each row execute function public.handle_updated_at();

create trigger handle_updated_at
  before update on public.share_links
  for each row execute function public.handle_updated_at();

create trigger handle_updated_at
  before update on public.api_keys
  for each row execute function public.handle_updated_at();

-- Clean expired idempotency keys (run via pg_cron daily)
create or replace function public.clean_expired_idempotency_keys()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.idempotency_keys where expires_at < now();
end; $$;

-- Clean expired drafts (run via pg_cron daily)
create or replace function public.clean_expired_drafts()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.project_drafts where expires_at < now();
end; $$;

-- Clean expired rate limits (run via pg_cron hourly)
create or replace function public.clean_expired_rate_limits()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.api_rate_limits where blocked_until < now();
end; $$;

-- Increment rate limit counter (used by middleware)
create or replace function public.increment_rate_limit(p_key text, p_window_seconds int, p_max_requests int)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_blocked boolean;
begin
  insert into public.api_rate_limits (key, count, window_start, blocked_until)
  values (p_key, 1, now(), null)
  on conflict (key) do update set
    count = case
      when api_rate_limits.window_start < now() - interval '1 second' * p_window_seconds
      then 1
      else api_rate_limits.count + 1
    end,
    window_start = case
      when api_rate_limits.window_start < now() - interval '1 second' * p_window_seconds
      then now()
      else api_rate_limits.window_start
    end,
    blocked_until = case
      when api_rate_limits.count + 1 > p_max_requests
      then now() + interval '1 second' * p_window_seconds
      else api_rate_limits.blocked_until
    end
  returning blocked_until is not null into v_blocked;
  return not v_blocked;
end; $$;

-- Audit log helper (called by server actions)
create or replace function public.log_audit(
  p_action text,
  p_resource_type text default null,
  p_resource_id uuid default null,
  p_metadata jsonb default '{}'
)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (user_id, action, resource_type, resource_id, metadata, ip, user_agent)
  values (
    auth.uid(),
    p_action,
    p_resource_type,
    p_resource_id,
    p_metadata,
    null,  -- IP set by middleware
    null   -- UA set by middleware
  );
end; $$;

-- Hash API key for storage
create or replace function public.hash_api_key(p_key text)
returns text language sql immutable set search_path = public as $$
  select encode(digest(p_key, 'sha256'), 'hex');
$$;

-- Verify API key
create or replace function public.verify_api_key(p_key text, p_key_hash text)
returns boolean language sql immutable set search_path = public as $$
  select public.hash_api_key(p_key) = p_key_hash;
$$;

-- ============================================
-- GRANTS
-- ============================================
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.user_sessions to authenticated;
grant select, insert, update on public.idempotency_keys to authenticated;
grant select on public.audit_log to authenticated;
grant select, insert, update on public.project_drafts to authenticated;
grant select, insert, update on public.simulation_jobs to authenticated;
grant select, insert, update on public.team_invites to authenticated;
grant select, insert, update on public.share_links to authenticated;
grant select, insert, update on public.api_keys to authenticated;