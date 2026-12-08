import { useState, type FormEvent } from 'react';
import { formatDuration, formatVerboseDuration } from '../lib/analytics';
import type {
  ImportPlaylistResult,
  PreviewPlaylistResult,
  StudyPlanPayload,
} from '../services/trackerService';
import type { PlanDailyMode } from '../types/database';

interface AddPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPreview: (url: string) => Promise<PreviewPlaylistResult>;
  onImport: (url: string, initialPlan?: StudyPlanPayload | null) => Promise<ImportPlaylistResult>;
  onImported: (youtubePlaylistId: string) => void;
}

export function AddPlaylistModal({
  isOpen,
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

  const [includePlan, setIncludePlan] = useState(true);
  const [timeframeDays, setTimeframeDays] = useState('30');
  const [dailyMode, setDailyMode] = useState<PlanDailyMode>('lectures');
  const [dailyPace, setDailyPace] = useState('2');

  if (!isOpen) return null;

  function handleClose() {
    setError(null);
    onClose();
  }

  async function handleFetch() {
    setError(null);
    setIsFetching(true);
    try {
      const result = await onPreview(url);
      setPreview(result);
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : 'Failed to fetch playlist.');
    } finally {
      setIsFetching(false);
    }
  }

  function handleModeSwitch(mode: PlanDailyMode) {
    setDailyMode(mode);
    setDailyPace(mode === 'time' ? '60' : '2');
  }

  async function handleImport(e: FormEvent) {
    e.preventDefault();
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
      const imported = await onImport(url, initialPlan);
      setUrl('');
      setPreview(null);
      onImported(imported.playlist.youtube_playlist_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import playlist.');
    } finally {
      setIsImporting(false);
    }
  }

  const avgDurationSec =
    preview && preview.playlist.total_videos > 0
      ? preview.playlist.total_duration_sec / preview.playlist.total_videos
      : 0;

  return (
    <div className="fixed inset-0 z-40 bg-background/80 flex items-center justify-center p-gutter-xl">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className="w-full max-w-lg bg-surface border border-border rounded-lg flex flex-col"
      >
        {/* Modal Header */}
        <header className="px-gutter-xl py-gutter-lg border-b border-border flex items-center justify-between gap-gutter-md">
          <h1 id="modal-title" className="font-headline text-headline-md text-on-surface">
            Add Playlist
          </h1>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface hover:border-border-subtle transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
              <label htmlFor="playlist-url-input" className="font-label text-label-md text-on-surface">
                YouTube Playlist URL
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
                  placeholder="https://www.youtube.com/playlist?list=..."
                  className="flex-1 min-w-0 px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md text-body-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                />
                <button
                  type="button"
                  onClick={() => void handleFetch()}
                  disabled={isFetching || !url.trim()}
                  className="shrink-0 px-gutter-lg py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-lg text-on-surface hover:border-border-subtle disabled:opacity-50 transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span>{isFetching ? 'Fetching...' : 'Fetch'}</span>
                </button>
              </div>
            </div>

            {error ? (
              <div
                role="alert"
                className="bg-surface-elevated border border-error rounded-md px-gutter-md py-gutter-sm font-body text-body-sm text-on-surface"
              >
                {error}
              </div>
            ) : null}

            {/* Playlist Preview Box */}
            {preview ? (
              <section
                aria-label="Playlist Preview"
                className="bg-surface-elevated border border-border rounded-md p-gutter-lg flex flex-col gap-gutter-md"
              >
                <div className="flex items-start justify-between gap-gutter-md">
                  <div className="flex flex-col gap-gutter-xs min-w-0">
                    <h2 className="font-title text-title-md text-on-surface">
                      {preview.playlist.title}
                    </h2>
                    <p className="font-body text-body-sm text-on-surface-muted">
                      {preview.playlist.channel_name || 'YouTube Creator'}
                    </p>
                  </div>
                  <span className="font-label text-label-sm uppercase tracking-wider px-gutter-sm py-gutter-xs rounded bg-primary-tint border border-primary text-primary shrink-0">
                    {preview.cached ? 'Cached' : 'Fetched'}
                  </span>
                </div>

                {/* 3 Tabular Metadata Values */}
                <div className="grid grid-cols-3 gap-gutter-md pt-gutter-md border-t border-border">
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                      Total Videos
                    </span>
                    <span className="font-mono text-mono-md text-on-surface tabular-nums">
                      {preview.playlist.total_videos}
                    </span>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                      Total Duration
                    </span>
                    <span className="font-mono text-mono-md text-on-surface tabular-nums">
                      {formatDuration(preview.playlist.total_duration_sec)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                      Avg Video Length
                    </span>
                    <span className="font-mono text-mono-md text-on-surface tabular-nums">
                      {formatVerboseDuration(avgDurationSec)}
                    </span>
                  </div>
                </div>
              </section>
            ) : null}

            {/* Optional Initial Study Plan Section */}
            <section
              aria-label="Optional Initial Study Plan"
              className="bg-surface border border-border rounded-md p-gutter-lg flex flex-col gap-gutter-md"
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <h2 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                  INITIAL STUDY PLAN
                </h2>
                <label className="inline-flex items-center gap-gutter-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePlan}
                    onChange={(e) => setIncludePlan(e.target.checked)}
                    className="rounded border-border bg-surface-elevated text-primary focus:ring-primary"
                  />
                  <span className="font-label text-label-md text-on-surface-muted">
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
                        className="w-full px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-mono text-mono-sm text-on-surface tabular-nums focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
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
                        className="w-full px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-mono text-mono-sm text-on-surface tabular-nums focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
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
                        className={`px-gutter-md py-gutter-xs rounded border font-label text-label-md transition-colors duration-state-change ${
                          dailyMode === 'lectures'
                            ? 'border-primary bg-primary-tint text-primary'
                            : 'border-border bg-surface-elevated text-on-surface-muted hover:text-on-surface'
                        }`}
                      >
                        Lectures / day
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('time')}
                        aria-pressed={dailyMode === 'time'}
                        className={`px-gutter-md py-gutter-xs rounded border font-label text-label-md transition-colors duration-state-change ${
                          dailyMode === 'time'
                            ? 'border-primary bg-primary-tint text-primary'
                            : 'border-border bg-surface-elevated text-on-surface-muted hover:text-on-surface'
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
          <footer className="px-gutter-xl py-gutter-lg border-t border-border flex items-center justify-end gap-gutter-md">
            <button
              type="button"
              onClick={handleClose}
              className="px-gutter-lg py-gutter-sm rounded-md border border-border bg-surface-elevated text-on-surface-muted font-label text-label-lg hover:text-on-surface transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isImporting || !url.trim()}
              className="px-gutter-lg py-gutter-sm rounded-md border border-primary bg-primary text-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50 transition-opacity duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {isImporting ? 'Importing...' : 'Import Playlist'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
