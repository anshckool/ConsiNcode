-- 003_streak_protection.sql
-- Additive Streak Protection schema, daily activity log, earned leave calculation,
-- upgraded record_daily_activity RPC, and read-only get_streak_protection_status RPC.

-- ============================================================================
-- 1. TABLES & INDEXES
-- ============================================================================

-- Applied streak protection days (1 automatic weekly break / ISO week + up to 3 earned leave days)
create table if not exists public.streak_protections (
  id uuid not null default gen_random_uuid()
    constraint streak_protections_pkey primary key,
  user_id uuid not null
    constraint streak_protections_user_id_fkey references auth.users (id) on delete cascade,
  protected_date date not null,
  protection_type text not null
    constraint streak_protections_type_check check (protection_type in ('weekly_break', 'earned_leave')),
  created_at timestamptz not null default now(),
  constraint streak_protections_user_date_unique unique (user_id, protected_date)
);

comment on table public.streak_protections is 'Protected streak days granted via automatic weekly breaks or earned leave.';

create index if not exists idx_streak_protections_user_date
  on public.streak_protections (user_id, protected_date desc);

-- Per-user daily activity dates powering the live Mon-Sun 7-day strip
create table if not exists public.daily_activity_log (
  user_id uuid not null
    constraint daily_activity_log_user_id_fkey references auth.users (id) on delete cascade,
  activity_date date not null,
  created_at timestamptz not null default now(),
  constraint daily_activity_log_pkey primary key (user_id, activity_date)
);

comment on table public.daily_activity_log is 'Calendar dates on which each user recorded real learning activity.';

-- ============================================================================
-- 2. BACKFILL EXISTING ACTIVITY DATES (IDEMPOTENT)
-- ============================================================================

insert into public.daily_activity_log (user_id, activity_date)
select p.id, p.last_active_date
from public.profiles p
where p.last_active_date is not null
on conflict (user_id, activity_date) do nothing;

insert into public.daily_activity_log (user_id, activity_date)
select distinct uc.user_id, (uc.completed_at at time zone 'UTC')::date
from public.user_checkpoints uc
where uc.is_completed = true
  and uc.completed_at is not null
on conflict (user_id, activity_date) do nothing;

insert into public.daily_activity_log (user_id, activity_date)
select distinct t.user_id, (t.completed_at at time zone 'UTC')::date
from public.tasks t
where t.is_completed = true
  and t.completed_at is not null
on conflict (user_id, activity_date) do nothing;

-- ============================================================================
-- 3. ROW LEVEL SECURITY (RLS)
-- ============================================================================

alter table public.streak_protections enable row level security;
alter table public.daily_activity_log enable row level security;

drop policy if exists "Users can view own streak protections" on public.streak_protections;
create policy "Users can view own streak protections"
  on public.streak_protections
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can view own daily activity log" on public.daily_activity_log;
create policy "Users can view own daily activity log"
  on public.daily_activity_log
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- 4. HELPER FUNCTION: CALCULATE EARNED LEAVE DETAILS
-- ============================================================================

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
      up.plan_daily_mode,
      up.plan_daily_target,
      (up.youtube_playlist_id = v_primary_playlist_id) as is_primary
    from public.user_playlists up
    where up.user_id = p_user_id
      and up.plan_start_date is not null
      and up.plan_start_date <= p_as_of_date
      and up.plan_daily_target is not null
      and up.plan_daily_target > 0
      and up.plan_daily_mode in ('lectures', 'time')
    order by (up.youtube_playlist_id = v_primary_playlist_id) desc nulls last, up.added_at asc
  loop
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

-- ============================================================================
-- 5. UPGRADED RPC: RECORD DAILY ACTIVITY WITH STREAK PROTECTION
-- ============================================================================

drop function if exists public.record_daily_activity(date);

create or replace function public.record_daily_activity(p_today date)
returns table (
  current_streak integer,
  total_active_days integer,
  last_active_date date,
  protected_days_used integer,
  weekly_breaks_used integer,
  earned_leave_used integer,
  protected_dates date[],
  streak_reset boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles;
  v_last_active date;
  v_gap integer;
  v_earned_remaining integer := 0;
  v_day date;
  v_week_start date;
  v_break_already_used boolean;
  v_can_protect boolean := true;
  v_queued_break_weeks date[] := '{}';
  v_break_dates date[] := '{}';
  v_leave_dates date[] := '{}';
  v_protected_dates date[] := '{}';
  v_d date;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_today is null then
    raise exception 'p_today must not be null' using errcode = '22004';
  end if;

  -- Lock profile row to serialize concurrent activity submissions
  select *
  into v_profile
  from public.profiles p
  where p.id = v_uid
  for update;

  if not found then
    raise exception 'Profile not found for user %', v_uid using errcode = 'P0002';
  end if;

  -- Record today's real learning activity
  insert into public.daily_activity_log (user_id, activity_date)
  values (v_uid, p_today)
  on conflict (user_id, activity_date) do nothing;

  v_last_active := v_profile.last_active_date;

  -- Case 1: First ever activity
  if v_last_active is null then
    update public.profiles
    set
      current_streak = 1,
      total_active_days = 1,
      last_active_date = p_today
    where id = v_uid
    returning * into v_profile;

    return query
    select v_profile.current_streak, v_profile.total_active_days, v_profile.last_active_date,
           0, 0, 0, '{}'::date[], false;
    return;
  end if;

  -- Case 2: Already logged today (or out-of-order past date)
  if v_last_active >= p_today then
    return query
    select coalesce(v_profile.current_streak, 0), coalesce(v_profile.total_active_days, 0), v_profile.last_active_date,
           0, 0, 0, '{}'::date[], false;
    return;
  end if;

  -- Case 3: Consecutive day
  if p_today - v_last_active = 1 then
    update public.profiles
    set
      current_streak = coalesce(public.profiles.current_streak, 0) + 1,
      total_active_days = coalesce(public.profiles.total_active_days, 0) + 1,
      last_active_date = p_today
    where id = v_uid
    returning * into v_profile;

    return query
    select v_profile.current_streak, v_profile.total_active_days, v_profile.last_active_date,
           0, 0, 0, '{}'::date[], false;
    return;
  end if;

  -- Case 4: Gap > 0 missed calendar days between v_last_active and p_today
  v_gap := (p_today - v_last_active) - 1;

  if v_gap > 5 then
    v_can_protect := false;
  else
    select coalesce(d.earned_leave_days, 0)
    into v_earned_remaining
    from public.calculate_earned_leave_details(v_uid, v_last_active) d;

    v_day := v_last_active + 1;
    while v_day <= p_today - 1 loop
      v_week_start := date_trunc('week', v_day::timestamp)::date;

      select exists (
        select 1
        from public.streak_protections sp
        where sp.user_id = v_uid
          and sp.protection_type = 'weekly_break'
          and date_trunc('week', sp.protected_date::timestamp)::date = v_week_start
      ) into v_break_already_used;

      if not v_break_already_used and not (v_week_start = any(v_queued_break_weeks)) then
        v_queued_break_weeks := array_append(v_queued_break_weeks, v_week_start);
        v_break_dates := array_append(v_break_dates, v_day);
        v_protected_dates := array_append(v_protected_dates, v_day);
      elsif v_earned_remaining > 0 then
        v_leave_dates := array_append(v_leave_dates, v_day);
        v_protected_dates := array_append(v_protected_dates, v_day);
        v_earned_remaining := v_earned_remaining - 1;
      else
        v_can_protect := false;
        exit;
      end if;

      v_day := v_day + 1;
    end loop;
  end if;

  if v_can_protect then
    foreach v_d in array v_break_dates loop
      insert into public.streak_protections (user_id, protected_date, protection_type)
      values (v_uid, v_d, 'weekly_break')
      on conflict (user_id, protected_date) do nothing;
    end loop;

    foreach v_d in array v_leave_dates loop
      insert into public.streak_protections (user_id, protected_date, protection_type)
      values (v_uid, v_d, 'earned_leave')
      on conflict (user_id, protected_date) do nothing;
    end loop;

    -- Freeze missed gap days and increment streak & active days strictly +1 for today
    update public.profiles
    set
      current_streak = coalesce(public.profiles.current_streak, 0) + 1,
      total_active_days = coalesce(public.profiles.total_active_days, 0) + 1,
      last_active_date = p_today
    where id = v_uid
    returning * into v_profile;

    return query
    select
      v_profile.current_streak,
      v_profile.total_active_days,
      v_profile.last_active_date,
      coalesce(array_length(v_protected_dates, 1), 0),
      coalesce(array_length(v_break_dates, 1), 0),
      coalesce(array_length(v_leave_dates, 1), 0),
      v_protected_dates,
      false;
    return;
  end if;

  -- Gap could not be fully protected: reset streak to 1 without wasting any breaks/leave
  update public.profiles
  set
    current_streak = 1,
    total_active_days = coalesce(public.profiles.total_active_days, 0) + 1,
    last_active_date = p_today
  where id = v_uid
  returning * into v_profile;

  return query
  select
    v_profile.current_streak,
    v_profile.total_active_days,
    v_profile.last_active_date,
    0,
    0,
    0,
    '{}'::date[],
    true;
end;
$$;

revoke execute on function public.record_daily_activity(date) from public;
revoke execute on function public.record_daily_activity(date) from anon;
grant execute on function public.record_daily_activity(date) to authenticated;
grant execute on function public.record_daily_activity(date) to service_role;

-- ============================================================================
-- 6. READ-ONLY STATUS RPC: GET STREAK PROTECTION STATUS
-- ============================================================================

create or replace function public.get_streak_protection_status(p_today date)
returns jsonb
language plpgsql
security definer
stable
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_today date := coalesce(p_today, current_date);
  v_week_start date := date_trunc('week', v_today::timestamp)::date;
  v_weekly_break_used_date date;
  v_earned_leave_days integer := 0;
  v_surplus_amount numeric := 0;
  v_surplus_unit text := 'lectures';
  v_week_days jsonb;
  v_recent_protections jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select sp.protected_date
  into v_weekly_break_used_date
  from public.streak_protections sp
  where sp.user_id = v_uid
    and sp.protection_type = 'weekly_break'
    and sp.protected_date between v_week_start and (v_week_start + 6)
  order by sp.protected_date desc
  limit 1;

  select d.earned_leave_days, d.surplus_amount, d.surplus_unit
  into v_earned_leave_days, v_surplus_amount, v_surplus_unit
  from public.calculate_earned_leave_details(v_uid, v_today) d;

  with week_series as (
    select
      gs as day_offset,
      (v_week_start + gs)::date as day_date
    from generate_series(0, 6) as gs
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'date', to_char(ws.day_date, 'YYYY-MM-DD'),
        'label', case ws.day_offset
          when 0 then 'Mon'
          when 1 then 'Tue'
          when 2 then 'Wed'
          when 3 then 'Thu'
          when 4 then 'Fri'
          when 5 then 'Sat'
          else 'Sun'
        end,
        'state', case
          when ws.day_date = v_today then
            case
              when dal.activity_date is not null then 'today_active'
              else 'today_pending'
            end
          when ws.day_date > v_today then 'upcoming'
          when dal.activity_date is not null then 'active'
          when sp.protection_type = 'weekly_break' then 'weekly_break'
          when sp.protection_type = 'earned_leave' then 'earned_leave'
          else 'missed'
        end
      )
      order by ws.day_offset asc
    ),
    '[]'::jsonb
  )
  into v_week_days
  from week_series ws
  left join public.daily_activity_log dal
    on dal.user_id = v_uid
   and dal.activity_date = ws.day_date
  left join public.streak_protections sp
    on sp.user_id = v_uid
   and sp.protected_date = ws.day_date;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'protected_date', to_char(sp.protected_date, 'YYYY-MM-DD'),
        'protection_type', sp.protection_type
      )
      order by sp.protected_date desc
    ),
    '[]'::jsonb
  )
  into v_recent_protections
  from public.streak_protections sp
  where sp.user_id = v_uid
    and sp.protected_date between (v_today - 6) and v_today;

  return jsonb_build_object(
    'weekly_break_available', (v_weekly_break_used_date is null),
    'weekly_break_used_date', case
      when v_weekly_break_used_date is null then null
      else to_char(v_weekly_break_used_date, 'YYYY-MM-DD')
    end,
    'earned_leave_days', coalesce(v_earned_leave_days, 0),
    'surplus_amount', coalesce(v_surplus_amount, 0),
    'surplus_unit', coalesce(v_surplus_unit, 'lectures'),
    'week_days', v_week_days,
    'recent_protections', v_recent_protections
  );
end;
$$;

revoke execute on function public.get_streak_protection_status(date) from public;
revoke execute on function public.get_streak_protection_status(date) from anon;
grant execute on function public.get_streak_protection_status(date) to authenticated;
grant execute on function public.get_streak_protection_status(date) to service_role;
