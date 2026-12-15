-- =============================================================================
-- Migration 006: Public Profiles (allow any signed-in user to view profiles)
-- =============================================================================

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

revoke execute on function public.get_friend_profile(uuid) from public, anon;
grant execute on function public.get_friend_profile(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
