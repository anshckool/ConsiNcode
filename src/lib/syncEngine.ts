import { supabase } from './supabase';
import { localDb } from './localDb';
import type {
  ApplyMutationArgs,
  DesktopSyncSnapshot,
  Json,
  OutboxCounts,
  OutboxMutation,
  PlaylistRow,
  PlaylistVideoRow,
  ProfileRow,
  StreakProtectionRow,
  SyncStatus,
  SyncStatusState,
  TaskRow,
  UserCheckpointRow,
  UserPlaylistRow,
} from '../types/database';

export interface SyncLocalDbAdapter {
  isAvailable(): boolean;
  getPendingMutations(userId: string): Promise<OutboxMutation[]>;
  markSynced(mutationIds: string[]): Promise<void>;
  markFailed(mutationId: string, errorMessage: string): Promise<void>;
  mergeSnapshot(userId: string, snapshot: DesktopSyncSnapshot): Promise<void>;
  getOutboxCounts(userId: string): Promise<OutboxCounts>;
}

export interface SyncRemoteError {
  message?: string;
  code?: string;
  status?: number;
}

export interface SyncRemoteAdapter {
  applyMutation(args: ApplyMutationArgs): Promise<{ error: SyncRemoteError | null }>;
  pullSnapshot(userId: string): Promise<DesktopSyncSnapshot>;
}

export interface SyncEngineOptions {
  localDb: SyncLocalDbAdapter;
  remote: SyncRemoteAdapter;
  isOnline?: () => boolean;
  sleep?: (ms: number) => Promise<void>;
  backoffBaseMs?: number;
  maxNetworkRetries?: number;
  pollIntervalMs?: number;
}

const DEFAULT_BACKOFF_BASE_MS = 500;
const DEFAULT_MAX_NETWORK_RETRIES = 2;
const DEFAULT_POLL_INTERVAL_MS = 30_000;
const SUPABASE_PAGE_SIZE = 1000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultIsOnline(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

export function isNetworkError(err: unknown): boolean {
  if (!err) return false;
  const obj = err as { message?: unknown; code?: unknown; status?: unknown; name?: unknown };
  const status = typeof obj.status === 'number' ? obj.status : undefined;
  if (status === 0 || status === 502 || status === 503 || status === 504) {
    return true;
  }

  const msg = String(obj.message ?? err).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('fetch failed') ||
    msg.includes('load failed') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('enotfound') ||
    msg.includes('network request failed') ||
    msg.includes('the internet connection appears to be offline')
  );
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err ?? 'Unknown sync error');
}

function computeStatusState(params: {
  isOnline: boolean;
  isSyncing: boolean;
  failedCount: number;
  lastError: string | null;
}): SyncStatusState {
  if (!params.isOnline) return 'offline';
  if (params.isSyncing) return 'syncing';
  if (params.failedCount > 0 || params.lastError) return 'error';
  return 'synced';
}

async function fetchAllCheckpoints(userId: string): Promise<UserCheckpointRow[]> {
  const rows: UserCheckpointRow[] = [];
  let from = 0;
  while (true) {
    const to = from + SUPABASE_PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from('user_checkpoints')
      .select('*')
      .eq('user_id', userId)
      .range(from, to);

    if (error) throw new Error(error.message);
    const batch = (data ?? []) as UserCheckpointRow[];
    rows.push(...batch);
    if (batch.length < SUPABASE_PAGE_SIZE) break;
    from += SUPABASE_PAGE_SIZE;
  }
  return rows;
}

async function fetchAllPlaylistVideos(playlistIds: string[]): Promise<PlaylistVideoRow[]> {
  if (playlistIds.length === 0) return [];
  const rows: PlaylistVideoRow[] = [];
  for (let i = 0; i < playlistIds.length; i += 40) {
    const chunk = playlistIds.slice(i, i + 40);
    let from = 0;
    while (true) {
      const to = from + SUPABASE_PAGE_SIZE - 1;
      const { data, error } = await supabase
        .from('playlist_videos')
        .select('*')
        .in('youtube_playlist_id', chunk)
        .order('youtube_playlist_id', { ascending: true })
        .order('position', { ascending: true })
        .range(from, to);

      if (error) throw new Error(error.message);
      const batch = (data ?? []) as PlaylistVideoRow[];
      rows.push(...batch);
      if (batch.length < SUPABASE_PAGE_SIZE) break;
      from += SUPABASE_PAGE_SIZE;
    }
  }
  return rows;
}

const supabaseRemoteAdapter: SyncRemoteAdapter = {
  async applyMutation(args: ApplyMutationArgs) {
    const { error } = await supabase.rpc('apply_mutation', args);
    return {
      error: error
        ? {
            message: error.message,
            code: error.code,
          }
        : null,
    };
  },

  async pullSnapshot(userId: string): Promise<DesktopSyncSnapshot> {
    const [profileRes, userPlaylistsRes, checkpoints, tasksRes, protectionsRes] =
      await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('user_playlists').select('*').eq('user_id', userId),
        fetchAllCheckpoints(userId),
        supabase.from('tasks').select('*').eq('user_id', userId),
        supabase.from('streak_protections').select('*').eq('user_id', userId),
      ]);

    if (profileRes.error) throw new Error(`profiles: ${profileRes.error.message}`);
    if (userPlaylistsRes.error) throw new Error(`user_playlists: ${userPlaylistsRes.error.message}`);
    if (tasksRes.error) throw new Error(`tasks: ${tasksRes.error.message}`);

    const userPlaylists = (userPlaylistsRes.data ?? []) as UserPlaylistRow[];
    const playlistIds = Array.from(
      new Set(userPlaylists.map((up) => up.youtube_playlist_id)),
    );

    let playlists: PlaylistRow[] = [];
    let playlistVideos: PlaylistVideoRow[] = [];

    if (playlistIds.length > 0) {
      const playlistBatches: PlaylistRow[] = [];
      for (let i = 0; i < playlistIds.length; i += 40) {
        const chunk = playlistIds.slice(i, i + 40);
        const playlistsRes = await supabase
          .from('playlists')
          .select('*')
          .in('youtube_playlist_id', chunk);
        if (playlistsRes.error) throw new Error(`playlists: ${playlistsRes.error.message}`);
        playlistBatches.push(...((playlistsRes.data ?? []) as PlaylistRow[]));
      }
      playlists = playlistBatches;
      playlistVideos = await fetchAllPlaylistVideos(playlistIds);
    }

    return {
      profile: (profileRes.data as ProfileRow | null) ?? null,
      playlists,
      playlistVideos,
      userPlaylists,
      checkpoints,
      tasks: (tasksRes.data ?? []) as TaskRow[],
      streakProtections: protectionsRes.error
        ? []
        : ((protectionsRes.data ?? []) as StreakProtectionRow[]),
    };
  },
};

export function createSyncEngine(options: SyncEngineOptions) {
  const checkOnline = options.isOnline ?? defaultIsOnline;
  const sleep = options.sleep ?? defaultSleep;
  const backoffBaseMs = options.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS;
  const maxNetworkRetries = options.maxNetworkRetries ?? DEFAULT_MAX_NETWORK_RETRIES;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

  const listeners = new Set<(status: SyncStatus) => void>();
  let inFlightPromise: Promise<SyncStatus> | null = null;
  let activeUserId: string | null = null;
  let stopAutoSyncFn: (() => void) | null = null;

  let status: SyncStatus = {
    isOnline: checkOnline(),
    isSyncing: false,
    pendingCount: 0,
    failedCount: 0,
    lastSyncedAt: null,
    lastError: null,
    state: checkOnline() ? 'synced' : 'offline',
  };

  function emit(patch: Partial<SyncStatus>) {
    const next: SyncStatus = {
      ...status,
      ...patch,
    };
    next.state = computeStatusState({
      isOnline: next.isOnline,
      isSyncing: next.isSyncing,
      failedCount: next.failedCount,
      lastError: next.lastError,
    });
    status = next;
    for (const listener of listeners) {
      try {
        listener(status);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  async function refreshCounts(userId: string): Promise<SyncStatus> {
    if (!options.localDb.isAvailable()) {
      return status;
    }
    const counts = await options.localDb.getOutboxCounts(userId);
    emit({
      isOnline: checkOnline(),
      pendingCount: counts.pending,
      failedCount: counts.failed,
    });
    return status;
  }

  async function pushMutationWithBackoff(
    mutation: OutboxMutation,
  ): Promise<{ ok: true } | { ok: false; networkError: boolean; message: string }> {
    let payload: Json = {};
    try {
      payload = JSON.parse(mutation.payload_json) as Json;
    } catch {
      return {
        ok: false,
        networkError: false,
        message: `Invalid payload_json for mutation ${mutation.mutation_id}`,
      };
    }

    const args: ApplyMutationArgs = {
      p_mutation_id: mutation.mutation_id,
      p_entity: mutation.entity,
      p_record_id: mutation.record_id,
      p_action: mutation.action,
      p_payload: payload,
      p_client_updated_at: mutation.client_updated_at,
    };

    for (let attempt = 0; attempt <= maxNetworkRetries; attempt++) {
      try {
        const { error } = await options.remote.applyMutation(args);
        if (!error) {
          return { ok: true };
        }

        if (isNetworkError(error)) {
          if (attempt < maxNetworkRetries) {
            await sleep(backoffBaseMs * 2 ** attempt);
            continue;
          }
          return {
            ok: false,
            networkError: true,
            message: extractErrorMessage(error),
          };
        }

        return {
          ok: false,
          networkError: false,
          message: extractErrorMessage(error),
        };
      } catch (err) {
        if (isNetworkError(err)) {
          if (attempt < maxNetworkRetries) {
            await sleep(backoffBaseMs * 2 ** attempt);
            continue;
          }
          return {
            ok: false,
            networkError: true,
            message: extractErrorMessage(err),
          };
        }
        return {
          ok: false,
          networkError: false,
          message: extractErrorMessage(err),
        };
      }
    }

    return {
      ok: false,
      networkError: true,
      message: 'Network retry limit reached',
    };
  }

  async function runSync(userId: string): Promise<SyncStatus> {
    if (!options.localDb.isAvailable()) {
      return status;
    }

    if (!checkOnline()) {
      const counts = await options.localDb.getOutboxCounts(userId);
      emit({
        isOnline: false,
        isSyncing: false,
        pendingCount: counts.pending,
        failedCount: counts.failed,
      });
      return status;
    }

    emit({
      isOnline: true,
      isSyncing: true,
      lastError: null,
    });

    try {
      const rawMutations = await options.localDb.getPendingMutations(userId);
      const mutations = [...rawMutations].sort((a, b) => a.seq - b.seq);
      const blockedRecords = new Set<string>();
      let firstNonNetworkError: string | null = null;

      for (const mutation of mutations) {
        const recordKey = `${mutation.entity}:${mutation.record_id}`;
        if (blockedRecords.has(recordKey)) {
          // Hold later changes to the same record_id while continuing others
          continue;
        }

        const result = await pushMutationWithBackoff(mutation);
        if (result.ok) {
          await options.localDb.markSynced([mutation.mutation_id]);
          continue;
        }

        if (result.networkError) {
          const counts = await options.localDb.getOutboxCounts(userId);
          emit({
            isOnline: false,
            isSyncing: false,
            pendingCount: counts.pending,
            failedCount: counts.failed,
            lastError: result.message,
          });
          return status;
        }

        await options.localDb.markFailed(mutation.mutation_id, result.message);
        blockedRecords.add(recordKey);
        if (!firstNonNetworkError) {
          firstNonNetworkError = result.message;
        }
      }

      // Pull remote snapshot and merge without overwriting pending/failed local records
      const snapshot = await options.remote.pullSnapshot(userId);
      await options.localDb.mergeSnapshot(userId, snapshot);

      const counts = await options.localDb.getOutboxCounts(userId);
      emit({
        isOnline: true,
        isSyncing: false,
        pendingCount: counts.pending,
        failedCount: counts.failed,
        lastSyncedAt: new Date().toISOString(),
        lastError: firstNonNetworkError,
      });
      return status;
    } catch (err) {
      const networkErr = isNetworkError(err);
      const counts = await options.localDb.getOutboxCounts(userId).catch(() => ({
        pending: status.pendingCount,
        failed: status.failedCount,
        total: status.pendingCount + status.failedCount,
      }));
      emit({
        isOnline: networkErr ? false : checkOnline(),
        isSyncing: false,
        pendingCount: counts.pending,
        failedCount: counts.failed,
        lastError: extractErrorMessage(err),
      });
      return status;
    }
  }

  function syncNow(userId: string): Promise<SyncStatus> {
    if (!userId) {
      return Promise.resolve(status);
    }
    if (inFlightPromise) {
      return inFlightPromise;
    }
    inFlightPromise = runSync(userId).finally(() => {
      inFlightPromise = null;
    });
    return inFlightPromise;
  }

  function startAutoSync(userId: string): () => void {
    if (stopAutoSyncFn && activeUserId === userId) {
      return stopAutoSyncFn;
    }
    if (stopAutoSyncFn) {
      stopAutoSyncFn();
    }

    activeUserId = userId;

    const handleOnline = () => {
      emit({ isOnline: true });
      void syncNow(userId);
    };

    const handleOffline = () => {
      emit({ isOnline: false });
      void refreshCounts(userId);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    const timerId = setInterval(() => {
      if (checkOnline()) {
        void syncNow(userId);
      }
    }, pollIntervalMs);

    // Kick off initial sync on startup / sign-in
    void syncNow(userId);

    const stop = () => {
      clearInterval(timerId);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
      if (stopAutoSyncFn === stop) {
        stopAutoSyncFn = null;
        activeUserId = null;
      }
    };

    stopAutoSyncFn = stop;
    return stop;
  }

  function subscribe(listener: (nextStatus: SyncStatus) => void): () => void {
    listeners.add(listener);
    listener(status);
    return () => {
      listeners.delete(listener);
    };
  }

  function getStatus(): SyncStatus {
    return status;
  }

  return {
    syncNow,
    refreshCounts,
    startAutoSync,
    subscribe,
    getStatus,
  };
}

export const syncEngine = createSyncEngine({
  localDb,
  remote: supabaseRemoteAdapter,
});
