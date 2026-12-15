-- 005_group_pace_flow.sql
-- Strictly additive migration for Multi-Member Group Pace Flow & Group Goal timeline
-- Safe & idempotent: adds nullable columns to study_groups and SECURITY DEFINER RPCs
-- with deterministic server-side anonymous masking.

-- ============================================================================
-- 1. ADDITIVE COLUMNS ON public.study_groups
-- ============================================================================

alter table public.study_groups
  add column if not exists target_start_date date;

alter table public.study_groups
  add column if not exists target_end_date date;

-- ============================================================================
-- 2. RPC: update_group_goal
-- ============================================================================

create or replace function public.update_group_goal(
  p_group_id uuid,
  p_target_start_date date,
  p_target_end_date date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_group public.study_groups;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select *
  into v_group
  from public.study_groups
  where id = p_group_id;

  if not found then
    raise exception 'Study group not found' using errcode = 'P0002';
  end if;

  if v_group.created_by <> v_user_id then
    raise exception 'Only the group creator can update the group goal' using errcode = '42501';
  end if;

  if p_target_start_date is not null
     and p_target_end_date is not null
     and p_target_end_date < p_target_start_date then
    raise exception 'Target end date must be on or after target start date' using errcode = '22023';
  end if;

  update public.study_groups
  set
    target_start_date = p_target_start_date,
    target_end_date = p_target_end_date
  where id = p_group_id
  returning * into v_group;

  return jsonb_build_object(
    'group_id', v_group.id,
    'target_start_date', v_group.target_start_date,
    'target_end_date', v_group.target_end_date
  );
end;
$$;

-- ============================================================================
-- 3. RPC: get_group_pace_flow
-- ============================================================================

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
      coalesce(sum(pv.duration_sec) filter (where uc.is_completed), 0)::integer as watched_sec,
      coalesce(count(uc.video_id) filter (where uc.is_completed), 0)::integer as videos_completed,
      coalesce(
        round(
          (coalesce(sum(pv.duration_sec) filter (where uc.is_completed), 0)::numeric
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
        ) filter (where uc.is_completed and coalesce(uc.completed_at, gm.joined_at) is not null),
        '[]'::jsonb
      ) as completions
    from public.group_members gm
    join public.profiles pr on pr.id = gm.user_id
    left join public.user_checkpoints uc
      on uc.user_id = gm.user_id
     and uc.youtube_playlist_id = v_group.youtube_playlist_id
     and uc.is_completed = true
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

-- ============================================================================
-- 4. GRANTS & SCHEMA CACHE RELOAD
-- ============================================================================

revoke execute on function public.update_group_goal(uuid, date, date) from public, anon;
grant execute on function public.update_group_goal(uuid, date, date) to authenticated, service_role;

revoke execute on function public.get_group_pace_flow(uuid) from public, anon;
grant execute on function public.get_group_pace_flow(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
