import { useState, type ReactNode } from 'react';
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

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const NAV_ITEMS: ReadonlyArray<{ id: AppNavRoute; label: string; path: string }> = [
  { id: 'overview', label: 'Overview', path: '/overview' },
  { id: 'playlists', label: 'Playlists', path: '/playlists' },
  { id: 'study-plans', label: 'Study Plans', path: '/study-plans' },
  { id: 'checklist', label: 'Checklist', path: '/checklist' },
  { id: 'groups', label: 'Groups', path: '/groups' },
  { id: 'friends', label: 'Friends', path: '/friends' },
  { id: 'profile', label: 'Profile', path: '/profile' },
];

export function AppShell({
  activeNav,
  onNavigate,
  profile,
  streakStats,
  streakProtection,
  isStreakPopoverOpen,
  onToggleStreakPopover,
  onCloseStreakPopover,
  tasks,
  error,
  onClearError,
  children,
}: AppShellProps) {
  const { user, signOut } = useAuth();
  const [showNotifications, setShowNotifications] = useState(false);

  const meta = user?.user_metadata as { full_name?: string; name?: string } | undefined;
  const email = profile?.email ?? user?.email ?? 'student@consincode.dev';
  const displayName =
    profile?.display_name?.trim() ||
    meta?.full_name?.trim() ||
    meta?.name?.trim() ||
    email.split('@')[0] ||
    'Student';

  const initials = getInitials(displayName);
  const currentStreak = streakStats.currentStreak;
  const weeklyBreakAvailable = streakProtection?.weekly_break_available ?? true;
  const earnedLeaveDays = streakProtection?.earned_leave_days ?? 0;
  const isProtected = weeklyBreakAvailable || earnedLeaveDays > 0;

  const overdueOrDueToday = tasks.filter((t) => {
    if (t.is_completed) return false;
    const status = formatTaskDeadline(t.deadline).status;
    return status === 'overdue' || status === 'today';
  });

  return (
    <div className="min-h-screen flex flex-col bg-brutal-bg text-brutal-ink font-body antialiased">
      {/* Top Horizontal Navigation Bar */}
      <header className="bg-brutal-surface border-b-2 border-brutal-ink px-page-margin py-gutter-md sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-gutter-lg">
          {/* Brand */}
          <button
            type="button"
            onClick={() => onNavigate('/overview')}
            className="flex items-center gap-gutter-sm shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent rounded-sm"
          >
            <div className="w-9 h-6 rounded-sm bg-brutal-accent border-2 border-brutal-ink flex items-center justify-center">
              <span
                className="material-symbols-outlined icon-sm text-white"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                play_arrow
              </span>
            </div>
            <span className="font-headline text-headline-md font-bold text-brutal-ink tracking-tight">
              consiNcode
            </span>
          </button>

          {/* Center Horizontal Navigation */}
          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-gutter-xs sm:gap-gutter-sm">
            {NAV_ITEMS.map((item) => {
              const isActive =
                activeNav === item.id || (item.id === 'playlists' && activeNav === 'add-playlist');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  aria-current={isActive ? 'page' : undefined}
                  className={
                    isActive
                      ? 'px-gutter-md py-gutter-xs rounded-md bg-brutal-accent text-white brutal-btn font-label text-label-lg'
                      : 'px-gutter-sm py-gutter-xs rounded-md text-brutal-ink hover:text-brutal-accent font-label text-label-lg transition-colors duration-state-change'
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Right Status Controls */}
          <div className="flex items-center gap-gutter-sm shrink-0 relative">
            <button
              id="sidebar-streak-trigger"
              type="button"
              aria-expanded={isStreakPopoverOpen}
              aria-controls="streak-protection-popover"
              onClick={onToggleStreakPopover}
              className="hidden sm:inline-flex items-center gap-gutter-sm px-gutter-md py-gutter-xs rounded-md bg-brutal-surface brutal-pill hover:bg-brutal-bg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
            >
              <span className="w-6 h-6 rounded-full bg-brutal-ink text-white font-mono text-mono-sm inline-flex items-center justify-center">
                {initials}
              </span>
              <div className="flex flex-col leading-none text-left">
                <span className="font-label text-label-md font-semibold text-brutal-ink">
                  {displayName}
                </span>
                <span className="font-mono text-label-sm text-brutal-accent tabular-nums">
                  {currentStreak}d STREAK {isProtected ? '· PROTECTED' : ''}
                </span>
              </div>
            </button>

            <button
              type="button"
              aria-label="Notifications"
              onClick={() => setShowNotifications((prev) => !prev)}
              className="relative inline-flex items-center justify-center w-9 h-9 bg-brutal-surface text-brutal-ink rounded-md brutal-btn"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                notifications
              </span>
              {overdueOrDueToday.length > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-brutal-accent border border-brutal-ink"
                />
              ) : null}
            </button>

            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => void signOut()}
              className="inline-flex items-center justify-center w-9 h-9 bg-brutal-surface text-brutal-ink rounded-md brutal-btn"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                logout
              </span>
            </button>

            <span className="hidden md:inline-flex items-center px-gutter-md py-gutter-xs rounded-md brutal-pill-blue font-mono text-mono-sm font-semibold uppercase tracking-wide">
              VERIFIED STUDY MODE
            </span>

            {showNotifications ? (
              <div className="absolute right-0 top-12 w-72 brutal-card rounded-md p-gutter-md z-40 flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between pb-gutter-xs border-b-2 border-brutal-ink">
                  <span className="font-mono text-label-sm uppercase tracking-wider text-brutal-ink font-bold">
                    Notifications
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNotifications(false)}
                    className="text-brutal-muted hover:text-brutal-ink"
                    aria-label="Close notifications"
                  >
                    <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                      close
                    </span>
                  </button>
                </div>
                {overdueOrDueToday.length === 0 ? (
                  <p className="font-body text-body-sm text-brutal-muted">
                    No overdue or due-today tasks.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-gutter-xs">
                    {overdueOrDueToday.slice(0, 4).map((t) => {
                      const dl = formatTaskDeadline(t.deadline);
                      return (
                        <li key={t.id} className="flex items-center justify-between gap-gutter-sm">
                          <span className="font-body text-body-sm text-brutal-ink truncate">
                            {t.title}
                          </span>
                          <span
                            className={`font-mono text-mono-sm shrink-0 font-semibold ${
                              dl.status === 'overdue' ? 'text-brutal-accent' : 'text-brutal-amber'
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
        </div>
      </header>

      {/* Main Content Area */}
      <div className="max-w-[1440px] w-full mx-auto flex-1 flex flex-col">
        {error ? (
          <div
            role="alert"
            className="mx-page-margin mt-gutter-lg brutal-card-sm rounded-md px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md border-brutal-accent"
          >
            <span className="font-body text-body-sm font-medium text-brutal-accent">{error}</span>
            <button
              type="button"
              onClick={onClearError}
              aria-label="Dismiss error"
              className="text-brutal-muted hover:text-brutal-ink"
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
