const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";
const YOUTUBE_BATCH_SIZE = 50;
const MAX_PLAYLIST_PAGES = 200; // 10,000 items safety ceiling (YouTube caps playlists at 5,000)

const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
]);

const PLAYLIST_ID_REGEX = /[?&]list=([A-Za-z0-9_-]{2,})(?:&|$)/;
const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{6,20}$/;
const ISO_8601_DURATION_REGEX =
  /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;

const UNAVAILABLE_VIDEO_TITLES = new Set(["deleted video", "private video"]);

export const ALLOWED_CHUNK_MINUTES = [15, 20, 30, 45] as const;
export type AllowedChunkMinutes = (typeof ALLOWED_CHUNK_MINUTES)[number];
export const DEFAULT_CHUNK_MINUTES: AllowedChunkMinutes = 20;

export type PlaylistSourceType = "playlist" | "video";
export type VideoBreakdownMode = "chapters" | "chunks";

const ALLOWED_CHUNK_SET = new Set<number>(ALLOWED_CHUNK_MINUTES);

// Matches leading timestamp lines such as "00:00 Intro", "[14:20] HTML", "- 1:05:30 - CSS Grid", "1. 05:10 Setup"
const LEADING_CHAPTER_REGEX =
  /^(?:[-*•]\s*|\d+[.)]\s*)?[\[(]?\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*[\])]?\s*(?:[-–—:|•]\s*)?(.*)$/;

// Matches trailing timestamp lines such as "Intro - 00:00", "CSS Grid (1:05:30)", "HTML [14:20]"
const TRAILING_CHAPTER_REGEX =
  /^(?:[-*•]\s*)?(.+?)\s*(?:[-–—:|•]\s*|\s+[\[(]?)\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*[\])]?$/;

export interface YouTubePlaylistMetadata {
  youtube_playlist_id: string;
  title: string;
  channel_name: string;
  source_type: PlaylistSourceType;
  total_videos: number;
  total_duration_sec: number;
}

export interface YouTubePlaylistVideo {
  youtube_video_id: string;
  title: string;
  position: number;
  duration_sec: number;
  start_sec: number | null;
  end_sec: number | null;
}

export interface FetchedYouTubePlaylist {
  playlist: YouTubePlaylistMetadata;
  videos: YouTubePlaylistVideo[];
  breakdownMode?: VideoBreakdownMode;
}

interface YouTubeApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

interface YouTubePlaylistsListResponse {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
    };
  }>;
}

interface YouTubePlaylistItemsListResponse {
  nextPageToken?: string;
  items?: Array<{
    snippet?: {
      title?: string;
      resourceId?: {
        videoId?: string;
      };
    };
    contentDetails?: {
      videoId?: string;
    };
  }>;
}

interface YouTubeVideosListResponse {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      description?: string;
    };
    contentDetails?: {
      duration?: string;
    };
  }>;
}

/** Error thrown when a YouTube playlist does not exist or is private. */
export class PlaylistNotFoundError extends Error {
  readonly status = 404;

  constructor(message = "YouTube playlist not found or is private") {
    super(message);
    this.name = "PlaylistNotFoundError";
  }
}

/** Error thrown when an upstream YouTube Data API v3 call fails unexpectedly. */
export class YouTubeApiError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "YouTubeApiError";
    this.status = status;
  }
}

/**
 * Extracts a YouTube playlist `list` ID from a valid YouTube URL via regex.
 * Returns null when the input is not an HTTP(S) YouTube URL with a valid `list` parameter.
 */
export function extractPlaylistId(rawUrl: string): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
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
export function extractVideoId(rawUrl: string): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(hostname)) {
    return null;
  }

  const segments = parsed.pathname.split("/").filter(Boolean);

  if (hostname === "youtu.be") {
    const candidate = segments[0] ?? "";
    return VIDEO_ID_REGEX.test(candidate) ? candidate : null;
  }

  const vParam = parsed.searchParams.get("v")?.trim() ?? "";
  if (vParam && VIDEO_ID_REGEX.test(vParam)) {
    return vParam;
  }

  if (
    segments.length >= 2 &&
    (segments[0] === "live" || segments[0] === "embed" || segments[0] === "shorts")
  ) {
    const candidate = segments[1];
    return VIDEO_ID_REGEX.test(candidate) ? candidate : null;
  }

  return null;
}

/**
 * Validates and normalizes `chunkMinutes` to one of `15 | 20 | 30 | 45`.
 * Returns `DEFAULT_CHUNK_MINUTES` (20) when omitted/null, or `null` when explicitly invalid.
 */
export function normalizeChunkMinutes(raw: unknown): AllowedChunkMinutes | null {
  if (raw === undefined || raw === null || raw === "") {
    return DEFAULT_CHUNK_MINUTES;
  }
  const numeric = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(numeric) || !ALLOWED_CHUNK_SET.has(numeric)) {
    return null;
  }
  return numeric as AllowedChunkMinutes;
}

/**
 * Builds the shared Supabase cache key (`playlists.youtube_playlist_id`) for a single video.
 */
export function buildVideoCacheKey(videoId: string, chunkMinutes?: AllowedChunkMinutes): string {
  if (chunkMinutes !== undefined) {
    return `vid_${videoId}_${chunkMinutes}m`;
  }
  return `vid_${videoId}`;
}

/**
 * Formats seconds as `MM:SS` under 1 hour or `H:MM:SS` at 1 hour and above.
 */
export function formatTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function parseTimestampToSeconds(raw: string): number | null {
  const parts = raw.trim().split(":").map(Number);
  if (parts.some((n) => !Number.isInteger(n) || n < 0)) {
    return null;
  }
  if (parts.length === 2) {
    const [minutes, seconds] = parts;
    if (seconds >= 60 || minutes >= 60) {
      return null;
    }
    return minutes * 60 + seconds;
  }
  if (parts.length === 3) {
    const [hours, minutes, seconds] = parts;
    if (minutes >= 60 || seconds >= 60) {
      return null;
    }
    return hours * 3600 + minutes * 60 + seconds;
  }
  return null;
}

function cleanChapterTitle(raw: string): string {
  return raw
    .replace(/^[\s\-–—:|•)\]]+/, "")
    .replace(/[\s\-–—:|•(\[]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function parseChapterLine(line: string): { sec: number; title: string } | null {
  const trimmed = line.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) {
    return null;
  }

  const leading = LEADING_CHAPTER_REGEX.exec(trimmed);
  if (leading) {
    const sec = parseTimestampToSeconds(leading[1]);
    const rest = leading[2] ?? "";
    if (sec !== null && !/^https?:\/\//i.test(rest.trim())) {
      const title = cleanChapterTitle(rest);
      if (title.length > 0 || trimmed === leading[1]) {
        return { sec, title };
      }
    }
  }

  const trailing = TRAILING_CHAPTER_REGEX.exec(trimmed);
  if (trailing) {
    const rawTitle = trailing[1] ?? "";
    const sec = parseTimestampToSeconds(trailing[2]);
    if (sec !== null && !/https?:\/\//i.test(rawTitle)) {
      const title = cleanChapterTitle(rawTitle);
      if (title.length > 0) {
        return { sec, title };
      }
    }
  }

  return null;
}

/**
 * Extracts ordered chapter checkpoints from a YouTube video description.
 * Requires at least 2 valid timestamps in strictly ascending order within `[0, totalDurationSec)`.
 * Returns null if insufficient valid chapters are detected.
 */
export function parseChaptersFromDescription(
  description: string,
  videoId: string,
  totalDurationSec: number
): YouTubePlaylistVideo[] | null {
  if (!description || totalDurationSec <= 0) {
    return null;
  }

  const candidates: Array<{ sec: number; title: string }> = [];
  for (const line of description.split(/\r?\n/)) {
    const parsed = parseChapterLine(line);
    if (!parsed) {
      continue;
    }
    if (parsed.sec < 0 || parsed.sec >= totalDurationSec) {
      continue;
    }
    candidates.push(parsed);
  }

  if (candidates.length < 2) {
    return null;
  }

  // Extract strictly ascending runs so stray footer/promo timestamps don't break valid chapters.
  let bestRun: Array<{ sec: number; title: string }> = [];
  let currentRun: Array<{ sec: number; title: string }> = [];

  for (const entry of candidates) {
    if (currentRun.length === 0 || entry.sec > currentRun[currentRun.length - 1].sec) {
      currentRun.push(entry);
    } else {
      if (currentRun.length > bestRun.length) {
        bestRun = currentRun;
      }
      currentRun = [entry];
    }
  }
  if (currentRun.length > bestRun.length) {
    bestRun = currentRun;
  }

  if (bestRun.length < 2) {
    return null;
  }

  return bestRun.map((chapter, idx) => {
    const startSec = chapter.sec;
    const endSec = idx + 1 < bestRun.length ? bestRun[idx + 1].sec : totalDurationSec;
    return {
      youtube_video_id: videoId,
      title: chapter.title || `Chapter ${idx + 1}`,
      position: idx + 1,
      duration_sec: Math.max(1, endSec - startSec),
      start_sec: startSec,
      end_sec: endSec,
    };
  });
}

/**
 * Fallback splitter that partitions a video into sequential `chunkMinutes` checkpoints.
 */
export function buildChunkCheckpoints(
  videoId: string,
  totalDurationSec: number,
  chunkMinutes: AllowedChunkMinutes
): YouTubePlaylistVideo[] {
  const chunkSec = chunkMinutes * 60;
  const checkpoints: YouTubePlaylistVideo[] = [];

  for (let startSec = 0; startSec < totalDurationSec; startSec += chunkSec) {
    const endSec = Math.min(totalDurationSec, startSec + chunkSec);
    const position = checkpoints.length + 1;
    checkpoints.push({
      youtube_video_id: videoId,
      title: `Part ${position} (${formatTimestamp(startSec)} – ${formatTimestamp(endSec)})`,
      position,
      duration_sec: Math.max(1, endSec - startSec),
      start_sec: startSec,
      end_sec: endSec,
    });
  }

  return checkpoints;
}

/**
 * Converts an ISO 8601 duration string (e.g. "PT1H12M30S", "PT18M42S") to integer seconds.
 * Returns null if the input is empty or not a valid ISO 8601 duration.
 */
export function parseIso8601Duration(duration: string): number | null {
  if (typeof duration !== "string") {
    return null;
  }

  const trimmed = duration.trim();
  if (!trimmed || trimmed === "P" || trimmed.endsWith("T")) {
    return null;
  }

  const match = ISO_8601_DURATION_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const [, weeks, days, hours, minutes, seconds] = match;
  if (!weeks && !days && !hours && !minutes && !seconds) {
    return null;
  }

  const totalSeconds =
    Number(weeks || 0) * 604800 +
    Number(days || 0) * 86400 +
    Number(hours || 0) * 3600 +
    Number(minutes || 0) * 60 +
    Number(seconds || 0);

  return Number.isFinite(totalSeconds) ? Math.round(totalSeconds) : null;
}

async function fetchYouTubeJson<T>(url: string, operation: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new YouTubeApiError(`YouTube API network failure during ${operation}: ${detail}`, 502);
  }

  if (!response.ok) {
    let errorBody: YouTubeApiErrorBody | null = null;
    try {
      errorBody = (await response.json()) as YouTubeApiErrorBody;
    } catch {
      await response.body?.cancel();
    }

    const reason = errorBody?.error?.errors?.[0]?.reason;
    if (
      response.status === 404 ||
      reason === "playlistNotFound" ||
      reason === "playlistForbidden"
    ) {
      throw new PlaylistNotFoundError();
    }

    const detail = errorBody?.error?.message || `HTTP ${response.status}`;
    throw new YouTubeApiError(`YouTube API error during ${operation}: ${detail}`, 502);
  }

  return (await response.json()) as T;
}

function isUnavailableEntry(title: string | undefined): boolean {
  if (!title) {
    return false;
  }
  return UNAVAILABLE_VIDEO_TITLES.has(title.trim().toLowerCase());
}

async function fetchVideoDurations(
  videoIds: string[],
  apiKey: string
): Promise<Map<string, number>> {
  const durationByVideoId = new Map<string, number>();
  const uniqueIds = Array.from(new Set(videoIds));

  for (let i = 0; i < uniqueIds.length; i += YOUTUBE_BATCH_SIZE) {
    const batch = uniqueIds.slice(i, i + YOUTUBE_BATCH_SIZE);
    const params = new URLSearchParams({
      part: "contentDetails",
      id: batch.join(","),
      key: apiKey,
    });

    const data = await fetchYouTubeJson<YouTubeVideosListResponse>(
      `${YOUTUBE_API_BASE}/videos?${params.toString()}`,
      "videos.list"
    );

    for (const item of data.items ?? []) {
      if (!item.id) {
        continue;
      }
      const durationSec = item.contentDetails?.duration
        ? parseIso8601Duration(item.contentDetails.duration)
        : null;
      if (durationSec !== null) {
        durationByVideoId.set(item.id, durationSec);
      }
    }
  }

  return durationByVideoId;
}

/**
 * Fetches playlist metadata, all paginated playlist items, and batched video durations
 * from YouTube Data API v3, filtering unavailable entries and assigning sequential 1..N positions.
 */
export async function fetchYouTubePlaylist(
  playlistId: string,
  apiKey: string
): Promise<FetchedYouTubePlaylist> {
  const playlistParams = new URLSearchParams({
    part: "snippet",
    id: playlistId,
    key: apiKey,
  });

  const playlistData = await fetchYouTubeJson<YouTubePlaylistsListResponse>(
    `${YOUTUBE_API_BASE}/playlists?${playlistParams.toString()}`,
    "playlists.list"
  );

  const playlistItem = playlistData.items?.[0];
  if (!playlistItem) {
    throw new PlaylistNotFoundError();
  }

  const playlistTitle = playlistItem.snippet?.title?.trim() || "Untitled Playlist";
  const channelName = playlistItem.snippet?.channelTitle?.trim() || "";

  const candidateItems: Array<{ youtube_video_id: string; title: string }> = [];
  const seenPageTokens = new Set<string>();
  let nextPageToken: string | undefined;

  for (let page = 0; page < MAX_PLAYLIST_PAGES; page++) {
    const itemsParams = new URLSearchParams({
      part: "snippet,contentDetails",
      playlistId,
      maxResults: String(YOUTUBE_BATCH_SIZE),
      key: apiKey,
    });
    if (nextPageToken) {
      itemsParams.set("pageToken", nextPageToken);
    }

    const itemsData = await fetchYouTubeJson<YouTubePlaylistItemsListResponse>(
      `${YOUTUBE_API_BASE}/playlistItems?${itemsParams.toString()}`,
      "playlistItems.list"
    );

    for (const item of itemsData.items ?? []) {
      const rawTitle = item.snippet?.title;
      if (isUnavailableEntry(rawTitle)) {
        continue;
      }

      const videoId =
        item.contentDetails?.videoId?.trim() || item.snippet?.resourceId?.videoId?.trim();
      if (!videoId) {
        continue;
      }

      candidateItems.push({
        youtube_video_id: videoId,
        title: rawTitle?.trim() || "Untitled Video",
      });
    }

    const upcomingToken = itemsData.nextPageToken?.trim();
    if (!upcomingToken || seenPageTokens.has(upcomingToken)) {
      break;
    }
    seenPageTokens.add(upcomingToken);
    nextPageToken = upcomingToken;
  }

  if (candidateItems.length === 0) {
    return {
      playlist: {
        youtube_playlist_id: playlistId,
        title: playlistTitle,
        channel_name: channelName,
        source_type: "playlist",
        total_videos: 0,
        total_duration_sec: 0,
      },
      videos: [],
    };
  }

  const durationByVideoId = await fetchVideoDurations(
    candidateItems.map((item) => item.youtube_video_id),
    apiKey
  );

  const videos: YouTubePlaylistVideo[] = [];
  let totalDurationSec = 0;

  for (const item of candidateItems) {
    const durationSec = durationByVideoId.get(item.youtube_video_id);
    if (durationSec === undefined) {
      continue;
    }

    videos.push({
      youtube_video_id: item.youtube_video_id,
      title: item.title,
      position: videos.length + 1,
      duration_sec: durationSec,
      start_sec: null,
      end_sec: null,
    });
    totalDurationSec += durationSec;
  }

  return {
    playlist: {
      youtube_playlist_id: playlistId,
      title: playlistTitle,
      channel_name: channelName,
      source_type: "playlist",
      total_videos: videos.length,
      total_duration_sec: totalDurationSec,
    },
    videos,
  };
}

/**
 * Fetches a single YouTube video (1 API unit: `videos.list?part=snippet,contentDetails`)
 * and breaks it into ordered chapter checkpoints (Tier 1) or time chunks (Tier 2).
 */
export async function fetchYouTubeSingleVideo(
  videoId: string,
  chunkMinutes: AllowedChunkMinutes,
  apiKey: string
): Promise<FetchedYouTubePlaylist> {
  const params = new URLSearchParams({
    part: "snippet,contentDetails",
    id: videoId,
    key: apiKey,
  });

  const data = await fetchYouTubeJson<YouTubeVideosListResponse>(
    `${YOUTUBE_API_BASE}/videos?${params.toString()}`,
    "videos.list"
  );

  const item = data.items?.[0];
  if (!item) {
    throw new PlaylistNotFoundError("YouTube video not found or is private");
  }

  const title = item.snippet?.title?.trim() || "Untitled Video";
  const channelName = item.snippet?.channelTitle?.trim() || "";
  const description = item.snippet?.description ?? "";
  const totalDurationSec = item.contentDetails?.duration
    ? parseIso8601Duration(item.contentDetails.duration)
    : null;

  if (totalDurationSec === null || totalDurationSec <= 0) {
    throw new YouTubeApiError(
      "Live streams or zero-duration videos cannot be split into checkpoints.",
      400
    );
  }

  const chapterCheckpoints = parseChaptersFromDescription(description, videoId, totalDurationSec);
  const breakdownMode: VideoBreakdownMode = chapterCheckpoints ? "chapters" : "chunks";
  const checkpoints =
    chapterCheckpoints ?? buildChunkCheckpoints(videoId, totalDurationSec, chunkMinutes);
  const cacheKey =
    breakdownMode === "chapters"
      ? buildVideoCacheKey(videoId)
      : buildVideoCacheKey(videoId, chunkMinutes);

  return {
    playlist: {
      youtube_playlist_id: cacheKey,
      title,
      channel_name: channelName,
      source_type: "video",
      total_videos: checkpoints.length,
      total_duration_sec: totalDurationSec,
    },
    videos: checkpoints,
    breakdownMode,
  };
}
