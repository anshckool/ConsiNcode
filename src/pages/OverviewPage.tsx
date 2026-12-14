import { useState, type FormEvent } from 'react';
import {
  formatDuration,
  formatShortDate,
  type OverviewKPIs,
} from '../lib/analytics';
import { formatTaskDeadline, getLocalDateYYYYMMDD } from '../services/trackerService';
import type { EnrichedUserPlaylist, TaskStats } from '../hooks/useTrackerData';
import type { Task } from '../types/database';
import { PaceFlowChart } from '../components/PaceFlowChart';

interface OverviewPageProps {
  playlists: EnrichedUserPlaylist[];
  primaryPlaylist: EnrichedUserPlaylist | null;
  overviewKPIs: OverviewKPIs;
  tasks: Task[];
  taskStats: TaskStats;
  onAddTask: (title: string, deadline?: string | Date | null) => Promise<unknown>;
  onToggleTask: (taskId: string) => Promise<void>;
  onNavigate: (path: string) => void;
  onOpenAddPlaylist: () => void;
  protectionNotice: string | null;
  onViewProtectionDetails: () => void;
  onDismissProtectionNotice: () => void;
}

export function OverviewPage({
  playlists,
  primaryPlaylist,
  overviewKPIs,
  tasks,
  taskStats,
  onAddTask,
  onToggleTask,
  onNavigate,
  onOpenAddPlaylist,
  protectionNotice,
  onViewProtectionDetails,
  onDismissProtectionNotice,
}: OverviewPageProps) {
  const [goalInput, setGoalInput] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);

  const defaultOverviewPlaylist =
    (primaryPlaylist?.hasStudyPlan && primaryPlaylist.status !== 'completed'
      ? primaryPlaylist
      : undefined) ??
    playlists.find((p) => p.hasStudyPlan && p.status !== 'completed') ??
    (primaryPlaylist?.hasStudyPlan ? primaryPlaylist : undefined) ??
    playlists.find((p) => p.hasStudyPlan) ??
    primaryPlaylist;

  const activePlaylist =
    (selectedPlaylistId
      ? playlists.find((p) => p.youtubePlaylistId === selectedPlaylistId)
      : undefined) ?? defaultOverviewPlaylist;

  const todayLabel = formatShortDate(getLocalDateYYYYMMDD()) ?? getLocalDateYYYYMMDD();
  const isAllTasksDone = taskStats.total > 0 && taskStats.completed === taskStats.total;

  async function handleCardGoalSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = goalInput.trim();
    if (!trimmed || isAdding) return;
    setIsAdding(true);
    try {
      await onAddTask(trimmed, 'Today');
      setGoalInput('');
    } catch {
      // Error surfaced via AppShell error banner from useTrackerData.
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <main className="p-page-margin flex flex-col gap-gutter-xl">
      {protectionNotice ? (
        <section
          id="streak-protection-banner"
          aria-label="Streak protection status"
          className="bg-[#121214] border border-[#FACC15] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="material-symbols-outlined icon-lg text-[#FACC15] shrink-0"
              aria-hidden="true"
            >
              shield
            </span>
            <p className="text-[13px] text-[#F3F0F2] tabular-nums">{protectionNotice}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              id="banner-view-details-btn"
              type="button"
              onClick={onViewProtectionDetails}
              className="text-[12px] font-medium text-[#FACC15] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
            >
              View details
            </button>
            <button
              id="dismiss-banner-btn"
              type="button"
              aria-label="Dismiss banner"
              onClick={onDismissProtectionNotice}
              className="w-7 h-7 inline-flex items-center justify-center rounded text-[#929093] hover:text-[#F3F0F2] hover:bg-[#1A1A1E]"
            >
              ×
            </button>
          </div>
        </section>
      ) : null}

      {/* Top Row: Asymmetric Split (~72% Left KPI Row, ~28% Right Daily Goals Card) */}
      <section
        aria-label="Key Metrics and Daily Goals"
        className="grid grid-cols-1 xl:grid-cols-[minmax(0,2.57fr)_minmax(0,1fr)] gap-gutter-xl items-start"
      >
        {/* Left (~72%): 6 Equal-Width KPI Stat Cards in One Horizontal Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-gutter-md">
          {/* KPI 1 */}
          <article className="bg-surface border border-border rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-sm">
            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              CHECKPOINTS DONE
            </span>
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-headline text-headline-md text-primary tabular-nums">
                {overviewKPIs.checkpointsDone}
              </span>
              <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
                of {overviewKPIs.totalCheckpoints} videos
              </span>
            </div>
          </article>

          {/* KPI 2 */}
          <article className="bg-surface border border-border rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-sm">
            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              OVERALL PROGRESS
            </span>
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-headline text-headline-md text-primary tabular-nums">
                {overviewKPIs.overallProgress}%
              </span>
              <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
                {overviewKPIs.activePlaylistsCount}{' '}
                {overviewKPIs.activePlaylistsCount === 1 ? 'playlist' : 'playlists'} active
              </span>
            </div>
          </article>

          {/* KPI 3 */}
          <article className="bg-surface border border-border rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-sm">
            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              TIME COMPLETED
            </span>
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-headline text-headline-md text-primary tabular-nums">
                {formatDuration(overviewKPIs.timeCompletedSec)}
              </span>
              <span className="font-body text-body-sm text-on-surface-muted">watched so far</span>
            </div>
          </article>

          {/* KPI 4 */}
          <article className="bg-surface border border-border rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-sm">
            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              TIME REMAINING
            </span>
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-headline text-headline-md text-primary tabular-nums">
                {formatDuration(overviewKPIs.timeRemainingSec)}
              </span>
              <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
                {activePlaylist
                  ? `at ${activePlaylist.analytics.playbackSpeed}x speed`
                  : 'speed adjusted'}
              </span>
            </div>
          </article>

          {/* KPI 5 */}
          <article className="bg-surface border border-border rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-sm">
            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              DAYS REMAINING
            </span>
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-headline text-headline-md text-primary tabular-nums">
                {overviewKPIs.daysRemaining !== null ? overviewKPIs.daysRemaining : '—'}
              </span>
              <span className="font-body text-body-sm text-on-surface-muted truncate">
                {overviewKPIs.nearestTargetDateLabel
                  ? `Target: ${overviewKPIs.nearestTargetDateLabel}`
                  : 'No target set'}
              </span>
            </div>
          </article>

          {/* KPI 6 */}
          <article className="bg-surface border border-border rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-sm">
            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              DAILY TARGET
            </span>
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-headline text-headline-md text-primary tabular-nums truncate">
                {overviewKPIs.dailyTargetLabel}
              </span>
              <span className="font-body text-body-sm text-on-surface-muted">
                {activePlaylist?.userPlaylist.plan_daily_mode === 'time'
                  ? 'daily study goal'
                  : 'study commitment'}
              </span>
            </div>
          </article>
        </div>

        {/* Right (~28%): Daily Goals Card with 1px Yellow Border */}
        <article className="bg-surface border border-primary rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
          <header className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-title text-title-md text-on-surface">Daily Goals</h2>
            <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
              {todayLabel}
            </span>
          </header>

          {/* Slim Progress Bar + done */}
          <div className="flex flex-col gap-gutter-xs">
            <div className="flex items-center justify-between gap-gutter-sm">
              <span className="font-label text-label-md text-on-surface-muted">Progress</span>
              <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                {taskStats.completed} / {taskStats.total} done
              </span>
            </div>
            <div className="w-full h-1.5 bg-surface-elevated border border-border rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${isAllTasksDone ? 'bg-success' : 'bg-primary'}`}
                style={{ width: `${taskStats.completionPercent}%` }}
              />
            </div>
          </div>

          {/* Add Goal Form */}
          <form onSubmit={(e) => void handleCardGoalSubmit(e)} className="flex flex-col gap-gutter-sm">
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="Add a goal..."
              aria-label="Add a daily goal"
              className="w-full px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md text-body-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
            />
            <button
              type="submit"
              disabled={isAdding}
              className="w-full inline-flex items-center justify-center px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-md border border-primary font-label text-label-lg transition-opacity duration-state-change hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span>+ Add Goal</span>
            </button>
          </form>

          {/* Empty State / Goals List */}
          {tasks.length === 0 ? (
            <div className="bg-surface-elevated border border-border rounded-md p-gutter-md text-center">
              <span className="font-body text-body-sm text-on-surface-muted">No goals yet!</span>
            </div>
          ) : (
            <ul className="flex flex-col gap-gutter-xs max-h-56 overflow-y-auto">
              {tasks.map((task) => {
                const dl = formatTaskDeadline(task.deadline);
                return (
                  <li
                    key={task.id}
                    className="flex items-center justify-between gap-gutter-sm px-gutter-sm py-gutter-xs bg-surface-elevated border border-border rounded"
                  >
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <button
                        type="button"
                        onClick={() => void onToggleTask(task.id)}
                        aria-label={
                          task.is_completed
                            ? `Mark "${task.title}" incomplete`
                            : `Mark "${task.title}" complete`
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
                          task.is_completed
                            ? 'line-through text-on-surface-muted'
                            : 'text-on-surface'
                        }`}
                      >
                        {task.title}
                      </span>
                    </div>
                    {task.deadline ? (
                      <span
                        className={`font-mono text-mono-sm shrink-0 ${
                          dl.status === 'overdue'
                            ? 'text-error'
                            : dl.status === 'today'
                              ? 'text-primary'
                              : 'text-on-surface-muted'
                        }`}
                      >
                        {dl.label}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </article>
      </section>

      {/* Pace & Schedule Flow Card */}
      {activePlaylist ? (
        <PaceFlowChart
          paceFlow={activePlaylist.paceFlow}
          variant="overview"
          headerControls={
            playlists.length > 0 ? (
              <select
                aria-label="Select playlist for pace flow"
                value={activePlaylist.youtubePlaylistId}
                onChange={(e) => setSelectedPlaylistId(e.target.value)}
                className="px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface focus:outline-none focus:border-primary max-w-full sm:max-w-xs truncate"
              >
                {playlists.map((p) => (
                  <option key={p.youtubePlaylistId} value={p.youtubePlaylistId}>
                    {p.playlist?.title ?? p.youtubePlaylistId}
                    {p.status === 'completed' ? ' · Completed' : ''}
                  </option>
                ))}
              </select>
            ) : null
          }
        />
      ) : (
        <section
          aria-label="Pace and Schedule Flow"
          className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-md"
        >
          <header className="flex flex-wrap items-center justify-between gap-gutter-md pb-gutter-md border-b border-border">
            <h2 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              PACE FLOW · SACRED TIMELINE
            </h2>
            <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs rounded bg-surface-elevated border border-border text-on-surface-muted tabular-nums">
              NO PLAYLISTS
            </span>
          </header>
          <div className="py-gutter-lg text-center">
            <span className="font-body text-body-sm text-on-surface-muted">
              Import a playlist and set a study plan to visualize Pace Flow.
            </span>
          </div>
        </section>
      )}

      {/* Middle Full-Width Card: PROGRESS SUMMARY */}
      <section
        aria-label="Progress Summary"
        className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg"
      >
        <header className="pb-gutter-md border-b border-border flex items-center justify-between gap-gutter-md">
          <h2 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            PROGRESS SUMMARY
          </h2>
          {playlists.length === 0 ? (
            <button
              type="button"
              onClick={onOpenAddPlaylist}
              className="font-label text-label-md text-primary hover:underline"
            >
              + Add Playlist
            </button>
          ) : null}
        </header>

        {playlists.length === 0 ? (
          <p className="font-body text-body-sm text-on-surface-muted">
            No playlists imported yet. Click &ldquo;+ Add Playlist&rdquo; to start tracking.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-xl">
            {playlists.map((entry) => {
              const pct = entry.analytics.completionPercent;
              const isDone = pct === 100;
              return (
                <button
                  key={entry.youtubePlaylistId}
                  type="button"
                  onClick={() =>
                    onNavigate(`/playlist/${encodeURIComponent(entry.youtubePlaylistId)}`)
                  }
                  className="flex flex-col gap-gutter-sm text-left group"
                >
                  <div className="flex items-center justify-between gap-gutter-md">
                    <span className="font-body text-body-md text-on-surface group-hover:text-primary transition-colors duration-state-change truncate">
                      {entry.playlist?.title ?? entry.youtubePlaylistId}
                    </span>
                    <span
                      className={`font-mono text-mono-md tabular-nums shrink-0 ${
                        isDone ? 'text-success' : 'text-primary'
                      }`}
                    >
                      {pct}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-surface-elevated border border-border rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isDone ? 'bg-success' : 'bg-primary'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Bottom Full-Width Card: PLAYLIST BREAKDOWN */}
      <section
        aria-label="Playlist Breakdown"
        className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg"
      >
        <header className="pb-gutter-md border-b border-border flex items-center justify-between gap-gutter-md">
          <h2 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            PLAYLIST BREAKDOWN
          </h2>
          {activePlaylist ? (
            <span className="font-body text-body-sm text-on-surface-muted truncate">
              {activePlaylist.playlist?.title ?? activePlaylist.youtubePlaylistId}
            </span>
          ) : null}
        </header>

        {!activePlaylist || activePlaylist.breakdownSegments.length === 0 ? (
          <p className="font-body text-body-sm text-on-surface-muted">
            Select or import a playlist to view checkpoint segment progress.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-gutter-xl gap-y-gutter-lg">
            {activePlaylist.breakdownSegments.map((seg) => {
              const isDone = seg.completionPercent === 100;
              return (
                <div key={seg.id} className="flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-gutter-md">
                    <span className="font-body text-body-md text-on-surface truncate">
                      {seg.label}
                    </span>
                    <span
                      className={`font-mono text-mono-sm tabular-nums shrink-0 ${
                        isDone ? 'text-success' : 'text-primary'
                      }`}
                    >
                      {seg.completionPercent}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-surface-elevated border border-border rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isDone ? 'bg-success' : 'bg-primary'}`}
                      style={{ width: `${seg.completionPercent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
