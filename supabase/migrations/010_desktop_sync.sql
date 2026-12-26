-- 010_desktop_sync.sql
-- Desktop offline-first sync support:
-- - client_updated_at on user_playlists, user_checkpoints, tasks (with web-write trigger)
-- - deleted_at soft-delete columns on user_playlists and tasks
-- - processed_mutations idempotency table
-- - apply_mutation SECURITY DEFINER RPC with latest-timestamp-wins & streak replay

-- ============================================================================
-- 1. SCHEMA ADDITIONS
-- ============================================================================

alter table public.user_playlists
  add column if not exists client_updated_at timestamptz not null default now(),
  add column if not exists deleted_at timestamptz;

alter table public.user_checkpoints
  add column if not exists client_updated_at timestamptz not null default now();

alter table public.tasks
  add column if not exists client_updated_at timestamptz not null default now(),
  add column if not exists deleted_at timestamptz;

create index if not exists idx_user_playlists_user_updated
  on public.user_playlists (user_id, client_updated_at desc);

create index if not exists idx_user_playlists_user_active
  on public.user_playlists (user_id)
  where deleted_at is null;

create index if not exists idx_user_checkpoints_user_updated
  on public.user_checkpoints (user_id, client_updated_at desc);

create index if not exists idx_tasks_user_updated
  on public.tasks (user_id, client_updated_at desc);

create index if not exists idx_tasks_user_active
  on public.tasks (user_id)
  where deleted_at is null;

-- ============================================================================
-- 2. TRIGGER: KEEP client_updated_at FRESH ON WEB WRITES
-- ============================================================================

create or replace function public.touch_client_updated_at()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.client_updated_at is null then
      new.client_updated_at := now();
    end if;
  elsif tg_op = 'UPDATE' then
    if new.client_updated_at is null
       or new.client_updated_at is not distinct from old.client_updated_at then
      new.client_updated_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_user_playlists_client_updated_at on public.user_playlists;
create trigger trg_user_playlists_client_updated_at
  before insert or update on public.user_playlists
  for each row
  execute function public.touch_client_updated_at();

drop trigger if exists trg_user_checkpoints_client_updated_at on public.user_checkpoints;
create trigger trg_user_checkpoints_client_updated_at
  before insert or update on public.user_checkpoints
  for each row
  execute function public.touch_client_updated_at();

drop trigger if exists trg_tasks_client_updated_at on public.tasks;
create trigger trg_tasks_client_updated_at
  before insert or update on public.tasks
  for each row
  execute function public.touch_client_updated_at();

-- ============================================================================
-- 3. PROCESSED MUTATIONS TABLE (IDEMPOTENCY)
-- ============================================================================

create table if not exists public.processed_mutations (
  mutation_id text
    constraint processed_mutations_pkey primary key,
  user_id uuid not null
    constraint processed_mutations_user_id_fkey references auth.users (id) on delete cascade,
  processed_at timestamptz not null default now()
);

comment on table public.processed_mutations is 'Idempotency log of desktop offline mutations applied via apply_mutation.';

create index if not exists idx_processed_mutations_user_processed_at
  on public.processed_mutations (user_id, processed_at desc);

alter table public.processed_mutations enable row level security;

drop policy if exists "Users can view own processed mutations" on public.processed_mutations;
create policy "Users can view own processed mutations"
  on public.processed_mutations
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- 4. RPC: APPLY_MUTATION
-- ============================================================================

create or replace function public.apply_mutation(
  p_mutation_id text,
  p_entity text,
  p_record_id text,
  p_action text,
  p_payload jsonb,
  p_client_updated_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := now();
  v_effective_ts timestamptz;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_existing_mutation_user uuid;
  v_existing_ts timestamptz;
  v_applied boolean := false;

  -- user_checkpoints variables
  v_video_id uuid;
  v_playlist_id text;
  v_prev_completed boolean;
  v_is_completed boolean;
  v_completed_at timestamptz;
  v_activity_date date;

  -- user_playlists variables
  v_up_exists boolean := false;
  v_playback_speed numeric;
  v_plan_start date;
  v_plan_target date;
  v_plan_mode text;
  v_plan_daily_target numeric;

  -- tasks variables
  v_task_id uuid;
  v_task_exists boolean := false;
  v_task_title text;
  v_task_completed boolean;
  v_task_deadline timestamptz;
  v_task_created_at timestamptz;
  v_task_completed_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_mutation_id is null or btrim(p_mutation_id) = '' then
    raise exception 'p_mutation_id is required' using errcode = '22023';
  end if;

  if p_entity is null or p_record_id is null or p_action is null then
    raise exception 'p_entity, p_record_id, and p_action are required' using errcode = '22023';
  end if;

  -- Idempotency check
  select pm.user_id
  into v_existing_mutation_user
  from public.processed_mutations pm
  where pm.mutation_id = p_mutation_id;

  if found then
    if v_existing_mutation_user <> v_uid then
      raise exception 'Mutation ID conflict' using errcode = '42501';
    end if;

    return jsonb_build_object(
      'applied', false,
      'duplicate', true,
      'mutation_id', p_mutation_id
    );
  end if;

  -- Cap future client timestamps at server now()
  v_effective_ts := least(coalesce(p_client_updated_at, v_now), v_now);

  -- --------------------------------------------------------------------------
  -- Entity: user_checkpoints
  -- --------------------------------------------------------------------------
  if p_entity = 'user_checkpoints' then
    v_video_id := coalesce(
      nullif(v_payload ->> 'video_id', '')::uuid,
      p_record_id::uuid
    );
    v_playlist_id := nullif(v_payload ->> 'youtube_playlist_id', '');
    v_is_completed := coalesce((v_payload ->> 'is_completed')::boolean, false);
    v_completed_at := nullif(v_payload ->> 'completed_at', '')::timestamptz;

    select uc.is_completed, uc.client_updated_at
    into v_prev_completed, v_existing_ts
    from public.user_checkpoints uc
    where uc.user_id = v_uid
      and uc.video_id = v_video_id
    for update;

    if not found then
      if v_playlist_id is null then
        select pv.youtube_playlist_id
        into v_playlist_id
        from public.playlist_videos pv
        where pv.id = v_video_id;
      end if;

      if v_playlist_id is null then
        raise exception 'youtube_playlist_id is required for new checkpoint' using errcode = '22023';
      end if;

      insert into public.user_checkpoints (
        user_id,
        video_id,
        youtube_playlist_id,
        is_completed,
        completed_at,
        client_updated_at
      ) values (
        v_uid,
        v_video_id,
        v_playlist_id,
        v_is_completed,
        case when v_is_completed then coalesce(v_completed_at, v_effective_ts) else null end,
        v_effective_ts
      );

      v_applied := true;

      if v_is_completed then
        v_activity_date := coalesce(
          nullif(v_payload ->> 'activity_date', '')::date,
          (coalesce(v_completed_at, v_effective_ts) at time zone 'UTC')::date
        );
        perform * from public.record_daily_activity(v_activity_date);
      end if;
    elsif v_existing_ts is null or v_effective_ts > v_existing_ts then
      update public.user_checkpoints
      set
        is_completed = v_is_completed,
        completed_at = case
          when v_is_completed then coalesce(v_completed_at, v_effective_ts)
          else null
        end,
        client_updated_at = v_effective_ts
      where user_id = v_uid
        and video_id = v_video_id;

      v_applied := true;

      -- Record daily activity ONLY when transitioning from incomplete to complete
      if coalesce(v_prev_completed, false) = false and v_is_completed = true then
        v_activity_date := coalesce(
          nullif(v_payload ->> 'activity_date', '')::date,
          (coalesce(v_completed_at, v_effective_ts) at time zone 'UTC')::date
        );
        perform * from public.record_daily_activity(v_activity_date);
      end if;
    end if;

  -- --------------------------------------------------------------------------
  -- Entity: user_playlists
  -- --------------------------------------------------------------------------
  elsif p_entity = 'user_playlists' then
    v_playlist_id := coalesce(
      nullif(v_payload ->> 'youtube_playlist_id', ''),
      p_record_id
    );

    select up.client_updated_at
    into v_existing_ts
    from public.user_playlists up
    where up.user_id = v_uid
      and up.youtube_playlist_id = v_playlist_id
    for update;

    v_up_exists := found;

    if p_action = 'delete' then
      if v_up_exists and (v_existing_ts is null or v_effective_ts > v_existing_ts) then
        update public.user_playlists
        set
          deleted_at = coalesce(nullif(v_payload ->> 'deleted_at', '')::timestamptz, v_effective_ts),
          client_updated_at = v_effective_ts
        where user_id = v_uid
          and youtube_playlist_id = v_playlist_id;
        v_applied := true;
      end if;
    else
      if not v_up_exists then
        v_playback_speed := coalesce((v_payload ->> 'playback_speed')::numeric, 1.0);
        v_plan_start := nullif(v_payload ->> 'plan_start_date', '')::date;
        v_plan_target := nullif(v_payload ->> 'plan_target_date', '')::date;
        v_plan_mode := nullif(v_payload ->> 'plan_daily_mode', '');
        v_plan_daily_target := nullif(v_payload ->> 'plan_daily_target', '')::numeric;

        insert into public.user_playlists (
          id,
          user_id,
          youtube_playlist_id,
          playback_speed,
          plan_start_date,
          plan_target_date,
          plan_daily_mode,
          plan_daily_target,
          added_at,
          client_updated_at,
          deleted_at
        ) values (
          coalesce(nullif(v_payload ->> 'id', '')::uuid, gen_random_uuid()),
          v_uid,
          v_playlist_id,
          v_playback_speed,
          v_plan_start,
          v_plan_target,
          v_plan_mode,
          v_plan_daily_target,
          coalesce(nullif(v_payload ->> 'added_at', '')::timestamptz, v_effective_ts),
          v_effective_ts,
          null
        );
        v_applied := true;
      elsif v_existing_ts is null or v_effective_ts > v_existing_ts then
        update public.user_playlists up
        set
          playback_speed = case
            when v_payload ? 'playback_speed' then coalesce((v_payload ->> 'playback_speed')::numeric, up.playback_speed)
            else up.playback_speed
          end,
          plan_start_date = case
            when v_payload ? 'plan_start_date' then nullif(v_payload ->> 'plan_start_date', '')::date
            else up.plan_start_date
          end,
          plan_target_date = case
            when v_payload ? 'plan_target_date' then nullif(v_payload ->> 'plan_target_date', '')::date
            else up.plan_target_date
          end,
          plan_daily_mode = case
            when v_payload ? 'plan_daily_mode' then nullif(v_payload ->> 'plan_daily_mode', '')
            else up.plan_daily_mode
          end,
          plan_daily_target = case
            when v_payload ? 'plan_daily_target' then nullif(v_payload ->> 'plan_daily_target', '')::numeric
            else up.plan_daily_target
          end,
          deleted_at = case
            when v_payload ? 'deleted_at' then nullif(v_payload ->> 'deleted_at', '')::timestamptz
            else null
          end,
          client_updated_at = v_effective_ts
        where up.user_id = v_uid
          and up.youtube_playlist_id = v_playlist_id;
        v_applied := true;
      end if;
    end if;

  -- --------------------------------------------------------------------------
  -- Entity: tasks
  -- --------------------------------------------------------------------------
  elsif p_entity = 'tasks' then
    v_task_id := coalesce(
      nullif(v_payload ->> 'id', '')::uuid,
      p_record_id::uuid
    );

    select t.client_updated_at
    into v_existing_ts
    from public.tasks t
    where t.id = v_task_id
      and t.user_id = v_uid
    for update;

    v_task_exists := found;

    if p_action = 'delete' then
      if v_task_exists and (v_existing_ts is null or v_effective_ts > v_existing_ts) then
        update public.tasks
        set
          deleted_at = coalesce(nullif(v_payload ->> 'deleted_at', '')::timestamptz, v_effective_ts),
          client_updated_at = v_effective_ts
        where id = v_task_id
          and user_id = v_uid;
        v_applied := true;
      end if;
    else
      if not v_task_exists then
        v_task_title := btrim(coalesce(v_payload ->> 'title', ''));
        if v_task_title = '' then
          raise exception 'Task title is required' using errcode = '22023';
        end if;
        v_task_completed := coalesce((v_payload ->> 'is_completed')::boolean, false);
        v_task_deadline := nullif(v_payload ->> 'deadline', '')::timestamptz;
        v_task_created_at := coalesce(nullif(v_payload ->> 'created_at', '')::timestamptz, v_effective_ts);
        v_task_completed_at := case
          when v_task_completed then coalesce(nullif(v_payload ->> 'completed_at', '')::timestamptz, v_effective_ts)
          else null
        end;

        insert into public.tasks (
          id,
          user_id,
          title,
          is_completed,
          deadline,
          created_at,
          completed_at,
          deleted_at,
          client_updated_at
        ) values (
          v_task_id,
          v_uid,
          v_task_title,
          v_task_completed,
          v_task_deadline,
          v_task_created_at,
          v_task_completed_at,
          null,
          v_effective_ts
        );
        v_applied := true;
      elsif v_existing_ts is null or v_effective_ts > v_existing_ts then
        update public.tasks t
        set
          title = case
            when v_payload ? 'title' and btrim(coalesce(v_payload ->> 'title', '')) <> ''
              then btrim(v_payload ->> 'title')
            else t.title
          end,
          is_completed = case
            when v_payload ? 'is_completed'
              then coalesce((v_payload ->> 'is_completed')::boolean, t.is_completed)
            else t.is_completed
          end,
          deadline = case
            when v_payload ? 'deadline'
              then nullif(v_payload ->> 'deadline', '')::timestamptz
            else t.deadline
          end,
          completed_at = case
            when v_payload ? 'is_completed' then
              case
                when coalesce((v_payload ->> 'is_completed')::boolean, false)
                  then coalesce(nullif(v_payload ->> 'completed_at', '')::timestamptz, v_effective_ts)
                else null
              end
            else t.completed_at
          end,
          deleted_at = case
            when v_payload ? 'deleted_at'
              then nullif(v_payload ->> 'deleted_at', '')::timestamptz
            else null
          end,
          client_updated_at = v_effective_ts
        where t.id = v_task_id
          and t.user_id = v_uid;
        v_applied := true;
      end if;
    end if;

  -- --------------------------------------------------------------------------
  -- Entity: profiles
  -- --------------------------------------------------------------------------
  elsif p_entity = 'profiles' then
    if v_payload ? 'primary_playlist_id' then
      update public.profiles
      set primary_playlist_id = nullif(v_payload ->> 'primary_playlist_id', '')
      where id = v_uid;
      v_applied := true;
    end if;

  else
    raise exception 'Unsupported entity: %', p_entity using errcode = '22023';
  end if;

  -- Record mutation_id for idempotency
  insert into public.processed_mutations (mutation_id, user_id, processed_at)
  values (p_mutation_id, v_uid, v_now)
  on conflict (mutation_id) do nothing;

  return jsonb_build_object(
    'applied', v_applied,
    'duplicate', false,
    'mutation_id', p_mutation_id,
    'effective_ts', v_effective_ts
  );
end;
$$;

revoke execute on function public.apply_mutation(text, text, text, text, jsonb, timestamptz) from public;
revoke execute on function public.apply_mutation(text, text, text, text, jsonb, timestamptz) from anon;
grant execute on function public.apply_mutation(text, text, text, text, jsonb, timestamptz) to authenticated;
grant execute on function public.apply_mutation(text, text, text, text, jsonb, timestamptz) to service_role;
