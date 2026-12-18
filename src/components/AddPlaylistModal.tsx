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
    <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-gutter-xl">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className="w-full max-w-lg brutal-card rounded-md flex flex-col"
      >
        {/* Modal Header */}
        <header className="px-gutter-xl py-gutter-lg border-b-2 border-brutal-ink flex items-center justify-between gap-gutter-md">
          <h1 id="modal-title" className="font-headline text-headline-md font-bold text-brutal-ink">
            Add Playlist
          </h1>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-brutal-surface text-brutal-ink brutal-btn"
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
              <label htmlFor="playlist-url-input" className="font-label text-label-md font-semibold text-brutal-ink">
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
                  className="flex-1 min-w-0 px-gutter-md py-gutter-sm brutal-input rounded-md text-body-sm placeholder:text-brutal-muted focus:outline-none focus:ring-2 focus:ring-brutal-accent"
                />
                <button
                  type="button"
                  onClick={() => void handleFetch()}
                  disabled={isFetching || !url.trim()}
                  className="shrink-0 px-gutter-lg py-gutter-sm bg-brutal-surface text-brutal-ink brutal-btn rounded-md font-mono text-mono-sm font-semibold disabled:opacity-50"
                >
                  <span>{isFetching ? 'Fetching...' : 'Fetch'}</span>
                </button>
              </div>
            </div>

            {error ? (
              <div
                role="alert"
                className="bg-brutal-bg border-2 border-brutal-accent rounded-md px-gutter-md py-gutter-sm font-body text-body-sm font-medium text-brutal-accent"
              >
                {error}
              </div>
            ) : null}

            {/* Playlist Preview Box */}
            {preview ? (
              <section
                aria-label="Playlist Preview"
                className="bg-brutal-bg border-2 border-brutal-ink rounded-md p-gutter-lg flex flex-col gap-gutter-md"
              >
                <div className="flex items-start justify-between gap-gutter-md">
                  <div className="flex flex-col gap-gutter-xs min-w-0">
                    <h2 className="font-title text-title-md font-bold text-brutal-ink">
                      {preview.playlist.title}
                    </h2>
                    <p className="font-body text-body-sm text-brutal-muted">
                      {preview.playlist.channel_name || 'YouTube Creator'}
                    </p>
                  </div>
                  <span className="font-mono text-label-sm font-semibold uppercase tracking-wider px-gutter-sm py-gutter-xs rounded bg-brutal-surface border-2 border-brutal-blue text-brutal-blue shrink-0">
                    {preview.cached ? 'Cached' : 'Fetched'}
                  </span>
                </div>

                {/* 3 Tabular Metadata Values */}
                <div className="grid grid-cols-3 gap-gutter-md pt-gutter-md border-t-2 border-brutal-ink">
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-mono text-label-sm uppercase tracking-wider text-brutal-muted font-semibold">
                      Total Videos
                    </span>
                    <span className="font-mono text-mono-md font-bold text-brutal-ink tabular-nums">
                      {preview.playlist.total_videos}
                    </span>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-mono text-label-sm uppercase tracking-wider text-brutal-muted font-semibold">
                      Total Duration
                    </span>
                    <span className="font-mono text-mono-md font-bold text-brutal-ink tabular-nums">
                      {formatDuration(preview.playlist.total_duration_sec)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-mono text-label-sm uppercase tracking-wider text-brutal-muted font-semibold">
                      Avg Video Length
                    </span>
                    <span className="font-mono text-mono-md font-bold text-brutal-ink tabular-nums">
                      {formatVerboseDuration(avgDurationSec)}
                    </span>
                  </div>
                </div>
              </section>
            ) : null}

            {/* Optional Initial Study Plan Section */}
            <section
              aria-label="Optional Initial Study Plan"
              className="bg-brutal-bg border-2 border-brutal-ink rounded-md p-gutter-lg flex flex-col gap-gutter-md"
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <h2 className="font-mono text-label-sm font-bold uppercase tracking-wider text-brutal-ink">
                  INITIAL STUDY PLAN
                </h2>
                <label className="inline-flex items-center gap-gutter-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePlan}
                    onChange={(e) => setIncludePlan(e.target.checked)}
                    className="rounded border-2 border-brutal-ink bg-brutal-surface text-brutal-accent focus:ring-brutal-accent"
                  />
                  <span className="font-label text-label-md font-semibold text-brutal-muted">
                    {includePlan ? 'Enabled' : 'Optional'}
                  </span>
                </label>
              </div>

              {includePlan ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                    {/* Target Timeframe */}
                    <div className="flex flex-col gap-gutter-xs">
                      <label htmlFor="timeframe-input" className="font-label text-label-md text-brutal-muted">
                        Target Timeframe (days)
                      </label>
                      <input
                        id="timeframe-input"
                        type="number"
                        min={1}
                        value={timeframeDays}
                        onChange={(e) => setTimeframeDays(e.target.value)}
                        className="w-full px-gutter-md py-gutter-sm brutal-input rounded-md font-mono text-mono-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-brutal-accent"
                      />
                    </div>

                    {/* Daily Pace Value */}
                    <div className="flex flex-col gap-gutter-xs">
                      <label htmlFor="pace-input" className="font-label text-label-md text-brutal-muted">
                        {dailyMode === 'time' ? 'Minutes / day' : 'Lectures / day'}
                      </label>
                      <input
                        id="pace-input"
                        type="number"
                        min={1}
                        value={dailyPace}
                        onChange={(e) => setDailyPace(e.target.value)}
                        className="w-full px-gutter-md py-gutter-sm brutal-input rounded-md font-mono text-mono-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-brutal-accent"
                      />
                    </div>
                  </div>

                  {/* Mode Toggle */}
                  <div className="flex items-center justify-between gap-gutter-md pt-gutter-xs">
                    <span className="font-label text-label-md text-brutal-muted">Daily Mode</span>
                    <div className="inline-flex items-center gap-gutter-xs" role="group" aria-label="Study plan daily mode">
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('lectures')}
                        aria-pressed={dailyMode === 'lectures'}
                        className={`px-gutter-md py-gutter-xs rounded border-2 font-mono text-mono-sm font-semibold transition-colors duration-state-change ${
                          dailyMode === 'lectures'
                            ? 'border-brutal-ink bg-brutal-accent text-white'
                            : 'border-brutal-ink bg-brutal-surface text-brutal-ink hover:bg-brutal-bg'
                        }`}
                      >
                        Lectures / day
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('time')}
                        aria-pressed={dailyMode === 'time'}
                        className={`px-gutter-md py-gutter-xs rounded border-2 font-mono text-mono-sm font-semibold transition-colors duration-state-change ${
                          dailyMode === 'time'
                            ? 'border-brutal-ink bg-brutal-accent text-white'
                            : 'border-brutal-ink bg-brutal-surface text-brutal-ink hover:bg-brutal-bg'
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
          <footer className="px-gutter-xl py-gutter-lg border-t-2 border-brutal-ink flex items-center justify-end gap-gutter-md">
            <button
              type="button"
              onClick={handleClose}
              className="px-gutter-lg py-gutter-sm rounded-md bg-brutal-surface text-brutal-ink brutal-btn font-mono text-mono-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isImporting || !url.trim()}
              className="px-gutter-lg py-gutter-sm rounded-md bg-brutal-accent text-white brutal-btn font-mono text-mono-sm font-semibold disabled:opacity-50"
            >
              {isImporting ? 'Importing...' : 'Import Playlist'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
