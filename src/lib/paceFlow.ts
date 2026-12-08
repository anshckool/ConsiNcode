/**
 * Pure client-side Pace & Schedule Flow calculation engine.
 * Models the horizontal Ideal Line baseline and daily cumulative Actual Progress branch.
 */

export type PaceDailyMode = 'lectures' | 'time';
export type PaceStatus = 'ahead' | 'on_track' | 'behind';
export type PaceUnit = 'lectures' | 'minutes';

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
    const dayMs = parseUtcDayMs(rawCompletedAt);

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
 * cumulative daily flow series points, and ahead/on_track/behind status.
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

  const todayMs = parseUtcDayMs(input.todayDate) ?? parseUtcDayMs(new Date())!;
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

  const rawStartMs = parseUtcDayMs(plan?.plan_start_date ?? plan?.startDate ?? null);
  const rawTargetMs = parseUtcDayMs(plan?.plan_target_date ?? plan?.targetDate ?? null);

  const hasPlan =
    plan != null &&
    (rawStartMs !== null || rawTargetMs !== null || explicitDailyTarget !== null);

  if (!hasPlan) {
    let actualTotal = 0;
    let actualDurationSec = 0;
    for (const cp of checkpoints) {
      if (cp.dayMs === null || cp.dayMs <= todayMs) {
        actualTotal += 1;
        actualDurationSec += cp.durationSec;
      }
    }
    const actualToday =
      unit === 'minutes' ? Math.round(actualDurationSec / 60 / speed) : actualTotal;
    const todayIso = formatIsoUtcDate(todayMs);

    return {
      unit,
      hasPlan: false,
      idealLine: {
        startDate: todayIso,
        targetDate: todayIso,
        totalDays: 0,
        elapsedDays: 0,
        todayProgressRatio: 0,
        totalTarget,
        dailyTarget: 0,
      },
      idealToday: 0,
      actualToday,
      deviation: 0,
      status: 'on_track',
      statusLabel: 'On track',
      points: [],
    };
  }

  let earliestCheckpointMs: number | null = null;
  for (const cp of checkpoints) {
    if (cp.dayMs !== null && (earliestCheckpointMs === null || cp.dayMs < earliestCheckpointMs)) {
      earliestCheckpointMs = cp.dayMs;
    }
  }

  const estimatedDays =
    explicitDailyTarget !== null && totalTarget > 0
      ? Math.max(1, Math.ceil(totalTarget / explicitDailyTarget))
      : 30;

  let startMs = rawStartMs;
  let targetMs = rawTargetMs;

  if (startMs === null && targetMs !== null) {
    startMs = explicitDailyTarget !== null ? addUtcDays(targetMs, -estimatedDays) : Math.min(todayMs, targetMs);
  } else if (startMs !== null && targetMs === null) {
    targetMs = addUtcDays(startMs, estimatedDays);
  } else if (startMs === null && targetMs === null) {
    startMs = earliestCheckpointMs !== null ? Math.min(earliestCheckpointMs, todayMs) : todayMs;
    targetMs = addUtcDays(startMs, estimatedDays);
  }

  const resolvedStartMs = startMs!;
  const resolvedTargetMs = Math.max(resolvedStartMs, targetMs!);
  const totalDays = Math.max(0, Math.round((resolvedTargetMs - resolvedStartMs) / MS_PER_DAY));
  const elapsedDays = Math.max(0, Math.round((todayMs - resolvedStartMs) / MS_PER_DAY));
  const todayProgressRatio =
    totalDays > 0 ? Math.min(1, Math.max(0, elapsedDays / totalDays)) : todayMs >= resolvedTargetMs ? 1 : 0;

  const dailyTarget =
    explicitDailyTarget ?? (totalDays > 0 ? totalTarget / totalDays : totalTarget);

  // Group checkpoints up to today by day offset from startDate.
  let baselineCountBeforeOrOnStart = 0;
  let baselineDurationBeforeOrOnStart = 0;
  const dailyAdditions = new Map<number, { count: number; durationSec: number }>();

  for (const cp of checkpoints) {
    if (cp.dayMs !== null && cp.dayMs > todayMs) continue;

    if (cp.dayMs === null || cp.dayMs <= resolvedStartMs) {
      baselineCountBeforeOrOnStart += 1;
      baselineDurationBeforeOrOnStart += cp.durationSec;
    } else {
      const dayIdx = Math.round((cp.dayMs - resolvedStartMs) / MS_PER_DAY);
      const bucket = dailyAdditions.get(dayIdx) ?? { count: 0, durationSec: 0 };
      bucket.count += 1;
      bucket.durationSec += cp.durationSec;
      dailyAdditions.set(dayIdx, bucket);
    }
  }

  const points: PaceSeriesPoint[] = [];
  let cumCount = baselineCountBeforeOrOnStart;
  let cumDurationSec = baselineDurationBeforeOrOnStart;

  if (todayMs < resolvedStartMs) {
    const actual = unit === 'minutes' ? Math.round(cumDurationSec / 60 / speed) : cumCount;
    const ideal = 0;
    const deviation = roundPaceValue(actual - ideal, unit);
    points.push({
      date: formatIsoUtcDate(resolvedStartMs),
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

      const dayMs = addUtcDays(resolvedStartMs, d);
      const progressRatio = totalDays > 0 ? Math.min(1, d / totalDays) : 1;
      const rawIdeal = Math.min(totalTarget, d * dailyTarget);
      const ideal = roundPaceValue(rawIdeal, unit);
      const actual = unit === 'minutes' ? Math.round(cumDurationSec / 60 / speed) : cumCount;
      const deviation = roundPaceValue(actual - ideal, unit);

      points.push({
        date: formatIsoUtcDate(dayMs),
        dayIndex: d,
        progressRatio,
        ideal,
        actual,
        deviation,
      });
    }
  }

  const lastPoint = points[points.length - 1];
  const idealToday = roundPaceValue(Math.min(totalTarget, elapsedDays * dailyTarget), unit);
  const actualToday = lastPoint ? lastPoint.actual : 0;
  const deviation = roundPaceValue(actualToday - idealToday, unit);
  const status: PaceStatus =
    deviation > 0 ? 'ahead' : deviation < 0 ? 'behind' : 'on_track';

  return {
    unit,
    hasPlan: true,
    idealLine: {
      startDate: formatIsoUtcDate(resolvedStartMs),
      targetDate: formatIsoUtcDate(resolvedTargetMs),
      totalDays,
      elapsedDays,
      todayProgressRatio,
      totalTarget,
      dailyTarget,
    },
    idealToday,
    actualToday,
    deviation,
    status,
    statusLabel: formatStatusLabel(deviation, unit),
    points,
  };
}
