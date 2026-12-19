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

const NAV_ITEMS: ReadonlyArray<{ id: AppNavRoute; code: string; label: string; path: string }> = [
  { id: 'overview', code: '01', label: 'OVERVIEW', path: '/overview' },
  { id: 'playlists', code: '02', label: 'PLAYLISTS', path: '/playlists' },
  { id: 'study-plans', code: '03', label: 'STUDY PLANS', path: '/study-plans' },
  { id: 'checklist', code: '04', label: 'CHECKLIST', path: '/checklist' },
  { id: 'groups', code: '05', label: 'GROUPS', path: '/groups' },
  { id: 'friends', code: '06', label: 'FRIENDS', path: '/friends' },
  { id: 'profile', code: '07', label: 'PROFILE', path: '/profile' },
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
    <div className="min-h-screen flex flex-col bp-grid-bg text-on-surface font-body antialiased">
      {/* Top Blueprint Drafting Header */}
      <header className="bg-surface/95 border-b-2 border-bp-blue px-page-margin py-gutter-sm sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-gutter-md">
          {/* Brand */}
          <button
            type="button"
            onClick={() => onNavigate('/overview')}
            className="flex items-center gap-gutter-sm shrink-0 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-bp-blue"
          >
            <div className="w-8 h-8 border border-bp-blue bg-surface-elevated flex items-center justify-center">
              <span className="material-symbols-outlined icon-md text-bp-blue-soft" aria-hidden="true">
                architecture
              </span>
            </div>
            <div className="flex flex-col leading-none">
              <span className="font-headline text-headline-md font-bold text-on-surface tracking-tight">
                consiNcode
              </span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-on-surface-muted mt-0.5">
                PLAYLIST LEARNING TRACKER • DWG-01
              </span>
            </div>
          </button>

          {/* Center Numbered Drafting Tabs */}
          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-gutter-xs">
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
                      ? 'px-gutter-md py-gutter-xs bg-bp-blue text-white border border-bp-blue font-mono text-mono-sm font-semibold uppercase flex items-center gap-1.5'
                      : 'px-gutter-sm py-gutter-xs bg-surface border border-bp-border-soft text-on-surface hover:border-bp-blue hover:text-bp-blue-soft font-mono text-mono-sm uppercase transition-colors duration-state-change'
                  }
                >
                  [{item.code}] {item.label}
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
              className="hidden sm:inline-flex items-center gap-gutter-sm px-gutter-md py-gutter-xs bg-surface bp-pill hover:bg-surface-elevated transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-bp-blue"
            >
              <span className="w-6 h-6 bg-bp-blue text-white font-mono text-mono-sm inline-flex items-center justify-center">
                {initials}
              </span>
              <div className="flex flex-col leading-none text-left">
                <span className="font-label text-label-md font-semibold text-on-surface">
                  {displayName}
                </span>
                <span className="font-mono text-label-sm text-bp-blue-soft tabular-nums">
                  {currentStreak}d STREAK {isProtected ? '· PROTECTED' : ''}
                </span>
              </div>
            </button>

            <button
              type="button"
              aria-label="Notifications"
              onClick={() => setShowNotifications((prev) => !prev)}
              className="relative inline-flex items-center justify-center w-9 h-9 bg-surface text-on-surface bp-btn"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                notifications
              </span>
              {overdueOrDueToday.length > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-600 border border-surface"
                />
              ) : null}
            </button>

            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => void signOut()}
              className="inline-flex items-center justify-center w-9 h-9 bg-surface text-on-surface bp-btn"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                logout
              </span>
            </button>

            <span className="hidden md:inline-flex items-center px-gutter-md py-gutter-xs bp-pill-blue font-mono text-mono-sm font-semibold uppercase tracking-wide">
              VERIFIED STUDY MODE
            </span>

            {showNotifications ? (
              <div className="absolute right-0 top-12 w-72 bp-card p-gutter-md z-40 flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between pb-gutter-xs border-b border-bp-border-soft">
                  <span className="font-mono text-label-sm uppercase tracking-wider text-on-surface font-bold">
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
                            className={`font-mono text-mono-sm shrink-0 font-semibold ${
                              dl.status === 'overdue' ? 'text-red-400' : 'text-primary'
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
            className="mx-page-margin mt-gutter-lg bp-card-sm px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md border-red-500"
          >
            <span className="font-body text-body-sm font-medium text-red-400">{error}</span>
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
