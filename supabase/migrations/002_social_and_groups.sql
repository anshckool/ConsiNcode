-- 002_social_and_groups.sql
-- Additive social, profile, friends, and study groups schema, RLS policies, and RPCs.

-- ============================================================================
-- 1. EXTEND PROFILES (NON-BREAKING)
-- ============================================================================

alter table public.profiles
  add column if not exists bio text,
  add column if not exists current_focus text,
  add column if not exists avatar_url text,
  add column if not exists friend_code text,
  add column if not exists profile_visibility text not null default 'friends',
  add column if not exists default_anonymous boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_friend_code_key'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_friend_code_key unique (friend_code);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_profile_visibility_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_profile_visibility_check
      check (profile_visibility in ('friends', 'groups'));
  end if;
end $$;

-- Helper to generate a unique TT-XXXX uppercase alphanumeric friend code
create or replace function public.generate_unique_friend_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_i integer;
  v_exists boolean;
begin
  loop
    v_code := 'TT-';
    for v_i in 1..4 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::integer, 1);
    end loop;

    select exists(
      select 1 from public.profiles where friend_code = v_code
    ) into v_exists;

    exit when not v_exists;
  end loop;

  return v_code;
end;
$$;

-- Backfill unique friend_code for any existing profiles without one
do $$
declare
  v_row record;
begin
  for v_row in
    select id from public.profiles where friend_code is null
  loop
    update public.profiles
    set friend_code = public.generate_unique_friend_code()
    where id = v_row.id and friend_code is null;
  end loop;
end $$;

-- Update handle_new_user() trigger to populate avatar_url and friend_code
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name, avatar_url, friend_code)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), '')
    ),
    nullif(btrim(new.raw_user_meta_data ->> 'avatar_url'), ''),
    public.generate_unique_friend_code()
  )
  on conflict (id) do update
    set email = coalesce(public.profiles.email, excluded.email),
        avatar_url = coalesce(public.profiles.avatar_url, excluded.avatar_url),
        friend_code = coalesce(public.profiles.friend_code, excluded.friend_code);

  return new;
end;
$$;

-- Ensure any profile insert/update always has a unique friend_code
create or replace function public.ensure_profile_friend_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.friend_code is null or btrim(new.friend_code) = '' then
    new.friend_code := public.generate_unique_friend_code();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_ensure_friend_code on public.profiles;
create trigger trg_profiles_ensure_friend_code
  before insert or update on public.profiles
  for each row
  execute function public.ensure_profile_friend_code();

-- ============================================================================
-- 2. NEW TABLES
-- ============================================================================

create table if not exists public.friendships (
  id uuid not null default gen_random_uuid()
    constraint friendships_pkey primary key,
  requester_id uuid not null
    constraint friendships_requester_id_fkey references auth.users (id) on delete cascade,
  addressee_id uuid not null
    constraint friendships_addressee_id_fkey references auth.users (id) on delete cascade,
  status text not null default 'pending'
    constraint friendships_status_check check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_no_self check (requester_id <> addressee_id)
);

create unique index if not exists idx_friendships_pair_unique
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index if not exists idx_friendships_requester_status
  on public.friendships (requester_id, status);

create index if not exists idx_friendships_addressee_status
  on public.friendships (addressee_id, status);

create table if not exists public.study_groups (
  id uuid not null default gen_random_uuid()
    constraint study_groups_pkey primary key,
  name text not null,
  slug text not null
    constraint study_groups_slug_key unique,
  join_code text not null
    constraint study_groups_join_code_key unique,
  youtube_playlist_id text not null
    constraint study_groups_youtube_playlist_id_fkey references public.playlists (youtube_playlist_id) on delete cascade,
  created_by uuid not null
    constraint study_groups_created_by_fkey references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_study_groups_playlist
  on public.study_groups (youtube_playlist_id);

create table if not exists public.group_members (
  group_id uuid not null
    constraint group_members_group_id_fkey references public.study_groups (id) on delete cascade,
  user_id uuid not null
    constraint group_members_user_id_fkey references auth.users (id) on delete cascade,
  is_anonymous boolean not null default false,
  joined_at timestamptz not null default now(),
  constraint group_members_pkey primary key (group_id, user_id)
);

create index if not exists idx_group_members_user_id
  on public.group_members (user_id);

create table if not exists public.group_invites (
  id uuid not null default gen_random_uuid()
    constraint group_invites_pkey primary key,
  group_id uuid not null
    constraint group_invites_group_id_fkey references public.study_groups (id) on delete cascade,
  inviter_id uuid not null
    constraint group_invites_inviter_id_fkey references auth.users (id) on delete cascade,
  invitee_id uuid not null
    constraint group_invites_invitee_id_fkey references auth.users (id) on delete cascade,
  status text not null default 'pending'
    constraint group_invites_status_check check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  constraint group_invites_group_invitee_unique unique (group_id, invitee_id)
);

create index if not exists idx_group_invites_invitee_status
  on public.group_invites (invitee_id, status);

-- ============================================================================
-- 3. RLS POLICIES
-- ============================================================================

alter table public.friendships enable row level security;
alter table public.study_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invites enable row level security;

-- Helper to check group membership without recursive RLS
create or replace function public.is_group_member(p_group_id uuid, p_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members
    where group_id = p_group_id
      and user_id = p_user_id
  );
$$;

-- friendships
drop policy if exists "Users can view own friendships" on public.friendships;
create policy "Users can view own friendships"
  on public.friendships
  for select
  to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));

drop policy if exists "Users can insert own friend requests" on public.friendships;
create policy "Users can insert own friend requests"
  on public.friendships
  for insert
  to authenticated
  with check ((select auth.uid()) = requester_id);

drop policy if exists "Users can update own friendships" on public.friendships;
create policy "Users can update own friendships"
  on public.friendships
  for update
  to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id))
  with check ((select auth.uid()) in (requester_id, addressee_id));

drop policy if exists "Users can delete own friendships" on public.friendships;
create policy "Users can delete own friendships"
  on public.friendships
  for delete
  to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));

-- study_groups
drop policy if exists "Authenticated users can view study groups" on public.study_groups;
create policy "Authenticated users can view study groups"
  on public.study_groups
  for select
  to authenticated
  using (true);

drop policy if exists "Users can create study groups" on public.study_groups;
create policy "Users can create study groups"
  on public.study_groups
  for insert
  to authenticated
  with check ((select auth.uid()) = created_by);

drop policy if exists "Creators can update study groups" on public.study_groups;
create policy "Creators can update study groups"
  on public.study_groups
  for update
  to authenticated
  using ((select auth.uid()) = created_by)
  with check ((select auth.uid()) = created_by);

drop policy if exists "Creators can delete study groups" on public.study_groups;
create policy "Creators can delete study groups"
  on public.study_groups
  for delete
  to authenticated
  using ((select auth.uid()) = created_by);

-- group_members
drop policy if exists "Group members can view fellow members" on public.group_members;
create policy "Group members can view fellow members"
  on public.group_members
  for select
  to authenticated
  using (public.is_group_member(group_id, (select auth.uid())));

drop policy if exists "Users can join groups as themselves" on public.group_members;
create policy "Users can join groups as themselves"
  on public.group_members
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own group membership" on public.group_members;
create policy "Users can update own group membership"
  on public.group_members
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can leave groups" on public.group_members;
create policy "Users can leave groups"
  on public.group_members
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- group_invites
drop policy if exists "Users can view own group invites" on public.group_invites;
create policy "Users can view own group invites"
  on public.group_invites
  for select
  to authenticated
  using ((select auth.uid()) in (inviter_id, invitee_id));

drop policy if exists "Users can send group invites" on public.group_invites;
create policy "Users can send group invites"
  on public.group_invites
  for insert
  to authenticated
  with check ((select auth.uid()) = inviter_id);

drop policy if exists "Users can update own group invites" on public.group_invites;
create policy "Users can update own group invites"
  on public.group_invites
  for update
  to authenticated
  using ((select auth.uid()) in (inviter_id, invitee_id))
  with check ((select auth.uid()) in (inviter_id, invitee_id));

-- ============================================================================
-- 4. SECURITY DEFINER RPC FUNCTIONS
-- ============================================================================

-- 4.1 create_study_group
create or replace function public.create_study_group(
  p_name text,
  p_slug text,
  p_youtube_playlist_id text
)
returns public.study_groups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text;
  v_join_code text;
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_i integer;
  v_code_exists boolean;
  v_default_anon boolean := false;
  v_group public.study_groups;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_name = '' then
    raise exception 'Group name is required' using errcode = '22023';
  end if;

  v_slug := regexp_replace(lower(btrim(coalesce(p_slug, ''))), '[^a-z0-9-]+', '-', 'g');
  v_slug := regexp_replace(v_slug, '^-+|-+$', '', 'g');
  if v_slug = '' then
    v_slug := regexp_replace(lower(v_name), '[^a-z0-9-]+', '-', 'g');
    v_slug := regexp_replace(v_slug, '^-+|-+$', '', 'g');
  end if;
  if v_slug = '' then
    raise exception 'A valid short link slug is required' using errcode = '22023';
  end if;

  if exists(select 1 from public.study_groups where slug = v_slug) then
    raise exception 'Short link "/%" is already taken', v_slug using errcode = '23505';
  end if;

  if not exists(select 1 from public.playlists where youtube_playlist_id = p_youtube_playlist_id) then
    raise exception 'Playlist not found in cache' using errcode = 'P0002';
  end if;

  loop
    v_join_code := '';
    for v_i in 1..6 loop
      v_join_code := v_join_code || substr(v_chars, 1 + floor(random() * length(v_chars))::integer, 1);
    end loop;

    select exists(
      select 1 from public.study_groups where join_code = v_join_code
    ) into v_code_exists;

    exit when not v_code_exists;
  end loop;

  select coalesce(default_anonymous, false)
  into v_default_anon
  from public.profiles
  where id = v_user_id;

  insert into public.study_groups (name, slug, join_code, youtube_playlist_id, created_by)
  values (v_name, v_slug, v_join_code, p_youtube_playlist_id, v_user_id)
  returning * into v_group;

  insert into public.group_members (group_id, user_id, is_anonymous)
  values (v_group.id, v_user_id, coalesce(v_default_anon, false))
  on conflict (group_id, user_id) do nothing;

  insert into public.user_playlists (user_id, youtube_playlist_id)
  values (v_user_id, p_youtube_playlist_id)
  on conflict (user_id, youtube_playlist_id) do nothing;

  return v_group;
end;
$$;

-- 4.2 join_group
create or replace function public.join_group(
  p_identifier text,
  p_is_anonymous boolean default null
)
returns public.study_groups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_ident text := btrim(coalesce(p_identifier, ''));
  v_group public.study_groups;
  v_default_anon boolean := false;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_ident = '' then
    raise exception 'Group slug or join code is required' using errcode = '22023';
  end if;

  select *
  into v_group
  from public.study_groups
  where lower(slug) = lower(v_ident)
     or upper(join_code) = upper(v_ident)
  limit 1;

  if not found then
    raise exception 'Study group not found' using errcode = 'P0002';
  end if;

  select coalesce(default_anonymous, false)
  into v_default_anon
  from public.profiles
  where id = v_user_id;

  insert into public.group_members (group_id, user_id, is_anonymous)
  values (v_group.id, v_user_id, coalesce(p_is_anonymous, v_default_anon, false))
  on conflict (group_id, user_id) do nothing;

  insert into public.user_playlists (user_id, youtube_playlist_id)
  values (v_user_id, v_group.youtube_playlist_id)
  on conflict (user_id, youtube_playlist_id) do nothing;

  update public.group_invites
  set status = 'accepted'
  where group_id = v_group.id
    and invitee_id = v_user_id
    and status = 'pending';

  return v_group;
end;
$$;

-- 4.3 get_group_leaderboard
create or replace function public.get_group_leaderboard(p_group_id uuid)
returns table (
  rank integer,
  user_id uuid,
  display_name text,
  avatar_url text,
  is_anonymous boolean,
  is_current_user boolean,
  watched_sec integer,
  watch_time_pct numeric,
  videos_completed integer,
  total_videos integer,
  total_duration_sec integer,
  current_streak integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_playlist_id text;
  v_total_videos integer;
  v_total_duration_sec integer;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if not public.is_group_member(p_group_id, v_user_id) then
    raise exception 'You are not a member of this study group' using errcode = '42501';
  end if;

  select sg.youtube_playlist_id, p.total_videos, p.total_duration_sec
  into v_playlist_id, v_total_videos, v_total_duration_sec
  from public.study_groups sg
  join public.playlists p on p.youtube_playlist_id = sg.youtube_playlist_id
  where sg.id = p_group_id;

  if not found then
    raise exception 'Study group not found' using errcode = 'P0002';
  end if;

  return query
  with member_stats as (
    select
      gm.user_id,
      gm.is_anonymous,
      (gm.user_id = v_user_id) as is_current_user,
      case
        when gm.is_anonymous and gm.user_id <> v_user_id then 'Anonymous'
        else coalesce(nullif(btrim(pr.display_name), ''), 'Student')
      end as display_name,
      case
        when gm.is_anonymous and gm.user_id <> v_user_id then null
        else pr.avatar_url
      end as avatar_url,
      coalesce(sum(pv.duration_sec) filter (where uc.is_completed), 0)::integer as watched_sec,
      coalesce(count(uc.video_id) filter (where uc.is_completed), 0)::integer as videos_completed,
      coalesce(pr.current_streak, 0)::integer as current_streak
    from public.group_members gm
    join public.profiles pr on pr.id = gm.user_id
    left join public.user_checkpoints uc
      on uc.user_id = gm.user_id
     and uc.youtube_playlist_id = v_playlist_id
     and uc.is_completed = true
    left join public.playlist_videos pv
      on pv.id = uc.video_id
    where gm.group_id = p_group_id
    group by gm.user_id, gm.is_anonymous, pr.display_name, pr.avatar_url, pr.current_streak
  )
  select
    row_number() over (
      order by
        coalesce(round((ms.watched_sec::numeric / nullif(v_total_duration_sec, 0)) * 100, 1), 0) desc,
        ms.watched_sec desc,
        ms.current_streak desc,
        ms.user_id asc
    )::integer as rank,
    ms.user_id,
    ms.display_name,
    ms.avatar_url,
    ms.is_anonymous,
    ms.is_current_user,
    ms.watched_sec,
    coalesce(round((ms.watched_sec::numeric / nullif(v_total_duration_sec, 0)) * 100, 1), 0)::numeric as watch_time_pct,
    ms.videos_completed,
    v_total_videos as total_videos,
    v_total_duration_sec as total_duration_sec,
    ms.current_streak
  from member_stats ms
  order by rank asc;
end;
$$;

-- 4.4 send_friend_request
create or replace function public.send_friend_request(p_identifier text)
returns public.friendships
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_ident text := btrim(coalesce(p_identifier, ''));
  v_target_id uuid;
  v_existing public.friendships;
  v_result public.friendships;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_ident = '' then
    raise exception 'Please enter a friend code or email' using errcode = '22023';
  end if;

  select id
  into v_target_id
  from public.profiles
  where upper(friend_code) = upper(v_ident)
     or lower(email) = lower(v_ident)
  limit 1;

  if v_target_id is null then
    select u.id
    into v_target_id
    from auth.users u
    where lower(u.email) = lower(v_ident)
    limit 1;

    if v_target_id is not null then
      insert into public.profiles (id, email, display_name, avatar_url, friend_code)
      select
        u.id,
        u.email,
        coalesce(
          nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
          nullif(split_part(coalesce(u.email, ''), '@', 1), '')
        ),
        nullif(btrim(u.raw_user_meta_data ->> 'avatar_url'), ''),
        public.generate_unique_friend_code()
      from auth.users u
      where u.id = v_target_id
      on conflict (id) do nothing;
    end if;
  end if;

  if v_target_id is null then
    raise exception 'No user found with that friend code or email' using errcode = 'P0002';
  end if;

  if v_target_id = v_user_id then
    raise exception 'You cannot send a friend request to yourself' using errcode = '22023';
  end if;

  select *
  into v_existing
  from public.friendships
  where least(requester_id, addressee_id) = least(v_user_id, v_target_id)
    and greatest(requester_id, addressee_id) = greatest(v_user_id, v_target_id)
  limit 1;

  if found then
    if v_existing.status = 'accepted' then
      raise exception 'You are already friends with this user' using errcode = '23505';
    elsif v_existing.status = 'pending' then
      if v_existing.addressee_id = v_user_id then
        update public.friendships
        set status = 'accepted', updated_at = now()
        where id = v_existing.id
        returning * into v_result;
        return v_result;
      else
        raise exception 'Friend request already sent' using errcode = '23505';
      end if;
    else
      -- Previously declined: allow re-requesting
      update public.friendships
      set requester_id = v_user_id,
          addressee_id = v_target_id,
          status = 'pending',
          updated_at = now()
      where id = v_existing.id
      returning * into v_result;
      return v_result;
    end if;
  end if;

  insert into public.friendships (requester_id, addressee_id, status)
  values (v_user_id, v_target_id, 'pending')
  returning * into v_result;

  return v_result;
end;
$$;

-- 4.5 get_friends_overview
create or replace function public.get_friends_overview()
returns table (
  friendship_id uuid,
  user_id uuid,
  display_name text,
  avatar_url text,
  current_streak integer,
  mutual_groups_count integer,
  total_checkpoints_done integer,
  total_watched_sec integer,
  top_playlist_title text,
  top_playlist_pct numeric
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  return query
  with accepted_friends as (
    select
      f.id as friendship_id,
      case
        when f.requester_id = v_user_id then f.addressee_id
        else f.requester_id
      end as friend_id
    from public.friendships f
    where f.status = 'accepted'
      and (f.requester_id = v_user_id or f.addressee_id = v_user_id)
  ),
  mutual_groups as (
    select
      af.friend_id,
      count(distinct gm_friend.group_id)::integer as mutual_count
    from accepted_friends af
    join public.group_members gm_friend on gm_friend.user_id = af.friend_id
    join public.group_members gm_me
      on gm_me.group_id = gm_friend.group_id
     and gm_me.user_id = v_user_id
    group by af.friend_id
  ),
  checkpoint_totals as (
    select
      af.friend_id,
      count(uc.video_id)::integer as total_done,
      coalesce(sum(pv.duration_sec), 0)::integer as total_sec
    from accepted_friends af
    left join public.user_checkpoints uc
      on uc.user_id = af.friend_id
     and uc.is_completed = true
    left join public.playlist_videos pv
      on pv.id = uc.video_id
    group by af.friend_id
  ),
  playlist_progress as (
    select
      af.friend_id,
      p.title,
      coalesce(round((coalesce(sum(pv.duration_sec) filter (where uc.is_completed), 0)::numeric / nullif(p.total_duration_sec, 0)) * 100, 1), 0)::numeric as pct,
      exists (
        select 1
        from public.user_playlists up_me
        where up_me.user_id = v_user_id
          and up_me.youtube_playlist_id = up.youtube_playlist_id
      ) as is_shared
    from accepted_friends af
    join public.user_playlists up on up.user_id = af.friend_id
    join public.playlists p on p.youtube_playlist_id = up.youtube_playlist_id
    left join public.user_checkpoints uc
      on uc.user_id = af.friend_id
     and uc.youtube_playlist_id = up.youtube_playlist_id
     and uc.is_completed = true
    left join public.playlist_videos pv on pv.id = uc.video_id
    group by af.friend_id, up.youtube_playlist_id, p.title, p.total_duration_sec
  ),
  top_playlist as (
    select distinct on (pp.friend_id)
      pp.friend_id,
      pp.title,
      pp.pct
    from playlist_progress pp
    order by pp.friend_id, pp.is_shared desc, pp.pct desc, pp.title asc
  )
  select
    af.friendship_id,
    af.friend_id as user_id,
    coalesce(nullif(btrim(pr.display_name), ''), 'Student') as display_name,
    pr.avatar_url,
    coalesce(pr.current_streak, 0)::integer as current_streak,
    coalesce(mg.mutual_count, 0)::integer as mutual_groups_count,
    coalesce(ct.total_done, 0)::integer as total_checkpoints_done,
    coalesce(ct.total_sec, 0)::integer as total_watched_sec,
    tp.title as top_playlist_title,
    coalesce(tp.pct, 0)::numeric as top_playlist_pct
  from accepted_friends af
  join public.profiles pr on pr.id = af.friend_id
  left join mutual_groups mg on mg.friend_id = af.friend_id
  left join checkpoint_totals ct on ct.friend_id = af.friend_id
  left join top_playlist tp on tp.friend_id = af.friend_id
  order by pr.current_streak desc, ct.total_sec desc, display_name asc;
end;
$$;

-- 4.6 get_friend_profile
create or replace function public.get_friend_profile(p_target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_target public.profiles;
  v_is_friend boolean := false;
  v_shares_group boolean := false;
  v_checkpoints_done integer := 0;
  v_time_watched_sec integer := 0;
  v_playlists_total integer := 0;
  v_playlists_completed integer := 0;
  v_study_groups_count integer := 0;
  v_shared_playlists jsonb := '[]'::jsonb;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select *
  into v_target
  from public.profiles
  where id = p_target_user_id;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  select exists(
    select 1
    from public.friendships
    where status = 'accepted'
      and least(requester_id, addressee_id) = least(v_user_id, p_target_user_id)
      and greatest(requester_id, addressee_id) = greatest(v_user_id, p_target_user_id)
  ) into v_is_friend;

  select exists(
    select 1
    from public.group_members gm1
    join public.group_members gm2 on gm2.group_id = gm1.group_id
    where gm1.user_id = v_user_id
      and gm2.user_id = p_target_user_id
  ) into v_shares_group;

  if p_target_user_id <> v_user_id
     and not v_is_friend
     and not (v_target.profile_visibility = 'groups' and v_shares_group) then
    raise exception 'You do not have permission to view this profile' using errcode = '42501';
  end if;

  select
    count(uc.video_id)::integer,
    coalesce(sum(pv.duration_sec), 0)::integer
  into v_checkpoints_done, v_time_watched_sec
  from public.user_checkpoints uc
  join public.playlist_videos pv on pv.id = uc.video_id
  where uc.user_id = p_target_user_id
    and uc.is_completed = true;

  with target_playlists as (
    select
      up.youtube_playlist_id,
      p.total_videos,
      count(uc.video_id) filter (where uc.is_completed)::integer as done_count
    from public.user_playlists up
    join public.playlists p on p.youtube_playlist_id = up.youtube_playlist_id
    left join public.user_checkpoints uc
      on uc.user_id = p_target_user_id
     and uc.youtube_playlist_id = up.youtube_playlist_id
     and uc.is_completed = true
    where up.user_id = p_target_user_id
    group by up.youtube_playlist_id, p.total_videos
  )
  select
    count(*)::integer,
    count(*) filter (where total_videos > 0 and done_count >= total_videos)::integer
  into v_playlists_total, v_playlists_completed
  from target_playlists;

  select count(*)::integer
  into v_study_groups_count
  from public.group_members
  where user_id = p_target_user_id;

  with shared as (
    select
      p.youtube_playlist_id,
      p.title,
      p.channel_name,
      p.total_videos,
      p.total_duration_sec,
      coalesce(round((coalesce(sum(pv_t.duration_sec) filter (where uc_t.is_completed), 0)::numeric / nullif(p.total_duration_sec, 0)) * 100, 1), 0)::numeric as friend_pct,
      coalesce(round((coalesce(sum(pv_m.duration_sec) filter (where uc_m.is_completed), 0)::numeric / nullif(p.total_duration_sec, 0)) * 100, 1), 0)::numeric as your_pct
    from public.user_playlists up_t
    join public.user_playlists up_m
      on up_m.youtube_playlist_id = up_t.youtube_playlist_id
     and up_m.user_id = v_user_id
    join public.playlists p on p.youtube_playlist_id = up_t.youtube_playlist_id
    left join public.user_checkpoints uc_t
      on uc_t.user_id = p_target_user_id
     and uc_t.youtube_playlist_id = p.youtube_playlist_id
     and uc_t.is_completed = true
    left join public.playlist_videos pv_t on pv_t.id = uc_t.video_id
    left join public.user_checkpoints uc_m
      on uc_m.user_id = v_user_id
     and uc_m.youtube_playlist_id = p.youtube_playlist_id
     and uc_m.is_completed = true
    left join public.playlist_videos pv_m on pv_m.id = uc_m.video_id
    where up_t.user_id = p_target_user_id
    group by p.youtube_playlist_id, p.title, p.channel_name, p.total_videos, p.total_duration_sec
    order by p.title asc
  )
  select coalesce(jsonb_agg(to_jsonb(shared)), '[]'::jsonb)
  into v_shared_playlists
  from shared;

  return jsonb_build_object(
    'user_id', v_target.id,
    'display_name', coalesce(nullif(btrim(v_target.display_name), ''), 'Student'),
    'avatar_url', v_target.avatar_url,
    'bio', v_target.bio,
    'current_focus', v_target.current_focus,
    'current_streak', coalesce(v_target.current_streak, 0),
    'total_active_days', coalesce(v_target.total_active_days, 0),
    'is_friend', v_is_friend,
    'stats', jsonb_build_object(
      'checkpoints_done', v_checkpoints_done,
      'time_watched_sec', v_time_watched_sec,
      'playlists_completed', v_playlists_completed,
      'playlists_total', v_playlists_total,
      'study_groups_count', v_study_groups_count
    ),
    'shared_playlists', v_shared_playlists
  );
end;
$$;

-- ============================================================================
-- 5. SUPPLEMENTARY HELPER RPCs FOR SAFE CROSS-USER DISPLAY NAMES
-- ============================================================================

create or replace function public.get_friend_requests()
returns table (
  id uuid,
  requester_id uuid,
  addressee_id uuid,
  direction text,
  other_user_id uuid,
  other_display_name text,
  other_avatar_url text,
  other_streak integer,
  created_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select
    f.id,
    f.requester_id,
    f.addressee_id,
    case when f.addressee_id = (select auth.uid()) then 'incoming' else 'outgoing' end as direction,
    case when f.addressee_id = (select auth.uid()) then f.requester_id else f.addressee_id end as other_user_id,
    coalesce(nullif(btrim(pr.display_name), ''), 'Student') as other_display_name,
    pr.avatar_url as other_avatar_url,
    coalesce(pr.current_streak, 0) as other_streak,
    f.created_at
  from public.friendships f
  left join public.profiles pr
    on pr.id = case when f.addressee_id = (select auth.uid()) then f.requester_id else f.addressee_id end
  where f.status = 'pending'
    and (f.requester_id = (select auth.uid()) or f.addressee_id = (select auth.uid()))
  order by f.created_at desc;
$$;

create or replace function public.get_my_group_invites()
returns table (
  id uuid,
  group_id uuid,
  group_name text,
  group_slug text,
  join_code text,
  playlist_title text,
  inviter_id uuid,
  inviter_display_name text,
  created_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select
    gi.id,
    gi.group_id,
    sg.name as group_name,
    sg.slug as group_slug,
    sg.join_code,
    p.title as playlist_title,
    gi.inviter_id,
    coalesce(nullif(btrim(pr.display_name), ''), 'Student') as inviter_display_name,
    gi.created_at
  from public.group_invites gi
  join public.study_groups sg on sg.id = gi.group_id
  join public.playlists p on p.youtube_playlist_id = sg.youtube_playlist_id
  join public.profiles pr on pr.id = gi.inviter_id
  where gi.invitee_id = (select auth.uid())
    and gi.status = 'pending'
  order by gi.created_at desc;
$$;

create or replace function public.get_my_study_groups()
returns table (
  id uuid,
  name text,
  slug text,
  join_code text,
  youtube_playlist_id text,
  playlist_title text,
  playlist_channel text,
  total_videos integer,
  total_duration_sec integer,
  created_by uuid,
  created_at timestamptz,
  is_anonymous boolean,
  member_count integer,
  your_rank integer,
  your_watch_time_pct numeric
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  return query
  with my_groups as (
    select
      sg.id,
      sg.name,
      sg.slug,
      sg.join_code,
      sg.youtube_playlist_id,
      p.title as playlist_title,
      p.channel_name as playlist_channel,
      p.total_videos,
      p.total_duration_sec,
      sg.created_by,
      sg.created_at,
      gm.is_anonymous
    from public.group_members gm
    join public.study_groups sg on sg.id = gm.group_id
    join public.playlists p on p.youtube_playlist_id = sg.youtube_playlist_id
    where gm.user_id = v_user_id
  ),
  member_counts as (
    select gm.group_id, count(*)::integer as cnt
    from public.group_members gm
    where gm.group_id in (select mg.id from my_groups mg)
    group by gm.group_id
  ),
  all_member_scores as (
    select
      mg.id as group_id,
      gm.user_id,
      coalesce(sum(pv.duration_sec) filter (where uc.is_completed), 0)::integer as watched_sec,
      coalesce(round((coalesce(sum(pv.duration_sec) filter (where uc.is_completed), 0)::numeric / nullif(mg.total_duration_sec, 0)) * 100, 1), 0)::numeric as pct,
      coalesce(pr.current_streak, 0)::integer as current_streak
    from my_groups mg
    join public.group_members gm on gm.group_id = mg.id
    join public.profiles pr on pr.id = gm.user_id
    left join public.user_checkpoints uc
      on uc.user_id = gm.user_id
     and uc.youtube_playlist_id = mg.youtube_playlist_id
     and uc.is_completed = true
    left join public.playlist_videos pv on pv.id = uc.video_id
    group by mg.id, mg.total_duration_sec, gm.user_id, pr.current_streak
  ),
  ranked as (
    select
      ams.group_id,
      ams.user_id,
      ams.pct,
      row_number() over (
        partition by ams.group_id
        order by ams.pct desc, ams.watched_sec desc, ams.current_streak desc, ams.user_id asc
      )::integer as rnk
    from all_member_scores ams
  )
  select
    mg.id,
    mg.name,
    mg.slug,
    mg.join_code,
    mg.youtube_playlist_id,
    mg.playlist_title,
    mg.playlist_channel,
    mg.total_videos,
    mg.total_duration_sec,
    mg.created_by,
    mg.created_at,
    mg.is_anonymous,
    coalesce(mc.cnt, 1)::integer as member_count,
    coalesce(rk.rnk, 1)::integer as your_rank,
    coalesce(rk.pct, 0)::numeric as your_watch_time_pct
  from my_groups mg
  left join member_counts mc on mc.group_id = mg.id
  left join ranked rk on rk.group_id = mg.id and rk.user_id = v_user_id
  order by mg.created_at desc;
end;
$$;

-- Grants for all new RPC functions
revoke execute on function public.create_study_group(text, text, text) from public, anon;
grant execute on function public.create_study_group(text, text, text) to authenticated, service_role;

revoke execute on function public.join_group(text, boolean) from public, anon;
grant execute on function public.join_group(text, boolean) to authenticated, service_role;

revoke execute on function public.get_group_leaderboard(uuid) from public, anon;
grant execute on function public.get_group_leaderboard(uuid) to authenticated, service_role;

revoke execute on function public.send_friend_request(text) from public, anon;
grant execute on function public.send_friend_request(text) to authenticated, service_role;

revoke execute on function public.get_friends_overview() from public, anon;
grant execute on function public.get_friends_overview() to authenticated, service_role;

revoke execute on function public.get_friend_profile(uuid) from public, anon;
grant execute on function public.get_friend_profile(uuid) to authenticated, service_role;

revoke execute on function public.get_friend_requests() from public, anon;
grant execute on function public.get_friend_requests() to authenticated, service_role;

revoke execute on function public.get_my_group_invites() from public, anon;
grant execute on function public.get_my_group_invites() to authenticated, service_role;

revoke execute on function public.get_my_study_groups() from public, anon;
grant execute on function public.get_my_study_groups() to authenticated, service_role;

-- Force PostgREST to reload its schema cache immediately
notify pgrst, 'reload schema';
