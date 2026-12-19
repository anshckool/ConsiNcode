import {
  buildVideoCacheKey,
  extractPlaylistId,
  extractVideoId,
  fetchYouTubePlaylist,
  fetchYouTubeSingleVideo,
  normalizeChunkMinutes,
  PlaylistNotFoundError,
  type PlaylistSourceType,
  type VideoBreakdownMode,
  YouTubeApiError,
} from "../lib/youtube";

export interface Env {
  YOUTUBE_API_KEY: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

export interface PagesContext<E = Env> {
  request: Request;
  env: E;
  params?: Record<string, string | string[]>;
  waitUntil?: (promise: Promise<unknown>) => void;
  passThroughOnException?: () => void;
  next?: (input?: Request | string, init?: RequestInit) => Promise<Response>;
  data?: Record<string, unknown>;
}

interface PlaylistRow {
  youtube_playlist_id: string;
  title: string;
  channel_name: string | null;
  source_type?: PlaylistSourceType;
  total_videos: number;
  total_duration_sec: number;
  last_synced_at?: string;
}

interface PlaylistVideoRow {
  id: string;
  youtube_video_id: string;
  title: string;
  position: number;
  duration_sec: number;
  start_sec?: number | null;
  end_sec?: number | null;
}

class SupabaseApiError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "SupabaseApiError";
    this.status = status;
  }
}

const SUPABASE_INSERT_BATCH_SIZE = 500;
const PLAYLIST_SELECT =
  "youtube_playlist_id,title,channel_name,source_type,total_videos,total_duration_sec,last_synced_at";
const VIDEO_SELECT = "id,youtube_video_id,title,position,duration_sec,start_sec,end_sec";
const CHUNK_CACHE_KEY_REGEX = /^vid_[A-Za-z0-9_-]+_\d+m$/;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function getMissingEnvVars(env: Partial<Env> | undefined): string[] {
  const missing: string[] = [];
  if (!env?.YOUTUBE_API_KEY?.trim()) missing.push("YOUTUBE_API_KEY");
  if (!env?.SUPABASE_URL?.trim()) missing.push("SUPABASE_URL");
  if (!env?.SUPABASE_SERVICE_ROLE_KEY?.trim()) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  return missing;
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization")?.trim();
  if (!header) {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

function buildServiceHeaders(serviceRoleKey: string): Record<string, string> {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
  };
}

function inferBreakdownMode(row: PlaylistRow): VideoBreakdownMode | undefined {
  if (row.source_type === "video" || row.youtube_playlist_id.startsWith("vid_")) {
    return CHUNK_CACHE_KEY_REGEX.test(row.youtube_playlist_id) ? "chunks" : "chapters";
  }
  return undefined;
}

function formatPlaylistResponse(row: PlaylistRow): {
  youtube_playlist_id: string;
  title: string;
  channel_name: string;
  source_type: PlaylistSourceType;
  total_videos: number;
  total_duration_sec: number;
  last_synced_at?: string;
} {
  return {
    youtube_playlist_id: row.youtube_playlist_id,
    title: row.title,
    channel_name: row.channel_name ?? "",
    source_type: row.source_type === "video" ? "video" : "playlist",
    total_videos: row.total_videos,
    total_duration_sec: row.total_duration_sec,
    last_synced_at: row.last_synced_at,
  };
}

function formatVideosResponse(rows: PlaylistVideoRow[]): Array<{
  id: string;
  youtube_video_id: string;
  title: string;
  position: number;
  duration_sec: number;
  start_sec: number | null;
  end_sec: number | null;
}> {
  return [...rows]
    .sort((a, b) => a.position - b.position)
    .map((row) => ({
      id: row.id,
      youtube_video_id: row.youtube_video_id,
      title: row.title,
      position: row.position,
      duration_sec: row.duration_sec,
      start_sec: row.start_sec ?? null,
      end_sec: row.end_sec ?? null,
    }));
}

async function readSupabaseErrorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; error?: string; hint?: string };
    return body.message || body.error || body.hint || `HTTP ${response.status}`;
  } catch {
    await response.body?.cancel();
    return `HTTP ${response.status}`;
  }
}

async function verifySupabaseJwt(
  supabaseUrl: string,
  serviceRoleKey: string,
  token: string
): Promise<"valid" | "unauthorized" | "upstream_error"> {
  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "Supabase auth verification network error",
        error: error instanceof Error ? error.message : String(error),
      })
    );
    return "upstream_error";
  }

  if (!response.ok) {
    await response.body?.cancel();
    return response.status >= 500 ? "upstream_error" : "unauthorized";
  }

  try {
    const user = (await response.json()) as { id?: string };
    return user?.id ? "valid" : "unauthorized";
  } catch {
    return "unauthorized";
  }
}

async function fetchCachedVideos(
  supabaseUrl: string,
  serviceHeaders: Record<string, string>,
  youtubePlaylistId: string
): Promise<PlaylistVideoRow[]> {
  let response: Response;
  try {
    response = await fetch(
      `${supabaseUrl}/rest/v1/playlist_videos?youtube_playlist_id=eq.${encodeURIComponent(
        youtubePlaylistId
      )}&select=${VIDEO_SELECT}&order=position.asc`,
      {
        method: "GET",
        headers: serviceHeaders,
      }
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new SupabaseApiError(`Supabase network error querying playlist_videos: ${detail}`);
  }

  if (!response.ok) {
    const detail = await readSupabaseErrorDetail(response);
    throw new SupabaseApiError(`Supabase error querying playlist_videos: ${detail}`);
  }

  return (await response.json()) as PlaylistVideoRow[];
}

async function findCachedPlaylist(
  supabaseUrl: string,
  serviceHeaders: Record<string, string>,
  youtubePlaylistId: string
): Promise<{ playlist: PlaylistRow; videos: PlaylistVideoRow[] } | null> {
  let response: Response;
  try {
    response = await fetch(
      `${supabaseUrl}/rest/v1/playlists?youtube_playlist_id=eq.${encodeURIComponent(
        youtubePlaylistId
      )}&select=${PLAYLIST_SELECT}&limit=1`,
      {
        method: "GET",
        headers: serviceHeaders,
      }
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new SupabaseApiError(`Supabase network error querying playlists: ${detail}`);
  }

  if (!response.ok) {
    const detail = await readSupabaseErrorDetail(response);
    throw new SupabaseApiError(`Supabase error querying playlists: ${detail}`);
  }

  const playlists = (await response.json()) as PlaylistRow[];
  const playlist = playlists[0];
  if (!playlist?.youtube_playlist_id) {
    return null;
  }

  const videos = await fetchCachedVideos(
    supabaseUrl,
    serviceHeaders,
    playlist.youtube_playlist_id
  );
  // Guard against an incomplete cache row where playlists was saved without playlist_videos.
  if (playlist.total_videos > 0 && videos.length === 0) {
    return null;
  }

  return { playlist, videos };
}

async function savePlaylistCache(
  supabaseUrl: string,
  serviceHeaders: Record<string, string>,
  fetched: Awaited<ReturnType<typeof fetchYouTubePlaylist>>
): Promise<{ playlist: PlaylistRow; videos: PlaylistVideoRow[] }> {
  let upsertRes: Response;
  try {
    upsertRes = await fetch(
      `${supabaseUrl}/rest/v1/playlists?on_conflict=youtube_playlist_id&select=${PLAYLIST_SELECT}`,
      {
        method: "POST",
        headers: {
          ...serviceHeaders,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify({
          youtube_playlist_id: fetched.playlist.youtube_playlist_id,
          title: fetched.playlist.title,
          channel_name: fetched.playlist.channel_name,
          source_type: fetched.playlist.source_type,
          total_videos: fetched.playlist.total_videos,
          total_duration_sec: fetched.playlist.total_duration_sec,
          last_synced_at: new Date().toISOString(),
        }),
      }
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new SupabaseApiError(`Supabase network error upserting playlist: ${detail}`);
  }

  if (!upsertRes.ok) {
    const detail = await readSupabaseErrorDetail(upsertRes);
    throw new SupabaseApiError(`Supabase error upserting playlist: ${detail}`);
  }

  const upsertedPlaylists = (await upsertRes.json()) as PlaylistRow[];
  const savedPlaylist = upsertedPlaylists[0];
  if (!savedPlaylist?.youtube_playlist_id) {
    throw new SupabaseApiError("Supabase upsert did not return saved playlist row");
  }

  if (fetched.videos.length === 0) {
    return { playlist: savedPlaylist, videos: [] };
  }

  // Prevent duplicate rows under concurrent imports since playlist_videos has no unique key on (youtube_playlist_id, position).
  const existingVideos = await fetchCachedVideos(
    supabaseUrl,
    serviceHeaders,
    savedPlaylist.youtube_playlist_id
  );
  if (existingVideos.length > 0) {
    return { playlist: savedPlaylist, videos: existingVideos };
  }

  const insertedVideos: PlaylistVideoRow[] = [];
  for (let i = 0; i < fetched.videos.length; i += SUPABASE_INSERT_BATCH_SIZE) {
    const batch = fetched.videos.slice(i, i + SUPABASE_INSERT_BATCH_SIZE);
    const payload = batch.map((video) => ({
      youtube_playlist_id: savedPlaylist.youtube_playlist_id,
      youtube_video_id: video.youtube_video_id,
      title: video.title,
      position: video.position,
      duration_sec: video.duration_sec,
      start_sec: video.start_sec,
      end_sec: video.end_sec,
    }));

    let insertRes: Response;
    try {
      insertRes = await fetch(
        `${supabaseUrl}/rest/v1/playlist_videos?select=${VIDEO_SELECT}`,
        {
          method: "POST",
          headers: {
            ...serviceHeaders,
            "Content-Type": "application/json",
            Prefer: "return=representation",
          },
          body: JSON.stringify(payload),
        }
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new SupabaseApiError(`Supabase network error inserting playlist_videos: ${detail}`);
    }

    if (insertRes.status === 409) {
      await insertRes.body?.cancel();
      const concurrentVideos = await fetchCachedVideos(
        supabaseUrl,
        serviceHeaders,
        savedPlaylist.youtube_playlist_id
      );
      return { playlist: savedPlaylist, videos: concurrentVideos };
    }

    if (!insertRes.ok) {
      const detail = await readSupabaseErrorDetail(insertRes);
      throw new SupabaseApiError(`Supabase error inserting playlist_videos: ${detail}`);
    }

    const batchRows = (await insertRes.json()) as PlaylistVideoRow[];
    insertedVideos.push(...batchRows);
  }

  return { playlist: savedPlaylist, videos: insertedVideos };
}

/** Handles CORS preflight requests for `/api/playlist`. */
export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

/** Rejects non-POST HTTP methods cleanly with 405 and CORS headers. */
export async function onRequest(): Promise<Response> {
  return jsonResponse({ error: "Method not allowed" }, 405, {
    Allow: "POST, OPTIONS",
  });
}

/** Handles `POST /api/playlist`: authenticates JWT, checks Supabase cache, or fetches & caches YouTube playlist or single video. */
export async function onRequestPost(context: PagesContext<Env>): Promise<Response> {
  const { request, env } = context;

  const missingEnv = getMissingEnvVars(env);
  if (missingEnv.length > 0) {
    console.error(
      JSON.stringify({
        message: "Missing required environment variables",
        missing: missingEnv,
      })
    );
    return jsonResponse({ error: "Server configuration error" }, 500);
  }

  const supabaseUrl = env.SUPABASE_URL.trim().replace(/\/+$/, "");
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const youtubeApiKey = env.YOUTUBE_API_KEY.trim();
  const serviceHeaders = buildServiceHeaders(serviceRoleKey);

  try {
    // Step 1: Verify Bearer JWT against Supabase Auth.
    const token = extractBearerToken(request);
    if (!token) {
      return jsonResponse({ error: "Missing or invalid authorization token" }, 401);
    }

    const authStatus = await verifySupabaseJwt(supabaseUrl, serviceRoleKey, token);
    if (authStatus === "unauthorized") {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    if (authStatus === "upstream_error") {
      return jsonResponse({ error: "Failed to verify authentication" }, 502);
    }

    // Step 2: Parse JSON body and detect playlist vs single video URL.
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON request body" }, 400);
    }

    const parsedBody =
      body && typeof body === "object" && !Array.isArray(body)
        ? (body as { url?: unknown; chunkMinutes?: unknown })
        : {};
    const rawUrl = parsedBody.url;
    if (typeof rawUrl !== "string") {
      return jsonResponse({ error: "Request body must include a 'url' string" }, 400);
    }

    const chunkMinutes = normalizeChunkMinutes(parsedBody.chunkMinutes);
    if (chunkMinutes === null) {
      return jsonResponse(
        { error: "chunkMinutes must be one of 15, 20, 30, or 45" },
        400
      );
    }

    const playlistId = extractPlaylistId(rawUrl);
    if (playlistId) {
      // Existing playlist flow.
      const cachedResult = await findCachedPlaylist(supabaseUrl, serviceHeaders, playlistId);
      if (cachedResult) {
        return jsonResponse({
          playlist: formatPlaylistResponse(cachedResult.playlist),
          videos: formatVideosResponse(cachedResult.videos),
          cached: true,
        });
      }

      const fetched = await fetchYouTubePlaylist(playlistId, youtubeApiKey);
      const saved = await savePlaylistCache(supabaseUrl, serviceHeaders, fetched);

      return jsonResponse({
        playlist: formatPlaylistResponse(saved.playlist),
        videos: formatVideosResponse(saved.videos),
        cached: false,
      });
    }

    const videoId = extractVideoId(rawUrl);
    if (!videoId) {
      return jsonResponse(
        { error: "Invalid YouTube playlist or video URL" },
        400
      );
    }

    // Step 3 (Single Video): Check chapter cache first (`vid_${videoId}`), then chunk cache (`vid_${videoId}_${chunkMin}m`).
    const chapterCacheKey = buildVideoCacheKey(videoId);
    const cachedChapters = await findCachedPlaylist(supabaseUrl, serviceHeaders, chapterCacheKey);
    if (cachedChapters) {
      return jsonResponse({
        playlist: formatPlaylistResponse(cachedChapters.playlist),
        videos: formatVideosResponse(cachedChapters.videos),
        cached: true,
        breakdownMode: inferBreakdownMode(cachedChapters.playlist) ?? "chapters",
      });
    }

    const chunkCacheKey = buildVideoCacheKey(videoId, chunkMinutes);
    const cachedChunks = await findCachedPlaylist(supabaseUrl, serviceHeaders, chunkCacheKey);
    if (cachedChunks) {
      return jsonResponse({
        playlist: formatPlaylistResponse(cachedChunks.playlist),
        videos: formatVideosResponse(cachedChunks.videos),
        cached: true,
        breakdownMode: inferBreakdownMode(cachedChunks.playlist) ?? "chunks",
      });
    }

    // Step 4 (Single Video): Fetch metadata + duration via videos.list (1 API unit) and split into chapters or chunks.
    const fetchedVideo = await fetchYouTubeSingleVideo(videoId, chunkMinutes, youtubeApiKey);

    // Step 5 (Single Video): Persist into shared playlists + playlist_videos tables.
    const savedVideo = await savePlaylistCache(supabaseUrl, serviceHeaders, fetchedVideo);

    // Step 6 (Single Video): Return freshly fetched and cached payload.
    return jsonResponse({
      playlist: formatPlaylistResponse(savedVideo.playlist),
      videos: formatVideosResponse(savedVideo.videos),
      cached: false,
      breakdownMode: fetchedVideo.breakdownMode ?? inferBreakdownMode(savedVideo.playlist),
    });
  } catch (error) {
    if (error instanceof PlaylistNotFoundError) {
      return jsonResponse({ error: error.message }, 404);
    }
    if (error instanceof YouTubeApiError || error instanceof SupabaseApiError) {
      console.error(
        JSON.stringify({
          message: "Upstream API failure in POST /api/playlist",
          error: error.message,
        })
      );
      return jsonResponse({ error: error.message }, error.status);
    }

    console.error(
      JSON.stringify({
        message: "Unhandled error in POST /api/playlist",
        error: error instanceof Error ? error.message : String(error),
      })
    );
    return jsonResponse({ error: "Internal server error" }, 500);
  }
}
