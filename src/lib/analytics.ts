/**
 * Pure client-side time, completion, and overview KPI analytics utilities.
 * Zero external dependencies; safe to run in browser, Workers, or Node.
 */

export type DailyPlanMode = 'lectures' | 'time';

export interface AnalyticsVideo {
  id: string;
  duration_sec?: number | null;
  durationSec?: number | null;
  duration?: number | null;
  title?: string;
}

export interface StudyPlanInput {
  plan_start_date?: string | null;
  plan_target_date?: string | null;
  plan_daily_mode?: DailyPlanMode | string | null;
  plan_daily_target?: number | null;
  startDate?: string | null;
  targetDate?: string | null;
  dailyMode?: DailyPlanMode | string | null;
  dailyTarget?: number | null;
}

export interface CalculatePlaylistAnalyticsInput {
  videos: ReadonlyArray<AnalyticsVideo>;
  completedVideoIds: ReadonlyArray<string> | ReadonlySet<string>;
  playbackSpeed?: number | null;
  studyPlan?: StudyPlanInput | null;
  todayDate?: Date | string;
}

export interface RequiredDailyPace {
  minutesPerDay: number;
  lecturesPerDay: number;
}

export interface PlaylistAnalytics {
  totalVideos: number;
  completedCount: number;
  remainingCount: number;
  completionPercent: number;
  rawTotalSec: number;
  rawCompletedSec: number;
  rawRemainingSec: number;
  adjustedTotalSec: number;
  adjustedCompletedSec: number;
  adjustedRemainingSec: number;
  averageVideoSec: number;
  playbackSpeed: number;
  projectedFinishDate: string | null;
  projectedFinishDateLabel: string | null;
  projectedDaysNeeded: number | null;
  requiredDailyPace: RequiredDailyPace | null;
  daysRemaining: number | null;
}

export interface PlaylistCheckpointRef {
  video_id?: string | null;
  videoId?: string | null;
  id?: string | null;
  is_completed?: boolean | null;
  isCompleted?: boolean | null;
}

export interface PlaylistWithData {
  id?: string;
  title?: string;
  videos?: ReadonlyArray<AnalyticsVideo>;
  completedVideoIds?: ReadonlyArray<string> | ReadonlySet<string>;
  completedCheckpoints?: ReadonlyArray<PlaylistCheckpointRef>;
  checkpoints?: ReadonlyArray<PlaylistCheckpointRef>;
  playbackSpeed?: number | null;
  playback_speed?: number | null;
  studyPlan?: StudyPlanInput | null;
  userPlaylist?: (StudyPlanInput & { playback_speed?: number | null; playbackSpeed?: number | null }) | null;
  plan_start_date?: string | null;
  plan_target_date?: string | null;
  plan_daily_mode?: DailyPlanMode | string | null;
  plan_daily_target?: number | null;
  analytics?: PlaylistAnalytics;
}

export interface OverviewKPIs {
  checkpointsDone: number;
  totalCheckpoints: number;
  overallProgress: number;
  timeCompletedSec: number;
  timeRemainingSec: number;
  daysRemaining: number | null;
  nearestTargetDate: string | null;
  nearestTargetDateLabel: string | null;
  dailyTargetLabel: string;
  activePlaylistsCount: number;
  completedPlaylistsCount: number;
}

interface NormalizedStudyPlan {
  startDate: string | null;
  targetDate: string | null;
  dailyMode: DailyPlanMode | null;
  dailyTarget: number | null;
}

const MS_PER_DAY = 86_400_000;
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

function parseUtcDayMs(input: Date | string | null | undefined): number | null {
  if (input == null) return null;

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
  }

  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoDateOnly) {
    const year = Number(isoDateOnly[1]);
    const month = Number(isoDateOnly[2]);
    const day = Number(isoDateOnly[3]);
    const utcMs = Date.UTC(year, month - 1, day);
    const check = new Date(utcMs);
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return utcMs;
  }

  // Normalize SQLite UTC timestamps ("YYYY-MM-DD HH:MM:SS") to explicit UTC ISO format.
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

function formatIsoUtcDate(utcMs: number): string {
  return new Date(utcMs).toISOString().slice(0, 10);
}

function addUtcDays(utcMs: number, days: number): number {
  return utcMs + Math.round(days) * MS_PER_DAY;
}

/**
 * Formats an ISO date or Date instance as e.g. "Jan 6, 2027".
 */
export function formatShortDate(dateInput: Date | string | null | undefined): string | null {
  const utcMs = parseUtcDayMs(dateInput);
  if (utcMs === null) return null;
  const date = new Date(utcMs);
  const month = SHORT_MONTHS[date.getUTCMonth()];
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  return `${month} ${day}, ${year}`;
}

/**
 * Formats seconds into compact tracker display strings:
 * - >= 1 hour: "42h 15m", "1h 00m"
 * - < 1 hour:  "18:42", "5:09", "0:00"
 */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '0:00';
  }

  const rounded = Math.round(totalSeconds);
  if (rounded >= 3600) {
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor((rounded % 3600) / 60);
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }

  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Formats seconds as a chapter timestamp (`MM:SS` under 1 hour, `H:MM:SS` at 1 hour+).
 */
export function formatTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Formats seconds into human-readable breakdown labels (e.g., "42h 15m", "19m 21s", "45s").
 */
export function formatVerboseDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '0m';
  }

  const rounded = Math.round(totalSeconds);
  if (rounded >= 3600) {
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor((rounded % 3600) / 60);
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }

  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  if (minutes === 0) return `${seconds}s`;
  if (seconds === 0) return `${minutes}m`;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

function getVideoDurationSec(video: AnalyticsVideo): number {
  const raw = video.duration_sec ?? video.durationSec ?? video.duration ?? 0;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return raw;
}

function normalizeDailyMode(raw: unknown): DailyPlanMode | null {
  if (typeof raw !== 'string') return null;
  const val = raw.trim().toLowerCase();
  if (val === 'lectures' || val === 'lecture' || val === 'videos' || val === 'video') {
    return 'lectures';
  }
  if (val === 'time' || val === 'minutes' || val === 'minute' || val === 'mins' || val === 'hours') {
    return 'time';
  }
  return null;
}

function normalizeStudyPlan(studyPlan?: StudyPlanInput | null): NormalizedStudyPlan {
  if (!studyPlan) {
    return { startDate: null, targetDate: null, dailyMode: null, dailyTarget: null };
  }

  const startDate = studyPlan.plan_start_date ?? studyPlan.startDate ?? null;
  const targetDate = studyPlan.plan_target_date ?? studyPlan.targetDate ?? null;
  const dailyMode = normalizeDailyMode(studyPlan.plan_daily_mode ?? studyPlan.dailyMode);
  const rawTarget = studyPlan.plan_daily_target ?? studyPlan.dailyTarget ?? null;
  const dailyTarget =
    typeof rawTarget === 'number' && Number.isFinite(rawTarget) && rawTarget > 0
      ? rawTarget
      : null;

  return { startDate, targetDate, dailyMode, dailyTarget };
}

function computeCompletionPercent(completed: number, total: number): number {
  if (total <= 0 || completed <= 0) return 0;
  if (completed >= total) return 100;
  return Math.min(99, Math.round((completed / total) * 100));
}

function formatNumberClean(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatDailyMinutes(totalMinutes: number): string {
  const rounded = Math.round(totalMinutes);
  if (rounded >= 60) {
    const hours = Math.floor(rounded / 60);
    const mins = rounded % 60;
    return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
  }
  return `${rounded} mins`;
}

/**
 * Computes completion counts, speed-adjusted durations, finish projections,
 * and required daily pace for a single YouTube playlist.
 */
export function calculatePlaylistAnalytics(
  input: CalculatePlaylistAnalyticsInput,
): PlaylistAnalytics {
  const videos = input.videos ?? [];
  const completedSet =
    input.completedVideoIds instanceof Set
      ? input.completedVideoIds
      : new Set(input.completedVideoIds ?? []);

  const rawSpeed = input.playbackSpeed;
  const playbackSpeed =
    typeof rawSpeed === 'number' && Number.isFinite(rawSpeed) && rawSpeed > 0
      ? rawSpeed
      : 1;

  const todayMs = parseUtcDayMs(input.todayDate) ?? parseUtcDayMs(new Date())!;
  const plan = normalizeStudyPlan(input.studyPlan);

  let totalVideos = 0;
  let completedCount = 0;
  let rawTotalSec = 0;
  let rawCompletedSec = 0;

  for (const video of videos) {
    totalVideos += 1;
    const duration = getVideoDurationSec(video);
    rawTotalSec += duration;
    if (completedSet.has(video.id)) {
      completedCount += 1;
      rawCompletedSec += duration;
    }
  }

  const remainingCount = Math.max(0, totalVideos - completedCount);
  const rawRemainingSec = Math.max(0, rawTotalSec - rawCompletedSec);
  const completionPercent = computeCompletionPercent(completedCount, totalVideos);

  const adjustedTotalSec = rawTotalSec / playbackSpeed;
  const adjustedCompletedSec = rawCompletedSec / playbackSpeed;
  const adjustedRemainingSec = rawRemainingSec / playbackSpeed;
  const averageVideoSec = totalVideos > 0 ? rawTotalSec / totalVideos : 0;

  const targetMs = parseUtcDayMs(plan.targetDate);
  const daysRemaining =
    targetMs !== null ? Math.max(0, Math.round((targetMs - todayMs) / MS_PER_DAY)) : null;

  let projectedDaysNeeded: number | null = null;
  if (remainingCount === 0 && (plan.dailyMode !== null || targetMs !== null)) {
    projectedDaysNeeded = 0;
  } else if (plan.dailyMode === 'lectures' && plan.dailyTarget !== null) {
    projectedDaysNeeded = Math.ceil(remainingCount / plan.dailyTarget);
  } else if (plan.dailyMode === 'time' && plan.dailyTarget !== null) {
    const remainingMinutes = adjustedRemainingSec / 60;
    projectedDaysNeeded = remainingMinutes <= 0 ? 0 : Math.ceil(remainingMinutes / plan.dailyTarget);
  }

  const projectedFinishDate =
    projectedDaysNeeded !== null ? formatIsoUtcDate(addUtcDays(todayMs, projectedDaysNeeded)) : null;
  const projectedFinishDateLabel = projectedFinishDate ? formatShortDate(projectedFinishDate) : null;

  let requiredDailyPace: RequiredDailyPace | null = null;
  if (daysRemaining !== null) {
    if (remainingCount === 0) {
      requiredDailyPace = { minutesPerDay: 0, lecturesPerDay: 0 };
    } else {
      const effectiveDays = Math.max(1, daysRemaining);
      requiredDailyPace = {
        lecturesPerDay: remainingCount / effectiveDays,
        minutesPerDay: adjustedRemainingSec / 60 / effectiveDays,
      };
    }
  }

  return {
    totalVideos,
    completedCount,
    remainingCount,
    completionPercent,
    rawTotalSec,
    rawCompletedSec,
    rawRemainingSec,
    adjustedTotalSec,
    adjustedCompletedSec,
    adjustedRemainingSec,
    averageVideoSec,
    playbackSpeed,
    projectedFinishDate,
    projectedFinishDateLabel,
    projectedDaysNeeded,
    requiredDailyPace,
    daysRemaining,
  };
}

function extractCompletedIds(entry: PlaylistWithData): ReadonlyArray<string> | ReadonlySet<string> {
  if (entry.completedVideoIds) return entry.completedVideoIds;
  const list = entry.completedCheckpoints ?? entry.checkpoints;
  if (!list) return [];
  const ids: string[] = [];
  for (const cp of list) {
    if (cp.is_completed === false || cp.isCompleted === false) continue;
    const id = cp.video_id ?? cp.videoId ?? cp.id;
    if (typeof id === 'string' && id.length > 0) ids.push(id);
  }
  return ids;
}

function resolveEntryStudyPlan(entry: PlaylistWithData): StudyPlanInput | null {
  if (entry.studyPlan !== undefined) return entry.studyPlan;
  if (entry.userPlaylist !== undefined) return entry.userPlaylist;
  if (
    entry.plan_start_date !== undefined ||
    entry.plan_target_date !== undefined ||
    entry.plan_daily_mode !== undefined ||
    entry.plan_daily_target !== undefined
  ) {
    return {
      plan_start_date: entry.plan_start_date,
      plan_target_date: entry.plan_target_date,
      plan_daily_mode: entry.plan_daily_mode,
      plan_daily_target: entry.plan_daily_target,
    };
  }
  return null;
}

/**
 * Aggregates high-level KPI cards for the Overview dashboard across all playlists.
 */
export function calculateOverviewKPIs(
  userPlaylistsWithData: ReadonlyArray<PlaylistWithData>,
  todayDate?: Date | string,
): OverviewKPIs {
  const playlists = userPlaylistsWithData ?? [];

  let checkpointsDone = 0;
  let totalCheckpoints = 0;
  let timeCompletedSec = 0;
  let timeRemainingSec = 0;
  let activePlaylistsCount = 0;
  let completedPlaylistsCount = 0;

  let nearestActiveDays: number | null = null;
  let nearestActiveTargetDate: string | null = null;

  let activeLecturesTargetSum = 0;
  let activeTimeTargetSum = 0;
  let hasActiveLecturesPlan = false;
  let hasActiveTimePlan = false;

  for (const entry of playlists) {
    const studyPlan = resolveEntryStudyPlan(entry);
    const normalizedPlan = normalizeStudyPlan(studyPlan);
    const analytics =
      entry.analytics ??
      calculatePlaylistAnalytics({
        videos: entry.videos ?? [],
        completedVideoIds: extractCompletedIds(entry),
        playbackSpeed:
          entry.playbackSpeed ??
          entry.playback_speed ??
          entry.userPlaylist?.playbackSpeed ??
          entry.userPlaylist?.playback_speed ??
          1,
        studyPlan,
        todayDate,
      });

    checkpointsDone += analytics.completedCount;
    totalCheckpoints += analytics.totalVideos;
    timeCompletedSec += analytics.rawCompletedSec;
    timeRemainingSec += analytics.adjustedRemainingSec;

    const isCompleted = analytics.totalVideos > 0 && analytics.remainingCount === 0;
    const isActive = analytics.remainingCount > 0;
    if (isCompleted) {
      completedPlaylistsCount += 1;
    } else if (isActive) {
      activePlaylistsCount += 1;
    }

    const targetDateIso = normalizedPlan.targetDate
      ? (() => {
          const ms = parseUtcDayMs(normalizedPlan.targetDate);
          return ms !== null ? formatIsoUtcDate(ms) : null;
        })()
      : null;

    if (analytics.daysRemaining !== null && isActive) {
      if (nearestActiveDays === null || analytics.daysRemaining < nearestActiveDays) {
        nearestActiveDays = analytics.daysRemaining;
        nearestActiveTargetDate = targetDateIso;
      }
    }

    if (isActive && normalizedPlan.dailyMode && normalizedPlan.dailyTarget !== null) {
      if (normalizedPlan.dailyMode === 'lectures') {
        activeLecturesTargetSum += normalizedPlan.dailyTarget;
        hasActiveLecturesPlan = true;
      } else {
        activeTimeTargetSum += normalizedPlan.dailyTarget;
        hasActiveTimePlan = true;
      }
    }
  }

  const daysRemaining = nearestActiveDays;
  const nearestTargetDate = nearestActiveDays !== null ? nearestActiveTargetDate : null;
  const nearestTargetDateLabel = nearestTargetDate ? formatShortDate(nearestTargetDate) : null;

  let dailyTargetLabel = 'No active plan';
  if (hasActiveLecturesPlan && hasActiveTimePlan) {
    const lectureWord = activeLecturesTargetSum === 1 ? 'lecture' : 'lectures';
    dailyTargetLabel = `${formatNumberClean(activeLecturesTargetSum)} ${lectureWord} + ${formatDailyMinutes(activeTimeTargetSum)} / day`;
  } else if (hasActiveLecturesPlan) {
    const lectureWord = activeLecturesTargetSum === 1 ? 'lecture' : 'lectures';
    dailyTargetLabel = `${formatNumberClean(activeLecturesTargetSum)} ${lectureWord}/day`;
  } else if (hasActiveTimePlan) {
    dailyTargetLabel = `${formatDailyMinutes(activeTimeTargetSum)}/day`;
  }

  return {
    checkpointsDone,
    totalCheckpoints,
    overallProgress: computeCompletionPercent(checkpointsDone, totalCheckpoints),
    timeCompletedSec,
    timeRemainingSec,
    daysRemaining,
    nearestTargetDate,
    nearestTargetDateLabel,
    dailyTargetLabel,
    activePlaylistsCount,
    completedPlaylistsCount,
  };
}
