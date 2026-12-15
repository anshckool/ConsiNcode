-- =============================================================================
-- Migration 007: Hybrid Mode in Study Groups & Verified-Only Group Pace Flow
-- =============================================================================

-- 1. Hybrid Manual Toggle RPC (no group lock block, no streak farming)
create or replace function public.toggle_manual_checkpoint(
  p_youtube_playlist_id text,
  p_video_id uuid,
  p_is_completed boolean
)
returns public.user_checkpoints
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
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
          completed_at = coalesce(public.user_checkpoints.completed_at, now()),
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

-- 2. Group Leaderboard RPC: returns both total and verified progress
drop function if exists public.get_group_leaderboard(uuid);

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
  current_streak integer,
  verified_videos_completed integer,
  verified_watched_sec integer,
  verified_watch_time_pct numeric
)
language plpgsql
security definer
set search_path = public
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
      coalesce(sum(pv.duration_sec) filter (where uc.is_completed and uc.is_verified), 0)::integer as verified_watched_sec,
      coalesce(count(uc.video_id) filter (where uc.is_completed and uc.is_verified), 0)::integer as verified_videos_completed,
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
  ),
  computed as (
    select
      ms.*,
      coalesce(round((ms.watched_sec::numeric / nullif(v_total_duration_sec, 0)) * 100, 1), 0)::numeric as watch_time_pct,
      coalesce(round((ms.verified_watched_sec::numeric / nullif(v_total_duration_sec, 0)) * 100, 1), 0)::numeric as verified_watch_time_pct
    from member_stats ms
  )
  select
    row_number() over (
      order by
        c.verified_watch_time_pct desc,
        c.watch_time_pct desc,
        c.watched_sec desc,
        c.current_streak desc,
        c.user_id asc
    )::integer as rank,
    c.user_id,
    c.display_name,
    c.avatar_url,
    c.is_anonymous,
    c.is_current_user,
    c.watched_sec,
    c.watch_time_pct,
    c.videos_completed,
    v_total_videos as total_videos,
    v_total_duration_sec as total_duration_sec,
    c.current_streak,
    c.verified_videos_completed,
    c.verified_watched_sec,
    c.verified_watch_time_pct
  from computed c
  order by rank asc;
end;
$$;

-- 3. Group Pace Flow RPC: STRICTLY VERIFIED-ONLY (is_completed = true AND is_verified = true)
create or replace function public.get_group_pace_flow(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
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

-- 4. Grants & schema cache reload
revoke execute on function public.toggle_manual_checkpoint(text, uuid, boolean) from public, anon;
grant execute on function public.toggle_manual_checkpoint(text, uuid, boolean) to authenticated, service_role;

revoke execute on function public.get_group_leaderboard(uuid) from public, anon;
grant execute on function public.get_group_leaderboard(uuid) to authenticated, service_role;

revoke execute on function public.get_group_pace_flow(uuid) from public, anon;
grant execute on function public.get_group_pace_flow(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
