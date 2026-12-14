-- 004_completed_plan_leave_guard.sql
-- Additive Streak Protection guard preventing expired 100%-completed plans
-- from granting infinite earned leave days after their schedule window passes.

create or replace function public.calculate_earned_leave_details(
  p_user_id uuid,
  p_as_of_date date
)
returns table (
  earned_leave_days integer,
  surplus_amount numeric,
  surplus_unit text
)
language plpgsql
security definer
stable
set search_path = ''
as $$
declare
  v_primary_playlist_id text;
  v_plan record;
  v_completed_count integer;
  v_latest_completed_date date;
  v_is_completed boolean;
  v_elapsed_days integer;
  v_ideal numeric;
  v_actual numeric;
  v_surplus numeric;
  v_leave integer;
  v_unit text;
  v_best_leave integer := -1;
  v_best_surplus numeric := -1;
  v_best_unit text := 'lectures';
  v_found_any boolean := false;
begin
  if p_user_id is null or p_as_of_date is null then
    return query select 0, 0::numeric, 'lectures'::text;
    return;
  end if;

  select p.primary_playlist_id
  into v_primary_playlist_id
  from public.profiles p
  where p.id = p_user_id;

  -- Inspect active planned playlists, checking primary_playlist_id first if it qualifies.
  for v_plan in
    select
      up.youtube_playlist_id,
      up.plan_start_date,
      up.plan_target_date,
      up.plan_daily_mode,
      up.plan_daily_target,
      pl.total_videos,
      (up.youtube_playlist_id = v_primary_playlist_id) as is_primary
    from public.user_playlists up
    join public.playlists pl on pl.youtube_playlist_id = up.youtube_playlist_id
    where up.user_id = p_user_id
      and up.plan_start_date is not null
      and up.plan_start_date <= p_as_of_date
      and up.plan_daily_target is not null
      and up.plan_daily_target > 0
      and up.plan_daily_mode in ('lectures', 'time')
    order by (up.youtube_playlist_id = v_primary_playlist_id) desc nulls last, up.added_at asc
  loop
    select
      count(distinct uc.video_id)::integer,
      max((uc.completed_at at time zone 'UTC')::date)
    into v_completed_count, v_latest_completed_date
    from public.user_checkpoints uc
    where uc.user_id = p_user_id
      and uc.youtube_playlist_id = v_plan.youtube_playlist_id
      and uc.is_completed = true;

    v_is_completed := (coalesce(v_plan.total_videos, 0) > 0 and coalesce(v_completed_count, 0) >= v_plan.total_videos);

    -- Exclude 100%-completed plans once their target date has passed (or >7 days post-completion when no target date exists).
    if v_is_completed then
      if v_plan.plan_target_date is not null and p_as_of_date > v_plan.plan_target_date then
        continue;
      elsif v_plan.plan_target_date is null
        and v_latest_completed_date is not null
        and (p_as_of_date - v_latest_completed_date) > 7 then
        continue;
      end if;
    end if;

    v_elapsed_days := greatest(1, (p_as_of_date - v_plan.plan_start_date) + 1);
    v_ideal := v_elapsed_days::numeric * v_plan.plan_daily_target;

    if v_plan.plan_daily_mode = 'lectures' then
      select count(*)::numeric
      into v_actual
      from public.user_checkpoints uc
      where uc.user_id = p_user_id
        and uc.youtube_playlist_id = v_plan.youtube_playlist_id
        and uc.is_completed = true
        and (uc.completed_at is null or (uc.completed_at at time zone 'UTC')::date <= p_as_of_date);

      v_unit := 'lectures';
    else
      select coalesce(sum(pv.duration_sec), 0)::numeric / 60.0
      into v_actual
      from public.user_checkpoints uc
      join public.playlist_videos pv on pv.id = uc.video_id
      where uc.user_id = p_user_id
        and uc.youtube_playlist_id = v_plan.youtube_playlist_id
        and uc.is_completed = true
        and (uc.completed_at is null or (uc.completed_at at time zone 'UTC')::date <= p_as_of_date);

      v_unit := 'mins';
    end if;

    v_surplus := greatest(0::numeric, coalesce(v_actual, 0) - v_ideal);
    v_leave := least(3, floor(v_surplus / v_plan.plan_daily_target)::integer);

    if v_plan.is_primary then
      return query
      select coalesce(v_leave, 0), round(coalesce(v_surplus, 0), 1), coalesce(v_unit, 'lectures');
      return;
    end if;

    if not v_found_any
       or v_leave > v_best_leave
       or (v_leave = v_best_leave and v_surplus > v_best_surplus) then
      v_found_any := true;
      v_best_leave := v_leave;
      v_best_surplus := v_surplus;
      v_best_unit := v_unit;
    end if;
  end loop;

  if v_found_any then
    return query
    select coalesce(v_best_leave, 0), round(coalesce(v_best_surplus, 0), 1), coalesce(v_best_unit, 'lectures');
  else
    return query select 0, 0::numeric, 'lectures'::text;
  end if;
end;
$$;

revoke execute on function public.calculate_earned_leave_details(uuid, date) from public;
revoke execute on function public.calculate_earned_leave_details(uuid, date) from anon;
revoke execute on function public.calculate_earned_leave_details(uuid, date) from authenticated;
grant execute on function public.calculate_earned_leave_details(uuid, date) to service_role;
