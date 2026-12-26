import { useState, type FormEvent } from 'react';
import { formatDuration, formatTimestamp, formatVerboseDuration } from '../lib/analytics';
import { isNetworkError } from '../lib/syncEngine';
import {
  OFFLINE_IMPORT_BLOCKED_CODE,
  OFFLINE_IMPORT_BLOCKED_MESSAGE,
  type ImportPlaylistResult,
  type PreviewPlaylistResult,
  type StudyPlanPayload,
} from '../services/trackerService';
import type { AllowedChunkMinutes, PlanDailyMode } from '../types/database';

const CHUNK_OPTIONS: readonly AllowedChunkMinutes[] = [15, 20, 30, 45];

interface AddPlaylistModalProps {
  isOpen: boolean;
  isOnline?: boolean;
  onClose: () => void;
  onPreview: (url: string, chunkMinutes?: AllowedChunkMinutes) => Promise<PreviewPlaylistResult>;
  onImport: (
    url: string,
    initialPlan?: StudyPlanPayload | null,
    chunkMinutes?: AllowedChunkMinutes,
  ) => Promise<ImportPlaylistResult>;
  onImported: (youtubePlaylistId: string) => void;
}

function isOfflineOrNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code === OFFLINE_IMPORT_BLOCKED_CODE) {
    return true;
  }
  return isNetworkError(err);
}

export function AddPlaylistModal({
  isOpen,
  isOnline,
  onClose,
  onPreview,
  onImport,
  onImported,
}: AddPlaylistModalProps) {
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<PreviewPlaylistResult | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineBlocked, setIsOfflineBlocked] = useState(false);
  const [chunkMinutes, setChunkMinutes] = useState<AllowedChunkMinutes>(20);

  const [includePlan, setIncludePlan] = useState(true);
  const [timeframeDays, setTimeframeDays] = useState('30');
  const [dailyMode, setDailyMode] = useState<PlanDailyMode>('lectures');
  const [dailyPace, setDailyPace] = useState('2');

  const effectiveIsOnline =
    isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);

  if (!isOpen) return null;

  function handleClose() {
    setError(null);
    setIsOfflineBlocked(false);
    onClose();
  }

  if (!effectiveIsOnline || isOfflineBlocked) {
    return (
      <div className="fixed inset-0 z-40 bg-background/75 flex items-center justify-center p-gutter-xl">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="offline-modal-title"
          className="w-full max-w-md bp-card rounded-md flex flex-col"
        >
          <header className="px-gutter-xl py-gutter-lg border-b border-bp-border-soft flex items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <span
                className="material-symbols-outlined icon-md text-amber-400"
                aria-hidden="true"
              >
                wifi_off
              </span>
              <h1
                id="offline-modal-title"
                className="font-headline text-headline-md font-bold text-on-surface"
              >
                You are offline
              </h1>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close offline dialog"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface text-on-surface bp-btn"
            >
              <span className="material-symbols-outlined icon-md" aria-hidden="true">
                close
              </span>
            </button>
          </header>

          <div className="p-gutter-xl flex flex-col gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <span className="font-mono text-label-sm font-bold uppercase tracking-wider px-gutter-sm py-gutter-xs rounded bg-surface border border-amber-500/70 text-amber-300">
                OFFLINE MODE
              </span>
            </div>
            <p className="font-body text-body-sm text-on-surface">
              {OFFLINE_IMPORT_BLOCKED_MESSAGE}
            </p>
            <p className="font-body text-body-sm text-on-surface-muted">
              Your existing playlists, study plans, and checklist remain available offline.
            </p>
          </div>

          <footer className="px-gutter-xl py-gutter-lg border-t border-bp-border-soft flex items-center justify-end gap-gutter-sm">
            {effectiveIsOnline && isOfflineBlocked ? (
              <button
                type="button"
                onClick={() => setIsOfflineBlocked(false)}
                className="px-gutter-lg py-gutter-sm rounded-md bg-surface text-on-surface bp-btn font-mono text-mono-sm font-semibold"
              >
                Try Again
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleClose}
              className="px-gutter-lg py-gutter-sm rounded-md bg-bp-blue text-white bp-btn font-mono text-mono-sm font-semibold"
            >
              Close
            </button>
          </footer>
        </div>
      </div>
    );
  }

  async function handleFetch(requestedChunk: AllowedChunkMinutes = chunkMinutes) {
    if (!effectiveIsOnline) {
      setIsOfflineBlocked(true);
      return;
    }
    setError(null);
    setIsFetching(true);
    try {
      const result = await onPreview(url, requestedChunk);
      setPreview(result);
    } catch (err) {
      setPreview(null);
      if (isOfflineOrNetworkError(err)) {
        setIsOfflineBlocked(true);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to fetch playlist or video.');
      }
    } finally {
      setIsFetching(false);
    }
  }

  async function handleChunkChange(nextChunk: AllowedChunkMinutes) {
    if (nextChunk === chunkMinutes && preview?.breakdownMode === 'chunks') {
      return;
    }
    setChunkMinutes(nextChunk);
    if (!url.trim()) return;
    await handleFetch(nextChunk);
  }

  function handleModeSwitch(mode: PlanDailyMode) {
    setDailyMode(mode);
    setDailyPace(mode === 'time' ? '60' : '2');
  }

  async function handleImport(e: FormEvent) {
    e.preventDefault();
    if (!effectiveIsOnline) {
      setIsOfflineBlocked(true);
      return;
    }
    setError(null);
    setIsImporting(true);
    try {
      let initialPlan: StudyPlanPayload | null = null;
      if (includePlan) {
        const parsedDays = Math.max(1, parseInt(timeframeDays || '30', 10) || 30);
        const parsedPace = Math.max(1, parseFloat(dailyPace || '1') || 1);
        initialPlan = {
          targetDays: parsedDays,
          dailyMode,
          dailyTarget: parsedPace,
        };
      }
      const imported = await onImport(url, initialPlan, chunkMinutes);
      setUrl('');
      setPreview(null);
      setChunkMinutes(20);
      onImported(imported.playlist.youtube_playlist_id);
    } catch (err) {
      if (isOfflineOrNetworkError(err)) {
        setIsOfflineBlocked(true);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to import playlist or video.');
      }
    } finally {
      setIsImporting(false);
    }
  }

  const isSingleVideo = preview?.playlist.source_type === 'video';
  const breakdownMode = preview?.breakdownMode;
  const previewCheckpoints = isSingleVideo && preview ? preview.videos.slice(0, 4) : [];
  const avgDurationSec =
    preview && preview.playlist.total_videos > 0
      ? preview.playlist.total_duration_sec / preview.playlist.total_videos
      : 0;

  return (
    <div className="fixed inset-0 z-40 bg-background/75 flex items-center justify-center p-gutter-xl">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className="w-full max-w-lg bp-card rounded-md flex flex-col"
      >
        {/* Modal Header */}
        <header className="px-gutter-xl py-gutter-lg border-b border-bp-border-soft flex items-center justify-between gap-gutter-md">
          <h1 id="modal-title" className="font-headline text-headline-md font-bold text-on-surface">
            Add Playlist or Video
          </h1>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface text-on-surface bp-btn"
          >
            <span className="material-symbols-outlined icon-md" aria-hidden="true">
              close
            </span>
          </button>
        </header>

        {/* Modal Body */}
        <form onSubmit={(e) => void handleImport(e)} className="flex flex-col">
          <div className="p-gutter-xl flex flex-col gap-gutter-xl">
            {/* URL Input Row */}
            <div className="flex flex-col gap-gutter-sm">
              <label htmlFor="playlist-url-input" className="font-label text-label-md font-semibold text-on-surface">
                YouTube Playlist or Single Video URL
              </label>
              <div className="flex items-center gap-gutter-sm">
                <input
                  id="playlist-url-input"
                  type="url"
                  required
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    if (preview) setPreview(null);
                    if (error) setError(null);
                  }}
                  placeholder="https://www.youtube.com/playlist?list=... or /watch?v=..."
                  className="flex-1 min-w-0 px-gutter-md py-gutter-sm bp-input rounded-md text-body-sm placeholder:text-on-surface-muted focus:outline-none focus:ring-2 focus:ring-bp-blue"
                />
                <button
                  type="button"
                  onClick={() => void handleFetch()}
                  disabled={isFetching || !url.trim()}
                  className="shrink-0 px-gutter-lg py-gutter-sm bg-surface text-on-surface bp-btn rounded-md font-mono text-mono-sm font-semibold disabled:opacity-50"
                >
                  <span>{isFetching ? 'Fetching...' : 'Fetch'}</span>
                </button>
              </div>
            </div>

            {error ? (
              <div
                role="alert"
                className="bg-surface-elevated border border-red-500 rounded-md px-gutter-md py-gutter-sm font-body text-body-sm font-medium text-red-400"
              >
                {error}
              </div>
            ) : null}

            {/* Playlist / Single Video Preview Box */}
            {preview ? (
              <section
                aria-label={isSingleVideo ? 'Single Video Preview' : 'Playlist Preview'}
                className="bg-surface-elevated border border-bp-border-soft rounded-md p-gutter-lg flex flex-col gap-gutter-md"
              >
                <div className="flex items-start justify-between gap-gutter-md">
                  <div className="flex flex-col gap-gutter-xs min-w-0">
                    <h2 className="font-title text-title-md font-bold text-on-surface">
                      {preview.playlist.title}
                    </h2>
                    <p className="font-body text-body-sm text-on-surface-muted tabular-nums">
                      {preview.playlist.channel_name || 'YouTube Creator'}
                      {isSingleVideo
                        ? ` · ${formatDuration(preview.playlist.total_duration_sec)} total`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-gutter-xs shrink-0">
                    {isSingleVideo ? (
                      <span className="font-mono text-label-sm font-bold uppercase tracking-wider px-gutter-sm py-gutter-xs rounded bg-surface border border-bp-border-soft text-on-surface">
                        SINGLE VIDEO
                      </span>
                    ) : null}
                    <span className="font-mono text-label-sm font-semibold uppercase tracking-wider px-gutter-sm py-gutter-xs rounded bg-surface border border-bp-blue text-bp-blue-soft">
                      {preview.cached ? 'Cached' : 'Fetched'}
                    </span>
                  </div>
                </div>

                {isSingleVideo ? (
                  <div className="flex flex-col gap-gutter-md pt-gutter-md border-t border-bp-border-soft">
                    {breakdownMode === 'chapters' ? (
                      <div className="flex flex-wrap items-center gap-gutter-sm">
                        <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded bg-surface border border-success text-success font-mono text-label-sm font-bold tabular-nums">
                          {preview.videos.length} chapters detected
                        </span>
                        <span className="font-body text-body-sm text-on-surface-muted">
                          from video description
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                        <span className="font-body text-body-sm text-on-surface-muted">
                          No chapters found — split into chunks:
                        </span>
                        <div className="flex flex-wrap items-center gap-gutter-sm">
                          <div
                            className="flex items-center gap-gutter-xs"
                            role="group"
                            aria-label="Chunk duration"
                          >
                            {CHUNK_OPTIONS.map((opt) => {
                              const isActive = chunkMinutes === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  disabled={isFetching}
                                  aria-pressed={isActive}
                                  onClick={() => void handleChunkChange(opt)}
                                  className={`px-gutter-sm py-gutter-xs rounded font-mono text-mono-sm tabular-nums transition-colors duration-state-change disabled:opacity-50 ${
                                    isActive
                                      ? 'bg-bp-blue border border-bp-blue text-white font-semibold'
                                      : 'bg-surface bp-pill text-on-surface-muted hover:text-on-surface'
                                  }`}
                                >
                                  {opt}m
                                </button>
                              );
                            })}
                          </div>
                          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                            {isFetching
                              ? 'Updating...'
                              : `→ ${preview.videos.length} ${preview.videos.length === 1 ? 'checkpoint' : 'checkpoints'}`}
                          </span>
                        </div>
                      </div>
                    )}

                    {previewCheckpoints.length > 0 ? (
                      <ul
                        aria-label="Detected chapters preview"
                        className="max-h-40 overflow-y-auto flex flex-col divide-y divide-bp-border-soft bg-surface border border-bp-border-soft rounded-md"
                      >
                        {previewCheckpoints.map((cp) => (
                          <li
                            key={cp.id || `${cp.position}-${cp.start_sec}`}
                            className="flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm"
                          >
                            <div className="flex items-center gap-gutter-sm min-w-0">
                              <span className="font-mono text-mono-sm font-semibold text-bp-blue-soft tabular-nums shrink-0">
                                #{String(cp.position).padStart(2, '0')}
                              </span>
                              <span className="font-body text-body-sm text-on-surface truncate">
                                {cp.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-gutter-md shrink-0">
                              {cp.start_sec != null && cp.end_sec != null ? (
                                <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                                  {formatTimestamp(cp.start_sec)} – {formatTimestamp(cp.end_sec)}
                                </span>
                              ) : null}
                              <span className="font-mono text-mono-sm font-semibold text-on-surface tabular-nums w-12 text-right">
                                {formatDuration(cp.duration_sec)}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-gutter-md pt-gutter-md border-t border-bp-border-soft">
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-mono text-label-sm uppercase tracking-wider text-on-surface-muted font-semibold">
                        Total Videos
                      </span>
                      <span className="font-mono text-mono-md font-bold text-on-surface tabular-nums">
                        {preview.playlist.total_videos}
                      </span>
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-mono text-label-sm uppercase tracking-wider text-on-surface-muted font-semibold">
                        Total Duration
                      </span>
                      <span className="font-mono text-mono-md font-bold text-on-surface tabular-nums">
                        {formatDuration(preview.playlist.total_duration_sec)}
                      </span>
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-mono text-label-sm uppercase tracking-wider text-on-surface-muted font-semibold">
                        Avg Video Length
                      </span>
                      <span className="font-mono text-mono-md font-bold text-on-surface tabular-nums">
                        {formatVerboseDuration(avgDurationSec)}
                      </span>
                    </div>
                  </div>
                )}
              </section>
            ) : null}

            {/* Optional Initial Study Plan Section */}
            <section
              aria-label="Optional Initial Study Plan"
              className="bg-surface-elevated border border-bp-border-soft rounded-md p-gutter-lg flex flex-col gap-gutter-md"
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <h2 className="font-mono text-label-sm font-bold uppercase tracking-wider text-on-surface">
                  INITIAL STUDY PLAN
                </h2>
                <label className="inline-flex items-center gap-gutter-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePlan}
                    onChange={(e) => setIncludePlan(e.target.checked)}
                    className="rounded border border-bp-border-soft bg-surface text-red-400 focus:ring-bp-blue"
                  />
                  <span className="font-label text-label-md font-semibold text-on-surface-muted">
                    {includePlan ? 'Enabled' : 'Optional'}
                  </span>
                </label>
              </div>

              {includePlan ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                    {/* Target Timeframe */}
                    <div className="flex flex-col gap-gutter-xs">
                      <label htmlFor="timeframe-input" className="font-label text-label-md text-on-surface-muted">
                        Target Timeframe (days)
                      </label>
                      <input
                        id="timeframe-input"
                        type="number"
                        min={1}
                        value={timeframeDays}
                        onChange={(e) => setTimeframeDays(e.target.value)}
                        className="w-full px-gutter-md py-gutter-sm bp-input rounded-md font-mono text-mono-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-bp-blue"
                      />
                    </div>

                    {/* Daily Pace Value */}
                    <div className="flex flex-col gap-gutter-xs">
                      <label htmlFor="pace-input" className="font-label text-label-md text-on-surface-muted">
                        {dailyMode === 'time' ? 'Minutes / day' : 'Lectures / day'}
                      </label>
                      <input
                        id="pace-input"
                        type="number"
                        min={1}
                        value={dailyPace}
                        onChange={(e) => setDailyPace(e.target.value)}
                        className="w-full px-gutter-md py-gutter-sm bp-input rounded-md font-mono text-mono-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-bp-blue"
                      />
                    </div>
                  </div>

                  {/* Mode Toggle */}
                  <div className="flex items-center justify-between gap-gutter-md pt-gutter-xs">
                    <span className="font-label text-label-md text-on-surface-muted">Daily Mode</span>
                    <div className="inline-flex items-center gap-gutter-xs" role="group" aria-label="Study plan daily mode">
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('lectures')}
                        aria-pressed={dailyMode === 'lectures'}
                        className={`px-gutter-md py-gutter-xs rounded border font-mono text-mono-sm font-semibold transition-colors duration-state-change ${
                          dailyMode === 'lectures'
                            ? 'border-bp-border-soft bg-bp-blue text-white'
                            : 'border-bp-border-soft bg-surface text-on-surface hover:bg-surface-elevated'
                        }`}
                      >
                        Lectures / day
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('time')}
                        aria-pressed={dailyMode === 'time'}
                        className={`px-gutter-md py-gutter-xs rounded border font-mono text-mono-sm font-semibold transition-colors duration-state-change ${
                          dailyMode === 'time'
                            ? 'border-bp-border-soft bg-bp-blue text-white'
                            : 'border-bp-border-soft bg-surface text-on-surface hover:bg-surface-elevated'
                        }`}
                      >
                        Time / day
                      </button>
                    </div>
                  </div>
                </>
              ) : null}
            </section>
          </div>

          {/* Modal Footer Actions */}
          <footer className="px-gutter-xl py-gutter-lg border-t border-bp-border-soft flex items-center justify-end gap-gutter-md">
            <button
              type="button"
              onClick={handleClose}
              className="px-gutter-lg py-gutter-sm rounded-md bg-surface text-on-surface bp-btn font-mono text-mono-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isImporting || isFetching || !url.trim()}
              className="px-gutter-lg py-gutter-sm rounded-md bg-bp-blue text-white bp-btn font-mono text-mono-sm font-semibold disabled:opacity-50"
            >
              {isImporting
                ? 'Importing...'
                : isSingleVideo
                  ? 'Import as Checkpoints'
                  : 'Import Playlist'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
