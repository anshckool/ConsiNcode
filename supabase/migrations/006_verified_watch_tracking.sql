-- =============================================================================
-- Migration 006: Hybrid Verified Watch Tracking (Anti-Cheat + Grandfathering)
-- =============================================================================

-- 1. Extend public.user_checkpoints (non-breaking)
alter table public.user_checkpoints
  add column if not exists is_verified boolean not null default false,
  add column if not exists verified_watched_sec integer not null default 0,
  add column if not exists last_position_sec integer not null default 0,
  add column if not exists watched_buckets integer[] not null default '{}',
  add column if not exists last_heartbeat_at timestamptz;

-- 2. Grandfather all existing completed checkpoints so historical progress &
--    group leaderboards remain 100% intact.
update public.user_checkpoints
set is_verified = true
where is_completed = true;

-- 3. Lock down direct client writes on public.user_checkpoints.
--    Keep SELECT policy ("Users can view own checkpoints").
drop policy if exists "Users can insert own checkpoints" on public.user_checkpoints;
drop policy if exists "Users can update own checkpoints" on public.user_checkpoints;
drop policy if exists "Users can delete own checkpoints" on public.user_checkpoints;

-- 4. Heartbeat & Auto-Complete RPC: public.record_watch_heartbeat
create or replace function public.record_watch_heartbeat(
  p_youtube_playlist_id text,
  p_video_id uuid,
  p_new_buckets integer[],
  p_current_position_sec integer,
  p_playback_rate numeric,
  p_today date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_duration_sec integer;
  v_rate numeric;
  v_position_sec integer;
  v_cp public.user_checkpoints%rowtype;
  v_max_bucket integer;
  v_elapsed numeric;
  v_max_allowed_sec integer;
  v_max_new_buckets integer;
  v_accepted_buckets integer[];
  v_merged_buckets integer[];
  v_verified_sec integer;
  v_reached_threshold boolean;
  v_just_verified boolean := false;
  v_is_completed boolean;
  v_is_verified boolean;
  v_completed_at timestamptz;
  v_watch_pct integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select pv.duration_sec
  into v_duration_sec
  from public.playlist_videos pv
  where pv.id = p_video_id
    and pv.youtube_playlist_id = p_youtube_playlist_id;

  if not found then
    raise exception 'Video not found in playlist' using errcode = 'P0002';
  end if;

  v_duration_sec := greatest(coalesce(v_duration_sec, 0), 0);
  v_rate := least(2.0, greatest(0.5, coalesce(p_playback_rate, 1.0)));
  v_position_sec := least(greatest(coalesce(p_current_position_sec, 0), 0), v_duration_sec);

  insert into public.user_checkpoints (user_id, video_id, youtube_playlist_id)
  values (v_uid, p_video_id, p_youtube_playlist_id)
  on conflict (user_id, video_id) do nothing;

  select *
  into v_cp
  from public.user_checkpoints
  where user_id = v_uid
    and video_id = p_video_id
  for update;

  -- 5-second bucket bounds
  v_max_bucket := floor(greatest(v_duration_sec - 1, 0) / 5.0)::integer;

  -- Wall-clock anti-cheat cap
  if v_cp.last_heartbeat_at is not null then
    v_elapsed := greatest(0, extract(epoch from (now() - v_cp.last_heartbeat_at)));
    v_max_allowed_sec := least(120, greatest(10, ceil((v_elapsed * v_rate) + 10)))::integer;
  else
    v_max_allowed_sec := 70;
  end if;

  v_max_new_buckets := ceil(v_max_allowed_sec / 5.0)::integer;

  -- Filter incoming buckets: non-negative, within video range, not already recorded, capped
  select coalesce(array_agg(b order by b), '{}'::integer[])
  into v_accepted_buckets
  from (
    select distinct nb as b
    from unnest(coalesce(p_new_buckets, '{}'::integer[])) as nb
    where nb >= 0
      and nb <= v_max_bucket
      and not (nb = any(coalesce(v_cp.watched_buckets, '{}'::integer[])))
    order by nb
    limit v_max_new_buckets
  ) filtered;

  -- Merge & deduplicate
  select coalesce(array_agg(distinct b order by b), '{}'::integer[])
  into v_merged_buckets
  from unnest(
    coalesce(v_cp.watched_buckets, '{}'::integer[]) || coalesce(v_accepted_buckets, '{}'::integer[])
  ) as b
  where b >= 0 and b <= v_max_bucket;

  v_verified_sec := least(
    v_duration_sec,
    coalesce(array_length(v_merged_buckets, 1), 0) * 5
  );

  v_reached_threshold := (
    (v_duration_sec > 0 and v_verified_sec >= floor(v_duration_sec * 0.85))
    or (v_duration_sec <= 15 and v_verified_sec >= v_duration_sec)
  );

  v_is_completed := v_cp.is_completed;
  v_is_verified := v_cp.is_verified;
  v_completed_at := v_cp.completed_at;

  if v_reached_threshold and not v_cp.is_verified then
    v_is_completed := true;
    v_is_verified := true;
    v_completed_at := coalesce(v_cp.completed_at, now());
    v_just_verified := true;
  end if;

  update public.user_checkpoints
  set
    verified_watched_sec = v_verified_sec,
    last_position_sec = v_position_sec,
    watched_buckets = v_merged_buckets,
    last_heartbeat_at = now(),
    is_completed = v_is_completed,
    is_verified = v_is_verified,
    completed_at = v_completed_at
  where user_id = v_uid
    and video_id = p_video_id;

  if v_just_verified then
    perform public.record_daily_activity(coalesce(p_today, current_date));
  end if;

  v_watch_pct := case
    when v_duration_sec > 0 then least(100, round((v_verified_sec::numeric / v_duration_sec) * 100)::integer)
    else 100
  end;

  return jsonb_build_object(
    'video_id', p_video_id,
    'verified_watched_sec', v_verified_sec,
    'duration_sec', v_duration_sec,
    'watch_pct', v_watch_pct,
    'is_completed', v_is_completed,
    'is_verified', v_is_verified,
    'just_verified', v_just_verified,
    'last_position_sec', v_position_sec
  );
end;
$$;

-- 5. Hybrid Manual Toggle RPC: public.toggle_manual_checkpoint
create or replace function public.toggle_manual_checkpoint(
  p_youtube_playlist_id text,
  p_video_id uuid,
  p_is_completed boolean
)
returns public.user_checkpoints
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_in_group boolean := false;
  v_row public.user_checkpoints%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.playlist_videos pv
    where pv.id = p_video_id
      and pv.youtube_playlist_id = p_youtube_playlist_id
  ) then
    raise exception 'Video not found in playlist' using errcode = 'P0002';
  end if;

  select exists (
    select 1
    from public.group_members gm
    join public.study_groups sg on sg.id = gm.group_id
    where gm.user_id = v_uid
      and sg.youtube_playlist_id = p_youtube_playlist_id
  )
  into v_in_group;

  if p_is_completed and v_in_group then
    raise exception 'GROUP_PLAYLIST_REQUIRES_VERIFIED_WATCH' using errcode = '42501';
  end if;

  if p_is_completed then
    insert into public.user_checkpoints (
      user_id,
      video_id,
      youtube_playlist_id,
      is_completed,
      completed_at,
      is_verified
    )
    values (
      v_uid,
      p_video_id,
      p_youtube_playlist_id,
      true,
      now(),
      false
    )
    on conflict (user_id, video_id) do update
      set is_completed = true,
          completed_at = now(),
          is_verified = public.user_checkpoints.is_verified
    returning * into v_row;
  else
    insert into public.user_checkpoints (
      user_id,
      video_id,
      youtube_playlist_id,
      is_completed,
      completed_at
    )
    values (
      v_uid,
      p_video_id,
      p_youtube_playlist_id,
      false,
      null
    )
    on conflict (user_id, video_id) do update
      set is_completed = false,
          completed_at = null
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- 6. Update Group Leaderboard RPC to require verified checkpoints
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
      coalesce(sum(pv.duration_sec) filter (where uc.is_completed and uc.is_verified), 0)::integer as watched_sec,
      coalesce(count(uc.video_id) filter (where uc.is_completed and uc.is_verified), 0)::integer as videos_completed,
      coalesce(pr.current_streak, 0)::integer as current_streak
    from public.group_members gm
    join public.profiles pr on pr.id = gm.user_id
    left join public.user_checkpoints uc
      on uc.user_id = gm.user_id
     and uc.youtube_playlist_id = v_playlist_id
     and uc.is_completed = true
     and uc.is_verified = true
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

-- 7. Update Group Pace Flow RPC to require verified checkpoints
--    (Preserves exact 005_group_pace_flow.sql return shape & anonymous masking)
create or replace function public.get_group_pace_flow(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_group record;
  v_members jsonb := '[]'::jsonb;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if not public.is_group_member(p_group_id, v_user_id) then
    raise exception 'You are not a member of this study group' using errcode = '42501';
  end if;

  select
    sg.id,
    sg.youtube_playlist_id,
    sg.created_by,
    sg.created_at,
    sg.target_start_date,
    sg.target_end_date,
    p.total_videos,
    p.total_duration_sec
  into v_group
  from public.study_groups sg
  join public.playlists p on p.youtube_playlist_id = sg.youtube_playlist_id
  where sg.id = p_group_id;

  if not found then
    raise exception 'Study group not found' using errcode = 'P0002';
  end if;

  with member_base as (
    select
      gm.user_id,
      gm.is_anonymous,
      gm.joined_at,
      (gm.user_id = v_user_id) as is_current_user,
      coalesce(nullif(btrim(pr.display_name), ''), 'Student') as raw_display_name,
      coalesce(pr.current_streak, 0)::integer as current_streak,
      coalesce(sum(pv.duration_sec) filter (where uc.is_completed and uc.is_verified), 0)::integer as watched_sec,
      coalesce(count(uc.video_id) filter (where uc.is_completed and uc.is_verified), 0)::integer as videos_completed,
      coalesce(
        round(
          (coalesce(sum(pv.duration_sec) filter (where uc.is_completed and uc.is_verified), 0)::numeric
            / nullif(v_group.total_duration_sec, 0)) * 100,
          1
        ),
        0
      )::numeric as watch_time_pct,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'completed_at', coalesce(uc.completed_at, gm.joined_at),
            'duration_sec', coalesce(pv.duration_sec, 0)
          )
          order by coalesce(uc.completed_at, gm.joined_at) asc, pv.position asc
        ) filter (
          where uc.is_completed
            and uc.is_verified
            and coalesce(uc.completed_at, gm.joined_at) is not null
        ),
        '[]'::jsonb
      ) as completions
    from public.group_members gm
    join public.profiles pr on pr.id = gm.user_id
    left join public.user_checkpoints uc
      on uc.user_id = gm.user_id
     and uc.youtube_playlist_id = v_group.youtube_playlist_id
     and uc.is_completed = true
     and uc.is_verified = true
    left join public.playlist_videos pv
      on pv.id = uc.video_id
    where gm.group_id = p_group_id
    group by
      gm.user_id,
      gm.is_anonymous,
      gm.joined_at,
      pr.display_name,
      pr.current_streak
  ),
  ranked as (
    select
      mb.*,
      row_number() over (
        order by
          mb.watch_time_pct desc,
          mb.watched_sec desc,
          mb.current_streak desc,
          mb.user_id asc
      )::integer as rank
    from member_base mb
  ),
  masked as (
    select
      r.rank,
      r.is_current_user,
      r.is_anonymous,
      r.videos_completed,
      r.watched_sec,
      r.watch_time_pct,
      r.current_streak,
      r.completions,
      case
        when r.is_anonymous and not r.is_current_user then
          'anon_' || (
            row_number() over (
              partition by (r.is_anonymous and not r.is_current_user)
              order by r.rank asc
            )
          )::text
        when r.is_current_user then 'self'
        else r.user_id::text
      end as member_key,
      case
        when r.is_anonymous and not r.is_current_user then
          'Anonymous #' || (
            row_number() over (
              partition by (r.is_anonymous and not r.is_current_user)
              order by r.rank asc
            )
          )::text
        else r.raw_display_name
      end as display_name
    from ranked r
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'member_key', m.member_key,
        'rank', m.rank,
        'display_name', m.display_name,
        'is_current_user', m.is_current_user,
        'is_anonymous', m.is_anonymous,
        'videos_completed', m.videos_completed,
        'watched_sec', m.watched_sec,
        'watch_time_pct', m.watch_time_pct,
        'current_streak', m.current_streak,
        'completions', m.completions
      )
      order by m.rank asc
    ),
    '[]'::jsonb
  )
  into v_members
  from masked m;

  return jsonb_build_object(
    'group_id', v_group.id,
    'created_at', v_group.created_at,
    'target_start_date', v_group.target_start_date,
    'target_end_date', v_group.target_end_date,
    'total_videos', v_group.total_videos,
    'total_duration_sec', v_group.total_duration_sec,
    'is_creator', (v_group.created_by = v_user_id),
    'members', v_members
  );
end;
$$;

notify pgrst, 'reload schema';

-- 8. Explicit RPC permissions
revoke execute on function public.record_watch_heartbeat(text, uuid, integer[], integer, numeric, date) from public, anon;
grant execute on function public.record_watch_heartbeat(text, uuid, integer[], integer, numeric, date) to authenticated, service_role;

revoke execute on function public.toggle_manual_checkpoint(text, uuid, boolean) from public, anon;
grant execute on function public.toggle_manual_checkpoint(text, uuid, boolean) to authenticated, service_role;
