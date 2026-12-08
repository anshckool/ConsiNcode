-- 001_initial_schema.sql
-- Initial schema, indexes, auth trigger, streak RPC, and RLS policies
-- for the Student YouTube Playlist Learning Tracker.

-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- User profiles synced from auth.users
create table if not exists public.profiles (
  id uuid not null
    constraint profiles_pkey primary key
    constraint profiles_id_fkey references auth.users (id) on delete cascade,
  display_name text,
  email text,
  current_streak integer not null default 0
    constraint profiles_current_streak_nonnegative check (current_streak >= 0),
  total_active_days integer not null default 0
    constraint profiles_total_active_days_nonnegative check (total_active_days >= 0),
  last_active_date date,
  primary_playlist_id text
);

comment on table public.profiles is 'Per-user learning profile, streak metrics, and primary active playlist selection.';

-- Shared cache of YouTube playlist metadata
create table if not exists public.playlists (
  youtube_playlist_id text
    constraint playlists_pkey primary key,
  title text not null,
  channel_name text,
  total_videos integer not null
    constraint playlists_total_videos_nonnegative check (total_videos >= 0),
  total_duration_sec integer not null
    constraint playlists_total_duration_sec_nonnegative check (total_duration_sec >= 0),
  last_synced_at timestamptz not null default now()
);

comment on table public.playlists is 'Shared cache of YouTube playlist metadata populated server-side.';

-- Shared ordered video checkpoints belonging to cached playlists
create table if not exists public.playlist_videos (
  id uuid not null default gen_random_uuid()
    constraint playlist_videos_pkey primary key,
  youtube_playlist_id text not null
    constraint playlist_videos_youtube_playlist_id_fkey references public.playlists (youtube_playlist_id) on delete cascade,
  youtube_video_id text not null,
  title text not null,
  position integer not null
    constraint playlist_videos_position_nonnegative check (position >= 0),
  duration_sec integer not null
    constraint playlist_videos_duration_sec_nonnegative check (duration_sec >= 0)
);

comment on table public.playlist_videos is 'Shared ordered list of YouTube videos for each cached playlist.';

-- User subscriptions to playlists along with playback speed and study plan settings
create table if not exists public.user_playlists (
  id uuid not null default gen_random_uuid()
    constraint user_playlists_pkey primary key,
  user_id uuid not null
    constraint user_playlists_user_id_fkey references auth.users (id) on delete cascade,
  youtube_playlist_id text not null
    constraint user_playlists_youtube_playlist_id_fkey references public.playlists (youtube_playlist_id) on delete cascade,
  playback_speed numeric not null default 1.0
    constraint user_playlists_playback_speed_positive check (playback_speed > 0),
  plan_start_date date,
  plan_target_date date,
  plan_daily_mode text
    constraint user_playlists_plan_daily_mode_check check (plan_daily_mode in ('lectures', 'time')),
  plan_daily_target numeric,
  added_at timestamptz not null default now(),
  constraint user_playlists_user_playlist_unique unique (user_id, youtube_playlist_id)
);

comment on table public.user_playlists is 'User-tracked playlists with per-playlist playback speed and study plan configuration.';

-- Per-user completion state for playlist video checkpoints
create table if not exists public.user_checkpoints (
  user_id uuid not null
    constraint user_checkpoints_user_id_fkey references auth.users (id) on delete cascade,
  video_id uuid not null
    constraint user_checkpoints_video_id_fkey references public.playlist_videos (id) on delete cascade,
  youtube_playlist_id text not null
    constraint user_checkpoints_youtube_playlist_id_fkey references public.playlists (youtube_playlist_id) on delete cascade,
  is_completed boolean not null default false,
  completed_at timestamptz,
  constraint user_checkpoints_pkey primary key (user_id, video_id)
);

comment on table public.user_checkpoints is 'Per-user video completion state within tracked playlists.';

-- User tasks shared across Personal Checklist, Overview Daily Goals, and Sidebar Today's Goals
create table if not exists public.tasks (
  id uuid not null default gen_random_uuid()
    constraint tasks_pkey primary key,
  user_id uuid not null
    constraint tasks_user_id_fkey references auth.users (id) on delete cascade,
  title text not null,
  is_completed boolean not null default false,
  deadline timestamptz,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

comment on table public.tasks is 'User daily goals and personal checklist items.';

-- ============================================================================
-- 2. INDEXES
-- ============================================================================

-- Primary query indexes
create index if not exists idx_playlist_videos_playlist_position
  on public.playlist_videos (youtube_playlist_id, position);

create index if not exists idx_user_checkpoints_user_playlist
  on public.user_checkpoints (user_id, youtube_playlist_id);

create index if not exists idx_tasks_user_completed_deadline
  on public.tasks (user_id, is_completed, deadline);

-- Supplementary FK indexes to prevent full-table scans on JOINs and ON DELETE CASCADE
create index if not exists idx_user_playlists_youtube_playlist_id
  on public.user_playlists (youtube_playlist_id);

create index if not exists idx_user_checkpoints_video_id
  on public.user_checkpoints (video_id);

create index if not exists idx_user_checkpoints_youtube_playlist_id
  on public.user_checkpoints (youtube_playlist_id);

-- ============================================================================
-- 3. TRIGGER: AUTO-CREATE PROFILE ON AUTH SIGNUP
-- ============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), '')
    )
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ============================================================================
-- 4. RPC FUNCTION: RECORD DAILY ACTIVITY / STREAK TRACKING
-- ============================================================================

create or replace function public.record_daily_activity(p_today date)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_profile public.profiles;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_today is null then
    raise exception 'p_today must not be null' using errcode = '22004';
  end if;

  -- Lock the profile row to prevent concurrent calls from double-counting the same day
  select *
  into v_profile
  from public.profiles
  where id = v_user_id
  for update;

  if not found then
    raise exception 'Profile not found for user %', v_user_id using errcode = 'P0002';
  end if;

  if v_profile.last_active_date = p_today then
    return v_profile;
  elsif v_profile.last_active_date = (p_today - 1) then
    update public.profiles
    set
      current_streak = coalesce(current_streak, 0) + 1,
      total_active_days = coalesce(total_active_days, 0) + 1,
      last_active_date = p_today
    where id = v_user_id
    returning * into v_profile;
  else
    update public.profiles
    set
      current_streak = 1,
      total_active_days = coalesce(total_active_days, 0) + 1,
      last_active_date = p_today
    where id = v_user_id
    returning * into v_profile;
  end if;

  return v_profile;
end;
$$;

revoke execute on function public.record_daily_activity(date) from public;
revoke execute on function public.record_daily_activity(date) from anon;
grant execute on function public.record_daily_activity(date) to authenticated;
grant execute on function public.record_daily_activity(date) to service_role;

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS)
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_videos enable row level security;
alter table public.user_playlists enable row level security;
alter table public.user_checkpoints enable row level security;
alter table public.tasks enable row level security;

-- profiles: SELECT and UPDATE own row
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- playlists: SELECT for authenticated users only; writes restricted to service_role
drop policy if exists "Authenticated users can view playlists" on public.playlists;
create policy "Authenticated users can view playlists"
  on public.playlists
  for select
  to authenticated
  using (true);

-- playlist_videos: SELECT for authenticated users only; writes restricted to service_role
drop policy if exists "Authenticated users can view playlist videos" on public.playlist_videos;
create policy "Authenticated users can view playlist videos"
  on public.playlist_videos
  for select
  to authenticated
  using (true);

-- user_playlists: full CRUD on own rows
drop policy if exists "Users can view own playlists" on public.user_playlists;
create policy "Users can view own playlists"
  on public.user_playlists
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own playlists" on public.user_playlists;
create policy "Users can insert own playlists"
  on public.user_playlists
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own playlists" on public.user_playlists;
create policy "Users can update own playlists"
  on public.user_playlists
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own playlists" on public.user_playlists;
create policy "Users can delete own playlists"
  on public.user_playlists
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- user_checkpoints: full CRUD on own rows
drop policy if exists "Users can view own checkpoints" on public.user_checkpoints;
create policy "Users can view own checkpoints"
  on public.user_checkpoints
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own checkpoints" on public.user_checkpoints;
create policy "Users can insert own checkpoints"
  on public.user_checkpoints
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own checkpoints" on public.user_checkpoints;
create policy "Users can update own checkpoints"
  on public.user_checkpoints
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own checkpoints" on public.user_checkpoints;
create policy "Users can delete own checkpoints"
  on public.user_checkpoints
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- tasks: full CRUD on own rows
drop policy if exists "Users can view own tasks" on public.tasks;
create policy "Users can view own tasks"
  on public.tasks
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own tasks" on public.tasks;
create policy "Users can insert own tasks"
  on public.tasks
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own tasks" on public.tasks;
create policy "Users can update own tasks"
  on public.tasks
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own tasks" on public.tasks;
create policy "Users can delete own tasks"
  on public.tasks
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
