import { supabase } from '../lib/supabase';
import { isDesktopMode, localDb } from '../lib/localDb';
import type {
  AllowedChunkMinutes,
  DailyActivityResult,
  PlanDailyMode,
  Playlist,
  PlaylistSourceType,
  PlaylistVideo,
  Profile,
  StreakProtectionRecord,
  StreakProtectionStatus,
  StreakWeekDay,
  Task,
  UserCheckpoint,
  UserPlaylist,
  VideoBreakdownMode,
} from '../types/database';

export type UserPlaylistWithPlaylist = UserPlaylist & {
  playlists: Playlist | null;
};

export interface DashboardData {
  profile: Profile | null;
  userPlaylists: UserPlaylistWithPlaylist[];
  playlistVideosByPlaylistId: Record<string, PlaylistVideo[]>;
  checkpoints: UserCheckpoint[];
  tasks: Task[];
}

export interface PlaylistWorkspaceData {
  playlist: Playlist | null;
  videos: PlaylistVideo[];
  userPlaylist: UserPlaylist | null;
  checkpoints: UserCheckpoint[];
}

export interface StudyPlanPayload {
  plan_start_date?: string | null;
  plan_target_date?: string | null;
  plan_daily_mode?: PlanDailyMode | null;
  plan_daily_target?: number | null;
  startDate?: string | null;
  targetDate?: string | null;
  targetDays?: number | null;
  dailyMode?: PlanDailyMode | null;
  dailyTarget?: number | null;
}

export interface PreviewPlaylistResult {
  playlist: Playlist;
  videos: PlaylistVideo[];
  cached: boolean;
  breakdownMode?: VideoBreakdownMode;
}

export interface ImportPlaylistResult extends PreviewPlaylistResult {
  userPlaylist: UserPlaylist;
}

export interface CheckpointToggleResult {
  checkpoint: UserCheckpoint;
  profile: Profile | null;
  activityResult: DailyActivityResult | null;
}

export interface TaskToggleResult {
  task: Task;
  profile: Profile | null;
  activityResult: DailyActivityResult | null;
}

export type DeadlineStatus = 'overdue' | 'today' | 'upcoming' | 'none';

export interface FormattedTaskDeadline {
  label: string;
  status: DeadlineStatus;
}

export const OFFLINE_IMPORT_BLOCKED_CODE = 'OFFLINE_IMPORT_BLOCKED';
export const OFFLINE_IMPORT_BLOCKED_MESSAGE =
  'You are offline. Connect to the internet to fetch or import playlists and videos.';

export class OfflineImportBlockedError extends Error {
  readonly code = OFFLINE_IMPORT_BLOCKED_CODE;

  constructor(message: string = OFFLINE_IMPORT_BLOCKED_MESSAGE) {
    super(message);
    this.name = 'OfflineImportBlockedError';
  }
}

function assertOnlineForImport(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new OfflineImportBlockedError();
  }
}

const SUPABASE_PAGE_SIZE = 1000;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
]);

const PLAYLIST_ID_REGEX = /[?&]list=([A-Za-z0-9_-]{2,})(?:&|$)/;
const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{6,20}$/;
const CHUNK_CACHE_KEY_REGEX = /^vid_[A-Za-z0-9_-]+_\d+m$/;
const DEFAULT_CHUNK_MINUTES: AllowedChunkMinutes = 20;

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

/**
 * Returns the caller's local calendar date formatted as ISO YYYY-MM-DD.
 */
export function getLocalDateYYYYMMDD(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Adds a whole number of calendar days to an ISO YYYY-MM-DD date string.
 */
export function addLocalDaysYYYYMMDD(baseYYYYMMDD: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseYYYYMMDD.trim());
  if (!match) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + Math.round(days));
    return getLocalDateYYYYMMDD(fallback);
  }
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  date.setDate(date.getDate() + Math.round(days));
  return getLocalDateYYYYMMDD(date);
}

/**
 * Extracts a YouTube playlist ID from a valid YouTube playlist URL.
 */
export function extractYouTubePlaylistId(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  if (!ALLOWED_YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }

  const match = PLAYLIST_ID_REGEX.exec(parsed.search);
  return match ? match[1] : null;
}

/**
 * Extracts a YouTube single video ID from `youtube.com/watch?v=...`, `youtu.be/...`,
 * `youtube.com/live/...`, `/embed/...`, or `/shorts/...` URLs.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(hostname)) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (hostname === 'youtu.be') {
    const candidate = segments[0] ?? '';
    return VIDEO_ID_REGEX.test(candidate) ? candidate : null;
  }

  const vParam = parsed.searchParams.get('v')?.trim() ?? '';
  if (vParam && VIDEO_ID_REGEX.test(vParam)) {
    return vParam;
  }

  if (
    segments.length >= 2 &&
    (segments[0] === 'live' || segments[0] === 'embed' || segments[0] === 'shorts')
  ) {
    const candidate = segments[1];
    return VIDEO_ID_REGEX.test(candidate) ? candidate : null;
  }

  return null;
}

function inferVideoBreakdownMode(playlist: Playlist): VideoBreakdownMode | undefined {
  if (playlist.source_type === 'video' || playlist.youtube_playlist_id.startsWith('vid_')) {
    return CHUNK_CACHE_KEY_REGEX.test(playlist.youtube_playlist_id) ? 'chunks' : 'chapters';
  }
  return undefined;
}

async function tryLoadCachedPlaylist(
  cacheKey: string,
): Promise<{ playlist: Playlist; videos: PlaylistVideo[] } | null> {
  const { data: cachedPlaylist, error: cacheError } = await supabase
    .from('playlists')
    .select('*')
    .eq('youtube_playlist_id', cacheKey)
    .maybeSingle();

  if (cacheError || !cachedPlaylist) {
    return null;
  }

  const cachedVideos = await fetchPlaylistVideosOrdered(cacheKey);
  if (cachedPlaylist.total_videos === 0 || cachedVideos.length > 0) {
    return {
      playlist: {
        ...(cachedPlaylist as Playlist),
        source_type: (cachedPlaylist as Playlist).source_type === 'video' ? 'video' : 'playlist',
      },
      videos: cachedVideos.map((v) => ({
        ...v,
        start_sec: v.start_sec ?? null,
        end_sec: v.end_sec ?? null,
      })),
    };
  }
  return null;
}

function parseTimeOfDay(rawTime: string): { hours: number; minutes: number } | null {
  const match = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(rawTime.trim());
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3]?.toLowerCase();

  if (minutes < 0 || minutes > 59) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'pm' && hours < 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
  } else if (hours < 0 || hours > 23) {
    return null;
  }

  return { hours, minutes };
}

/**
 * Parses user-entered deadline strings (ISO, datetime-local, "Today, 9:00 PM", "Dec 10", etc.)
 * into an ISO timestamptz string suitable for Postgres `tasks.deadline`.
 */
export function parseTaskDeadlineInput(
  input: string | Date | null | undefined,
  now: Date = new Date(),
): string | null {
  if (input == null) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      throw new Error('Invalid deadline date.');
    }
    return input.toISOString();
  }

  const trimmed = input.trim().replace(/^overdue\s*[·:-]\s*/i, '').trim();
  if (!trimmed || /^no\s+deadline$/i.test(trimmed)) {
    return null;
  }

  // Date-only ISO string (YYYY-MM-DD) -> local end of day so today isn't immediately overdue.
  const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoDateOnly) {
    const dt = new Date(
      Number(isoDateOnly[1]),
      Number(isoDateOnly[2]) - 1,
      Number(isoDateOnly[3]),
      23,
      59,
      0,
      0,
    );
    return dt.toISOString();
  }

  // HTML datetime-local (YYYY-MM-DDTHH:mm[:ss]) without timezone offset -> treat as local time.
  const localDateTime = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (localDateTime) {
    const dt = new Date(
      Number(localDateTime[1]),
      Number(localDateTime[2]) - 1,
      Number(localDateTime[3]),
      Number(localDateTime[4]),
      Number(localDateTime[5]),
      localDateTime[6] ? Number(localDateTime[6]) : 0,
      0,
    );
    if (Number.isNaN(dt.getTime())) {
      throw new Error('Invalid deadline date/time.');
    }
    return dt.toISOString();
  }

  // "Today" / "Today, 9:00 PM" / "Tomorrow" / "Tomorrow, 6 PM"
  const relativeMatch = /^(today|tomorrow)(?:\s*[,·@-]\s*|\s+)?(.*)$/i.exec(trimmed);
  if (relativeMatch) {
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 0, 0);
    if (relativeMatch[1].toLowerCase() === 'tomorrow') {
      base.setDate(base.getDate() + 1);
    }
    const timePart = relativeMatch[2].trim();
    if (timePart) {
      const parsedTime = parseTimeOfDay(timePart);
      if (!parsedTime) {
        throw new Error(`Could not understand deadline time "${timePart}".`);
      }
      base.setHours(parsedTime.hours, parsedTime.minutes, 0, 0);
    }
    return base.toISOString();
  }

  // "Dec 10" or "Dec 10, 2026" or "Dec 10, 9:00 PM"
  const monthDayMatch =
    /^([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,\s*(\d{4}))?(?:\s*[,·@-]\s*(.+))?$/i.exec(
      trimmed,
    );
  if (monthDayMatch) {
    const monthIndex = MONTH_NAME_MAP[monthDayMatch[1].toLowerCase()];
    if (monthIndex !== undefined) {
      const day = Number(monthDayMatch[2]);
      const year = monthDayMatch[3] ? Number(monthDayMatch[3]) : now.getFullYear();
      const dt = new Date(year, monthIndex, day, 23, 59, 0, 0);
      if (monthDayMatch[4]) {
        const parsedTime = parseTimeOfDay(monthDayMatch[4]);
        if (!parsedTime) {
          throw new Error(`Could not understand deadline time "${monthDayMatch[4]}".`);
        }
        dt.setHours(parsedTime.hours, parsedTime.minutes, 0, 0);
      }
      if (!Number.isNaN(dt.getTime())) {
        return dt.toISOString();
      }
    }
  }

  // Fallback to native Date parsing for full ISO timestamps or standard date strings.
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }

  throw new Error(
    `Invalid deadline "${trimmed}". Try formats like "Today, 9:00 PM", "Dec 10", or "2026-12-10 21:00".`,
  );
}

function formatTime12Hour(date: Date): string {
  const hours24 = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  return `${hours12}:${minutes} ${period}`;
}

/**
 * Formats a `tasks.deadline` timestamptz into compact display copy and status.
 */
export function formatTaskDeadline(
  deadlineIso: string | null,
  now: Date = new Date(),
): FormattedTaskDeadline {
  if (!deadlineIso) {
    return { label: 'No deadline', status: 'none' };
  }

  const parsed = new Date(deadlineIso);
  if (Number.isNaN(parsed.getTime())) {
    return { label: deadlineIso, status: 'upcoming' };
  }

  const todayKey = getLocalDateYYYYMMDD(now);
  const deadlineKey = getLocalDateYYYYMMDD(parsed);
  const isEndOfDayMarker = parsed.getHours() === 23 && parsed.getMinutes() === 59;
  const monthDay = `${SHORT_MONTHS[parsed.getMonth()]} ${parsed.getDate()}`;

  if (parsed.getTime() < now.getTime()) {
    return {
      label: `Overdue · ${monthDay}`,
      status: 'overdue',
    };
  }

  if (deadlineKey === todayKey) {
    return {
      label: isEndOfDayMarker ? 'Today' : `Today, ${formatTime12Hour(parsed)}`,
      status: 'today',
    };
  }

  const label = isEndOfDayMarker ? monthDay : `${monthDay}, ${formatTime12Hour(parsed)}`;
  return { label, status: 'upcoming' };
}

function normalizeJoinedPlaylist(row: {
  playlists?: Playlist | Playlist[] | null;
}): Playlist | null {
  if (!row.playlists) return null;
  return Array.isArray(row.playlists) ? (row.playlists[0] ?? null) : row.playlists;
}

export function normalizeStudyPlanPayload(plan?: StudyPlanPayload | null): {
  plan_start_date: string | null;
  plan_target_date: string | null;
  plan_daily_mode: PlanDailyMode | null;
  plan_daily_target: number | null;
} {
  if (!plan) {
    return {
      plan_start_date: null,
      plan_target_date: null,
      plan_daily_mode: null,
      plan_daily_target: null,
    };
  }

  const rawMode = plan.plan_daily_mode ?? plan.dailyMode ?? null;
  const dailyMode: PlanDailyMode | null =
    rawMode === 'lectures' || rawMode === 'time' ? rawMode : null;

  const rawTarget = plan.plan_daily_target ?? plan.dailyTarget ?? null;
  const dailyTarget =
    typeof rawTarget === 'number' && Number.isFinite(rawTarget) && rawTarget > 0
      ? rawTarget
      : null;

  const explicitStart = plan.plan_start_date ?? plan.startDate ?? null;
  const explicitTarget = plan.plan_target_date ?? plan.targetDate ?? null;
  const targetDays =
    typeof plan.targetDays === 'number' && Number.isFinite(plan.targetDays) && plan.targetDays > 0
      ? Math.round(plan.targetDays)
      : null;

  const hasAnyPlanSetting =
    explicitStart !== null ||
    explicitTarget !== null ||
    targetDays !== null ||
    dailyMode !== null ||
    dailyTarget !== null;

  if (!hasAnyPlanSetting) {
    return {
      plan_start_date: null,
      plan_target_date: null,
      plan_daily_mode: null,
      plan_daily_target: null,
    };
  }

  const startDate = explicitStart ?? getLocalDateYYYYMMDD();
  const targetDate =
    explicitTarget ?? (targetDays !== null ? addLocalDaysYYYYMMDD(startDate, targetDays) : null);

  return {
    plan_start_date: startDate,
    plan_target_date: targetDate,
    plan_daily_mode: dailyMode,
    plan_daily_target: dailyTarget,
  };
}

async function fetchPaginatedRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const allRows: T[] = [];
  let from = 0;

  while (true) {
    const to = from + SUPABASE_PAGE_SIZE - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) {
      throw new Error(error.message);
    }

    const batch = data ?? [];
    allRows.push(...batch);

    if (batch.length < SUPABASE_PAGE_SIZE) {
      break;
    }
    from += SUPABASE_PAGE_SIZE;
  }

  return allRows;
}

async function fetchPlaylistVideosForIds(playlistIds: string[]): Promise<PlaylistVideo[]> {
  if (playlistIds.length === 0) return [];

  return fetchPaginatedRows<PlaylistVideo>((from, to) =>
    supabase
      .from('playlist_videos')
      .select('*')
      .in('youtube_playlist_id', playlistIds)
      .order('youtube_playlist_id', { ascending: true })
      .order('position', { ascending: true })
      .range(from, to),
  );
}

async function fetchPlaylistVideosOrdered(youtubePlaylistId: string): Promise<PlaylistVideo[]> {
  return fetchPaginatedRows<PlaylistVideo>((from, to) =>
    supabase
      .from('playlist_videos')
      .select('*')
      .eq('youtube_playlist_id', youtubePlaylistId)
      .order('position', { ascending: true })
      .range(from, to),
  );
}

/**
 * Loads the user's profile, tracked playlists (joined with cached metadata + videos),
 * video checkpoints, and personal tasks for the dashboard and shared navigation shell.
 */
export async function fetchDashboardData(userId: string): Promise<DashboardData> {
  if (isDesktopMode()) {
    return localDb.getDashboard(userId);
  }

  const [profileRes, userPlaylistsRes, checkpoints, tasksRes] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase
      .from('user_playlists')
      .select('*, playlists(*)')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('added_at', { ascending: true }),
    fetchPaginatedRows<UserCheckpoint>((from, to) =>
      supabase
        .from('user_checkpoints')
        .select('*')
        .eq('user_id', userId)
        .range(from, to),
    ),
    supabase
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
  ]);

  if (profileRes.error) {
    throw new Error(`Failed to load profile: ${profileRes.error.message}`);
  }
  if (userPlaylistsRes.error) {
    throw new Error(`Failed to load tracked playlists: ${userPlaylistsRes.error.message}`);
  }
  if (tasksRes.error) {
    throw new Error(`Failed to load tasks: ${tasksRes.error.message}`);
  }

  const rawUserPlaylists = (userPlaylistsRes.data ?? []) as Array<
    UserPlaylist & { playlists?: Playlist | Playlist[] | null }
  >;

  const userPlaylists: UserPlaylistWithPlaylist[] = rawUserPlaylists.map((row) => ({
    id: row.id,
    user_id: row.user_id,
    youtube_playlist_id: row.youtube_playlist_id,
    playback_speed: Number(row.playback_speed) || 1,
    plan_start_date: row.plan_start_date,
    plan_target_date: row.plan_target_date,
    plan_daily_mode: row.plan_daily_mode,
    plan_daily_target: row.plan_daily_target !== null ? Number(row.plan_daily_target) : null,
    added_at: row.added_at,
    playlists: normalizeJoinedPlaylist(row),
  }));

  const playlistIds = Array.from(new Set(userPlaylists.map((up) => up.youtube_playlist_id)));
  const allVideos = await fetchPlaylistVideosForIds(playlistIds);

  const playlistVideosByPlaylistId: Record<string, PlaylistVideo[]> = {};
  for (const id of playlistIds) {
    playlistVideosByPlaylistId[id] = [];
  }
  for (const video of allVideos) {
    if (!playlistVideosByPlaylistId[video.youtube_playlist_id]) {
      playlistVideosByPlaylistId[video.youtube_playlist_id] = [];
    }
    playlistVideosByPlaylistId[video.youtube_playlist_id].push(video);
  }

  return {
    profile: (profileRes.data as Profile | null) ?? null,
    userPlaylists,
    playlistVideosByPlaylistId,
    checkpoints,
    tasks: (tasksRes.data ?? []) as Task[],
  };
}

/**
 * Checks the Supabase `playlists` cache first; on a cache miss, invokes `POST /api/playlist`
 * with the user's Bearer token to fetch and cache playlist metadata or a single video's checkpoints.
 */
export async function previewPlaylist(
  url: string,
  accessToken: string,
  chunkMinutes?: AllowedChunkMinutes,
): Promise<PreviewPlaylistResult> {
  assertOnlineForImport();

  const trimmedUrl = url.trim();
  if (!trimmedUrl) {
    throw new Error('Please enter a YouTube playlist or video URL.');
  }

  const resolvedChunkMinutes: AllowedChunkMinutes = chunkMinutes ?? DEFAULT_CHUNK_MINUTES;
  const extractedPlaylistId = extractYouTubePlaylistId(trimmedUrl);
  const extractedVideoId = extractedPlaylistId ? null : extractYouTubeVideoId(trimmedUrl);

  if (extractedPlaylistId) {
    const cached = await tryLoadCachedPlaylist(extractedPlaylistId);
    if (cached) {
      return {
        playlist: cached.playlist,
        videos: cached.videos,
        cached: true,
      };
    }
  } else if (extractedVideoId) {
    const cachedChapters = await tryLoadCachedPlaylist(`vid_${extractedVideoId}`);
    if (cachedChapters) {
      return {
        playlist: cachedChapters.playlist,
        videos: cachedChapters.videos,
        cached: true,
        breakdownMode: inferVideoBreakdownMode(cachedChapters.playlist) ?? 'chapters',
      };
    }

    const cachedChunks = await tryLoadCachedPlaylist(
      `vid_${extractedVideoId}_${resolvedChunkMinutes}m`,
    );
    if (cachedChunks) {
      return {
        playlist: cachedChunks.playlist,
        videos: cachedChunks.videos,
        cached: true,
        breakdownMode: inferVideoBreakdownMode(cachedChunks.playlist) ?? 'chunks',
      };
    }
  }

  if (!accessToken) {
    throw new Error('Authentication required to fetch playlist or video.');
  }

  const requestBody: { url: string; chunkMinutes?: AllowedChunkMinutes } = { url: trimmedUrl };
  if (extractedVideoId) {
    requestBody.chunkMinutes = resolvedChunkMinutes;
  }

  const response = await fetch('/api/playlist', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(requestBody),
  });

  const payload = (await response.json().catch(() => null)) as
    | {
        playlist?: {
          youtube_playlist_id: string;
          title: string;
          channel_name: string | null;
          source_type?: PlaylistSourceType;
          total_videos: number;
          total_duration_sec: number;
          last_synced_at?: string;
        };
        videos?: Array<{
          id: string;
          youtube_video_id: string;
          title: string;
          position: number;
          duration_sec: number;
          start_sec?: number | null;
          end_sec?: number | null;
        }>;
        cached?: boolean;
        breakdownMode?: VideoBreakdownMode;
        error?: string;
      }
    | null;

  if (!response.ok || !payload?.playlist) {
    throw new Error(payload?.error || `Failed to fetch playlist or video (HTTP ${response.status}).`);
  }

  const playlist: Playlist = {
    youtube_playlist_id: payload.playlist.youtube_playlist_id,
    title: payload.playlist.title,
    channel_name: payload.playlist.channel_name ?? null,
    source_type: payload.playlist.source_type === 'video' ? 'video' : 'playlist',
    total_videos: payload.playlist.total_videos,
    total_duration_sec: payload.playlist.total_duration_sec,
    last_synced_at: payload.playlist.last_synced_at ?? new Date().toISOString(),
  };

  const videos: PlaylistVideo[] = (payload.videos ?? []).map((v) => ({
    id: v.id,
    youtube_playlist_id: playlist.youtube_playlist_id,
    youtube_video_id: v.youtube_video_id,
    title: v.title,
    position: v.position,
    duration_sec: v.duration_sec,
    start_sec: v.start_sec ?? null,
    end_sec: v.end_sec ?? null,
  }));

  return {
    playlist,
    videos,
    cached: Boolean(payload.cached),
    breakdownMode: payload.breakdownMode ?? inferVideoBreakdownMode(playlist),
  };
}

/**
 * Checks the `playlists` cache or calls `POST /api/playlist`, then subscribes the user
 * to the playlist or single video in `user_playlists` with an optional initial study plan.
 */
export async function importPlaylist(
  url: string,
  accessToken: string,
  initialPlan?: StudyPlanPayload | null,
  userId?: string,
  chunkMinutes?: AllowedChunkMinutes,
): Promise<ImportPlaylistResult> {
  assertOnlineForImport();

  const { playlist, videos, cached, breakdownMode } = await previewPlaylist(
    url,
    accessToken,
    chunkMinutes,
  );

  let resolvedUserId = userId;
  if (!resolvedUserId) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user?.id) {
      throw new Error('You must be signed in to import a playlist or video.');
    }
    resolvedUserId = user.id;
  }

  const normalizedPlan = normalizeStudyPlanPayload(initialPlan);

  const { data: inserted, error: insertError } = await supabase
    .from('user_playlists')
    .insert({
      user_id: resolvedUserId,
      youtube_playlist_id: playlist.youtube_playlist_id,
      playback_speed: 1.0,
      plan_start_date: normalizedPlan.plan_start_date,
      plan_target_date: normalizedPlan.plan_target_date,
      plan_daily_mode: normalizedPlan.plan_daily_mode,
      plan_daily_target: normalizedPlan.plan_daily_target,
    })
    .select()
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      throw new Error('This playlist or video is already in your workspace.');
    }
    throw new Error(`Failed to add playlist or video: ${insertError.message}`);
  }

  const row = inserted as UserPlaylist;
  const normalizedUserPlaylist: UserPlaylist = {
    ...row,
    playback_speed: Number(row.playback_speed) || 1,
    plan_daily_target: row.plan_daily_target !== null ? Number(row.plan_daily_target) : null,
  };

  if (isDesktopMode()) {
    await localDb.mergeSnapshot(resolvedUserId, {
      playlists: [playlist],
      playlistVideos: videos,
      userPlaylists: [normalizedUserPlaylist],
    });
  }

  return {
    playlist,
    videos,
    userPlaylist: normalizedUserPlaylist,
    cached,
    breakdownMode,
  };
}

/**
 * Loads playlist metadata, ordered `playlist_videos`, user playlist settings,
 * and user video checkpoints for a single playlist workspace view.
 */
export async function fetchPlaylistWorkspace(
  userId: string,
  youtubePlaylistId: string,
): Promise<PlaylistWorkspaceData> {
  if (isDesktopMode()) {
    return localDb.getWorkspace(userId, youtubePlaylistId);
  }

  const [playlistRes, videos, userPlaylistRes, checkpoints] = await Promise.all([
    supabase
      .from('playlists')
      .select('*')
      .eq('youtube_playlist_id', youtubePlaylistId)
      .maybeSingle(),
    fetchPlaylistVideosOrdered(youtubePlaylistId),
    supabase
      .from('user_playlists')
      .select('*')
      .eq('user_id', userId)
      .eq('youtube_playlist_id', youtubePlaylistId)
      .is('deleted_at', null)
      .maybeSingle(),
    fetchPaginatedRows<UserCheckpoint>((from, to) =>
      supabase
        .from('user_checkpoints')
        .select('*')
        .eq('user_id', userId)
        .eq('youtube_playlist_id', youtubePlaylistId)
        .range(from, to),
    ),
  ]);

  if (playlistRes.error) {
    throw new Error(`Failed to load playlist: ${playlistRes.error.message}`);
  }
  if (userPlaylistRes.error) {
    throw new Error(`Failed to load user playlist settings: ${userPlaylistRes.error.message}`);
  }

  const rawUserPlaylist = userPlaylistRes.data as UserPlaylist | null;
  const userPlaylist = rawUserPlaylist
    ? {
        ...rawUserPlaylist,
        playback_speed: Number(rawUserPlaylist.playback_speed) || 1,
        plan_daily_target:
          rawUserPlaylist.plan_daily_target !== null
            ? Number(rawUserPlaylist.plan_daily_target)
            : null,
      }
    : null;

  return {
    playlist: (playlistRes.data as Playlist | null) ?? null,
    videos,
    userPlaylist,
    checkpoints,
  };
}

/**
 * Calls `record_daily_activity(p_today)` and normalizes the streak + protection payload.
 */
export async function recordDailyActivity(
  localDate: string = getLocalDateYYYYMMDD(),
): Promise<DailyActivityResult> {
  const { data, error } = await supabase.rpc('record_daily_activity', {
    p_today: localDate,
  });

  if (error) {
    throw new Error(error.message);
  }

  const row = (Array.isArray(data) ? data[0] : data) as Partial<DailyActivityResult> | null;
  if (!row) {
    return {
      current_streak: 0,
      total_active_days: 0,
      last_active_date: null,
      protected_days_used: 0,
      weekly_breaks_used: 0,
      earned_leave_used: 0,
      protected_dates: [],
      streak_reset: false,
    };
  }

  return {
    current_streak: Number(row.current_streak ?? 0),
    total_active_days: Number(row.total_active_days ?? 0),
    last_active_date: row.last_active_date ?? null,
    protected_days_used: Number(row.protected_days_used ?? 0),
    weekly_breaks_used: Number(row.weekly_breaks_used ?? 0),
    earned_leave_used: Number(row.earned_leave_used ?? 0),
    protected_dates: Array.isArray(row.protected_dates) ? row.protected_dates : [],
    streak_reset: Boolean(row.streak_reset),
  };
}

/**
 * Fetches the read-only streak protection status and Mon–Sun 7-day strip from Supabase.
 */
export async function fetchStreakProtectionStatus(
  localDate: string = getLocalDateYYYYMMDD(),
): Promise<StreakProtectionStatus> {
  const { data, error } = await supabase.rpc('get_streak_protection_status', {
    p_today: localDate,
  });

  if (error) {
    throw new Error(`Failed to load streak protection status: ${error.message}`);
  }

  const raw = (data ?? {}) as Partial<StreakProtectionStatus>;
  return {
    weekly_break_available: raw.weekly_break_available ?? true,
    weekly_break_used_date: raw.weekly_break_used_date ?? null,
    earned_leave_days: Number(raw.earned_leave_days ?? 0),
    surplus_amount: Number(raw.surplus_amount ?? 0),
    surplus_unit: raw.surplus_unit === 'mins' ? 'mins' : 'lectures',
    week_days: Array.isArray(raw.week_days) ? (raw.week_days as StreakWeekDay[]) : [],
    recent_protections: Array.isArray(raw.recent_protections)
      ? (raw.recent_protections as StreakProtectionRecord[])
      : [],
  };
}

/**
 * Upserts a video checkpoint completion state and records daily streak activity
 * when `isCompleted === true`.
 */
export async function toggleCheckpoint(
  userId: string,
  youtubePlaylistId: string,
  videoId: string,
  isCompleted: boolean,
): Promise<CheckpointToggleResult> {
  if (isDesktopMode()) {
    return localDb.setCheckpoint(
      userId,
      youtubePlaylistId,
      videoId,
      isCompleted,
      getLocalDateYYYYMMDD(),
    );
  }

  const completedAt = isCompleted ? new Date().toISOString() : null;

  const { data: checkpointData, error: upsertError } = await supabase
    .from('user_checkpoints')
    .upsert(
      {
        user_id: userId,
        video_id: videoId,
        youtube_playlist_id: youtubePlaylistId,
        is_completed: isCompleted,
        completed_at: completedAt,
      },
      { onConflict: 'user_id,video_id' },
    )
    .select()
    .single();

  if (upsertError) {
    throw new Error(`Failed to update checkpoint: ${upsertError.message}`);
  }

  let activityResult: DailyActivityResult | null = null;
  if (isCompleted) {
    try {
      activityResult = await recordDailyActivity(getLocalDateYYYYMMDD());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Checkpoint saved, but streak update failed: ${msg}`);
    }
  }

  return {
    checkpoint: checkpointData as UserCheckpoint,
    profile: null,
    activityResult,
  };
}

/**
 * Updates `user_playlists.playback_speed` for a tracked playlist.
 */
export async function updatePlaybackSpeed(
  userId: string,
  youtubePlaylistId: string,
  speed: number,
): Promise<UserPlaylist> {
  if (!Number.isFinite(speed) || speed <= 0) {
    throw new Error('Playback speed must be greater than 0.');
  }

  if (isDesktopMode()) {
    return localDb.updatePlaybackSpeed(userId, youtubePlaylistId, speed);
  }

  const { data, error } = await supabase
    .from('user_playlists')
    .update({ playback_speed: speed })
    .eq('user_id', userId)
    .eq('youtube_playlist_id', youtubePlaylistId)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to update playback speed: ${error.message}`);
  }

  const row = data as UserPlaylist;
  return {
    ...row,
    playback_speed: Number(row.playback_speed) || speed,
    plan_daily_target: row.plan_daily_target !== null ? Number(row.plan_daily_target) : null,
  };
}

/**
 * Updates study plan settings (`plan_start_date`, `plan_target_date`, `plan_daily_mode`,
 * `plan_daily_target`) on `user_playlists`.
 */
export async function saveStudyPlan(
  userId: string,
  youtubePlaylistId: string,
  plan: StudyPlanPayload,
): Promise<UserPlaylist> {
  const normalized = normalizeStudyPlanPayload(plan);

  if (isDesktopMode()) {
    return localDb.saveStudyPlan(userId, youtubePlaylistId, normalized);
  }

  const { data, error } = await supabase
    .from('user_playlists')
    .update(normalized)
    .eq('user_id', userId)
    .eq('youtube_playlist_id', youtubePlaylistId)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to save study plan: ${error.message}`);
  }

  const row = data as UserPlaylist;
  return {
    ...row,
    playback_speed: Number(row.playback_speed) || 1,
    plan_daily_target: row.plan_daily_target !== null ? Number(row.plan_daily_target) : null,
  };
}

/**
 * Removes a playlist from `user_playlists` for the given user.
 */
export async function deleteUserPlaylist(
  userId: string,
  youtubePlaylistId: string,
): Promise<void> {
  if (isDesktopMode()) {
    return localDb.deletePlaylist(userId, youtubePlaylistId);
  }

  const { error } = await supabase
    .from('user_playlists')
    .delete()
    .eq('user_id', userId)
    .eq('youtube_playlist_id', youtubePlaylistId);

  if (error) {
    throw new Error(`Failed to delete playlist: ${error.message}`);
  }
}

/**
 * Updates `profiles.primary_playlist_id` used for the header deadline countdown pill.
 */
export async function setPrimaryPlaylist(
  userId: string,
  youtubePlaylistId: string | null,
): Promise<Profile> {
  if (isDesktopMode()) {
    return localDb.setPrimaryPlaylist(userId, youtubePlaylistId);
  }

  const { data, error } = await supabase
    .from('profiles')
    .update({ primary_playlist_id: youtubePlaylistId })
    .eq('id', userId)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to update primary playlist: ${error.message}`);
  }

  return data as Profile;
}

/**
 * Creates a personal task / daily goal for the user.
 */
export async function createTask(
  userId: string,
  title: string,
  deadline?: string | Date | null,
): Promise<Task> {
  const trimmedTitle = title.trim();
  if (!trimmedTitle) {
    throw new Error('Task title cannot be empty.');
  }

  const normalizedDeadline = parseTaskDeadlineInput(deadline);

  if (isDesktopMode()) {
    return localDb.createTask(userId, trimmedTitle, normalizedDeadline);
  }

  const { data, error } = await supabase
    .from('tasks')
    .insert({
      user_id: userId,
      title: trimmedTitle,
      is_completed: false,
      deadline: normalizedDeadline,
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to create task: ${error.message}`);
  }

  return data as Task;
}

/**
 * Toggles task completion state and calls `record_daily_activity` when marked complete.
 */
export async function toggleTask(
  userId: string,
  taskId: string,
  isCompleted: boolean,
): Promise<TaskToggleResult> {
  if (isDesktopMode()) {
    return localDb.setTaskCompleted(userId, taskId, isCompleted);
  }

  const completedAt = isCompleted ? new Date().toISOString() : null;

  const { data: taskData, error: updateError } = await supabase
    .from('tasks')
    .update({
      is_completed: isCompleted,
      completed_at: completedAt,
    })
    .eq('id', taskId)
    .eq('user_id', userId)
    .select()
    .single();

  if (updateError) {
    throw new Error(`Failed to update task: ${updateError.message}`);
  }

  let activityResult: DailyActivityResult | null = null;
  if (isCompleted) {
    try {
      activityResult = await recordDailyActivity(getLocalDateYYYYMMDD());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Task updated, but streak update failed: ${msg}`);
    }
  }

  return {
    task: taskData as Task,
    profile: null,
    activityResult,
  };
}

/**
 * Updates or clears the deadline of an existing task.
 */
export async function updateTaskDeadline(
  userId: string,
  taskId: string,
  deadline: string | Date | null,
): Promise<Task> {
  const normalizedDeadline = parseTaskDeadlineInput(deadline);

  if (isDesktopMode()) {
    return localDb.updateTaskDeadline(userId, taskId, normalizedDeadline);
  }

  const { data, error } = await supabase
    .from('tasks')
    .update({ deadline: normalizedDeadline })
    .eq('id', taskId)
    .eq('user_id', userId)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to update task deadline: ${error.message}`);
  }

  return data as Task;
}

/**
 * Deletes a task belonging to the user.
 */
export async function deleteTask(userId: string, taskId: string): Promise<void> {
  if (isDesktopMode()) {
    return localDb.deleteTask(userId, taskId);
  }

  const { error } = await supabase
    .from('tasks')
    .delete()
    .eq('id', taskId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(`Failed to delete task: ${error.message}`);
  }
}
