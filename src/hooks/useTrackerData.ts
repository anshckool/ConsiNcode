import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  calculateOverviewKPIs,
  calculatePlaylistAnalytics,
  formatShortDate,
  type OverviewKPIs,
  type PlaylistAnalytics,
} from '../lib/analytics';
import {
  calculatePaceFlow,
  type CompletedCheckpointInput,
  type PaceFlowResult,
} from '../lib/paceFlow';
import { formatProtectionBanner } from '../lib/streakProtection';
import {
  createTask as createTaskService,
  deleteTask as deleteTaskService,
  deleteUserPlaylist as deleteUserPlaylistService,
  fetchDashboardData,
  fetchGroupLockedPlaylistIds,
  fetchPlaylistWorkspace,
  fetchStreakProtectionStatus,
  getLocalDateYYYYMMDD,
  importPlaylist as importPlaylistService,
  normalizeStudyPlanPayload,
  parseTaskDeadlineInput,
  previewPlaylist as previewPlaylistService,
  recordWatchHeartbeat as recordWatchHeartbeatService,
  saveStudyPlan as saveStudyPlanService,
  setPrimaryPlaylist as setPrimaryPlaylistService,
  toggleCheckpoint as toggleCheckpointService,
  toggleTask as toggleTaskService,
  updatePlaybackSpeed as updatePlaybackSpeedService,
  updateTaskDeadline as updateTaskDeadlineService,
  type ImportPlaylistResult,
  type PlaylistWorkspaceData,
  type PreviewPlaylistResult,
  type StudyPlanPayload,
  type UserPlaylistWithPlaylist,
} from '../services/trackerService';
import { supabase } from '../lib/supabase';
import type { WatchHeartbeatPayload } from '../lib/watchTracker';
import type {
  DailyActivityResult,
  Playlist,
  PlaylistVideo,
  Profile,
  StreakProtectionStatus,
  Task,
  UserCheckpoint,
  WatchHeartbeatResult,
} from '../types/database';

export interface PlaylistTodayProgress {
  completedLectures: number;
  completedMinutes: number;
}

export interface PlaylistBreakdownSegment {
  id: string;
  label: string;
  completedCount: number;
  totalCount: number;
  completionPercent: number;
}

export interface EnrichedUserPlaylist {
  youtubePlaylistId: string;
  userPlaylist: UserPlaylistWithPlaylist;
  playlist: Playlist | null;
  videos: PlaylistVideo[];
  checkpoints: UserCheckpoint[];
  completedVideoIds: Set<string>;
  analytics: PlaylistAnalytics;
  paceFlow: PaceFlowResult;
  hasStudyPlan: boolean;
  status: 'completed' | 'in-progress';
  todayProgress: PlaylistTodayProgress;
  breakdownSegments: PlaylistBreakdownSegment[];
}

export interface PrimaryDeadlineInfo {
  youtubePlaylistId: string;
  title: string;
  targetDate: string;
  targetDateLabel: string;
  daysLeft: number;
}

export interface TaskStats {
  total: number;
  completed: number;
  pending: number;
  completionPercent: number;
}

export interface StreakStats {
  currentStreak: number;
  totalActiveDays: number;
  lastActiveDate: string | null;
}

interface TrackerStoreState {
  loadedForUserId: string | null;
  profile: Profile | null;
  userPlaylists: UserPlaylistWithPlaylist[];
  playlistVideosByPlaylistId: Record<string, PlaylistVideo[]>;
  checkpoints: UserCheckpoint[];
  groupLockedPlaylistIds: Set<string>;
  tasks: Task[];
  streakProtection: StreakProtectionStatus | null;
  lastProtectionNotice: string | null;
  isStreakPopoverOpen: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
}

const INITIAL_STORE_STATE: TrackerStoreState = {
  loadedForUserId: null,
  profile: null,
  userPlaylists: [],
  playlistVideosByPlaylistId: {},
  checkpoints: [],
  groupLockedPlaylistIds: new Set<string>(),
  tasks: [],
  streakProtection: null,
  lastProtectionNotice: null,
  isStreakPopoverOpen: false,
  isLoading: false,
  isRefreshing: false,
  error: null,
};

let storeState: TrackerStoreState = { ...INITIAL_STORE_STATE };
const storeListeners = new Set<() => void>();
const pendingOptimisticTasks = new Map<string, Promise<Task>>();
let activeFetchPromise: Promise<void> | null = null;
let activeFetchUserId: string | null = null;

function setStoreState(
  updater: TrackerStoreState | ((prev: TrackerStoreState) => TrackerStoreState),
): void {
  storeState = typeof updater === 'function' ? updater(storeState) : updater;
  for (const listener of storeListeners) {
    listener();
  }
}

function resetStoreState(): void {
  pendingOptimisticTasks.clear();
  activeFetchPromise = null;
  activeFetchUserId = null;
  setStoreState({ ...INITIAL_STORE_STATE });
}

async function resolveRealTaskId(taskId: string): Promise<string | null> {
  if (!taskId.startsWith('optimistic-task-')) {
    return taskId;
  }
  const pending = pendingOptimisticTasks.get(taskId);
  if (!pending) return null;
  try {
    const created = await pending;
    return created.id;
  } catch {
    return null;
  }
}

function isSameLocalCalendarDay(isoTimestamp: string | null | undefined, localTodayYYYYMMDD: string): boolean {
  if (!isoTimestamp) return false;
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return false;
  return getLocalDateYYYYMMDD(parsed) === localTodayYYYYMMDD;
}

function buildPlaylistBreakdownSegments(
  playlistTitle: string,
  videos: PlaylistVideo[],
  completedVideoIds: Set<string>,
): PlaylistBreakdownSegment[] {
  if (videos.length === 0) return [];

  const targetSegmentCount = videos.length <= 12 ? 1 : videos.length <= 40 ? 2 : 3;
  const chunkSize = Math.ceil(videos.length / targetSegmentCount);
  const segments: PlaylistBreakdownSegment[] = [];

  for (let i = 0; i < videos.length; i += chunkSize) {
    const slice = videos.slice(i, i + chunkSize);
    const startPos = slice[0]?.position ?? i + 1;
    const endPos = slice[slice.length - 1]?.position ?? i + slice.length;
    const completedCount = slice.filter((v) => completedVideoIds.has(v.id)).length;
    const totalCount = slice.length;
    const completionPercent =
      totalCount === 0
        ? 0
        : completedCount >= totalCount
          ? 100
          : Math.min(99, Math.round((completedCount / totalCount) * 100));

    const label =
      targetSegmentCount === 1
        ? playlistTitle
        : `${playlistTitle} (#${startPos}–#${endPos})`;

    segments.push({
      id: `${slice[0]?.youtube_playlist_id ?? playlistTitle}-${startPos}-${endPos}`,
      label,
      completedCount,
      totalCount,
      completionPercent,
    });
  }

  return segments;
}

function buildSynthesizedVideos(playlist: Playlist | null): PlaylistVideo[] {
  if (!playlist || playlist.total_videos <= 0) return [];
  const count = playlist.total_videos;
  const avgSec = playlist.total_duration_sec > 0 ? playlist.total_duration_sec / count : 0;
  return Array.from({ length: count }, (_, idx) => ({
    id: `placeholder-${playlist.youtube_playlist_id}-${idx + 1}`,
    youtube_playlist_id: playlist.youtube_playlist_id,
    youtube_video_id: '',
    title: `Video #${idx + 1}`,
    position: idx + 1,
    duration_sec: avgSec,
  }));
}

function mergeActivityIntoProfile(
  prevProfile: Profile | null,
  activity: DailyActivityResult | null | undefined,
): Profile | null {
  if (!prevProfile || !activity) return prevProfile;
  return {
    ...prevProfile,
    current_streak: activity.current_streak,
    total_active_days: activity.total_active_days,
    last_active_date: activity.last_active_date,
  };
}

async function refreshStreakProtectionForUser(userId: string): Promise<void> {
  try {
    const status = await fetchStreakProtectionStatus(getLocalDateYYYYMMDD());
    if (activeFetchUserId !== null && activeFetchUserId !== userId) {
      return;
    }
    setStoreState((prev) =>
      prev.loadedForUserId === userId || activeFetchUserId === userId
        ? { ...prev, streakProtection: status }
        : prev,
    );
  } catch {
    // Non-fatal fallback when migration 003 has not been applied yet.
  }
}

async function loadDashboardForUser(userId: string, forceRefresh = false): Promise<void> {
  if (!forceRefresh && storeState.loadedForUserId === userId && !storeState.error) {
    return;
  }
  if (activeFetchPromise && activeFetchUserId === userId && !forceRefresh) {
    return activeFetchPromise;
  }

  activeFetchUserId = userId;
  const isInitialForUser = storeState.loadedForUserId !== userId;

  setStoreState((prev) => ({
    ...prev,
    isLoading: isInitialForUser,
    isRefreshing: !isInitialForUser,
    error: null,
  }));

  const promise = Promise.all([
    fetchDashboardData(userId),
    fetchStreakProtectionStatus(getLocalDateYYYYMMDD()).catch(() => null),
    fetchGroupLockedPlaylistIds(userId).catch(() => new Set<string>()),
  ])
    .then(([data, protectionStatus, groupLockedIds]) => {
      if (activeFetchUserId !== userId) return;
      setStoreState((prev) => ({
        ...prev,
        loadedForUserId: userId,
        profile: data.profile,
        userPlaylists: data.userPlaylists,
        playlistVideosByPlaylistId: data.playlistVideosByPlaylistId,
        checkpoints: data.checkpoints,
        groupLockedPlaylistIds: groupLockedIds,
        tasks: data.tasks,
        streakProtection: protectionStatus ?? prev.streakProtection,
        isLoading: false,
        isRefreshing: false,
        error: null,
      }));
    })
    .catch((err) => {
      if (activeFetchUserId !== userId) return;
      const message = err instanceof Error ? err.message : 'Failed to load tracker data.';
      setStoreState((prev) => ({
        ...prev,
        isLoading: false,
        isRefreshing: false,
        error: message,
      }));
    })
    .finally(() => {
      if (activeFetchPromise === promise) {
        activeFetchPromise = null;
      }
    });

  activeFetchPromise = promise;
  return promise;
}

/**
 * Shared reactive hook keeping tasks, user profile (streak + primary deadline),
 * tracked playlists, checkpoints, and derived analytics synchronized across all pages.
 */
export function useTrackerData() {
  const { user, getAccessToken } = useAuth();
  const userId = user?.id ?? null;

  const [snapshot, setSnapshot] = useState<TrackerStoreState>(() => storeState);
  const [workspaceLoadingId, setWorkspaceLoadingId] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setSnapshot(storeState);
    storeListeners.add(sync);
    sync();
    return () => {
      storeListeners.delete(sync);
    };
  }, []);

  useEffect(() => {
    if (!userId) {
      if (storeState.loadedForUserId !== null || storeState.tasks.length > 0 || storeState.userPlaylists.length > 0) {
        resetStoreState();
      }
      return;
    }

    if (storeState.loadedForUserId !== userId) {
      void loadDashboardForUser(userId);
    }
  }, [userId]);

  const todayStr = getLocalDateYYYYMMDD();

  const playlistsWithAnalytics = useMemo<EnrichedUserPlaylist[]>(() => {
    const checkpointsByPlaylist = new Map<string, UserCheckpoint[]>();
    for (const cp of snapshot.checkpoints) {
      const list = checkpointsByPlaylist.get(cp.youtube_playlist_id) ?? [];
      list.push(cp);
      checkpointsByPlaylist.set(cp.youtube_playlist_id, list);
    }

    return snapshot.userPlaylists.map((up) => {
      const playlist = up.playlists;
      const storedVideos = snapshot.playlistVideosByPlaylistId[up.youtube_playlist_id] ?? [];
      const videosForAnalytics =
        storedVideos.length > 0 ? storedVideos : buildSynthesizedVideos(playlist);
      const playlistCheckpoints = checkpointsByPlaylist.get(up.youtube_playlist_id) ?? [];

      const completedVideoIds = new Set<string>();
      for (const cp of playlistCheckpoints) {
        if (cp.is_completed) {
          completedVideoIds.add(cp.video_id);
        }
      }

      const durationByVideoId = new Map<string, number>();
      for (const v of storedVideos) {
        durationByVideoId.set(v.id, v.duration_sec);
      }

      const analytics = calculatePlaylistAnalytics({
        videos: videosForAnalytics,
        completedVideoIds,
        playbackSpeed: up.playback_speed,
        studyPlan: up,
        todayDate: todayStr,
      });

      const completedForPace: CompletedCheckpointInput[] = playlistCheckpoints
        .filter((cp) => cp.is_completed)
        .map((cp) => ({
          video_id: cp.video_id,
          is_completed: cp.is_completed,
          completed_at: cp.completed_at,
          duration_sec: durationByVideoId.get(cp.video_id) ?? analytics.averageVideoSec,
        }));

      const totalVideosCount = storedVideos.length || playlist?.total_videos || 0;
      const totalDurationSec =
        storedVideos.length > 0 ? analytics.rawTotalSec : (playlist?.total_duration_sec ?? 0);

      const paceFlow = calculatePaceFlow({
        totalVideos: totalVideosCount,
        totalDurationSec,
        completedCheckpoints: completedForPace,
        studyPlan: up,
        todayDate: todayStr,
        playbackSpeed: up.playback_speed,
      });

      let todayLectures = 0;
      let todayDurationSec = 0;
      for (const cp of playlistCheckpoints) {
        if (cp.is_completed && isSameLocalCalendarDay(cp.completed_at, todayStr)) {
          todayLectures += 1;
          todayDurationSec += durationByVideoId.get(cp.video_id) ?? analytics.averageVideoSec;
        }
      }

      const speed = up.playback_speed > 0 ? up.playback_speed : 1;
      const todayProgress: PlaylistTodayProgress = {
        completedLectures: todayLectures,
        completedMinutes: Math.round(todayDurationSec / 60 / speed),
      };

      const hasStudyPlan = Boolean(
        up.plan_start_date || up.plan_target_date || up.plan_daily_target,
      );
      const status: 'completed' | 'in-progress' =
        analytics.totalVideos > 0 && analytics.remainingCount === 0 ? 'completed' : 'in-progress';

      const breakdownSegments = buildPlaylistBreakdownSegments(
        playlist?.title ?? up.youtube_playlist_id,
        storedVideos,
        completedVideoIds,
      );

      return {
        youtubePlaylistId: up.youtube_playlist_id,
        userPlaylist: up,
        playlist,
        videos: storedVideos,
        checkpoints: playlistCheckpoints,
        completedVideoIds,
        analytics,
        paceFlow,
        hasStudyPlan,
        status,
        todayProgress,
        breakdownSegments,
      };
    });
  }, [snapshot.userPlaylists, snapshot.playlistVideosByPlaylistId, snapshot.checkpoints, todayStr]);

  const overviewKPIs = useMemo<OverviewKPIs>(() => {
    return calculateOverviewKPIs(
      playlistsWithAnalytics.map((entry) => ({
        id: entry.youtubePlaylistId,
        title: entry.playlist?.title,
        videos: entry.videos,
        completedVideoIds: entry.completedVideoIds,
        playback_speed: entry.userPlaylist.playback_speed,
        studyPlan: entry.userPlaylist,
        analytics: entry.analytics,
      })),
      todayStr,
    );
  }, [playlistsWithAnalytics, todayStr]);

  const primaryPlaylist = useMemo<EnrichedUserPlaylist | null>(() => {
    if (playlistsWithAnalytics.length === 0) return null;

    const primaryId = snapshot.profile?.primary_playlist_id;
    if (primaryId) {
      const explicit = playlistsWithAnalytics.find((p) => p.youtubePlaylistId === primaryId);
      if (explicit) return explicit;
    }

    const withTarget = playlistsWithAnalytics
      .filter((p) => p.userPlaylist.plan_target_date && p.status === 'in-progress')
      .sort((a, b) => (a.analytics.daysRemaining ?? Infinity) - (b.analytics.daysRemaining ?? Infinity));

    if (withTarget.length > 0) return withTarget[0];

    const anyWithPlan = playlistsWithAnalytics.find((p) => p.hasStudyPlan);
    return anyWithPlan ?? playlistsWithAnalytics[0];
  }, [playlistsWithAnalytics, snapshot.profile?.primary_playlist_id]);

  const primaryDeadline = useMemo<PrimaryDeadlineInfo | null>(() => {
    if (playlistsWithAnalytics.length === 0) return null;

    const incompletePlanned = playlistsWithAnalytics.filter(
      (p) => p.status !== 'completed' && p.userPlaylist.plan_target_date,
    );
    if (incompletePlanned.length === 0) return null;

    const primaryId = snapshot.profile?.primary_playlist_id;
    const explicit = primaryId
      ? incompletePlanned.find((p) => p.youtubePlaylistId === primaryId)
      : undefined;

    const nearest = [...incompletePlanned].sort(
      (a, b) => (a.analytics.daysRemaining ?? Infinity) - (b.analytics.daysRemaining ?? Infinity),
    )[0];

    const chosen = explicit ?? nearest;
    if (!chosen || !chosen.userPlaylist.plan_target_date) return null;

    const targetDate = chosen.userPlaylist.plan_target_date;
    return {
      youtubePlaylistId: chosen.youtubePlaylistId,
      title: chosen.playlist?.title ?? 'Study Playlist',
      targetDate,
      targetDateLabel: formatShortDate(targetDate) ?? targetDate,
      daysLeft: chosen.analytics.daysRemaining ?? 0,
    };
  }, [playlistsWithAnalytics, snapshot.profile?.primary_playlist_id]);

  const allPlansCompleted = useMemo(() => {
    const planned = playlistsWithAnalytics.filter((p) => p.hasStudyPlan);
    return planned.length > 0 && planned.every((p) => p.status === 'completed');
  }, [playlistsWithAnalytics]);

  const taskStats = useMemo<TaskStats>(() => {
    const total = snapshot.tasks.length;
    const completed = snapshot.tasks.filter((t) => t.is_completed).length;
    const pending = total - completed;
    const completionPercent = total === 0 ? 0 : Math.round((completed / total) * 100);
    return { total, completed, pending, completionPercent };
  }, [snapshot.tasks]);

  const streakStats = useMemo<StreakStats>(() => {
    return {
      currentStreak: snapshot.profile?.current_streak ?? 0,
      totalActiveDays: snapshot.profile?.total_active_days ?? 0,
      lastActiveDate: snapshot.profile?.last_active_date ?? null,
    };
  }, [snapshot.profile]);

  const clearError = useCallback(() => {
    setStoreState((prev) => (prev.error ? { ...prev, error: null } : prev));
  }, []);

  const setStreakPopoverOpen = useCallback((open: boolean) => {
    setStoreState((prev) =>
      prev.isStreakPopoverOpen === open ? prev : { ...prev, isStreakPopoverOpen: open },
    );
  }, []);

  const toggleStreakPopover = useCallback(() => {
    setStoreState((prev) => ({ ...prev, isStreakPopoverOpen: !prev.isStreakPopoverOpen }));
  }, []);

  const dismissProtectionNotice = useCallback(() => {
    setStoreState((prev) =>
      prev.lastProtectionNotice === null ? prev : { ...prev, lastProtectionNotice: null },
    );
  }, []);

  const refreshData = useCallback(async () => {
    if (!userId) return;
    await loadDashboardForUser(userId, true);
  }, [userId]);

  const loadWorkspace = useCallback(
    async (youtubePlaylistId: string): Promise<PlaylistWorkspaceData | null> => {
      if (!userId || !youtubePlaylistId) return null;
      setWorkspaceLoadingId(youtubePlaylistId);

      try {
        const workspace = await fetchPlaylistWorkspace(userId, youtubePlaylistId);

        setStoreState((prev) => {
          const nextVideosMap = {
            ...prev.playlistVideosByPlaylistId,
            [youtubePlaylistId]: workspace.videos,
          };

          const otherCheckpoints = prev.checkpoints.filter(
            (cp) => cp.youtube_playlist_id !== youtubePlaylistId,
          );
          const nextCheckpoints = [...otherCheckpoints, ...workspace.checkpoints];

          let nextUserPlaylists = prev.userPlaylists;
          if (workspace.userPlaylist) {
            const exists = prev.userPlaylists.some(
              (up) => up.youtube_playlist_id === youtubePlaylistId,
            );
            const joinedRow: UserPlaylistWithPlaylist = {
              ...workspace.userPlaylist,
              playlists: workspace.playlist,
            };
            nextUserPlaylists = exists
              ? prev.userPlaylists.map((up) =>
                  up.youtube_playlist_id === youtubePlaylistId ? joinedRow : up,
                )
              : [...prev.userPlaylists, joinedRow];
          }

          return {
            ...prev,
            userPlaylists: nextUserPlaylists,
            playlistVideosByPlaylistId: nextVideosMap,
            checkpoints: nextCheckpoints,
            error: null,
          };
        });

        return workspace;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load playlist workspace.';
        setStoreState((prev) => ({ ...prev, error: message }));
        return null;
      } finally {
        setWorkspaceLoadingId((current) => (current === youtubePlaylistId ? null : current));
      }
    },
    [userId],
  );

  const previewPlaylist = useCallback(
    async (url: string): Promise<PreviewPlaylistResult> => {
      const token = (await getAccessToken()) ?? '';
      return previewPlaylistService(url, token);
    },
    [getAccessToken],
  );

  const importPlaylist = useCallback(
    async (
      url: string,
      initialPlan?: StudyPlanPayload | null,
    ): Promise<ImportPlaylistResult> => {
      if (!userId) {
        throw new Error('You must be signed in to import a playlist.');
      }
      const token = (await getAccessToken()) ?? '';
      const result = await importPlaylistService(url, token, initialPlan, userId);

      const joined: UserPlaylistWithPlaylist = {
        ...result.userPlaylist,
        playlists: result.playlist,
      };

      setStoreState((prev) => ({
        ...prev,
        userPlaylists: [...prev.userPlaylists, joined],
        playlistVideosByPlaylistId: {
          ...prev.playlistVideosByPlaylistId,
          [result.playlist.youtube_playlist_id]: result.videos,
        },
        error: null,
      }));

      // Automatically assign as primary playlist if the user doesn't have one selected yet.
      if (!storeState.profile?.primary_playlist_id) {
        try {
          const updatedProfile = await setPrimaryPlaylistService(
            userId,
            result.playlist.youtube_playlist_id,
          );
          setStoreState((prev) => ({ ...prev, profile: updatedProfile }));
        } catch {
          // Non-fatal; fallback logic in primaryPlaylist/primaryDeadline already handles null.
        }
      }

      void refreshStreakProtectionForUser(userId);
      return result;
    },
    [userId, getAccessToken],
  );

  const toggleCheckpoint = useCallback(
    async (youtubePlaylistId: string, videoId: string, explicitCompleted?: boolean) => {
      if (!userId) return;

      const prevCheckpoints = storeState.checkpoints;
      const existing = prevCheckpoints.find(
        (cp) => cp.user_id === userId && cp.video_id === videoId,
      );
      const nextCompleted =
        explicitCompleted !== undefined ? explicitCompleted : !(existing?.is_completed ?? false);
      const optimisticRow: UserCheckpoint = {
        user_id: userId,
        video_id: videoId,
        youtube_playlist_id: youtubePlaylistId,
        is_completed: nextCompleted,
        completed_at: nextCompleted ? new Date().toISOString() : null,
        is_verified: existing?.is_verified ?? false,
        verified_watched_sec: existing?.verified_watched_sec ?? 0,
        last_position_sec: existing?.last_position_sec ?? 0,
        watched_buckets: existing?.watched_buckets ?? [],
      };

      setStoreState((prev) => {
        const idx = prev.checkpoints.findIndex(
          (cp) => cp.user_id === userId && cp.video_id === videoId,
        );
        const nextList = [...prev.checkpoints];
        if (idx >= 0) {
          nextList[idx] = optimisticRow;
        } else {
          nextList.push(optimisticRow);
        }
        return { ...prev, checkpoints: nextList, error: null };
      });

      try {
        const result = await toggleCheckpointService(
          userId,
          youtubePlaylistId,
          videoId,
          nextCompleted,
        );

        setStoreState((prev) => {
          const idx = prev.checkpoints.findIndex(
            (cp) => cp.user_id === userId && cp.video_id === videoId,
          );
          const nextList = [...prev.checkpoints];
          if (idx >= 0) {
            nextList[idx] = result.checkpoint;
          } else {
            nextList.push(result.checkpoint);
          }

          const nextProfile = result.activityResult
            ? mergeActivityIntoProfile(prev.profile, result.activityResult)
            : (result.profile ?? prev.profile);
          const nextNotice = result.activityResult
            ? formatProtectionBanner(
                result.activityResult,
                result.activityResult.current_streak,
              )
            : null;

          return {
            ...prev,
            checkpoints: nextList,
            profile: nextProfile,
            lastProtectionNotice: nextNotice ?? prev.lastProtectionNotice,
          };
        });

        void refreshStreakProtectionForUser(userId);
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message : 'Failed to update checkpoint.';
        const message = rawMessage.includes('GROUP_PLAYLIST_REQUIRES_VERIFIED_WATCH')
          ? 'Group playlist — watch 85% in-app to auto-check.'
          : rawMessage;
        setStoreState((prev) => ({
          ...prev,
          checkpoints: prevCheckpoints,
          error: message,
        }));
      }
    },
    [userId],
  );

  const sendWatchHeartbeat = useCallback(
    async (
      youtubePlaylistId: string,
      videoId: string,
      payload: WatchHeartbeatPayload,
    ): Promise<WatchHeartbeatResult | null> => {
      if (!userId) return null;

      const result = await recordWatchHeartbeatService(
        youtubePlaylistId,
        videoId,
        payload.newBuckets,
        payload.currentPositionSec,
        payload.playbackRate,
      );

      setStoreState((prev) => {
        const idx = prev.checkpoints.findIndex(
          (cp) => cp.user_id === userId && cp.video_id === videoId,
        );
        const existing = idx >= 0 ? prev.checkpoints[idx] : undefined;
        const mergedBuckets = Array.from(
          new Set([...(existing?.watched_buckets ?? []), ...payload.newBuckets]),
        ).sort((a, b) => a - b);

        const updatedRow: UserCheckpoint = {
          user_id: userId,
          video_id: videoId,
          youtube_playlist_id: youtubePlaylistId,
          is_completed: result.is_completed,
          completed_at: result.is_completed
            ? (existing?.completed_at ?? new Date().toISOString())
            : (existing?.completed_at ?? null),
          is_verified: result.is_verified,
          verified_watched_sec: result.verified_watched_sec,
          last_position_sec: result.last_position_sec,
          watched_buckets: mergedBuckets,
        };

        const nextList = [...prev.checkpoints];
        if (idx >= 0) {
          nextList[idx] = updatedRow;
        } else {
          nextList.push(updatedRow);
        }

        return {
          ...prev,
          checkpoints: nextList,
        };
      });

      if (result.just_verified) {
        supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle()
          .then(({ data }) => {
            if (data) {
              setStoreState((prev) => ({
                ...prev,
                profile: data as Profile,
              }));
            }
          });
        void refreshStreakProtectionForUser(userId);
      }

      return result;
    },
    [userId],
  );

  const changePlaybackSpeed = useCallback(
    async (youtubePlaylistId: string, speed: number) => {
      if (!userId) return;
      const prevUserPlaylists = storeState.userPlaylists;

      setStoreState((prev) => ({
        ...prev,
        userPlaylists: prev.userPlaylists.map((up) =>
          up.youtube_playlist_id === youtubePlaylistId ? { ...up, playback_speed: speed } : up,
        ),
        error: null,
      }));

      try {
        const updated = await updatePlaybackSpeedService(userId, youtubePlaylistId, speed);
        setStoreState((prev) => ({
          ...prev,
          userPlaylists: prev.userPlaylists.map((up) =>
            up.youtube_playlist_id === youtubePlaylistId
              ? { ...up, ...updated, playlists: up.playlists }
              : up,
          ),
        }));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update playback speed.';
        setStoreState((prev) => ({
          ...prev,
          userPlaylists: prevUserPlaylists,
          error: message,
        }));
      }
    },
    [userId],
  );

  const saveStudyPlan = useCallback(
    async (youtubePlaylistId: string, plan: StudyPlanPayload) => {
      if (!userId) return;
      const prevUserPlaylists = storeState.userPlaylists;
      const normalized = normalizeStudyPlanPayload(plan);

      setStoreState((prev) => ({
        ...prev,
        userPlaylists: prev.userPlaylists.map((up) =>
          up.youtube_playlist_id === youtubePlaylistId ? { ...up, ...normalized } : up,
        ),
        error: null,
      }));

      try {
        const updated = await saveStudyPlanService(userId, youtubePlaylistId, plan);
        setStoreState((prev) => ({
          ...prev,
          userPlaylists: prev.userPlaylists.map((up) =>
            up.youtube_playlist_id === youtubePlaylistId
              ? { ...up, ...updated, playlists: up.playlists }
              : up,
          ),
        }));
        void refreshStreakProtectionForUser(userId);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to save study plan.';
        setStoreState((prev) => ({
          ...prev,
          userPlaylists: prevUserPlaylists,
          error: message,
        }));
        throw err;
      }
    },
    [userId],
  );

  const deleteStudyPlan = useCallback(
    async (youtubePlaylistId: string) => {
      await saveStudyPlan(youtubePlaylistId, {
        plan_start_date: null,
        plan_target_date: null,
        plan_daily_mode: null,
        plan_daily_target: null,
      });
    },
    [saveStudyPlan],
  );

  const deletePlaylist = useCallback(
    async (youtubePlaylistId: string) => {
      if (!userId) return;
      const prevUserPlaylists = storeState.userPlaylists;
      const prevVideos = storeState.playlistVideosByPlaylistId;

      setStoreState((prev) => {
        const nextVideos = { ...prev.playlistVideosByPlaylistId };
        delete nextVideos[youtubePlaylistId];
        return {
          ...prev,
          userPlaylists: prev.userPlaylists.filter(
            (up) => up.youtube_playlist_id !== youtubePlaylistId,
          ),
          playlistVideosByPlaylistId: nextVideos,
          error: null,
        };
      });

      try {
        await deleteUserPlaylistService(userId, youtubePlaylistId);
        if (storeState.profile?.primary_playlist_id === youtubePlaylistId) {
          const nextPrimary =
            storeState.userPlaylists.find((up) => up.youtube_playlist_id !== youtubePlaylistId)
              ?.youtube_playlist_id ?? null;
          const updatedProfile = await setPrimaryPlaylistService(userId, nextPrimary);
          setStoreState((prev) => ({ ...prev, profile: updatedProfile }));
        }
        void refreshStreakProtectionForUser(userId);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to delete playlist.';
        setStoreState((prev) => ({
          ...prev,
          userPlaylists: prevUserPlaylists,
          playlistVideosByPlaylistId: prevVideos,
          error: message,
        }));
      }
    },
    [userId],
  );

  const selectPrimaryPlaylist = useCallback(
    async (youtubePlaylistId: string | null) => {
      if (!userId) return;
      const prevProfile = storeState.profile;

      setStoreState((prev) => ({
        ...prev,
        profile: prev.profile ? { ...prev.profile, primary_playlist_id: youtubePlaylistId } : null,
        error: null,
      }));

      try {
        const updatedProfile = await setPrimaryPlaylistService(userId, youtubePlaylistId);
        setStoreState((prev) => ({ ...prev, profile: updatedProfile }));
        void refreshStreakProtectionForUser(userId);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update primary playlist.';
        setStoreState((prev) => ({
          ...prev,
          profile: prevProfile,
          error: message,
        }));
      }
    },
    [userId],
  );

  const addTask = useCallback(
    async (title: string, deadline?: string | Date | null): Promise<Task | null> => {
      if (!userId) return null;
      const trimmed = title.trim();
      if (!trimmed) return null;

      let parsedDeadline: string | null = null;
      try {
        parsedDeadline = parseTaskDeadlineInput(deadline);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid deadline format.';
        setStoreState((prev) => ({ ...prev, error: message }));
        throw err;
      }

      const tempId = `optimistic-task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const optimisticTask: Task = {
        id: tempId,
        user_id: userId,
        title: trimmed,
        is_completed: false,
        deadline: parsedDeadline,
        created_at: new Date().toISOString(),
        completed_at: null,
      };

      const prevTasks = storeState.tasks;
      setStoreState((prev) => ({
        ...prev,
        tasks: [optimisticTask, ...prev.tasks],
        error: null,
      }));

      const createPromise = createTaskService(userId, trimmed, parsedDeadline);
      pendingOptimisticTasks.set(tempId, createPromise);

      try {
        const created = await createPromise;
        setStoreState((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === tempId ? created : t)),
        }));
        return created;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to create task.';
        setStoreState((prev) => ({
          ...prev,
          tasks: prev.tasks.some((t) => t.id === tempId)
            ? prev.tasks.filter((t) => t.id !== tempId)
            : prevTasks,
          error: message,
        }));
        throw err;
      } finally {
        pendingOptimisticTasks.delete(tempId);
      }
    },
    [userId],
  );

  const toggleTask = useCallback(
    async (taskId: string, explicitCompleted?: boolean) => {
      if (!userId) return;
      const target = storeState.tasks.find((t) => t.id === taskId);
      if (!target) return;

      const previousTaskState = target;
      const nextCompleted =
        explicitCompleted !== undefined ? explicitCompleted : !target.is_completed;
      const nextCompletedAt = nextCompleted ? new Date().toISOString() : null;

      setStoreState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? { ...t, is_completed: nextCompleted, completed_at: nextCompletedAt }
            : t,
        ),
        error: null,
      }));

      const realTaskId = await resolveRealTaskId(taskId);
      if (!realTaskId) {
        return;
      }

      try {
        const result = await toggleTaskService(userId, realTaskId, nextCompleted);
        setStoreState((prev) => {
          const nextProfile = result.activityResult
            ? mergeActivityIntoProfile(prev.profile, result.activityResult)
            : (result.profile ?? prev.profile);
          const nextNotice = result.activityResult
            ? formatProtectionBanner(
                result.activityResult,
                result.activityResult.current_streak,
              )
            : null;
          return {
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === taskId || t.id === realTaskId ? result.task : t,
            ),
            profile: nextProfile,
            lastProtectionNotice: nextNotice ?? prev.lastProtectionNotice,
          };
        });
        void refreshStreakProtectionForUser(userId);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update task.';
        setStoreState((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === taskId || t.id === realTaskId ? previousTaskState : t,
          ),
          error: message,
        }));
      }
    },
    [userId],
  );

  const updateTaskDeadline = useCallback(
    async (taskId: string, deadline: string | Date | null) => {
      if (!userId) return;

      let parsedDeadline: string | null = null;
      try {
        parsedDeadline = parseTaskDeadlineInput(deadline);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid deadline format.';
        setStoreState((prev) => ({ ...prev, error: message }));
        throw err;
      }

      const previousTaskState = storeState.tasks.find((t) => t.id === taskId);
      if (!previousTaskState) return;

      setStoreState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId ? { ...t, deadline: parsedDeadline } : t,
        ),
        error: null,
      }));

      const realTaskId = await resolveRealTaskId(taskId);
      if (!realTaskId) {
        return;
      }

      try {
        const updated = await updateTaskDeadlineService(userId, realTaskId, parsedDeadline);
        setStoreState((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === taskId || t.id === realTaskId ? updated : t,
          ),
        }));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update task deadline.';
        setStoreState((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === taskId || t.id === realTaskId ? previousTaskState : t,
          ),
          error: message,
        }));
        throw err;
      }
    },
    [userId],
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      if (!userId) return;
      const previousTaskState = storeState.tasks.find((t) => t.id === taskId);
      const previousIndex = storeState.tasks.findIndex((t) => t.id === taskId);
      if (!previousTaskState) return;

      setStoreState((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== taskId),
        error: null,
      }));

      const realTaskId = await resolveRealTaskId(taskId);
      if (!realTaskId) {
        return;
      }

      try {
        await deleteTaskService(userId, realTaskId);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to delete task.';
        setStoreState((prev) => {
          if (prev.tasks.some((t) => t.id === realTaskId || t.id === taskId)) {
            return { ...prev, error: message };
          }
          const restored = [...prev.tasks];
          const insertIdx = Math.min(Math.max(0, previousIndex), restored.length);
          restored.splice(insertIdx, 0, { ...previousTaskState, id: realTaskId });
          return {
            ...prev,
            tasks: restored,
            error: message,
          };
        });
      }
    },
    [userId],
  );

  return {
    profile: snapshot.profile,
    playlists: playlistsWithAnalytics,
    userPlaylists: snapshot.userPlaylists,
    playlistVideosByPlaylistId: snapshot.playlistVideosByPlaylistId,
    checkpoints: snapshot.checkpoints,
    groupLockedPlaylistIds: snapshot.groupLockedPlaylistIds,
    tasks: snapshot.tasks,
    taskStats,
    streakStats,
    streakProtection: snapshot.streakProtection,
    lastProtectionNotice: snapshot.lastProtectionNotice,
    isStreakPopoverOpen: snapshot.isStreakPopoverOpen,
    setStreakPopoverOpen,
    toggleStreakPopover,
    dismissProtectionNotice,
    overviewKPIs,
    primaryPlaylist,
    primaryDeadline,
    allPlansCompleted,
    isLoading: snapshot.isLoading,
    isRefreshing: snapshot.isRefreshing,
    workspaceLoadingId,
    error: snapshot.error,
    clearError,
    refreshData,
    loadWorkspace,
    previewPlaylist,
    importPlaylist,
    toggleCheckpoint,
    sendWatchHeartbeat,
    changePlaybackSpeed,
    saveStudyPlan,
    deleteStudyPlan,
    deletePlaylist,
    selectPrimaryPlaylist,
    addTask,
    toggleTask,
    updateTaskDeadline,
    deleteTask,
  };
}
