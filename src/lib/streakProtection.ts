import type {
  DailyActivityResult,
  StreakProtectionStatus,
  StreakWeekDay,
} from '../types/database';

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

const WEEKDAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function parseIsoDateUtcMs(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

/**
 * Formats an ISO YYYY-MM-DD date as e.g. "Dec 12".
 */
export function formatMonthDay(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null;
  const ms = parseIsoDateUtcMs(isoDate);
  if (ms === null) return null;
  const dt = new Date(ms);
  return `${SHORT_MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

function formatDateListCompact(dates: string[]): string {
  const parsed = dates
    .map((d) => ({ raw: d, ms: parseIsoDateUtcMs(d) }))
    .filter((item): item is { raw: string; ms: number } => item.ms !== null)
    .sort((a, b) => a.ms - b.ms);

  if (parsed.length === 0) return '';

  const MS_PER_DAY = 86_400_000;
  const groups: Array<{ startMs: number; endMs: number }> = [];

  for (const item of parsed) {
    const last = groups[groups.length - 1];
    if (last && item.ms - last.endMs === MS_PER_DAY) {
      last.endMs = item.ms;
    } else if (!last || item.ms !== last.endMs) {
      groups.push({ startMs: item.ms, endMs: item.ms });
    }
  }

  return groups
    .map((g) => {
      const startDate = new Date(g.startMs);
      const startMonth = SHORT_MONTHS[startDate.getUTCMonth()];
      const startDay = startDate.getUTCDate();
      if (g.startMs === g.endMs) {
        return `${startMonth} ${startDay}`;
      }
      const endDate = new Date(g.endMs);
      const endMonth = SHORT_MONTHS[endDate.getUTCMonth()];
      const endDay = endDate.getUTCDate();
      if (startMonth === endMonth && startDate.getUTCFullYear() === endDate.getUTCFullYear()) {
        return `${startMonth} ${startDay}–${endDay}`;
      }
      return `${startMonth} ${startDay}–${endMonth} ${endDay}`;
    })
    .join(', ');
}

/**
 * Formats the dismissible Overview banner copy when `record_daily_activity`
 * applied automatic weekly breaks or earned leave days.
 */
export function formatProtectionBanner(
  result: DailyActivityResult,
  currentStreak: number,
): string | null {
  if (!result || result.protected_days_used <= 0 || result.protected_dates.length === 0) {
    return null;
  }

  const parts: string[] = [];
  if (result.weekly_breaks_used > 0) {
    parts.push(
      `${result.weekly_breaks_used} weekly ${result.weekly_breaks_used === 1 ? 'break' : 'breaks'}`,
    );
  }
  if (result.earned_leave_used > 0) {
    parts.push(
      `${result.earned_leave_used} earned leave ${result.earned_leave_used === 1 ? 'day' : 'days'}`,
    );
  }
  if (parts.length === 0) {
    parts.push(
      `${result.protected_days_used} protected ${result.protected_days_used === 1 ? 'day' : 'days'}`,
    );
  }

  const dateText = formatDateListCompact(result.protected_dates) || result.protected_dates.join(', ');
  const streakCount = result.current_streak > 0 ? result.current_streak : currentStreak;

  return `Streak protected — ${parts.join(' and ')} applied for ${dateText}. Your ${streakCount}-day streak stays intact.`;
}

function collapseWeekdayLabels(labels: string[]): string {
  const indices = labels
    .map((label) => WEEKDAY_ORDER.indexOf(label as (typeof WEEKDAY_ORDER)[number]))
    .filter((idx) => idx >= 0)
    .sort((a, b) => a - b);

  const uniqueIndices = Array.from(new Set(indices));
  if (uniqueIndices.length === 0) return '';

  const runs: Array<{ start: number; end: number }> = [];
  for (const idx of uniqueIndices) {
    const last = runs[runs.length - 1];
    if (last && idx === last.end + 1) {
      last.end = idx;
    } else {
      runs.push({ start: idx, end: idx });
    }
  }

  return runs
    .map((r) => {
      if (r.start === r.end) return WEEKDAY_ORDER[r.start];
      if (r.end - r.start === 1) {
        return `${WEEKDAY_ORDER[r.start]}, ${WEEKDAY_ORDER[r.end]}`;
      }
      return `${WEEKDAY_ORDER[r.start]}–${WEEKDAY_ORDER[r.end]}`;
    })
    .join(', ');
}

/**
 * Formats the compact legend beneath the Mon–Sun week strip inside the popover.
 */
export function formatWeekStripLegend(
  weekDays: StreakWeekDay[],
): { activeText: string; protectedText: string } {
  const activeWeekLabels: string[] = [];
  let hasTodayActive = false;
  const breakLabels: string[] = [];
  const leaveLabels: string[] = [];

  for (const day of weekDays) {
    if (day.state === 'active') {
      activeWeekLabels.push(day.label);
    } else if (day.state === 'today_active') {
      hasTodayActive = true;
    } else if (day.state === 'weekly_break') {
      breakLabels.push(day.label);
    } else if (day.state === 'earned_leave') {
      leaveLabels.push(day.label);
    }
  }

  const collapsedActive = collapseWeekdayLabels(activeWeekLabels);
  const activeTokens: string[] = [];
  if (collapsedActive) activeTokens.push(collapsedActive);
  if (hasTodayActive) activeTokens.push('Today');

  const activeText =
    activeTokens.length > 0 ? `Active (${activeTokens.join(', ')})` : 'No active days yet';

  const protectedParts: string[] = [];
  if (breakLabels.length > 0) {
    protectedParts.push(`Break (${collapseWeekdayLabels(breakLabels) || breakLabels.join(', ')})`);
  }
  if (leaveLabels.length > 0) {
    protectedParts.push(`Leave (${collapseWeekdayLabels(leaveLabels) || leaveLabels.join(', ')})`);
  }

  const protectedText =
    protectedParts.length > 0 ? protectedParts.join(' • ') : 'No breaks used this week';

  return { activeText, protectedText };
}

/**
 * Formats the Earned Leave subtext from the live surplus reported by `get_streak_protection_status`.
 */
export function formatEarnedLeaveSubtext(status: StreakProtectionStatus): string {
  if (status.earned_leave_days <= 0) {
    return 'Stay ahead of pace • Max 3 days';
  }

  const rounded = Math.round(status.surplus_amount * 10) / 10;
  const amountStr = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  const unitLabel =
    status.surplus_unit === 'mins' ? 'mins' : rounded === 1 ? 'lecture' : 'lectures';

  return `From +${amountStr} ${unitLabel} ahead • Max 3 days`;
}
