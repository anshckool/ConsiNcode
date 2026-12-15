/**
 * Pure client-side Multi-Member Group Pace Flow calculation engine.
 * Models the dead-center horizontal Ideal Baseline (Group Target or Group Average)
 * and daily cumulative watch-time % deviation branches in local calendar time,
 * with Freeze & Seal behavior upon 100% member completion.
 */

import type {
  GroupPaceFilterMode,
  GroupPaceFlowMember,
  GroupPaceFlowPayload,
} from '../types/social';

export type GroupBaselineMode = 'group_target' | 'group_average';

export type GroupMemberVisibility = 'highlighted' | 'ghost' | 'hidden';

export interface GroupPaceSeriesPoint {
  date: string;
  dayIndex: number;
  progressRatio: number;
  idealPct: number;
  actualPct: number;
  deviationPct: number;
}

export interface GroupMemberFlowSeries {
  memberKey: string;
  rank: number;
  displayName: string;
  isCurrentUser: boolean;
  isAnonymous: boolean;
  videosCompleted: number;
  watchedSec: number;
  currentWatchTimePct: number;
  latestDeviationPct: number;
  currentStreak: number;
  isCompleted: boolean;
  completionDate: string | null;
  visibility: GroupMemberVisibility;
  color: string;
  endNodeColor: string;
  strokeWidth: number;
  baseOpacity: number;
  points: GroupPaceSeriesPoint[];
}

export interface GroupBaselineDay {
  date: string;
  dayIndex: number;
  progressRatio: number;
  idealPct: number;
}

export interface GroupPaceFlowResult {
  baselineMode: GroupBaselineMode;
  startDate: string;
  targetDate: string;
  todayDate: string;
  totalDays: number;
  todayProgressRatio: number;
  targetProgressRatio: number;
  idealTodayPct: number;
  maxAbsDeviationPct: number;
  timelineDays: GroupBaselineDay[];
  members: GroupMemberFlowSeries[];
  visibleMembers: GroupMemberFlowSeries[];
  ghostMembers: GroupMemberFlowSeries[];
  legendMembers: GroupMemberFlowSeries[];
}

const MS_PER_DAY = 86_400_000;
const MAX_SERIES_DAYS = 3650;

export const GROUP_YOU_COLOR = '#FACC15';
export const GROUP_COMPLETED_COLOR = '#22C55E';
export const GROUP_GHOST_COLOR = '#52525B';
export const GROUP_CONTENDER_PALETTE = [
  '#38BDF8',
  '#A78BFA',
  '#94A3B8',
  '#F87171',
  '#FB923C',
] as const;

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

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function formatCalendarDate(dayMs: number): string {
  const d = new Date(dayMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function diffCalendarDays(laterMs: number, earlierMs: number): number {
  return Math.round((laterMs - earlierMs) / MS_PER_DAY);
}

function addCalendarDays(dayMs: number, days: number): number {
  return dayMs + days * MS_PER_DAY;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

interface NormalizedMember {
  raw: GroupPaceFlowMember;
  isCompleted: boolean;
  completionDayMs: number | null;
  completionDate: string | null;
  events: { dayMs: number | null; durationSec: number }[];
}

function normalizeMember(
  member: GroupPaceFlowMember,
  totalVideos: number,
  todayMs: number,
): NormalizedMember {
  let maxDayMs: number | null = null;
  const events: { dayMs: number | null; durationSec: number }[] = [];

  for (const ev of member.completions ?? []) {
    const dayMs = parseLocalDayMs(ev.completed_at);
    const durationSec =
      typeof ev.duration_sec === 'number' && Number.isFinite(ev.duration_sec) && ev.duration_sec >= 0
        ? ev.duration_sec
        : 0;

    if (dayMs !== null && (maxDayMs === null || dayMs > maxDayMs)) {
      maxDayMs = dayMs;
    }
    events.push({ dayMs, durationSec });
  }

  const isCompleted =
    (totalVideos > 0 && member.videos_completed >= totalVideos) ||
    Number(member.watch_time_pct) >= 100;

  const rawCompletionDayMs = isCompleted ? (maxDayMs ?? todayMs) : null;
  const clampedCompletionDayMs =
    rawCompletionDayMs !== null ? Math.min(rawCompletionDayMs, todayMs) : null;

  return {
    raw: member,
    isCompleted,
    completionDayMs: clampedCompletionDayMs,
    completionDate:
      clampedCompletionDayMs !== null ? formatCalendarDate(clampedCompletionDayMs) : null,
    events,
  };
}

function computeActualPct(
  watchedSec: number,
  completedEventsCount: number,
  totalDurationSec: number,
  totalVideos: number,
): number {
  if (totalDurationSec > 0) {
    return round1(clampPct((watchedSec / totalDurationSec) * 100));
  }
  if (totalVideos > 0) {
    return round1(clampPct((completedEventsCount / totalVideos) * 100));
  }
  return 0;
}

export function calculateGroupPaceFlow(
  payload: GroupPaceFlowPayload,
  filterMode: GroupPaceFilterMode = 'top5',
  todayDate?: Date | string,
): GroupPaceFlowResult {
  const todayMs = parseLocalDayMs(todayDate) ?? parseLocalDayMs(new Date())!;
  const todayIso = formatCalendarDate(todayMs);

  const totalVideos = Math.max(0, Math.floor(payload.total_videos || 0));
  const totalDurationSec =
    typeof payload.total_duration_sec === 'number' &&
    Number.isFinite(payload.total_duration_sec) &&
    payload.total_duration_sec > 0
      ? payload.total_duration_sec
      : 0;

  const sortedRawMembers = [...(payload.members ?? [])].sort((a, b) => a.rank - b.rank);
  const normalizedMembers = sortedRawMembers.map((m) =>
    normalizeMember(m, totalVideos, todayMs),
  );

  let earliestCompletionMs: number | null = null;
  for (const m of normalizedMembers) {
    for (const ev of m.events) {
      if (ev.dayMs !== null && (earliestCompletionMs === null || ev.dayMs < earliestCompletionMs)) {
        earliestCompletionMs = ev.dayMs;
      }
    }
  }

  const parsedTargetStartMs = parseLocalDayMs(payload.target_start_date);
  const parsedTargetEndMs = parseLocalDayMs(payload.target_end_date);
  const hasGroupTarget =
    parsedTargetStartMs !== null &&
    parsedTargetEndMs !== null &&
    parsedTargetEndMs >= parsedTargetStartMs;

  const baselineMode: GroupBaselineMode = hasGroupTarget ? 'group_target' : 'group_average';

  let startMs: number;
  let targetMs: number;

  if (hasGroupTarget) {
    startMs = parsedTargetStartMs!;
    targetMs = parsedTargetEndMs!;
  } else {
    const createdDayMs = parseLocalDayMs(payload.created_at) ?? todayMs;
    const rawStartMs = earliestCompletionMs !== null ? Math.min(earliestCompletionMs, createdDayMs) : createdDayMs;
    startMs = Math.min(rawStartMs, todayMs);
    targetMs = todayMs;
  }

  const axisEndMs = hasGroupTarget ? Math.max(targetMs, todayMs) : Math.max(startMs, todayMs);
  const totalGoalDays = Math.max(0, diffCalendarDays(targetMs, startMs));
  const axisTotalDays = Math.max(0, diffCalendarDays(axisEndMs, startMs));

  const effectiveTodayMs = Math.max(startMs, todayMs);
  const elapsedToTodayDays = Math.max(0, diffCalendarDays(effectiveTodayMs, startMs));
  const seriesStartDay =
    elapsedToTodayDays > MAX_SERIES_DAYS ? elapsedToTodayDays - MAX_SERIES_DAYS : 0;

  const targetProgressRatio =
    axisTotalDays > 0 ? Math.min(1, Math.max(0, totalGoalDays / axisTotalDays)) : 1;
  const todayProgressRatio =
    todayMs <= startMs
      ? 0
      : axisTotalDays > 0
        ? Math.min(1, Math.max(0, diffCalendarDays(todayMs, startMs) / axisTotalDays))
        : 1;

  // Build daily cumulative watch_time_pct matrix across all members from startMs..todayMs
  const dailyMemberPctByMemberIdx: number[][] = normalizedMembers.map(() => []);
  const timelineDays: GroupBaselineDay[] = [];

  // Per-member daily addition buckets keyed by dayOffset from startMs
  const memberDailyAdditions = normalizedMembers.map((m) => {
    let baseSec = 0;
    let baseCount = 0;
    const byOffset = new Map<number, { count: number; sec: number }>();

    for (const ev of m.events) {
      if (ev.dayMs === null || ev.dayMs <= startMs) {
        baseSec += ev.durationSec;
        baseCount += 1;
      } else if (ev.dayMs <= effectiveTodayMs) {
        const offset = diffCalendarDays(ev.dayMs, startMs);
        const bucket = byOffset.get(offset) ?? { count: 0, sec: 0 };
        bucket.count += 1;
        bucket.sec += ev.durationSec;
        byOffset.set(offset, bucket);
      }
    }

    return { baseSec, baseCount, byOffset };
  });

  const runningSec = memberDailyAdditions.map((a) => a.baseSec);
  const runningCount = memberDailyAdditions.map((a) => a.baseCount);

  for (let d = 1; d < seriesStartDay; d += 1) {
    for (let i = 0; i < normalizedMembers.length; i += 1) {
      const add = memberDailyAdditions[i].byOffset.get(d);
      if (add) {
        runningSec[i] += add.sec;
        runningCount[i] += add.count;
      }
    }
  }

  for (let d = seriesStartDay; d <= elapsedToTodayDays; d += 1) {
    const dayMs = addCalendarDays(startMs, d);

    for (let i = 0; i < normalizedMembers.length; i += 1) {
      if (d > 0) {
        const add = memberDailyAdditions[i].byOffset.get(d);
        if (add) {
          runningSec[i] += add.sec;
          runningCount[i] += add.count;
        }
      }

      const member = normalizedMembers[i];
      let pct = computeActualPct(
        runningSec[i],
        runningCount[i],
        totalDurationSec,
        totalVideos,
      );
      if (
        member.isCompleted &&
        member.completionDayMs !== null &&
        dayMs >= member.completionDayMs
      ) {
        pct = 100;
      }
      dailyMemberPctByMemberIdx[i].push(pct);
    }

    let idealPct: number;
    if (baselineMode === 'group_target') {
      if (todayMs < startMs && d === 0) {
        idealPct = 0;
      } else if (totalGoalDays === 0) {
        idealPct = dayMs >= targetMs ? 100 : 0;
      } else {
        idealPct = round1(Math.min(100, Math.max(0, (d / totalGoalDays) * 100)));
      }
    } else {
      const count = normalizedMembers.length;
      if (count === 0) {
        idealPct = 0;
      } else {
        const sumPct = dailyMemberPctByMemberIdx.reduce(
          (acc, series) => acc + (series[series.length - 1] ?? 0),
          0,
        );
        idealPct = round1(sumPct / count);
      }
    }

    const progressRatio =
      todayMs <= startMs
        ? 0
        : axisTotalDays > 0
          ? Math.min(1, Math.max(0, d / axisTotalDays))
          : 1;

    timelineDays.push({
      date: formatCalendarDate(dayMs),
      dayIndex: d,
      progressRatio,
      idealPct,
    });
  }

  // Determine highlighted vs ghost vs hidden members according to filterMode
  const hasCurrentUser = normalizedMembers.some((m) => m.raw.is_current_user);
  const currentUserIsLeader = normalizedMembers.some(
    (m) => m.raw.is_current_user && m.raw.rank === 1,
  );
  const duelTargetRank = hasCurrentUser ? (currentUserIsLeader ? 2 : 1) : 1;

  let contenderColorIdx = 0;
  let maxAbsDeviationPct = 25;

  const builtMembers: GroupMemberFlowSeries[] = normalizedMembers.map((norm, memberIdx) => {
    const raw = norm.raw;
    let visibility: GroupMemberVisibility;

    if (filterMode === 'all') {
      visibility = 'highlighted';
    } else if (filterMode === 'vs_leader') {
      const keepInDuel =
        raw.is_current_user ||
        raw.rank === duelTargetRank ||
        (!hasCurrentUser && raw.rank <= 2);
      visibility = keepInDuel ? 'highlighted' : 'hidden';
    } else {
      // 'top5': highlight top 5 ranked + always include current user
      visibility = raw.rank <= 5 || raw.is_current_user ? 'highlighted' : 'ghost';
    }

    let color: string;
    let endNodeColor: string;
    let strokeWidth: number;
    let baseOpacity: number;

    if (raw.is_current_user) {
      color = GROUP_YOU_COLOR;
      endNodeColor = norm.isCompleted ? GROUP_COMPLETED_COLOR : GROUP_YOU_COLOR;
      strokeWidth = 2.5;
      baseOpacity = 1;
    } else if (visibility === 'highlighted') {
      if (norm.isCompleted) {
        color = GROUP_COMPLETED_COLOR;
        endNodeColor = GROUP_COMPLETED_COLOR;
        strokeWidth = 2;
      } else {
        color = GROUP_CONTENDER_PALETTE[contenderColorIdx % GROUP_CONTENDER_PALETTE.length];
        contenderColorIdx += 1;
        endNodeColor = color;
        strokeWidth = raw.rank <= 2 ? 1.75 : 1.5;
      }
      baseOpacity = 1;
    } else {
      color = GROUP_GHOST_COLOR;
      endNodeColor = norm.isCompleted ? GROUP_COMPLETED_COLOR : GROUP_GHOST_COLOR;
      strokeWidth = 1.25;
      baseOpacity = visibility === 'ghost' ? 0.3 : 0;
    }

    const freezeCutoffMs =
      norm.isCompleted && norm.completionDayMs !== null
        ? Math.max(startMs, norm.completionDayMs)
        : null;

    const points: GroupPaceSeriesPoint[] = [];
    for (let t = 0; t < timelineDays.length; t += 1) {
      const day = timelineDays[t];
      const dayMs = addCalendarDays(startMs, day.dayIndex);

      if (freezeCutoffMs !== null && dayMs > freezeCutoffMs && points.length > 0) {
        break;
      }

      const rawActual = dailyMemberPctByMemberIdx[memberIdx][t] ?? 0;
      const actualPct =
        freezeCutoffMs !== null && dayMs >= freezeCutoffMs ? 100 : rawActual;
      const deviationPct = round1(actualPct - day.idealPct);

      if (visibility !== 'hidden') {
        maxAbsDeviationPct = Math.max(maxAbsDeviationPct, Math.abs(deviationPct));
      }

      points.push({
        date: day.date,
        dayIndex: day.dayIndex,
        progressRatio: day.progressRatio,
        idealPct: day.idealPct,
        actualPct,
        deviationPct,
      });
    }

    const lastPoint = points[points.length - 1] ?? null;
    const currentWatchTimePct = norm.isCompleted
      ? 100
      : round1(Number(raw.watch_time_pct ?? lastPoint?.actualPct ?? 0));
    const latestDeviationPct = lastPoint
      ? lastPoint.deviationPct
      : round1(currentWatchTimePct - (timelineDays[timelineDays.length - 1]?.idealPct ?? 0));

    return {
      memberKey: raw.member_key,
      rank: raw.rank,
      displayName: raw.display_name,
      isCurrentUser: raw.is_current_user,
      isAnonymous: raw.is_anonymous,
      videosCompleted: raw.videos_completed,
      watchedSec: raw.watched_sec,
      currentWatchTimePct,
      latestDeviationPct,
      currentStreak: raw.current_streak,
      isCompleted: norm.isCompleted,
      completionDate: norm.completionDate,
      visibility,
      color,
      endNodeColor,
      strokeWidth,
      baseOpacity,
      points,
    };
  });

  const ghostMembers = builtMembers.filter((m) => m.visibility === 'ghost');
  const visibleMembers = builtMembers.filter((m) => m.visibility !== 'hidden');
  const legendMembers = builtMembers.filter((m) => m.visibility === 'highlighted');
  const idealTodayPct = timelineDays[timelineDays.length - 1]?.idealPct ?? 0;

  return {
    baselineMode,
    startDate: formatCalendarDate(startMs),
    targetDate: formatCalendarDate(targetMs),
    todayDate: todayIso,
    totalDays: totalGoalDays,
    todayProgressRatio,
    targetProgressRatio,
    idealTodayPct,
    maxAbsDeviationPct: Math.ceil(maxAbsDeviationPct),
    timelineDays,
    members: builtMembers,
    visibleMembers,
    ghostMembers,
    legendMembers,
  };
}
