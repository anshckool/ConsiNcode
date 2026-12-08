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
const ISO_8601_DURATION_REGEX =
  /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;

const UNAVAILABLE_VIDEO_TITLES = new Set(["deleted video", "private video"]);

export interface YouTubePlaylistMetadata {
  youtube_playlist_id: string;
  title: string;
  channel_name: string;
  total_videos: number;
  total_duration_sec: number;
}

export interface YouTubePlaylistVideo {
  youtube_video_id: string;
  title: string;
  position: number;
  duration_sec: number;
}

export interface FetchedYouTubePlaylist {
  playlist: YouTubePlaylistMetadata;
  videos: YouTubePlaylistVideo[];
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
    });
    totalDurationSec += durationSec;
  }

  return {
    playlist: {
      youtube_playlist_id: playlistId,
      title: playlistTitle,
      channel_name: channelName,
      total_videos: videos.length,
      total_duration_sec: totalDurationSec,
    },
    videos,
  };
}
