import type {
  DesktopAuthCallbackPayload,
  DesktopBridge,
  DesktopSyncSnapshot,
  OutboxCounts,
  OutboxMutation,
  ProfileRow,
  TaskRow,
  UserPlaylistRow,
} from '../types/database';
import type {
  CheckpointToggleResult,
  DashboardData,
  PlaylistWorkspaceData,
  StudyPlanPayload,
  TaskToggleResult,
} from '../services/trackerService';

/**
 * Returns true when running inside the Electron desktop shell with the
 * `window.consincodeDesktop` preload bridge available.
 */
export function isDesktopMode(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.consincodeDesktop && window.consincodeDesktop.isDesktop)
  );
}

/**
 * Returns the `window.consincodeDesktop` bridge or throws when called outside Electron.
 */
export function getDesktopBridge(): DesktopBridge {
  if (typeof window === 'undefined' || !window.consincodeDesktop) {
    throw new Error('Desktop bridge (window.consincodeDesktop) is not available.');
  }
  return window.consincodeDesktop;
}

/**
 * Typed wrapper around `window.consincodeDesktop` for local SQLite reads,
 * transactional outbox writes, and desktop IPC helpers.
 */
export const localDb = {
  isAvailable(): boolean {
    return isDesktopMode();
  },

  getDashboard(userId: string): Promise<DashboardData> {
    return getDesktopBridge().getDashboard(userId);
  },

  getWorkspace(userId: string, youtubePlaylistId: string): Promise<PlaylistWorkspaceData> {
    return getDesktopBridge().getWorkspace(userId, youtubePlaylistId);
  },

  setCheckpoint(
    userId: string,
    youtubePlaylistId: string,
    videoId: string,
    isCompleted: boolean,
    activityDate?: string,
  ): Promise<CheckpointToggleResult> {
    return getDesktopBridge().setCheckpoint(
      userId,
      youtubePlaylistId,
      videoId,
      isCompleted,
      activityDate,
    );
  },

  updatePlaybackSpeed(
    userId: string,
    youtubePlaylistId: string,
    speed: number,
  ): Promise<UserPlaylistRow> {
    return getDesktopBridge().updatePlaybackSpeed(userId, youtubePlaylistId, speed);
  },

  saveStudyPlan(
    userId: string,
    youtubePlaylistId: string,
    plan: StudyPlanPayload,
  ): Promise<UserPlaylistRow> {
    return getDesktopBridge().saveStudyPlan(userId, youtubePlaylistId, plan);
  },

  deletePlaylist(userId: string, youtubePlaylistId: string): Promise<void> {
    return getDesktopBridge().deletePlaylist(userId, youtubePlaylistId);
  },

  setPrimaryPlaylist(userId: string, youtubePlaylistId: string | null): Promise<ProfileRow> {
    return getDesktopBridge().setPrimaryPlaylist(userId, youtubePlaylistId);
  },

  createTask(userId: string, title: string, deadline?: string | null): Promise<TaskRow> {
    return getDesktopBridge().createTask(userId, title, deadline);
  },

  setTaskCompleted(
    userId: string,
    taskId: string,
    isCompleted: boolean,
  ): Promise<TaskToggleResult> {
    return getDesktopBridge().setTaskCompleted(userId, taskId, isCompleted);
  },

  updateTaskDeadline(
    userId: string,
    taskId: string,
    deadline: string | null,
  ): Promise<TaskRow> {
    return getDesktopBridge().updateTaskDeadline(userId, taskId, deadline);
  },

  deleteTask(userId: string, taskId: string): Promise<void> {
    return getDesktopBridge().deleteTask(userId, taskId);
  },

  getPendingMutations(userId: string): Promise<OutboxMutation[]> {
    return getDesktopBridge().getPendingMutations(userId);
  },

  markSynced(mutationIds: string[]): Promise<void> {
    return getDesktopBridge().markSynced(mutationIds);
  },

  markFailed(mutationId: string, errorMessage: string): Promise<void> {
    return getDesktopBridge().markFailed(mutationId, errorMessage);
  },

  mergeSnapshot(userId: string, snapshot: DesktopSyncSnapshot): Promise<void> {
    return getDesktopBridge().mergeSnapshot(userId, snapshot);
  },

  getLastUserId(): Promise<string | null> {
    return getDesktopBridge().getLastUserId();
  },

  setLastUserId(userId: string | null): Promise<string | null> {
    return getDesktopBridge().setLastUserId(userId);
  },

  getOutboxCounts(userId: string): Promise<OutboxCounts> {
    return getDesktopBridge().getOutboxCounts(userId);
  },

  clearUserSyncData(userId: string): Promise<void> {
    return getDesktopBridge().clearUserSyncData(userId);
  },

  openExternal(url: string): Promise<void> {
    return getDesktopBridge().openExternal(url);
  },

  onAuthCallback(callback: (payload: DesktopAuthCallbackPayload) => void): () => void {
    return getDesktopBridge().onAuthCallback(callback);
  },
};
