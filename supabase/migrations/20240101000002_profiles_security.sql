-- Profiles Security Extensions
-- Adds MFA, WebAuthn, lockout, audit fields to existing profiles table

-- ============================================
-- PROFILES SECURITY COLUMNS
-- ============================================
alter table public.profiles
  add column if not exists mfa_enabled boolean default false,
  add column if not exists mfa_secret text,  -- encrypted TOTP secret (AES-256)
  add column if not exists backup_codes text[],  -- bcrypt hashed
  add column if not exists webauthn_credentials jsonb default '[]',
  add column if not exists password_changed_at timestamptz default now(),
  add column if not exists failed_login_attempts int default 0,
  add column if not exists locked_until timestamptz,
  add column if not exists last_login_at timestamptz,
  add column if not exists last_login_ip inet,
  add column if not exists email_verified_at timestamptz,
  add column if not exists marketing_consent boolean default false,
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists privacy_policy_accepted_at timestamptz,
  add column if not exists preferred_language text default 'en',
  add column if not exists timezone text default 'UTC',
  add column if not exists avatar_url text;

-- Indexes for security queries
create index if not exists on public.profiles (locked_until) where locked_until > now();
create index if not exists on public.profiles (email_verified_at) where email_verified_at is null;

-- ============================================
-- TEAMS TABLE (if not exists from initial schema)
-- ============================================
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  owner_id uuid references auth.users on delete cascade not null,
  billing_email text,
  stripe_customer_id text,
  stripe_subscription_id text,
  plan text default 'free' check (plan in ('free', 'pro', 'enterprise')),
  credits_balance int default 0,
  monthly_credits_limit int,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists on public.teams (owner_id);

alter table public.teams enable row level security;

create policy "Team members can view team"
  on public.teams for select
  using (
    exists (
      select 1 from public.team_members
      where team_id = teams.id
      and user_id = auth.uid()
    )
  );

create policy "Owner can update team"
  on public.teams for update
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

create policy "Owner can delete team"
  on public.teams for delete
  using (auth.uid() = owner_id);

-- ============================================
-- TEAM MEMBERS (role-based access)
-- ============================================
create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references public.teams on delete cascade not null,
  user_id uuid references auth.users on delete cascade not null,
  role text not null check (role in ('owner', 'admin', 'engineer', 'viewer')),
  invited_by uuid references auth.users on delete set null,
  joined_at timestamptz default now(),
  unique (team_id, user_id)
);

create index if not exists on public.team_members (team_id, role);
create index if not exists on public.team_members (user_id);

alter table public.team_members enable row level security;

create policy "Team members can view membership"
  on public.team_members for select
  using (
    exists (
      select 1 from public.team_members tm2
      where tm2.team_id = team_members.team_id
      and tm2.user_id = auth.uid()
    )
  );

create policy "Admins can manage team members"
  on public.team_members for all
  using (
    exists (
      select 1 from public.team_members tm2
      where tm2.team_id = team_members.team_id
      and tm2.user_id = auth.uid()
      and tm2.role in ('owner', 'admin')
    )
  );

create policy "Users can leave team"
  on public.team_members for delete
  using (auth.uid() = user_id and role != 'owner');

-- ============================================
-- PROJECT MEMBERS (project-level permissions)
-- ============================================
create table if not exists public.project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects on delete cascade not null,
  user_id uuid references auth.users on delete cascade not null,
  role text not null check (role in ('owner', 'admin', 'engineer', 'viewer')),
  invited_by uuid references auth.users on delete set null,
  joined_at timestamptz default now(),
  unique (project_id, user_id)
);

create index if not exists on public.project_members (project_id, role);
create index if not exists on public.project_members (user_id);

alter table public.project_members enable row level security;

create policy "Project members can view membership"
  on public.project_members for select
  using (
    exists (
      select 1 from public.project_members pm2
      where pm2.project_id = project_members.project_id
      and pm2.user_id = auth.uid()
    )
  );

create policy "Project admins can manage members"
  on public.project_members for all
  using (
    exists (
      select 1 from public.project_members pm2
      where pm2.project_id = project_members.project_id
      and pm2.user_id = auth.uid()
      and pm2.role in ('owner', 'admin')
    )
  );

create policy "Users can leave project"
  on public.project_members for delete
  using (auth.uid() = user_id and role != 'owner');

-- ============================================
-- SCENARIOS TABLE (disaster scenarios)
-- ============================================
create table if not exists public.scenarios (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects on delete cascade not null,
  name text not null,
  description text,
  type text not null check (type in ('seismic', 'fire', 'flood', 'wind', 'blast', 'custom')),
  config jsonb not null default '{}',  -- physics params, boundary conditions, etc.
  is_template boolean default false,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists on public.scenarios (project_id, created_at desc);
create index if not exists on public.scenarios (is_template, type) where is_template = true;

alter table public.scenarios enable row level security;

create policy "Project members can view scenarios"
  on public.scenarios for select
  using (
    exists (
      select 1 from public.project_members
      where project_id = scenarios.project_id
      and user_id = auth.uid()
    )
  );

create policy "Project engineers can manage scenarios"
  on public.scenarios for all
  using (
    exists (
      select 1 from public.project_members
      where project_id = scenarios.project_id
      and user_id = auth.uid()
      and role in ('owner', 'admin', 'engineer')
    )
  );

-- ============================================
-- STORAGE BUCKETS (avatars, project files, exports)
-- ============================================
-- Run these in Supabase Dashboard > Storage or via SQL:

-- Avatars bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

-- Project files bucket (private, client-side encrypted for Pro+)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-files', 'project-files', false, 104857600, array['application/json', 'model/ifc', 'model/step', 'application/octet-stream'])
on conflict (id) do nothing;

-- Exports bucket (signed URLs only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exports', 'exports', false, 52428800, array['application/pdf', 'text/csv', 'application/zip'])
on conflict (id) do nothing;

-- ============================================
-- STORAGE POLICIES
-- ============================================

-- Avatars: public read, user upload own
create policy "Avatar images are publicly accessible"
  on storage.objects for select
  using (bucket_id = 'avatars');

create policy "Users can upload their own avatar"
  on storage.objects for insert
  with check (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users can update their own avatar"
  on storage.objects for update
  using (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users can delete their own avatar"
  on storage.objects for delete
  using (
    bucket_id = 'avatars'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- Project files: project members only
create policy "Project members can read project files"
  on storage.objects for select
  using (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.project_members
      where project_id::text = (storage.foldername(name))[1]
      and user_id = auth.uid()
    )
  );

create policy "Project engineers can upload project files"
  on storage.objects for insert
  with check (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.project_members
      where project_id::text = (storage.foldername(name))[1]
      and user_id = auth.uid()
      and role in ('owner', 'admin', 'engineer')
    )
  );

create policy "Project engineers can update project files"
  on storage.objects for update
  using (
    bucket_id = 'project-files'
    and exists (
      select 1 from public.project_members
      where project_id::text = (storage.foldername(name))[1]
      and user_id = auth.uid()
      and role in ('owner', 'admin', 'engineer')
    )
  );

-- Exports: project members read, engineers write
create policy "Project members can read exports"
  on storage.objects for select
  using (
    bucket_id = 'exports'
    and exists (
      select 1 from public.project_members
      where project_id::text = (storage.foldername(name))[1]
      and user_id = auth.uid()
    )
  );

create policy "Project engineers can write exports"
  on storage.objects for insert
  with check (
    bucket_id = 'exports'
    and exists (
      select 1 from public.project_members
      where project_id::text = (storage.foldername(name))[1]
      and user_id = auth.uid()
      and role in ('owner', 'admin', 'engineer')
    )
  );

-- ============================================
-- TRIGGER FOR UPDATED_AT ON NEW TABLES
-- ============================================
create trigger handle_updated_at
  before update on public.teams
  for each row execute function public.handle_updated_at();

create trigger handle_updated_at
  before update on public.scenarios
  for each row execute function public.handle_updated_at();

-- ============================================
-- GRANTS
-- ============================================
grant select, insert, update on public.teams to authenticated;
grant select, insert, update on public.team_members to authenticated;
grant select, insert, update on public.project_members to authenticated;
grant select, insert, update on public.scenarios to authenticated;