import { useState, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { formatTaskDeadline } from '../services/trackerService';
import type { PrimaryDeadlineInfo, StreakStats, TaskStats } from '../hooks/useTrackerData';
import type { Profile, StreakProtectionStatus, Task } from '../types/database';
import { StreakProtectionPopover } from './StreakProtectionPopover';
import { DownloadDesktopButton } from './DownloadDesktopButton';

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
  isOnline?: boolean;
  isSyncing?: boolean;
  pendingSyncCount?: number;
  failedSyncCount?: number;
  syncLastError?: string | null;
  onSyncNow?: () => Promise<unknown> | void;
  needsReauth?: boolean;
  reauthMessage?: string | null;
  onReauth?: () => void;
  onDismissReauth?: () => void;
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
  isOnline = true,
  isSyncing = false,
  pendingSyncCount = 0,
  failedSyncCount = 0,
  syncLastError = null,
  onSyncNow,
  needsReauth = false,
  reauthMessage = null,
  onReauth,
  onDismissReauth,
  children,
}: AppShellProps) {
  const { user, signOut } = useAuth();
  const [showNotifications, setShowNotifications] = useState(false);
  const [showSignOutWarning, setShowSignOutWarning] = useState(false);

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

  const canClickSync = isOnline && !isSyncing && Boolean(onSyncNow);
  let syncPillLabel = 'SYNCED';
  let syncPillClasses =
    'border-success/70 text-success bg-surface hover:bg-surface-elevated cursor-pointer';
  let syncPillTitle = 'All changes synced. Click to sync now.';

  if (isSyncing) {
    syncPillLabel = 'SYNCING...';
    syncPillClasses = 'border-bp-blue text-bp-blue-soft bg-surface-elevated cursor-wait';
    syncPillTitle = 'Syncing local changes...';
  } else if (!isOnline) {
    syncPillLabel = pendingSyncCount > 0 ? `OFFLINE (${pendingSyncCount} PENDING)` : 'OFFLINE';
    syncPillClasses = 'border-amber-500/70 text-amber-300 bg-surface cursor-default';
    syncPillTitle =
      pendingSyncCount > 0
        ? `Offline with ${pendingSyncCount} pending change(s). Will sync when reconnected.`
        : 'Offline mode.';
  } else if (failedSyncCount > 0 || syncLastError) {
    const errCount = failedSyncCount > 0 ? failedSyncCount : 1;
    syncPillLabel = `SYNC ERROR (${errCount})`;
    syncPillClasses =
      'border-red-500 text-red-400 bg-surface hover:bg-surface-elevated cursor-pointer';
    syncPillTitle = syncLastError
      ? `Sync error: ${syncLastError}. Click to retry.`
      : 'Sync error. Click to retry.';
  }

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
              onClick={() => {
                if (pendingSyncCount > 0) {
                  setShowSignOutWarning(true);
                } else {
                  void signOut();
                }
              }}
              className="inline-flex items-center justify-center w-9 h-9 bg-surface text-on-surface bp-btn"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                logout
              </span>
            </button>

            <span className="hidden md:inline-flex items-center px-gutter-md py-gutter-xs bp-pill-blue font-mono text-mono-sm font-semibold uppercase tracking-wide">
              VERIFIED STUDY MODE
            </span>

            <button
              type="button"
              disabled={!canClickSync}
              title={syncPillTitle}
              onClick={() => {
                if (canClickSync) {
                  void onSyncNow?.();
                }
              }}
              className={`inline-flex items-center px-gutter-md py-gutter-xs border font-mono text-mono-sm font-semibold uppercase tracking-wide transition-colors duration-state-change ${syncPillClasses}`}
            >
              {syncPillLabel}
            </button>

            <DownloadDesktopButton variant="sidebar" />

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
        {needsReauth ? (
          <div
            role="alert"
            className="mx-page-margin mt-gutter-lg bp-card-sm px-gutter-lg py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-md border-amber-500/80"
          >
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-mono text-label-sm font-bold uppercase tracking-wider text-amber-300">
                RE-AUTHENTICATION REQUIRED
              </span>
              <span className="font-body text-body-sm text-on-surface">
                {reauthMessage ||
                  'Your session expired while offline. Sign in again to resume syncing your local changes.'}
              </span>
            </div>
            <div className="flex items-center gap-gutter-sm shrink-0">
              {onReauth ? (
                <button
                  type="button"
                  onClick={onReauth}
                  className="px-gutter-md py-gutter-xs rounded bg-bp-blue text-white bp-btn font-mono text-mono-sm font-semibold"
                >
                  Sign in again
                </button>
              ) : null}
              {onDismissReauth ? (
                <button
                  type="button"
                  onClick={onDismissReauth}
                  aria-label="Dismiss re-authentication prompt"
                  className="text-on-surface-muted hover:text-on-surface"
                >
                  <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                    close
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {syncLastError && !error ? (
          <div
            role="alert"
            className="mx-page-margin mt-gutter-lg bp-card-sm px-gutter-lg py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-md border-red-500"
          >
            <span className="font-body text-body-sm font-medium text-red-400">
              Sync error: {syncLastError}
            </span>
            {onSyncNow && isOnline ? (
              <button
                type="button"
                onClick={onSyncNow}
                className="px-gutter-md py-gutter-xs rounded bg-bp-blue text-white bp-btn font-mono text-mono-sm font-semibold"
              >
                Retry Sync
              </button>
            ) : null}
          </div>
        ) : null}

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

      {showSignOutWarning ? (
        <div className="fixed inset-0 z-50 bg-background/75 flex items-center justify-center p-gutter-xl">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="signout-warning-title"
            className="w-full max-w-md bp-card rounded-md flex flex-col"
          >
            <header className="px-gutter-xl py-gutter-lg border-b border-bp-border-soft flex items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined icon-md text-amber-400" aria-hidden="true">
                  warning
                </span>
                <h2
                  id="signout-warning-title"
                  className="font-headline text-headline-md font-bold text-on-surface"
                >
                  Unsynced Changes
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSignOutWarning(false)}
                aria-label="Close sign-out warning"
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface text-on-surface bp-btn"
              >
                <span className="material-symbols-outlined icon-md" aria-hidden="true">
                  close
                </span>
              </button>
            </header>
            <div className="p-gutter-xl flex flex-col gap-gutter-sm">
              <p className="font-body text-body-sm text-on-surface">
                You have {pendingSyncCount} unsynced local change{pendingSyncCount === 1 ? '' : 's'}.
              </p>
              <p className="font-body text-body-sm text-on-surface-muted">
                Your local changes will stay saved for this account and sync the next time you sign in, or you can wait until you are online to sync first.
              </p>
            </div>
            <footer className="px-gutter-xl py-gutter-lg border-t border-bp-border-soft flex items-center justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => setShowSignOutWarning(false)}
                className="px-gutter-lg py-gutter-sm rounded-md bg-surface text-on-surface bp-btn font-mono text-mono-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSignOutWarning(false);
                  void signOut({ force: true });
                }}
                className="px-gutter-lg py-gutter-sm rounded-md bg-bp-blue text-white bp-btn font-mono text-mono-sm font-semibold"
              >
                Sign Out Anyway
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
