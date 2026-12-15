/**
 * Pure client-side Pace & Schedule Flow calculation engine.
 * Models the horizontal Ideal Line baseline, daily cumulative Actual Progress branch,
 * and Freeze & Seal behavior upon 100% playlist completion.
 */

export type PaceDailyMode = 'lectures' | 'time';
export type PaceStatus =
  | 'ahead'
  | 'on_track'
  | 'behind'
  | 'completed_early'
  | 'completed_on_time'
  | 'completed_late';
export type PaceUnit = 'lectures' | 'minutes';
export type CompletionOutcome = 'early' | 'on_time' | 'late';

export interface PaceStudyPlanInput {
  plan_start_date?: string | null;
  plan_target_date?: string | null;
  plan_daily_mode?: PaceDailyMode | string | null;
  plan_daily_target?: number | null;
  startDate?: string | null;
  targetDate?: string | null;
  dailyMode?: PaceDailyMode | string | null;
  dailyTarget?: number | null;
}

export interface CompletedCheckpointInput {
  video_id?: string | null;
  videoId?: string | null;
  id?: string | null;
  is_completed?: boolean | null;
  isCompleted?: boolean | null;
  completed_at?: string | Date | null;
  completedAt?: string | Date | null;
  duration_sec?: number | null;
  durationSec?: number | null;
  duration?: number | null;
}

export interface CalculatePaceFlowInput {
  totalVideos: number;
  totalDurationSec: number;
  completedCheckpoints: ReadonlyArray<CompletedCheckpointInput>;
  studyPlan?: PaceStudyPlanInput | null;
  todayDate?: Date | string;
  playbackSpeed?: number | null;
}

export interface PaceIdealLine {
  startDate: string;
  targetDate: string;
  totalDays: number;
  elapsedDays: number;
  todayProgressRatio: number;
  targetProgressRatio: number;
  totalTarget: number;
  dailyTarget: number;
}

export interface PaceSeriesPoint {
  date: string;
  dayIndex: number;
  progressRatio: number;
  ideal: number;
  actual: number;
  deviation: number;
}

export interface PaceFlowResult {
  unit: PaceUnit;
  hasPlan: boolean;
  totalVideos: number;
  completedCount: number;
  isCompleted: boolean;
  completionDate: string | null;
  completionOutcome: CompletionOutcome | null;
  daysDelta: number | null;
  totalDaysTaken: number | null;
  idealLine: PaceIdealLine;
  idealToday: number;
  actualToday: number;
  deviation: number;
  status: PaceStatus;
  statusLabel: string;
  points: PaceSeriesPoint[];
}

const MS_PER_DAY = 86_400_000;
const MAX_SERIES_DAYS = 3650;

/**
 * Parses a date-only string (`YYYY-MM-DD`) or timestamp (`Date` / ISO string) into a
 * DST-free local calendar day epoch integer (`Date.UTC(localYear, localMonth, localDay)`).
 */
function parseLocalDayMs(input: Date | string | null | undefined): number | null {
  if (input == null) return null;

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return Date.UTC(input.getFullYear(), input.getMonth(), input.getDate());
  }

  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoDateOnly) {
    const year = Number(isoDateOnly[1]);
    const month = Number(isoDateOnly[2]);
    const day = Number(isoDateOnly[3]);
    const dayMs = Date.UTC(year, month - 1, day);
    const check = new Date(dayMs);
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return dayMs;
  }

  // Normalize SQL timestamps ("YYYY-MM-DD HH:MM:SS") without offset as UTC before local conversion.
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function formatCalendarDate(dayMs: number): string {
  const dt = new Date(dayMs);
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addCalendarDays(dayMs: number, days: number): number {
  return dayMs + Math.round(days) * MS_PER_DAY;
}

function diffCalendarDays(laterDayMs: number, earlierDayMs: number): number {
  return Math.round((laterDayMs - earlierDayMs) / MS_PER_DAY);
}

function normalizeMode(raw: unknown): PaceDailyMode | null {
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

function roundPaceValue(value: number, unit: PaceUnit): number {
  if (unit === 'minutes') return Math.round(value);
  return Math.round(value * 100) / 100;
}

function formatStatusLabel(deviation: number, unit: PaceUnit): string {
  if (deviation === 0) return 'On track';

  const absVal = Math.abs(deviation);
  const unitWord =
    unit === 'lectures'
      ? absVal === 1
        ? 'lecture'
        : 'lectures'
      : absVal === 1
        ? 'min'
        : 'mins';

  if (deviation > 0) {
    return `+${deviation} ${unitWord} ahead`;
  }
  return `${deviation} ${unitWord} behind`;
}

function formatCompletedStatusLabel(outcome: CompletionOutcome, daysDelta: number): string {
  if (outcome === 'early') {
    return `Completed · ${daysDelta} ${daysDelta === 1 ? 'day' : 'days'} early`;
  }
  if (outcome === 'on_time') {
    return 'Completed · On schedule';
  }
  const daysAfter = Math.abs(daysDelta);
  return `Completed · ${daysAfter} ${daysAfter === 1 ? 'day' : 'days'} after target`;
}

interface NormalizedCheckpoint {
  dayMs: number | null;
  durationSec: number;
}

function normalizeCheckpoints(
  checkpoints: ReadonlyArray<CompletedCheckpointInput>,
  fallbackDurationSec: number,
): NormalizedCheckpoint[] {
  const dedupedById = new Map<string, NormalizedCheckpoint>();
  const anonymous: NormalizedCheckpoint[] = [];

  for (const cp of checkpoints) {
    if (cp.is_completed === false || cp.isCompleted === false) continue;

    const rawId = cp.video_id ?? cp.videoId ?? cp.id;
    const rawCompletedAt = cp.completed_at ?? cp.completedAt ?? null;
    const dayMs = parseLocalDayMs(rawCompletedAt);

    const rawDuration = cp.duration_sec ?? cp.durationSec ?? cp.duration;
    const durationSec =
      typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration >= 0
        ? rawDuration
        : fallbackDurationSec;

    const normalized: NormalizedCheckpoint = { dayMs, durationSec };

    if (typeof rawId === 'string' && rawId.trim().length > 0) {
      const existing = dedupedById.get(rawId);
      if (
        !existing ||
        (normalized.dayMs !== null && (existing.dayMs === null || normalized.dayMs < existing.dayMs))
      ) {
        dedupedById.set(rawId, normalized);
      }
    } else {
      anonymous.push(normalized);
    }
  }

  return [...dedupedById.values(), ...anonymous];
}

/**
 * Calculates the horizontal Ideal Line, today's expected vs. actual progress,
 * cumulative daily flow series points, and Freeze & Seal metadata on 100% completion.
 */
export function calculatePaceFlow(input: CalculatePaceFlowInput): PaceFlowResult {
  const totalVideos = Math.max(0, Math.floor(input.totalVideos || 0));
  const totalDurationSec =
    typeof input.totalDurationSec === 'number' &&
    Number.isFinite(input.totalDurationSec) &&
    input.totalDurationSec > 0
      ? input.totalDurationSec
      : 0;
  const speed =
    typeof input.playbackSpeed === 'number' &&
    Number.isFinite(input.playbackSpeed) &&
    input.playbackSpeed > 0
      ? input.playbackSpeed
      : 1;

  const todayMs = parseLocalDayMs(input.todayDate) ?? parseLocalDayMs(new Date())!;
  const plan = input.studyPlan;

  const mode = normalizeMode(plan?.plan_daily_mode ?? plan?.dailyMode) ?? 'lectures';
  const unit: PaceUnit = mode === 'time' ? 'minutes' : 'lectures';
  const totalTarget =
    unit === 'minutes' ? Math.round(totalDurationSec / 60 / speed) : totalVideos;

  const rawDailyTarget = plan?.plan_daily_target ?? plan?.dailyTarget ?? null;
  const explicitDailyTarget =
    typeof rawDailyTarget === 'number' && Number.isFinite(rawDailyTarget) && rawDailyTarget > 0
      ? rawDailyTarget
      : null;

  const avgVideoDurationSec = totalVideos > 0 ? totalDurationSec / totalVideos : 0;
  const checkpoints = normalizeCheckpoints(input.completedCheckpoints ?? [], avgVideoDurationSec);
  const completedCount = checkpoints.length;
  const isCompleted = totalVideos > 0 && completedCount >= totalVideos;

  let maxCheckpointMs: number | null = null;
  let earliestCheckpointMs: number | null = null;
  for (const cp of checkpoints) {
    if (cp.dayMs !== null) {
      if (earliestCheckpointMs === null || cp.dayMs < earliestCheckpointMs) {
        earliestCheckpointMs = cp.dayMs;
      }
      if (maxCheckpointMs === null || cp.dayMs > maxCheckpointMs) {
        maxCheckpointMs = cp.dayMs;
      }
    }
  }

  const completionDayMs = isCompleted ? (maxCheckpointMs ?? todayMs) : null;
  const completionDate = completionDayMs !== null ? formatCalendarDate(completionDayMs) : null;

  const rawStartMs = parseLocalDayMs(plan?.plan_start_date ?? plan?.startDate ?? null);
  const rawTargetMs = parseLocalDayMs(plan?.plan_target_date ?? plan?.targetDate ?? null);

  const hasPlan =
    plan != null &&
    (rawStartMs !== null || rawTargetMs !== null || explicitDailyTarget !== null);

  if (!hasPlan) {
    let actualTotal = 0;
    let actualDurationSec = 0;
    const cutoffMs = completionDayMs ?? todayMs;
    for (const cp of checkpoints) {
      if (cp.dayMs === null || cp.dayMs <= cutoffMs) {
        actualTotal += 1;
        actualDurationSec += cp.durationSec;
      }
    }
    const actualToday =
      unit === 'minutes' ? Math.round(actualDurationSec / 60 / speed) : actualTotal;
    const todayIso = formatCalendarDate(todayMs);

    return {
      unit,
      hasPlan: false,
      totalVideos,
      completedCount,
      isCompleted,
      completionDate,
      completionOutcome: null,
      daysDelta: null,
      totalDaysTaken: null,
      idealLine: {
        startDate: todayIso,
        targetDate: todayIso,
        totalDays: 0,
        elapsedDays: 0,
        todayProgressRatio: 0,
        targetProgressRatio: 1,
        totalTarget,
        dailyTarget: 0,
      },
      idealToday: 0,
      actualToday,
      deviation: 0,
      status: isCompleted ? 'completed_on_time' : 'on_track',
      statusLabel: isCompleted ? 'Completed' : 'On track',
      points: [],
    };
  }

  const estimatedDays =
    explicitDailyTarget !== null && totalTarget > 0
      ? Math.max(1, Math.ceil(totalTarget / explicitDailyTarget))
      : 30;

  let startMs = rawStartMs;
  let targetMs = rawTargetMs;

  if (startMs === null && targetMs !== null) {
    startMs =
      explicitDailyTarget !== null
        ? addCalendarDays(targetMs, -estimatedDays)
        : Math.min(todayMs, targetMs);
  } else if (startMs !== null && targetMs === null) {
    targetMs = addCalendarDays(startMs, estimatedDays);
  } else if (startMs === null && targetMs === null) {
    startMs = earliestCheckpointMs !== null ? Math.min(earliestCheckpointMs, todayMs) : todayMs;
    targetMs = addCalendarDays(startMs, estimatedDays);
  }

  const resolvedStartMs = startMs!;
  const resolvedTargetMs = Math.max(resolvedStartMs, targetMs!);
  const totalDays = Math.max(0, diffCalendarDays(resolvedTargetMs, resolvedStartMs));

  const effectiveEndMs = isCompleted && completionDayMs !== null ? completionDayMs : todayMs;
  const elapsedDays = Math.max(0, diffCalendarDays(effectiveEndMs, resolvedStartMs));

  let completionOutcome: CompletionOutcome | null = null;
  let daysDelta: number | null = null;
  let totalDaysTaken: number | null = null;

  if (isCompleted && completionDayMs !== null) {
    daysDelta = diffCalendarDays(resolvedTargetMs, completionDayMs);
    completionOutcome = daysDelta > 0 ? 'early' : daysDelta === 0 ? 'on_time' : 'late';
    totalDaysTaken = Math.max(1, diffCalendarDays(completionDayMs, resolvedStartMs) + 1);
  }

  // For late completion, scale the X-axis from Start to completionDate so Target sits proportionally inside [0, 1].
  const axisDays =
    isCompleted && completionOutcome === 'late' ? Math.max(1, elapsedDays) : totalDays;
  const targetProgressRatio =
    isCompleted && completionOutcome === 'late'
      ? Math.min(1, Math.max(0, totalDays / axisDays))
      : 1;
  const todayProgressRatio =
    isCompleted && completionOutcome === 'late'
      ? 1
      : totalDays > 0
        ? Math.min(1, Math.max(0, elapsedDays / totalDays))
        : effectiveEndMs >= resolvedTargetMs
          ? 1
          : 0;

  const dailyTarget =
    explicitDailyTarget ?? (totalDays > 0 ? totalTarget / totalDays : totalTarget);

  // Group checkpoints up to effectiveEndMs by day offset from startDate.
  let baselineCountBeforeOrOnStart = 0;
  let baselineDurationBeforeOrOnStart = 0;
  const dailyAdditions = new Map<number, { count: number; durationSec: number }>();

  for (const cp of checkpoints) {
    if (cp.dayMs !== null && cp.dayMs > effectiveEndMs) continue;

    if (cp.dayMs === null || cp.dayMs <= resolvedStartMs) {
      baselineCountBeforeOrOnStart += 1;
      baselineDurationBeforeOrOnStart += cp.durationSec;
    } else {
      const dayIdx = diffCalendarDays(cp.dayMs, resolvedStartMs);
      const bucket = dailyAdditions.get(dayIdx) ?? { count: 0, durationSec: 0 };
      bucket.count += 1;
      bucket.durationSec += cp.durationSec;
      dailyAdditions.set(dayIdx, bucket);
    }
  }

  const points: PaceSeriesPoint[] = [];
  let cumCount = baselineCountBeforeOrOnStart;
  let cumDurationSec = baselineDurationBeforeOrOnStart;

  if (effectiveEndMs < resolvedStartMs) {
    const actual = unit === 'minutes' ? Math.round(cumDurationSec / 60 / speed) : cumCount;
    const ideal = 0;
    const deviation = roundPaceValue(actual - ideal, unit);
    points.push({
      date: formatCalendarDate(resolvedStartMs),
      dayIndex: 0,
      progressRatio: 0,
      ideal,
      actual,
      deviation,
    });
  } else {
    const seriesStartDay = elapsedDays > MAX_SERIES_DAYS ? elapsedDays - MAX_SERIES_DAYS : 0;
    for (let d = 1; d < seriesStartDay; d += 1) {
      const add = dailyAdditions.get(d);
      if (add) {
        cumCount += add.count;
        cumDurationSec += add.durationSec;
      }
    }

    for (let d = seriesStartDay; d <= elapsedDays; d += 1) {
      if (d > 0) {
        const add = dailyAdditions.get(d);
        if (add) {
          cumCount += add.count;
          cumDurationSec += add.durationSec;
        }
      }

      const dayMs = addCalendarDays(resolvedStartMs, d);
      const progressRatio = axisDays > 0 ? Math.min(1, d / axisDays) : 1;
      const rawIdeal = Math.min(totalTarget, (d + 1) * dailyTarget);
      const ideal = roundPaceValue(rawIdeal, unit);
      const actual = unit === 'minutes' ? Math.round(cumDurationSec / 60 / speed) : cumCount;
      const deviation = roundPaceValue(actual - ideal, unit);

      points.push({
        date: formatCalendarDate(dayMs),
        dayIndex: d,
        progressRatio,
        ideal,
        actual,
        deviation,
      });
    }
  }

  const lastPoint = points[points.length - 1];
  const idealToday =
    effectiveEndMs < resolvedStartMs
      ? 0
      : roundPaceValue(Math.min(totalTarget, (elapsedDays + 1) * dailyTarget), unit);
  const actualToday = lastPoint ? lastPoint.actual : 0;
  const deviation = roundPaceValue(actualToday - idealToday, unit);

  let status: PaceStatus;
  let statusLabel: string;
  if (isCompleted && completionOutcome !== null && daysDelta !== null) {
    status =
      completionOutcome === 'early'
        ? 'completed_early'
        : completionOutcome === 'on_time'
          ? 'completed_on_time'
          : 'completed_late';
    statusLabel = formatCompletedStatusLabel(completionOutcome, daysDelta);
  } else {
    status = deviation > 0 ? 'ahead' : deviation < 0 ? 'behind' : 'on_track';
    statusLabel = formatStatusLabel(deviation, unit);
  }

  return {
    unit,
    hasPlan: true,
    totalVideos,
    completedCount,
    isCompleted,
    completionDate,
    completionOutcome,
    daysDelta,
    totalDaysTaken,
    idealLine: {
      startDate: formatCalendarDate(resolvedStartMs),
      targetDate: formatCalendarDate(resolvedTargetMs),
      totalDays,
      elapsedDays,
      todayProgressRatio,
      targetProgressRatio,
      totalTarget,
      dailyTarget,
    },
    idealToday,
    actualToday,
    deviation,
    status,
    statusLabel,
    points,
  };
}
