import { useEffect } from 'react';
import {
  formatEarnedLeaveSubtext,
  formatMonthDay,
  formatWeekStripLegend,
} from '../lib/streakProtection';
import { addLocalDaysYYYYMMDD, getLocalDateYYYYMMDD } from '../services/trackerService';
import type { StreakProtectionStatus, StreakWeekDay, StreakWeekDayState } from '../types/database';

interface StreakProtectionPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  streakProtection: StreakProtectionStatus | null;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function buildFallbackWeekDays(): StreakWeekDay[] {
  const now = new Date();
  const todayStr = getLocalDateYYYYMMDD(now);
  const mondayOffset = (now.getDay() + 6) % 7;
  const mondayStr = addLocalDaysYYYYMMDD(todayStr, -mondayOffset);

  return WEEKDAY_LABELS.map((label, idx) => {
    const dateStr = addLocalDaysYYYYMMDD(mondayStr, idx);
    let state: StreakWeekDayState;
    if (dateStr === todayStr) {
      state = 'today_pending';
    } else if (dateStr > todayStr) {
      state = 'upcoming';
    } else {
      state = 'missed';
    }
    return { date: dateStr, label, state };
  });
}

function getDayChipConfig(state: StreakWeekDayState): {
  className: string;
  symbol: string;
  title: string;
} {
  switch (state) {
    case 'active':
      return {
        className:
          'w-7 h-7 rounded bg-brutal-green text-white border-2 border-brutal-ink inline-flex items-center justify-center font-mono text-[12px] font-bold',
        symbol: 'A',
        title: 'Active',
      };
    case 'today_active':
      return {
        className:
          'w-7 h-7 rounded bg-brutal-green text-white border-2 border-brutal-ink inline-flex items-center justify-center font-mono text-[12px] font-bold',
        symbol: 'T',
        title: 'Today · Active',
      };
    case 'today_pending':
      return {
        className:
          'w-7 h-7 rounded border-2 border-brutal-accent bg-brutal-surface text-brutal-accent inline-flex items-center justify-center font-mono text-[12px] font-bold',
        symbol: 'T',
        title: 'Today · Pending',
      };
    case 'weekly_break':
      return {
        className:
          'w-7 h-7 rounded border-2 border-dashed border-brutal-blue bg-brutal-bg text-brutal-blue inline-flex items-center justify-center font-mono text-[12px] font-bold',
        symbol: 'B',
        title: 'Weekly Break',
      };
    case 'earned_leave':
      return {
        className:
          'w-7 h-7 rounded border-2 border-brutal-green bg-brutal-bg text-brutal-green inline-flex items-center justify-center font-mono text-[12px] font-bold',
        symbol: 'L',
        title: 'Earned Leave',
      };
    case 'missed':
      return {
        className:
          'w-7 h-7 rounded border-2 border-brutal-ink bg-brutal-bg text-brutal-muted inline-flex items-center justify-center font-mono text-[12px]',
        symbol: '–',
        title: 'Missed',
      };
    case 'upcoming':
    default:
      return {
        className:
          'w-7 h-7 rounded border border-brutal-muted/40 bg-brutal-bg text-brutal-muted inline-flex items-center justify-center font-mono text-[12px]',
        symbol: '–',
        title: 'Upcoming',
      };
  }
}

export function StreakProtectionPopover({
  isOpen,
  onClose,
  streakProtection,
}: StreakProtectionPopoverProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const weeklyBreakAvailable = streakProtection?.weekly_break_available ?? true;
  const usedDateLabel = formatMonthDay(streakProtection?.weekly_break_used_date) ?? 'this week';
  const earnedLeaveDays = streakProtection?.earned_leave_days ?? 0;

  const weekDays =
    streakProtection && streakProtection.week_days.length === 7
      ? streakProtection.week_days
      : buildFallbackWeekDays();

  const legend = formatWeekStripLegend(weekDays);
  const earnedLeaveSubtext = streakProtection
    ? formatEarnedLeaveSubtext(streakProtection)
    : 'Stay ahead of pace • Max 3 days';

  return (
    <>
      {/* Flat backdrop: dimmed on mobile, transparent click-away layer on desktop */}
      <div
        className="fixed inset-0 z-30 bg-black/60 lg:bg-transparent"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        id="streak-protection-popover"
        role="dialog"
        aria-modal="true"
        aria-label="Streak Protection Details"
        className="fixed inset-x-0 bottom-0 rounded-t-xl pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:inset-auto lg:right-8 lg:top-20 lg:rounded-md lg:pb-6 z-40 w-full lg:max-w-[380px] brutal-card p-6 flex flex-col gap-4"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b-2 border-brutal-ink">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-brutal-ink">
            STREAK PROTECTION
          </span>
          <button
            id="close-popover-btn"
            type="button"
            onClick={onClose}
            aria-label="Close streak protection popover"
            className="w-7 h-7 inline-flex items-center justify-center rounded border-2 border-brutal-ink bg-brutal-surface text-brutal-ink hover:bg-brutal-bg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
          >
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* 2-Column Protection Status Grid */}
        <div className="grid grid-cols-2 gap-3">
          {/* Box 1: WEEKLY BREAK */}
          <div className="bg-brutal-bg border-2 border-brutal-ink rounded-md p-3 flex flex-col gap-1">
            <span className="font-mono text-[11px] uppercase tracking-wider text-brutal-muted font-semibold">
              WEEKLY BREAK
            </span>
            <span
              className={`font-headline text-[24px] font-bold tabular-nums leading-tight ${
                weeklyBreakAvailable ? 'text-brutal-blue' : 'text-brutal-muted'
              }`}
            >
              {weeklyBreakAvailable ? '1 / 1' : '0 / 1'}
            </span>
            <span className="text-[13px] text-brutal-muted">
              {weeklyBreakAvailable
                ? 'Resets every Monday • Auto-applied'
                : `Used ${usedDateLabel} • Resets Monday`}
            </span>
          </div>

          {/* Box 2: EARNED LEAVE */}
          <div className="bg-brutal-bg border-2 border-brutal-ink rounded-md p-3 flex flex-col gap-1">
            <span className="font-mono text-[11px] uppercase tracking-wider text-brutal-muted font-semibold">
              EARNED LEAVE
            </span>
            <span
              className={`font-headline text-[24px] font-bold tabular-nums leading-tight ${
                earnedLeaveDays > 0 ? 'text-brutal-green' : 'text-brutal-muted'
              }`}
            >
              {earnedLeaveDays} / 3
            </span>
            <span className="text-[13px] text-brutal-muted">{earnedLeaveSubtext}</span>
          </div>
        </div>

        {/* 7-Day Week Strip (Mon–Sun) */}
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-7 gap-1 text-center">
            {weekDays.map((day) => {
              const chip = getDayChipConfig(day.state);
              const isToday = day.state === 'today_active' || day.state === 'today_pending';
              return (
                <div key={day.date || day.label} className="flex flex-col items-center gap-1">
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      isToday ? 'text-brutal-ink' : 'text-brutal-muted'
                    }`}
                  >
                    {day.label}
                  </span>
                  <span className={chip.className} title={chip.title}>
                    {chip.symbol}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-brutal-muted pt-1">
            <span>{legend.activeText}</span>
            <span>{legend.protectedText}</span>
          </div>
        </div>

        {/* Compact Footer Note */}
        <p className="pt-2 border-t-2 border-brutal-ink text-[13px] text-brutal-muted">
          Protected days freeze your streak without inflating active days.
        </p>
      </div>
    </>
  );
}
