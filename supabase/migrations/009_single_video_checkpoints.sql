-- 009_single_video_checkpoints.sql
-- Strictly additive migration enabling Single YouTube Video -> Auto-Checkpoints
-- while reusing public.playlists, public.playlist_videos, public.user_playlists,
-- and public.user_checkpoints with zero parallel tables.

-- ============================================================================
-- 1. PLAYLISTS: DISTINGUISH PLAYLISTS VS. SINGLE VIDEOS
-- ============================================================================

alter table public.playlists
  add column if not exists source_type text not null default 'playlist';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'playlists_source_type_check'
      and conrelid = 'public.playlists'::regclass
  ) then
    alter table public.playlists
      add constraint playlists_source_type_check
      check (source_type in ('playlist', 'video'));
  end if;
end $$;

comment on column public.playlists.source_type is
  'Origin type for the shared cache entry: ''playlist'' (YouTube playlist) or ''video'' (single video split into chapters/chunks).';

-- ============================================================================
-- 2. PLAYLIST_VIDEOS: OPTIONAL CHAPTER / CHUNK TIMESTAMP BOUNDS
-- ============================================================================

alter table public.playlist_videos
  add column if not exists start_sec integer,
  add column if not exists end_sec integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'playlist_videos_segment_bounds_check'
      and conrelid = 'public.playlist_videos'::regclass
  ) then
    alter table public.playlist_videos
      add constraint playlist_videos_segment_bounds_check
      check (
        (start_sec is null or start_sec >= 0)
        and (end_sec is null or end_sec >= 0)
        and (start_sec is null or end_sec is null or end_sec >= start_sec)
      );
  end if;
end $$;

comment on column public.playlist_videos.start_sec is
  'Optional segment start timestamp in seconds for single-video chapters or chunks.';

comment on column public.playlist_videos.end_sec is
  'Optional segment end timestamp in seconds for single-video chapters or chunks.';
