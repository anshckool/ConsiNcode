import { useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { formatTaskDeadline } from '../services/trackerService';
import type { PrimaryDeadlineInfo, StreakStats, TaskStats } from '../hooks/useTrackerData';
import type { Profile, StreakProtectionStatus, Task } from '../types/database';
import { StreakProtectionPopover } from './StreakProtectionPopover';

export type AppNavRoute =
  | 'overview'
  | 'playlists'
  | 'add-playlist'
  | 'study-plans'
  | 'checklist'
  | 'groups'
  | 'friends'
  | 'profile';

interface AppShellProps {
  activeNav: AppNavRoute;
  onNavigate: (path: string) => void;
  onOpenAddPlaylist: () => void;
  profile: Profile | null;
  streakStats: StreakStats;
  streakProtection: StreakProtectionStatus | null;
  isStreakPopoverOpen: boolean;
  onToggleStreakPopover: () => void;
  onCloseStreakPopover: () => void;
  primaryDeadline: PrimaryDeadlineInfo | null;
  allPlansCompleted: boolean;
  tasks: Task[];
  taskStats: TaskStats;
  onAddTask: (title: string, deadline?: string | Date | null) => Promise<unknown>;
  onToggleTask: (taskId: string) => Promise<void>;
  error: string | null;
  onClearError: () => void;
  children: ReactNode;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function AppShell({
  activeNav,
  onNavigate,
  onOpenAddPlaylist,
  profile,
  streakStats,
  streakProtection,
  isStreakPopoverOpen,
  onToggleStreakPopover,
  onCloseStreakPopover,
  primaryDeadline,
  allPlansCompleted,
  tasks,
  taskStats,
  onAddTask,
  onToggleTask,
  error,
  onClearError,
  children,
}: AppShellProps) {
  const { user, signOut } = useAuth();
  const [goalInput, setGoalInput] = useState('');
  const [isAddingGoal, setIsAddingGoal] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);

  const meta = user?.user_metadata as { full_name?: string; name?: string } | undefined;
  const email = profile?.email ?? user?.email ?? 'student@consincode.dev';
  const displayName =
    profile?.display_name?.trim() ||
    meta?.full_name?.trim() ||
    meta?.name?.trim() ||
    email.split('@')[0] ||
    'Student';

  const activeNavClass =
    'flex items-center gap-gutter-md px-gutter-md py-gutter-sm rounded-md bg-primary-tint text-primary border border-primary transition-colors duration-state-change';
  const inactiveNavClass =
    'flex items-center gap-gutter-md px-gutter-md py-gutter-sm rounded-md text-on-surface-muted hover:text-on-surface hover:bg-surface-elevated transition-colors duration-state-change';

  async function handleGoalSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = goalInput.trim();
    if (!trimmed || isAddingGoal) return;
    setIsAddingGoal(true);
    try {
      await onAddTask(trimmed, 'Today');
      setGoalInput('');
    } catch {
      // Error surfaced via AppShell error banner from useTrackerData.
    } finally {
      setIsAddingGoal(false);
    }
  }

  const overdueOrDueToday = tasks.filter((t) => {
    if (t.is_completed) return false;
    const status = formatTaskDeadline(t.deadline).status;
    return status === 'overdue' || status === 'today';
  });

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Fixed Left Sidebar (240px wide on desktop) */}
      <aside className="w-full lg:w-60 lg:shrink-0 bg-surface border-b lg:border-b-0 lg:border-r border-border flex flex-col justify-between p-gutter-lg gap-gutter-xl lg:min-h-screen">
        <div className="flex flex-col gap-gutter-xl">
          {/* Brand Header */}
          <button
            type="button"
            onClick={() => onNavigate('/overview')}
            className="flex items-center gap-gutter-md px-gutter-xs text-left"
          >
            <div className="w-8 h-8 rounded-md bg-surface-elevated border border-border flex items-center justify-center shrink-0">
              <span
                className="material-symbols-outlined icon-md text-on-surface"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                play_arrow
              </span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-title text-title-md text-on-surface leading-none">
                consiNcode
              </span>
              <span className="font-label text-label-sm text-on-surface-muted mt-1">
                Playlist Learning Tracker
              </span>
            </div>
          </button>

          {/* Upgraded Clickable Streak Block */}
          {(() => {
            const weeklyBreakAvailable = streakProtection?.weekly_break_available ?? true;
            const earnedLeaveDays = streakProtection?.earned_leave_days ?? 0;
            const isProtected = weeklyBreakAvailable || earnedLeaveDays > 0;
            return (
              <button
                id="sidebar-streak-trigger"
                type="button"
                aria-expanded={isStreakPopoverOpen}
                aria-controls="streak-protection-popover"
                onClick={onToggleStreakPopover}
                className="w-full text-left bg-[#1A1A1E] border border-[#242428] hover:border-[#FACC15] rounded-md p-3 flex flex-col gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[#F3F0F2] tabular-nums">
                    {streakStats.currentStreak}-day streak
                  </span>
                  {isProtected ? (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#231B00] border border-[#FACC15] text-[#FACC15]">
                      Protected
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#121214] border border-[#242428] text-[#929093]">
                      At risk
                    </span>
                  )}
                </div>
                <span className="text-[12px] text-[#929093] tabular-nums">
                  {streakStats.totalActiveDays}{' '}
                  {streakStats.totalActiveDays === 1 ? 'day' : 'days'} active total
                </span>
                <div className="pt-1.5 border-t border-[#242428] flex items-center gap-1.5 font-mono text-[12px] tabular-nums">
                  <span className={weeklyBreakAvailable ? 'text-[#FACC15]' : 'text-[#929093]'}>
                    {weeklyBreakAvailable ? '1 break left' : 'Break used'}
                  </span>
                  <span className="text-[#929093]">•</span>
                  <span className={earnedLeaveDays > 0 ? 'text-[#22C55E]' : 'text-[#929093]'}>
                    +{earnedLeaveDays}d leave
                  </span>
                </div>
              </button>
            );
          })()}

          {/* Primary Navigation */}
          <nav aria-label="Main navigation">
            <ul className="flex flex-col gap-gutter-xs">
              <li>
                <a
                  href="/overview"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/overview');
                  }}
                  aria-current={activeNav === 'overview' ? 'page' : undefined}
                  className={activeNav === 'overview' ? activeNavClass : inactiveNavClass}
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    dashboard
                  </span>
                  <span className="font-body text-body-md">Overview</span>
                </a>
              </li>
              <li>
                <a
                  href="/playlists"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/playlists');
                  }}
                  aria-current={activeNav === 'playlists' ? 'page' : undefined}
                  className={activeNav === 'playlists' ? activeNavClass : inactiveNavClass}
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    playlist_play
                  </span>
                  <span className="font-body text-body-md">My Playlists</span>
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenAddPlaylist}
                  aria-current={activeNav === 'add-playlist' ? 'page' : undefined}
                  className={`w-full text-left ${activeNav === 'add-playlist' ? activeNavClass : inactiveNavClass}`}
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    playlist_add
                  </span>
                  <span className="font-body text-body-md">Add Playlist</span>
                </button>
              </li>
              <li>
                <a
                  href="/study-plans"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/study-plans');
                  }}
                  aria-current={activeNav === 'study-plans' ? 'page' : undefined}
                  className={activeNav === 'study-plans' ? activeNavClass : inactiveNavClass}
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    calendar_today
                  </span>
                  <span className="font-body text-body-md">Study Plans</span>
                </a>
              </li>
              <li>
                <a
                  href="/checklist"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/checklist');
                  }}
                  aria-current={activeNav === 'checklist' ? 'page' : undefined}
                  className={activeNav === 'checklist' ? activeNavClass : inactiveNavClass}
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    checklist
                  </span>
                  <span className="font-body text-body-md">Checklist</span>
                </a>
              </li>
              <li>
                <a
                  href="/groups"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/groups');
                  }}
                  aria-current={activeNav === 'groups' ? 'page' : undefined}
                  className={activeNav === 'groups' ? activeNavClass : inactiveNavClass}
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    groups
                  </span>
                  <span className="font-body text-body-md">Groups</span>
                </a>
              </li>
              <li>
                <a
                  href="/friends"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/friends');
                  }}
                  aria-current={activeNav === 'friends' ? 'page' : undefined}
                  className={activeNav === 'friends' ? activeNavClass : inactiveNavClass}
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    person_add
                  </span>
                  <span className="font-body text-body-md">Friends</span>
                </a>
              </li>
              <li>
                <a
                  href="/profile"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/profile');
                  }}
                  aria-current={activeNav === 'profile' ? 'page' : undefined}
                  className={activeNav === 'profile' ? activeNavClass : inactiveNavClass}
                >
                  <span className="material-symbols-outlined icon-md" aria-hidden="true">
                    person
                  </span>
                  <span className="font-body text-body-md">Profile</span>
                </a>
              </li>
            </ul>
          </nav>
        </div>

        {/* Bottom Pinned TODAY'S GOALS Mini-Widget */}
        <section
          aria-label="Today's Goals"
          className="bg-surface-elevated border border-border rounded-md p-gutter-md flex flex-col gap-gutter-md"
        >
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              TODAY&apos;S GOALS
            </span>
            <span className="font-mono text-mono-sm text-primary tabular-nums">
              {taskStats.completed}/{taskStats.total}
            </span>
          </div>
          <form onSubmit={(e) => void handleGoalSubmit(e)} className="flex items-center gap-gutter-sm">
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="Add a goal..."
              aria-label="Add a goal"
              className="flex-1 min-w-0 px-gutter-sm py-gutter-xs bg-background border border-border rounded text-body-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
            />
            <button
              type="submit"
              disabled={isAddingGoal}
              aria-label="Add goal"
              className="w-8 h-8 shrink-0 inline-flex items-center justify-center bg-primary text-on-primary rounded font-label text-label-lg hover:opacity-90 disabled:opacity-50 transition-opacity duration-state-change"
            >
              <span>+</span>
            </button>
          </form>
          {tasks.length === 0 ? (
            <p className="font-body text-body-sm text-on-surface-muted">No goals yet today</p>
          ) : (
            <>
              <ul className="flex flex-col gap-gutter-xs max-h-40 overflow-y-auto">
                {tasks.slice(0, 5).map((task) => (
                  <li key={task.id} className="flex items-center gap-gutter-sm min-w-0">
                    <button
                      type="button"
                      onClick={() => void onToggleTask(task.id)}
                      aria-label={
                        task.is_completed ? `Mark "${task.title}" incomplete` : `Mark "${task.title}" complete`
                      }
                      className={`inline-flex items-center justify-center shrink-0 ${
                        task.is_completed ? 'text-primary' : 'text-on-surface-muted hover:text-on-surface'
                      }`}
                    >
                      <span
                        className="material-symbols-outlined icon-sm"
                        style={task.is_completed ? { fontVariationSettings: "'FILL' 1" } : undefined}
                        aria-hidden="true"
                      >
                        {task.is_completed ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </button>
                    <span
                      className={`font-body text-body-sm truncate ${
                        task.is_completed ? 'line-through text-on-surface-muted' : 'text-on-surface'
                      }`}
                    >
                      {task.title}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="font-body text-body-sm text-on-surface-muted tabular-nums">
                {taskStats.pending === 0
                  ? 'All goals complete'
                  : `${taskStats.pending} remaining today`}
              </p>
            </>
          )}
        </section>
      </aside>

      {/* Main Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Bar */}
        <header className="bg-surface border-b border-border px-page-margin py-gutter-lg flex flex-wrap items-center justify-between gap-gutter-lg">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-md text-on-surface">
              {getTimeGreeting()}, {displayName}
            </h1>
            <p className="font-body text-body-sm text-on-surface-muted">
              {email} · Active Workspace
            </p>
          </div>

          <div className="flex items-center gap-gutter-md relative">
            {/* Mobile Streak Pill */}
            <button
              type="button"
              onClick={onToggleStreakPopover}
              aria-expanded={isStreakPopoverOpen}
              aria-controls="streak-protection-popover"
              aria-label="Open streak protection details"
              className="lg:hidden inline-flex items-center gap-1 px-3 py-1.5 bg-[#1A1A1E] border border-[#242428] hover:border-[#FACC15] rounded-full font-mono text-[12px] text-[#FACC15] tabular-nums transition-colors"
            >
              <span>{streakStats.currentStreak}d</span>
            </button>

            {/* Deadline Countdown Pill */}
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  primaryDeadline
                    ? `/playlist/${encodeURIComponent(primaryDeadline.youtubePlaylistId)}`
                    : '/study-plans',
                )
              }
              role="status"
              className={`inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded-full font-label text-label-md tabular-nums transition-colors duration-state-change ${
                !primaryDeadline && allPlansCompleted
                  ? 'bg-[#1A1A1E] border border-[#22C55E] text-[#22C55E]'
                  : 'bg-surface-elevated border border-border text-on-surface-muted hover:border-border-subtle'
              }`}
            >
              {primaryDeadline ? (
                <span>
                  • {primaryDeadline.title} • {primaryDeadline.targetDateLabel} •{' '}
                  <strong className="text-primary font-semibold">{primaryDeadline.daysLeft}</strong>{' '}
                  {primaryDeadline.daysLeft === 1 ? 'day' : 'days'} left
                </span>
              ) : allPlansCompleted ? (
                <span>• All study plans completed</span>
              ) : (
                <span>• No active study plan</span>
              )}
            </button>

            {/* Minimal Circular Notification Bell Icon */}
            <button
              type="button"
              aria-label="Notifications"
              aria-expanded={showNotifications}
              onClick={() => setShowNotifications((prev) => !prev)}
              className="relative inline-flex items-center justify-center w-9 h-9 bg-surface-elevated text-on-surface-muted border border-border rounded-full transition-colors duration-state-change hover:text-on-surface hover:border-border-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                notifications
              </span>
              {overdueOrDueToday.length > 0 ? (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-primary" />
              ) : null}
            </button>

            {/* Sign Out Button */}
            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => void signOut()}
              className="inline-flex items-center justify-center w-9 h-9 bg-surface-elevated text-on-surface-muted border border-border rounded-full transition-colors duration-state-change hover:text-on-surface hover:border-border-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                logout
              </span>
            </button>

            {showNotifications ? (
              <div className="absolute right-0 top-12 w-72 bg-surface-elevated border border-border rounded-lg p-gutter-md z-30 flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between pb-gutter-xs border-b border-border">
                  <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                    Notifications
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNotifications(false)}
                    className="text-on-surface-muted hover:text-on-surface"
                    aria-label="Close notifications"
                  >
                    <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                      close
                    </span>
                  </button>
                </div>
                {overdueOrDueToday.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-muted">
                    No overdue or due-today tasks.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-gutter-xs">
                    {overdueOrDueToday.slice(0, 4).map((t) => {
                      const dl = formatTaskDeadline(t.deadline);
                      return (
                        <li key={t.id} className="flex items-center justify-between gap-gutter-sm">
                          <span className="font-body text-body-sm text-on-surface truncate">
                            {t.title}
                          </span>
                          <span
                            className={`font-mono text-mono-sm shrink-0 ${
                              dl.status === 'overdue' ? 'text-error' : 'text-primary'
                            }`}
                          >
                            {dl.label}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
        </header>

        {error ? (
          <div
            role="alert"
            className="mx-page-margin mt-gutter-lg bg-surface-elevated border border-error rounded-md px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md"
          >
            <span className="font-body text-body-sm text-on-surface">{error}</span>
            <button
              type="button"
              onClick={onClearError}
              aria-label="Dismiss error"
              className="text-on-surface-muted hover:text-on-surface"
            >
              <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        ) : null}

        {children}
      </div>

      <StreakProtectionPopover
        isOpen={isStreakPopoverOpen}
        onClose={onCloseStreakPopover}
        streakProtection={streakProtection}
      />
    </div>
  );
}
