import { useEffect, useRef } from 'react';
import { formatDuration, formatVerboseDuration } from '../lib/analytics';
import { formatMonthDay } from '../lib/streakProtection';
import type { EnrichedUserPlaylist } from '../hooks/useTrackerData';
import { PaceFlowChart } from '../components/PaceFlowChart';

interface PlaylistWorkspacePageProps {
  youtubePlaylistId: string;
  playlists: EnrichedUserPlaylist[];
  workspaceLoadingId: string | null;
  onLoadWorkspace: (youtubePlaylistId: string) => Promise<unknown>;
  onToggleCheckpoint: (youtubePlaylistId: string, videoId: string) => Promise<void>;
  onChangePlaybackSpeed: (youtubePlaylistId: string, speed: number) => Promise<void>;
  onNavigate: (path: string) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;
const RING_CIRCUMFERENCE = 2 * Math.PI * 34;

export function PlaylistWorkspacePage({
  youtubePlaylistId,
  playlists,
  workspaceLoadingId,
  onLoadWorkspace,
  onToggleCheckpoint,
  onChangePlaybackSpeed,
  onNavigate,
}: PlaylistWorkspacePageProps) {
  const entry = youtubePlaylistId
    ? playlists.find((p) => p.youtubePlaylistId === youtubePlaylistId) ?? null
    : playlists[0] ?? null;
  const targetId = entry?.youtubePlaylistId ?? youtubePlaylistId;
  const requestedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!targetId) return;
    const needsVideos = !entry || (entry.videos.length === 0 && (entry.playlist?.total_videos ?? 1) > 0);
    if (needsVideos && requestedIdRef.current !== targetId) {
      requestedIdRef.current = targetId;
      void onLoadWorkspace(targetId);
    }
  }, [targetId, entry, onLoadWorkspace]);

  if (!entry) {
    return (
      <main className="p-page-margin">
        <section className="brutal-card rounded-md p-section text-center flex flex-col items-center gap-gutter-md">
          <p className="font-body text-body-md text-brutal-muted">
            {workspaceLoadingId === youtubePlaylistId
              ? 'Loading playlist workspace...'
              : 'Playlist not found in your workspace.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/playlists')}
            className="px-gutter-lg py-gutter-sm bg-brutal-accent text-white rounded-md brutal-btn font-mono text-mono-sm font-semibold"
          >
            Back to My Playlists
          </button>
        </section>
      </main>
    );
  }

  const {
    playlist,
    videos,
    completedVideoIds,
    analytics,
    userPlaylist,
    paceFlow,
    todayProgress,
    hasStudyPlan,
  } = entry;

  const pct = analytics.completionPercent;
  const dashOffset = RING_CIRCUMFERENCE * (1 - pct / 100);
  const isCompleted =
    analytics.totalVideos > 0 && analytics.completedCount >= analytics.totalVideos;
  const completedDateLabel = formatMonthDay(paceFlow.completionDate);

  const dailyTargetVal = userPlaylist.plan_daily_target;
  const dailyMode = userPlaylist.plan_daily_mode;
  const todayActual =
    dailyMode === 'time' ? todayProgress.completedMinutes : todayProgress.completedLectures;
  const todayPct =
    dailyTargetVal && dailyTargetVal > 0
      ? Math.min(100, Math.round((todayActual / dailyTargetVal) * 100))
      : 0;
  const isTodayDone = Boolean(dailyTargetVal && todayActual >= dailyTargetVal);

  const requiredPaceLabel = analytics.requiredDailyPace
    ? dailyMode === 'lectures'
      ? (() => {
          const val = Math.ceil(analytics.requiredDailyPace.lecturesPerDay);
          return `${val} ${val === 1 ? 'lecture' : 'lectures'} / day`;
        })()
      : (() => {
          const val = Math.ceil(analytics.requiredDailyPace.minutesPerDay);
          return `${val} ${val === 1 ? 'min' : 'mins'} / day`;
        })()
    : 'Set target date';

  return (
    <main className="p-page-margin grid grid-cols-1 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] gap-gutter-xl items-start">
      {/* Full-Width Pace & Schedule Flow Card */}
      <div className="lg:col-span-2 w-full min-w-0">
        <PaceFlowChart
          paceFlow={paceFlow}
          variant="overview"
          playlistTitle={playlist?.title ?? targetId}
        />
      </div>

      {/* Left Column (~65% width): Single Main Playlist Card */}
      <section
        aria-label="Playlist Checkpoints"
        className="brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-xl"
      >
        {/* Playlist Card Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-gutter-xl pb-gutter-xl border-b-2 border-brutal-ink">
          <div className="flex flex-col gap-gutter-md min-w-0">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-lg font-bold text-brutal-ink text-balance">
                {playlist?.title ?? targetId}
              </h2>
              <p className="font-body text-body-md text-brutal-muted">
                {playlist?.channel_name || 'YouTube'}
              </p>
            </div>

            {/* 3 Brutalist Pill Badges */}
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <span className="inline-flex items-center px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded text-brutal-ink font-mono text-mono-sm font-semibold tabular-nums">
                {analytics.totalVideos} Videos
              </span>
              <span className="inline-flex items-center px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded text-brutal-ink font-mono text-mono-sm font-semibold tabular-nums">
                {formatDuration(analytics.adjustedTotalSec)}
              </span>
              <span className="inline-flex items-center px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded text-brutal-muted font-mono text-mono-sm font-semibold tabular-nums">
                Avg {formatVerboseDuration(analytics.averageVideoSec)}
              </span>
            </div>

            {/* Flat Inline Playback Speed Selector */}
            <div
              className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs"
              role="group"
              aria-label="Playback speed"
            >
              <span className="font-mono text-label-md font-semibold text-brutal-muted mr-gutter-xs">
                Speed:
              </span>
              {SPEED_OPTIONS.map((speed) => {
                const isActive = Math.abs(analytics.playbackSpeed - speed) < 0.01;
                return (
                  <button
                    key={speed}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => void onChangePlaybackSpeed(targetId, speed)}
                    className={`inline-flex items-center justify-center px-gutter-md py-gutter-xs rounded font-mono text-mono-sm font-semibold tabular-nums border-2 transition-colors duration-state-change ${
                      isActive
                        ? 'bg-brutal-accent text-white border-brutal-ink brutal-btn'
                        : 'bg-brutal-surface text-brutal-ink border-brutal-ink hover:bg-brutal-bg'
                    }`}
                  >
                    <span>{speed}x</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Flat Circular Progress Ring */}
          <div
            className="relative w-20 h-20 shrink-0 flex items-center justify-center self-start"
            aria-label={`Playlist completion ${pct}%`}
          >
            <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
              <circle cx="40" cy="40" r="34" fill="none" stroke="#E4E4E7" strokeWidth="6" />
              <circle
                cx="40"
                cy="40"
                r="34"
                fill="none"
                stroke={isCompleted ? '#15803D' : '#1D4ED8'}
                strokeWidth="6"
                strokeLinecap="butt"
                strokeDasharray={RING_CIRCUMFERENCE.toFixed(3)}
                strokeDashoffset={dashOffset.toFixed(3)}
              />
            </svg>
            <span className="absolute font-headline text-headline-md font-bold text-brutal-ink tabular-nums">
              {pct}%
            </span>
          </div>
        </div>

        {/* Checkpoint List */}
        {videos.length === 0 ? (
          <p className="font-body text-body-sm text-brutal-muted py-gutter-lg text-center">
            {workspaceLoadingId === targetId
              ? 'Loading checkpoints...'
              : 'No videos found in this playlist.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-gutter-sm w-full">
            {videos.map((video) => {
              const checked = completedVideoIds.has(video.id);
              const seqLabel = `#${String(video.position).padStart(2, '0')}`;
              const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(
                video.youtube_video_id,
              )}&list=${encodeURIComponent(targetId)}`;

              return (
                <li
                  key={video.id}
                  className={`flex items-center justify-between gap-gutter-lg px-gutter-lg py-gutter-md border-2 rounded-md transition-colors duration-state-change ${
                    checked
                      ? 'bg-brutal-bg border-brutal-green'
                      : 'bg-brutal-surface border-brutal-ink hover:bg-brutal-bg'
                  }`}
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <button
                      type="button"
                      onClick={() => void onToggleCheckpoint(targetId, video.id)}
                      aria-label={
                        checked ? `Mark ${seqLabel} as incomplete` : `Mark ${seqLabel} as complete`
                      }
                      className={`shrink-0 inline-flex items-center justify-center ${
                        checked
                          ? 'text-brutal-green'
                          : 'text-brutal-muted hover:text-brutal-ink'
                      }`}
                    >
                      <span
                        className="material-symbols-outlined icon-lg"
                        style={checked ? { fontVariationSettings: "'FILL' 1" } : undefined}
                        aria-hidden="true"
                      >
                        {checked ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </button>
                    <span
                      className={`font-mono text-mono-sm font-semibold tabular-nums shrink-0 ${
                        checked ? 'text-brutal-green' : 'text-brutal-muted'
                      }`}
                    >
                      {seqLabel}
                    </span>
                    <span
                      className={`font-body text-body-md truncate ${
                        checked ? 'text-brutal-ink font-semibold' : 'text-brutal-ink'
                      }`}
                    >
                      {video.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-gutter-md shrink-0">
                    <span className="font-mono text-mono-sm tabular-nums text-brutal-muted">
                      {formatDuration(video.duration_sec)}
                    </span>
                    <a
                      href={watchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open video ${seqLabel} on YouTube`}
                      className="text-brutal-muted hover:text-brutal-accent transition-colors duration-state-change inline-flex items-center"
                    >
                      <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                        open_in_new
                      </span>
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Right Column (~35% width): Two Stacked Cards */}
      <div className="flex flex-col gap-gutter-xl">
        {/* Top Card: STUDY PLAN */}
        <article className="brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-lg">
          <header className="flex items-center justify-between gap-gutter-md pb-gutter-md border-b-2 border-brutal-ink">
            <div className="flex items-center gap-gutter-sm">
              <h2 className="font-mono text-label-sm font-bold uppercase tracking-wider text-brutal-ink">
                STUDY PLAN
              </h2>
              {isCompleted ? (
                <span className="font-mono text-label-sm font-semibold text-brutal-green">
                  {completedDateLabel ? `Completed on ${completedDateLabel}` : 'Completed'}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onNavigate(`/study-plans?playlist=${encodeURIComponent(targetId)}`)}
              className="font-mono text-mono-sm font-semibold text-brutal-blue hover:underline"
            >
              Upload / Edit Plan
            </button>
          </header>

          {/* Summary Grid */}
          <div className="grid grid-cols-2 gap-gutter-md">
            <div className="bg-brutal-bg border-2 border-brutal-ink rounded-md p-gutter-md flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-brutal-muted">
                Target Timeframe
              </span>
              <span className="font-title text-title-md font-bold text-brutal-ink tabular-nums">
                {hasStudyPlan && paceFlow.idealLine.totalDays > 0
                  ? `${paceFlow.idealLine.totalDays} Days`
                  : analytics.daysRemaining !== null
                    ? `${analytics.daysRemaining} Days`
                    : 'Not set'}
              </span>
            </div>
            <div className="bg-brutal-bg border-2 border-brutal-ink rounded-md p-gutter-md flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-brutal-muted">Daily Mode</span>
              <span className="font-title text-title-md font-bold text-brutal-ink tabular-nums">
                {dailyMode && dailyTargetVal
                  ? dailyMode === 'time'
                    ? `${dailyTargetVal} mins/day`
                    : `${dailyTargetVal} lectures/day`
                  : 'Not set'}
              </span>
            </div>
          </div>

          {/* Two Slim Horizontal Progress Bars */}
          <div className="flex flex-col gap-gutter-lg pt-gutter-xs">
            {/* Checkpoints Completed */}
            <div className="flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-brutal-muted">
                  Checkpoints Completed
                </span>
                <span
                  className={`font-mono text-mono-sm font-semibold tabular-nums ${
                    isCompleted ? 'text-brutal-green' : 'text-brutal-blue'
                  }`}
                >
                  ({analytics.completedCount} / {analytics.totalVideos})
                </span>
              </div>
              <div className="w-full h-2.5 bg-brutal-bg border-2 border-brutal-ink rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${isCompleted ? 'bg-brutal-green' : 'bg-brutal-blue'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            {/* Today's Target */}
            <div className="flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-brutal-muted">
                  Today&apos;s Target
                </span>
                <span
                  className={`font-mono text-mono-sm font-semibold tabular-nums ${
                    isTodayDone ? 'text-brutal-green' : 'text-brutal-accent'
                  }`}
                >
                  {dailyTargetVal
                    ? `(${todayActual} / ${dailyTargetVal}${dailyMode === 'time' ? 'm' : ''})`
                    : `${todayActual} done`}
                </span>
              </div>
              <div className="w-full h-2.5 bg-brutal-bg border-2 border-brutal-ink rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${isTodayDone ? 'bg-brutal-green' : 'bg-brutal-accent'}`}
                  style={{ width: `${todayPct}%` }}
                />
              </div>
            </div>
          </div>
        </article>

        {/* Bottom Card: TIME ANALYSIS */}
        <article className="brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-lg">
          <header className="flex items-center justify-between gap-gutter-md pb-gutter-md border-b-2 border-brutal-ink">
            <h2 className="font-mono text-label-sm font-bold uppercase tracking-wider text-brutal-ink">
              TIME ANALYSIS
            </h2>
            <span className="font-mono text-mono-sm font-semibold text-brutal-blue tabular-nums">
              {analytics.playbackSpeed}x
            </span>
          </header>

          <dl className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-brutal-muted">Total Duration</dt>
              <dd className="font-mono text-mono-md font-semibold text-brutal-ink tabular-nums">
                {formatDuration(analytics.adjustedTotalSec)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-brutal-muted">Time Completed</dt>
              <dd className="font-mono text-mono-md font-semibold text-brutal-ink tabular-nums">
                {formatDuration(analytics.adjustedCompletedSec)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-brutal-muted">Time Remaining</dt>
              <dd className="font-mono text-mono-md font-semibold text-brutal-ink tabular-nums">
                {isCompleted ? '0m' : formatDuration(analytics.adjustedRemainingSec)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-brutal-muted">
                Remaining Checkpoints
              </dt>
              <dd className="font-mono text-mono-md font-semibold text-brutal-ink tabular-nums">
                {isCompleted ? '0 videos' : `${analytics.remainingCount} videos`}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-brutal-muted">Average Video Length</dt>
              <dd className="font-mono text-mono-md font-semibold text-brutal-ink tabular-nums">
                {formatVerboseDuration(analytics.averageVideoSec)}
              </dd>
            </div>
            <div className="pt-gutter-md border-t-2 border-brutal-ink flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-brutal-muted">
                Projected Finish Date
              </dt>
              <dd
                className={`font-mono text-mono-md font-bold tabular-nums ${
                  isCompleted ? 'text-brutal-green' : 'text-brutal-accent'
                }`}
              >
                {isCompleted ? 'Completed' : (analytics.projectedFinishDateLabel ?? 'Set a plan')}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-brutal-muted">Required Daily Pace</dt>
              <dd
                className={`font-mono text-mono-md font-bold tabular-nums ${
                  isCompleted ? 'text-brutal-green' : 'text-brutal-accent'
                }`}
              >
                {isCompleted ? 'Completed' : requiredPaceLabel}
              </dd>
            </div>
          </dl>
        </article>
      </div>
    </main>
  );
}
