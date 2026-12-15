import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDuration, formatVerboseDuration } from '../lib/analytics';
import { formatMonthDay } from '../lib/streakProtection';
import type { EnrichedUserPlaylist } from '../hooks/useTrackerData';
import type { WatchHeartbeatPayload } from '../lib/watchTracker';
import type { UserCheckpoint, WatchHeartbeatResult } from '../types/database';
import { PaceFlowChart } from '../components/PaceFlowChart';
import { YouTubeWatchPlayer } from '../components/YouTubeWatchPlayer';

interface PlaylistWorkspacePageProps {
  youtubePlaylistId: string;
  playlists: EnrichedUserPlaylist[];
  checkpoints: UserCheckpoint[];
  groupLockedPlaylistIds: Set<string>;
  workspaceLoadingId: string | null;
  onLoadWorkspace: (youtubePlaylistId: string) => Promise<unknown>;
  onToggleCheckpoint: (youtubePlaylistId: string, videoId: string) => Promise<void>;
  onSendWatchHeartbeat: (
    youtubePlaylistId: string,
    videoId: string,
    payload: WatchHeartbeatPayload,
  ) => Promise<WatchHeartbeatResult | null>;
  onChangePlaybackSpeed: (youtubePlaylistId: string, speed: number) => Promise<void>;
  onNavigate: (path: string) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;
const RING_CIRCUMFERENCE = 2 * Math.PI * 34;

export function PlaylistWorkspacePage({
  youtubePlaylistId,
  playlists,
  checkpoints,
  groupLockedPlaylistIds,
  workspaceLoadingId,
  onLoadWorkspace,
  onToggleCheckpoint,
  onSendWatchHeartbeat,
  onChangePlaybackSpeed,
  onNavigate,
}: PlaylistWorkspacePageProps) {
  const entry = youtubePlaylistId
    ? playlists.find((p) => p.youtubePlaylistId === youtubePlaylistId) ?? null
    : playlists[0] ?? null;
  const targetId = entry?.youtubePlaylistId ?? youtubePlaylistId;
  const requestedIdRef = useRef<string | null>(null);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);

  useEffect(() => {
    setActiveVideoId(null);
  }, [targetId]);

  const checkpointByVideoId = useMemo(() => {
    const map = new Map<string, UserCheckpoint>();
    for (const cp of checkpoints) {
      if (cp.youtube_playlist_id === targetId) {
        map.set(cp.video_id, cp);
      }
    }
    return map;
  }, [checkpoints, targetId]);

  const isGroupLocked = groupLockedPlaylistIds.has(targetId);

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
        <section className="bg-surface border border-border rounded-lg p-section text-center flex flex-col items-center gap-gutter-md">
          <p className="font-body text-body-md text-on-surface-muted">
            {workspaceLoadingId === youtubePlaylistId
              ? 'Loading playlist workspace...'
              : 'Playlist not found in your workspace.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/playlists')}
            className="px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-md border border-primary font-label text-label-lg"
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
        className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-xl"
      >
        {(() => {
          const activeVideo = activeVideoId
            ? videos.find((v) => v.id === activeVideoId) ?? null
            : null;
          if (!activeVideo) return null;
          return (
            <YouTubeWatchPlayer
              youtubePlaylistId={targetId}
              video={activeVideo}
              checkpoint={checkpointByVideoId.get(activeVideo.id)}
              playbackSpeed={userPlaylist.playback_speed}
              onSendHeartbeat={onSendWatchHeartbeat}
              onClose={() => setActiveVideoId(null)}
            />
          );
        })()}

        {/* Playlist Card Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-gutter-xl pb-gutter-xl border-b border-border">
          <div className="flex flex-col gap-gutter-md min-w-0">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-lg text-on-surface text-balance">
                {playlist?.title ?? targetId}
              </h2>
              <p className="font-body text-body-md text-on-surface-muted">
                {playlist?.channel_name || 'YouTube'}
              </p>
            </div>

            {/* 3 Subtle Dark Pill Badges */}
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <span className="inline-flex items-center px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded text-on-surface-muted font-mono text-mono-sm tabular-nums">
                {analytics.totalVideos} Videos
              </span>
              <span className="inline-flex items-center px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded text-on-surface-muted font-mono text-mono-sm tabular-nums">
                {formatDuration(analytics.adjustedTotalSec)}
              </span>
              <span className="inline-flex items-center px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded text-on-surface-muted font-mono text-mono-sm tabular-nums">
                Avg {formatVerboseDuration(analytics.averageVideoSec)}
              </span>
            </div>

            {/* Flat Inline Playback Speed Selector */}
            <div
              className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs"
              role="group"
              aria-label="Playback speed"
            >
              <span className="font-label text-label-md text-on-surface-muted mr-gutter-xs">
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
                    className={`inline-flex items-center justify-center px-gutter-md py-gutter-xs rounded font-mono text-mono-sm tabular-nums border transition-colors duration-state-change ${
                      isActive
                        ? 'bg-primary-tint text-primary border-primary'
                        : 'bg-surface-elevated text-on-surface-muted border-border hover:text-on-surface hover:border-border-subtle'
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
              <circle cx="40" cy="40" r="34" fill="none" stroke="#242428" strokeWidth="6" />
              <circle
                cx="40"
                cy="40"
                r="34"
                fill="none"
                stroke={isCompleted ? '#22C55E' : '#FACC15'}
                strokeWidth="6"
                strokeLinecap="butt"
                strokeDasharray={RING_CIRCUMFERENCE.toFixed(3)}
                strokeDashoffset={dashOffset.toFixed(3)}
              />
            </svg>
            <span className="absolute font-headline text-headline-md text-on-surface tabular-nums">
              {pct}%
            </span>
          </div>
        </div>

        {/* Group Verification Strip */}
        {isGroupLocked && (
          <div className="flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <span
                className="material-symbols-outlined icon-sm text-primary shrink-0"
                aria-hidden="true"
              >
                verified_user
              </span>
              <span className="font-body text-body-sm text-on-surface-muted">
                Study Group Verification Active — videos auto-check at 85% watched in-app.
              </span>
            </div>
          </div>
        )}

        {/* Checkpoint List */}
        {videos.length === 0 ? (
          <p className="font-body text-body-sm text-on-surface-muted py-gutter-lg text-center">
            {workspaceLoadingId === targetId
              ? 'Loading checkpoints...'
              : 'No videos found in this playlist.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-gutter-sm w-full">
            {videos.map((video) => {
              const cp = checkpointByVideoId.get(video.id);
              const checked = completedVideoIds.has(video.id) || Boolean(cp?.is_completed);
              const isVerified = Boolean(cp?.is_verified);
              const verifiedWatchedSec = cp?.verified_watched_sec ?? 0;
              const watchPct =
                video.duration_sec > 0
                  ? Math.min(100, Math.round((verifiedWatchedSec / video.duration_sec) * 100))
                  : 0;
              const isPlaying = activeVideoId === video.id;
              const seqLabel = `#${String(video.position).padStart(2, '0')}`;
              const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(
                video.youtube_video_id,
              )}&list=${encodeURIComponent(targetId)}`;

              const rowBorderClass = isPlaying
                ? 'bg-surface-elevated border-primary'
                : checked && isVerified
                  ? 'bg-surface-elevated border-success/40'
                  : checked
                    ? 'bg-primary-tint border-primary'
                    : 'bg-surface border-border hover:border-border-subtle';

              return (
                <li
                  key={video.id}
                  onClick={() => {
                    if (!checked && isGroupLocked) {
                      setActiveVideoId(video.id);
                    }
                  }}
                  className={`flex items-center justify-between gap-gutter-lg px-gutter-lg py-gutter-md border rounded-md transition-colors duration-state-change ${rowBorderClass} ${
                    !checked && isGroupLocked ? 'cursor-pointer' : ''
                  }`}
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    {!checked && isGroupLocked ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveVideoId(video.id);
                        }}
                        aria-label={`Watch ${seqLabel} in-app to auto-check`}
                        title="Group playlist — watch 85% in-app to auto-check"
                        className="shrink-0 inline-flex items-center justify-center text-on-surface-muted hover:text-primary transition-colors"
                      >
                        <span className="material-symbols-outlined icon-lg" aria-hidden="true">
                          play_circle
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onToggleCheckpoint(targetId, video.id);
                        }}
                        aria-label={
                          checked ? `Mark ${seqLabel} as incomplete` : `Mark ${seqLabel} as complete`
                        }
                        className={`shrink-0 inline-flex items-center justify-center ${
                          checked && isVerified
                            ? 'text-success'
                            : checked
                              ? 'text-primary'
                              : 'text-on-surface-muted hover:text-on-surface'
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
                    )}
                    <span
                      className={`font-mono text-mono-sm tabular-nums shrink-0 ${
                        checked && isVerified
                          ? 'text-success'
                          : checked
                            ? 'text-primary'
                            : 'text-on-surface-muted'
                      }`}
                    >
                      {seqLabel}
                    </span>
                    <div className="min-w-0 flex flex-col">
                      <span
                        className={`font-body text-body-md truncate ${
                          checked ? 'text-on-surface' : 'text-on-surface-muted'
                        }`}
                      >
                        {video.title}
                      </span>
                      {!checked && isGroupLocked && (
                        <span className="font-body text-label-sm text-on-surface-muted">
                          Group playlist — watch 85% in-app to auto-check
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-gutter-sm shrink-0">
                    {checked && isVerified ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded border border-success/40 bg-surface text-success font-mono text-label-sm">
                        Verified
                      </span>
                    ) : checked ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded border border-border bg-surface-elevated text-on-surface-muted font-mono text-label-sm">
                        Manual
                      </span>
                    ) : verifiedWatchedSec > 0 ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded border border-border bg-surface-elevated text-on-surface-muted font-mono text-label-sm tabular-nums">
                        {watchPct}%
                      </span>
                    ) : null}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveVideoId(isPlaying ? null : video.id);
                      }}
                      aria-label={isPlaying ? `Close player for ${seqLabel}` : `Play ${seqLabel} in-app`}
                      className={`inline-flex items-center justify-center px-2 py-1 rounded border text-label-md font-body transition-colors ${
                        isPlaying
                          ? 'border-primary bg-primary-tint text-primary'
                          : 'border-border bg-surface-elevated text-on-surface-muted hover:text-on-surface hover:border-border-subtle'
                      }`}
                    >
                      <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                        {isPlaying ? 'pause' : 'play_arrow'}
                      </span>
                    </button>

                    <span className="font-mono text-mono-sm tabular-nums text-on-surface-muted">
                      {formatDuration(video.duration_sec)}
                    </span>
                    <a
                      href={watchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Open video ${seqLabel} on YouTube`}
                      className="text-on-surface-muted hover:text-primary transition-colors duration-state-change inline-flex items-center"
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
        <article className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg">
          <header className="flex items-center justify-between gap-gutter-md pb-gutter-md border-b border-border">
            <div className="flex items-center gap-gutter-sm">
              <h2 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                STUDY PLAN
              </h2>
              {isCompleted ? (
                <span className="font-label text-label-sm text-[#22C55E]">
                  {completedDateLabel ? `Completed on ${completedDateLabel}` : 'Completed'}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onNavigate(`/study-plans?playlist=${encodeURIComponent(targetId)}`)}
              className="font-label text-label-md text-on-surface-muted hover:text-primary transition-colors duration-state-change"
            >
              Upload / Edit Plan
            </button>
          </header>

          {/* Summary Grid */}
          <div className="grid grid-cols-2 gap-gutter-md">
            <div className="bg-surface-elevated border border-border rounded-md p-gutter-md flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface-muted">
                Target Timeframe
              </span>
              <span className="font-title text-title-md text-on-surface tabular-nums">
                {hasStudyPlan && paceFlow.idealLine.totalDays > 0
                  ? `${paceFlow.idealLine.totalDays} Days`
                  : analytics.daysRemaining !== null
                    ? `${analytics.daysRemaining} Days`
                    : 'Not set'}
              </span>
            </div>
            <div className="bg-surface-elevated border border-border rounded-md p-gutter-md flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface-muted">Daily Mode</span>
              <span className="font-title text-title-md text-on-surface tabular-nums">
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
                <span className="font-body text-body-sm text-on-surface-muted">
                  Checkpoints Completed
                </span>
                <span
                  className={`font-mono text-mono-sm tabular-nums ${
                    isCompleted ? 'text-success' : 'text-primary'
                  }`}
                >
                  ({analytics.completedCount} / {analytics.totalVideos})
                </span>
              </div>
              <div className="w-full h-2 bg-surface-elevated border border-border rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${isCompleted ? 'bg-success' : 'bg-primary'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            {/* Today's Target */}
            <div className="flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-on-surface-muted">
                  Today&apos;s Target
                </span>
                <span
                  className={`font-mono text-mono-sm tabular-nums ${
                    isTodayDone ? 'text-success' : 'text-primary'
                  }`}
                >
                  {dailyTargetVal
                    ? `(${todayActual} / ${dailyTargetVal}${dailyMode === 'time' ? 'm' : ''})`
                    : `${todayActual} done`}
                </span>
              </div>
              <div className="w-full h-2 bg-surface-elevated border border-border rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${isTodayDone ? 'bg-success' : 'bg-primary'}`}
                  style={{ width: `${todayPct}%` }}
                />
              </div>
            </div>
          </div>
        </article>

        {/* Bottom Card: TIME ANALYSIS */}
        <article className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg">
          <header className="flex items-center justify-between gap-gutter-md pb-gutter-md border-b border-border">
            <h2 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              TIME ANALYSIS
            </h2>
            <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
              {analytics.playbackSpeed}x
            </span>
          </header>

          <dl className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-on-surface-muted">Total Duration</dt>
              <dd className="font-mono text-mono-md text-on-surface tabular-nums">
                {formatDuration(analytics.adjustedTotalSec)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-on-surface-muted">Time Completed</dt>
              <dd className="font-mono text-mono-md text-on-surface tabular-nums">
                {formatDuration(analytics.adjustedCompletedSec)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-on-surface-muted">Time Remaining</dt>
              <dd className="font-mono text-mono-md text-on-surface tabular-nums">
                {isCompleted ? '0m' : formatDuration(analytics.adjustedRemainingSec)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-on-surface-muted">
                Remaining Checkpoints
              </dt>
              <dd className="font-mono text-mono-md text-on-surface tabular-nums">
                {isCompleted ? '0 videos' : `${analytics.remainingCount} videos`}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-on-surface-muted">Average Video Length</dt>
              <dd className="font-mono text-mono-md text-on-surface tabular-nums">
                {formatVerboseDuration(analytics.averageVideoSec)}
              </dd>
            </div>
            <div className="pt-gutter-md border-t border-border flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-on-surface-muted">
                Projected Finish Date
              </dt>
              <dd
                className={`font-mono text-mono-md tabular-nums ${
                  isCompleted ? 'text-[#22C55E]' : 'text-primary'
                }`}
              >
                {isCompleted ? 'Completed' : (analytics.projectedFinishDateLabel ?? 'Set a plan')}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-gutter-md">
              <dt className="font-body text-body-sm text-on-surface-muted">Required Daily Pace</dt>
              <dd
                className={`font-mono text-mono-md tabular-nums ${
                  isCompleted ? 'text-[#22C55E]' : 'text-primary'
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
