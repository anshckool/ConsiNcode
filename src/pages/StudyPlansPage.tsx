import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { formatDuration, formatShortDate } from '../lib/analytics';
import { parseStudyPlanFile, type StudyPlanParseResult } from '../lib/planParser';
import { addLocalDaysYYYYMMDD, getLocalDateYYYYMMDD } from '../services/trackerService';
import type { EnrichedUserPlaylist } from '../hooks/useTrackerData';
import type { StudyPlanPayload } from '../services/trackerService';
import type { PlanDailyMode } from '../types/database';
import { PaceFlowChart } from '../components/PaceFlowChart';

interface StudyPlansPageProps {
  playlists: EnrichedUserPlaylist[];
  preselectedPlaylistId?: string | null;
  onSaveStudyPlan: (youtubePlaylistId: string, plan: StudyPlanPayload) => Promise<void>;
  onDeleteStudyPlan: (youtubePlaylistId: string) => Promise<void>;
  onNavigate: (path: string) => void;
  onOpenAddPlaylist: () => void;
}

export function StudyPlansPage({
  playlists,
  preselectedPlaylistId,
  onSaveStudyPlan,
  onDeleteStudyPlan,
  onNavigate,
  onOpenAddPlaylist,
}: StudyPlansPageProps) {
  const plannedPlaylists = playlists.filter((p) => p.hasStudyPlan);
  const activePlans = plannedPlaylists.filter((p) => p.status !== 'completed');
  const completedPlans = plannedPlaylists.filter((p) => p.status === 'completed');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'set' | 'upload'>('set');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('');
  const [targetDaysInput, setTargetDaysInput] = useState('30');
  const [commitMode, setCommitMode] = useState<PlanDailyMode>('lectures');
  const [commitValueInput, setCommitValueInput] = useState('2');
  const [parsedStartDate, setParsedStartDate] = useState<string | null>(null);
  const [parsedTargetDate, setParsedTargetDate] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<StudyPlanParseResult | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const autoOpenedForRef = useRef<string | null>(null);

  function openModal(playlistId?: string) {
    const fallbackId = playlistId || playlists[0]?.youtubePlaylistId || '';
    const existing = playlists.find((p) => p.youtubePlaylistId === fallbackId);

    setSelectedPlaylistId(fallbackId);
    setModalTab('set');
    setUploadResult(null);
    setUploadedFileName(null);
    setModalError(null);

    if (existing?.hasStudyPlan) {
      const mode = existing.userPlaylist.plan_daily_mode ?? 'lectures';
      const targetVal = existing.userPlaylist.plan_daily_target;
      const daysVal = existing.paceFlow.idealLine.totalDays || existing.analytics.daysRemaining || 30;
      setCommitMode(mode);
      setTargetDaysInput(String(Math.max(1, daysVal)));
      setCommitValueInput(String(targetVal ?? (mode === 'time' ? 60 : 2)));
      setParsedStartDate(existing.userPlaylist.plan_start_date);
      setParsedTargetDate(existing.userPlaylist.plan_target_date);
    } else {
      setCommitMode('lectures');
      setTargetDaysInput('30');
      setCommitValueInput('2');
      setParsedStartDate(null);
      setParsedTargetDate(null);
    }

    setIsModalOpen(true);
  }

  useEffect(() => {
    if (!preselectedPlaylistId) {
      autoOpenedForRef.current = null;
      return;
    }
    if (
      autoOpenedForRef.current !== preselectedPlaylistId &&
      playlists.some((p) => p.youtubePlaylistId === preselectedPlaylistId)
    ) {
      autoOpenedForRef.current = preselectedPlaylistId;
      openModal(preselectedPlaylistId);
    }
  }, [preselectedPlaylistId, playlists]);

  const selectedEntry = playlists.find((p) => p.youtubePlaylistId === selectedPlaylistId) ?? playlists[0];
  const totalLectures = selectedEntry?.analytics.totalVideos ?? 0;
  const totalSpeedMins = selectedEntry
    ? Math.max(1, Math.round(selectedEntry.analytics.adjustedTotalSec / 60))
    : 0;
  const numericCommit = Math.max(1, parseFloat(commitValueInput || '1') || 1);
  const computedDaysFromCommit =
    commitMode === 'lectures'
      ? Math.max(1, Math.ceil(totalLectures / numericCommit))
      : Math.max(1, Math.ceil(totalSpeedMins / numericCommit));

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setModalError(null);
    setUploadedFileName(file.name);
    try {
      const text = await file.text();
      const result = parseStudyPlanFile(text, file.name);
      setUploadResult(result);

      if (result.parsed.dailyMode) {
        setCommitMode(result.parsed.dailyMode);
      }
      if (result.parsed.dailyTarget) {
        setCommitValueInput(String(result.parsed.dailyTarget));
      }
      if (result.parsed.targetDays) {
        setTargetDaysInput(String(result.parsed.targetDays));
      }
      setParsedStartDate(result.parsed.startDate);
      setParsedTargetDate(result.parsed.targetDate);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to read plan file.');
    }
  }

  async function handleSavePlan() {
    if (!selectedPlaylistId) {
      setModalError('Please import a playlist before creating a study plan.');
      return;
    }

    setIsSaving(true);
    setModalError(null);

    try {
      const days = Math.max(1, parseInt(targetDaysInput || '30', 10) || 30);
      const dailyTarget = Math.max(1, parseFloat(commitValueInput || '1') || 1);
      const startDate = parsedStartDate ?? getLocalDateYYYYMMDD();
      const targetDate = parsedTargetDate ?? addLocalDaysYYYYMMDD(startDate, days);

      await onSaveStudyPlan(selectedPlaylistId, {
        plan_start_date: startDate,
        plan_target_date: targetDate,
        plan_daily_mode: commitMode,
        plan_daily_target: dailyTarget,
      });

      setIsModalOpen(false);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to save study plan.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <main className="p-page-margin flex flex-col gap-gutter-xl">
        {/* 1. Page Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-lg">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-lg text-on-surface">Study Plans</h1>
            <p className="font-body text-body-sm text-on-surface-muted tabular-nums">
              {plannedPlaylists.length === 0
                ? '0 active plans'
                : `${activePlans.length} active • ${completedPlans.length} completed`}
            </p>
          </div>

          <button
            type="button"
            onClick={() => (playlists.length === 0 ? onOpenAddPlaylist() : openModal())}
            className="inline-flex items-center justify-center px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-md border border-primary font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span>{playlists.length === 0 ? '+ Add Playlist First' : '+ Create / Upload Plan'}</span>
          </button>
        </div>

        {/* 2. Study Plans List */}
        {plannedPlaylists.length === 0 ? (
          <section
            aria-label="Empty study plans state"
            className="bg-surface border border-border rounded-lg p-section flex flex-col items-center justify-center gap-gutter-lg text-center"
          >
            <p className="font-body text-body-md text-on-surface-muted">
              No study plans created yet
            </p>
            <button
              type="button"
              onClick={() => (playlists.length === 0 ? onOpenAddPlaylist() : openModal())}
              className="inline-flex items-center justify-center px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-md border border-primary font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change"
            >
              <span>{playlists.length === 0 ? '+ Add Playlist' : '+ Create / Upload Plan'}</span>
            </button>
          </section>
        ) : (
          <>
            {/* Section 1: Active Plans */}
            <section aria-label="Active Study Plans" className="flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted tabular-nums">
                  ACTIVE PLANS ({activePlans.length})
                </span>
              </div>

              {activePlans.length === 0 ? (
                <div className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-wrap items-center justify-between gap-gutter-md">
                  <p className="font-body text-body-sm text-on-surface-muted">
                    All planned playlists are complete. Review your sealed completion records below or create a new plan.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-gutter-xl">
                  {activePlans.map((entry) => {
                    const {
                      playlist,
                      userPlaylist,
                      analytics,
                      paceFlow,
                      todayProgress,
                      youtubePlaylistId,
                    } = entry;
                    const statusLabel =
                      paceFlow.status === 'ahead'
                        ? 'Ahead'
                        : paceFlow.status === 'behind'
                          ? 'Behind'
                          : 'On Track';
                    const statusColor =
                      paceFlow.status === 'ahead'
                        ? 'text-success'
                        : paceFlow.status === 'behind'
                          ? 'text-error'
                          : 'text-primary';

                    const targetDateLabel = userPlaylist.plan_target_date
                      ? formatShortDate(userPlaylist.plan_target_date) ?? userPlaylist.plan_target_date
                      : 'No target';
                    const totalDays = paceFlow.idealLine.totalDays || analytics.daysRemaining || 0;
                    const dailyMode = userPlaylist.plan_daily_mode ?? 'lectures';
                    const dailyTarget = userPlaylist.plan_daily_target ?? 0;

                    const commitLabel =
                      dailyMode === 'time'
                        ? `${dailyTarget} mins / day`
                        : `${dailyTarget} lectures / day`;
                    const todayProgressLabel =
                      dailyMode === 'time'
                        ? `${todayProgress.completedMinutes}m / ${dailyTarget}m`
                        : `${todayProgress.completedLectures} / ${dailyTarget} lectures`;

                    return (
                      <article
                        key={youtubePlaylistId}
                        className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg"
                      >
                        {/* Card Header */}
                        <div className="flex flex-wrap items-start justify-between gap-gutter-md">
                          <div className="flex flex-col gap-gutter-xs min-w-0">
                            <h2 className="font-headline text-headline-md text-on-surface">
                              {playlist?.title ?? youtubePlaylistId}
                            </h2>
                            <p className="font-body text-body-sm text-on-surface-muted">
                              {playlist?.channel_name || 'YouTube'}
                            </p>
                          </div>

                          <div className="flex items-center gap-gutter-md shrink-0">
                            <span
                              className={`font-label text-label-md px-gutter-md py-gutter-xs rounded bg-surface-elevated border border-border ${statusColor}`}
                            >
                              {statusLabel}
                            </span>
                            <button
                              type="button"
                              onClick={() => openModal(youtubePlaylistId)}
                              className="inline-flex items-center gap-gutter-xs font-label text-label-md text-on-surface-muted hover:text-on-surface transition-colors duration-state-change"
                            >
                              <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                                edit
                              </span>
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteStudyPlan(youtubePlaylistId)}
                              className="inline-flex items-center gap-gutter-xs font-label text-label-md text-on-surface-muted hover:text-error transition-colors duration-state-change"
                            >
                              <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                                delete
                              </span>
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>

                        {/* Plan Summary Row (4 Inline Tabular Stats) */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-md">
                          <div className="bg-surface-elevated border border-border rounded-md p-gutter-md flex flex-col gap-gutter-xs">
                            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                              Target Goal
                            </span>
                            <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                              {totalDays} Days • {targetDateLabel}
                            </span>
                          </div>
                          <div className="bg-surface-elevated border border-border rounded-md p-gutter-md flex flex-col gap-gutter-xs">
                            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                              Daily Commitment
                            </span>
                            <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                              {commitLabel}
                            </span>
                          </div>
                          <div className="bg-surface-elevated border border-border rounded-md p-gutter-md flex flex-col gap-gutter-xs">
                            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                              Today&apos;s Progress
                            </span>
                            <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                              {todayProgressLabel}
                            </span>
                          </div>
                          <div className="bg-surface-elevated border border-border rounded-md p-gutter-md flex flex-col gap-gutter-xs">
                            <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                              Deviation
                            </span>
                            <span className={`font-mono text-mono-sm tabular-nums ${statusColor}`}>
                              {paceFlow.statusLabel}
                            </span>
                          </div>
                        </div>

                        {/* Compact Pace Flow Bar */}
                        <div className="w-full pt-gutter-xs">
                          <PaceFlowChart paceFlow={paceFlow} variant="compact" />
                        </div>

                        {/* Card Footer */}
                        <footer className="pt-gutter-md border-t border-border flex flex-wrap items-center justify-between gap-gutter-md">
                          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                            {analytics.remainingCount} checkpoints remaining •{' '}
                            {formatDuration(analytics.adjustedRemainingSec)} left
                          </span>
                          <a
                            href={`/playlist/${encodeURIComponent(youtubePlaylistId)}`}
                            onClick={(e) => {
                              e.preventDefault();
                              onNavigate(`/playlist/${encodeURIComponent(youtubePlaylistId)}`);
                            }}
                            className="font-label text-label-lg text-on-surface hover:text-primary transition-colors duration-state-change"
                          >
                            Open Workspace →
                          </a>
                        </footer>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 2: Completed Plans */}
            {completedPlans.length > 0 ? (
              <section
                aria-label="Completed Study Plans"
                className="flex flex-col gap-gutter-lg pt-gutter-sm border-t border-[#242428]"
              >
                <div className="flex items-center justify-between gap-gutter-md">
                  <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted tabular-nums">
                    COMPLETED PLANS ({completedPlans.length})
                  </span>
                  <span className="font-label text-label-md text-on-surface-muted">
                    Sealed Pace Flow records
                  </span>
                </div>

                <div className="flex flex-col gap-gutter-xl">
                  {completedPlans.map((entry) => {
                    const { playlist, analytics, paceFlow, youtubePlaylistId } = entry;
                    const isLate = paceFlow.completionOutcome === 'late';
                    const badgeClass = isLate
                      ? 'border border-[#F59E0B] bg-[#1A1A1E] text-[#F59E0B]'
                      : 'border border-[#22C55E] bg-[#1A1A1E] text-[#22C55E]';
                    const completionDateLabel = paceFlow.completionDate
                      ? formatShortDate(paceFlow.completionDate) ?? paceFlow.completionDate
                      : 'Completed';
                    const daysTaken = paceFlow.totalDaysTaken ?? 1;
                    const daysWord = daysTaken === 1 ? 'day' : 'days';

                    return (
                      <article
                        key={youtubePlaylistId}
                        className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-gutter-md">
                          <div className="flex flex-col gap-gutter-xs min-w-0">
                            <h2 className="font-headline text-headline-md text-on-surface">
                              {playlist?.title ?? youtubePlaylistId}
                            </h2>
                            <p className="font-body text-body-sm text-on-surface-muted tabular-nums">
                              {playlist?.channel_name || 'YouTube'} • {analytics.totalVideos} Videos •{' '}
                              {formatDuration(analytics.adjustedTotalSec)}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-gutter-md shrink-0">
                            <span
                              className={`font-label text-label-sm px-gutter-md py-gutter-xs rounded tabular-nums ${badgeClass}`}
                            >
                              {paceFlow.statusLabel}
                            </span>
                            <button
                              type="button"
                              onClick={() => openModal(youtubePlaylistId)}
                              className="inline-flex items-center gap-gutter-xs font-label text-label-md text-on-surface-muted hover:text-on-surface transition-colors duration-state-change"
                            >
                              <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                                edit
                              </span>
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteStudyPlan(youtubePlaylistId)}
                              className="inline-flex items-center gap-gutter-xs font-label text-label-md text-on-surface-muted hover:text-error transition-colors duration-state-change"
                            >
                              <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                                delete
                              </span>
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>

                        <div className="w-full pt-gutter-xs">
                          <PaceFlowChart paceFlow={paceFlow} variant="compact" />
                        </div>

                        <footer className="pt-gutter-md border-t border-border flex flex-wrap items-center justify-between gap-gutter-md">
                          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                            Completed {completionDateLabel} • {daysTaken} {daysWord}
                          </span>
                          <a
                            href={`/playlist/${encodeURIComponent(youtubePlaylistId)}`}
                            onClick={(e) => {
                              e.preventDefault();
                              onNavigate(`/playlist/${encodeURIComponent(youtubePlaylistId)}`);
                            }}
                            className="font-label text-label-lg text-on-surface hover:text-primary transition-colors duration-state-change"
                          >
                            Open Workspace →
                          </a>
                        </footer>
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </>
        )}
      </main>

      {/* 3. Create / Upload Study Plan Modal (Flat Dimmed Backdrop, No Blur) */}
      {isModalOpen ? (
        <div className="fixed inset-0 z-40 bg-background/80 flex items-center justify-center p-gutter-xl">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="plan-modal-title"
            className="w-full max-w-lg bg-surface border border-border rounded-lg flex flex-col"
          >
            {/* Modal Header */}
            <header className="px-gutter-xl py-gutter-lg border-b border-border flex items-center justify-between gap-gutter-md">
              <h2 id="plan-modal-title" className="font-headline text-headline-md text-on-surface">
                Create / Upload Study Plan
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close modal"
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined icon-md" aria-hidden="true">
                  close
                </span>
              </button>
            </header>

            {/* Modal Body */}
            <div className="p-gutter-xl flex flex-col gap-gutter-lg">
              {/* Select Playlist */}
              <div className="flex flex-col gap-gutter-xs">
                <label htmlFor="plan-playlist-select" className="font-label text-label-md text-on-surface">
                  Select Playlist
                </label>
                <select
                  id="plan-playlist-select"
                  value={selectedPlaylistId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedPlaylistId(nextId);
                    if (modalTab === 'set') {
                      const existing = playlists.find((p) => p.youtubePlaylistId === nextId);
                      if (existing?.hasStudyPlan) {
                        const mode = existing.userPlaylist.plan_daily_mode ?? 'lectures';
                        const targetVal = existing.userPlaylist.plan_daily_target;
                        const daysVal =
                          existing.paceFlow.idealLine.totalDays || existing.analytics.daysRemaining || 30;
                        setCommitMode(mode);
                        setTargetDaysInput(String(Math.max(1, daysVal)));
                        setCommitValueInput(String(targetVal ?? (mode === 'time' ? 60 : 2)));
                        setParsedStartDate(existing.userPlaylist.plan_start_date);
                        setParsedTargetDate(existing.userPlaylist.plan_target_date);
                      } else {
                        setCommitMode('lectures');
                        setTargetDaysInput('30');
                        setCommitValueInput('2');
                        setParsedStartDate(null);
                        setParsedTargetDate(null);
                      }
                    }
                  }}
                  className="w-full px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md text-body-sm text-on-surface focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {playlists.map((p) => (
                    <option key={p.youtubePlaylistId} value={p.youtubePlaylistId}>
                      {p.playlist?.title ?? p.youtubePlaylistId} ({p.analytics.totalVideos} videos)
                    </option>
                  ))}
                </select>
              </div>

              {/* Mode Switch (2 Flat Tabs) */}
              <div className="grid grid-cols-2 gap-gutter-sm" role="tablist" aria-label="Plan creation mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={modalTab === 'set'}
                  onClick={() => setModalTab('set')}
                  className={`px-gutter-md py-gutter-sm rounded-md border font-label text-label-lg transition-colors duration-state-change ${
                    modalTab === 'set'
                      ? 'border-primary bg-primary-tint text-primary'
                      : 'border-border bg-surface-elevated text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  Set Plan
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={modalTab === 'upload'}
                  onClick={() => setModalTab('upload')}
                  className={`px-gutter-md py-gutter-sm rounded-md border font-label text-label-lg transition-colors duration-state-change ${
                    modalTab === 'upload'
                      ? 'border-primary bg-primary-tint text-primary'
                      : 'border-border bg-surface-elevated text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  Upload Plan
                </button>
              </div>

              {modalError ? (
                <div
                  role="alert"
                  className="bg-surface-elevated border border-error rounded-md px-gutter-md py-gutter-sm font-body text-body-sm text-on-surface"
                >
                  {modalError}
                </div>
              ) : null}

              {/* Tab 1: Set Plan */}
              {modalTab === 'set' ? (
                <div className="flex flex-col gap-gutter-md">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <label htmlFor="plan-days-input" className="font-label text-label-md text-on-surface-muted">
                        Completion Goal (days)
                      </label>
                      <input
                        id="plan-days-input"
                        type="number"
                        min={1}
                        value={targetDaysInput}
                        onChange={(e) => {
                          setTargetDaysInput(e.target.value);
                          setParsedTargetDate(null);
                        }}
                        className="w-full px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-mono text-mono-sm text-on-surface tabular-nums focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </div>

                    <div className="flex flex-col gap-gutter-xs">
                      <label htmlFor="plan-commit-input" className="font-label text-label-md text-on-surface-muted">
                        {commitMode === 'time' ? 'Minutes per day' : 'Lectures per day'}
                      </label>
                      <input
                        id="plan-commit-input"
                        type="number"
                        min={1}
                        value={commitValueInput}
                        onChange={(e) => setCommitValueInput(e.target.value)}
                        className="w-full px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-mono text-mono-sm text-on-surface tabular-nums focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </div>
                  </div>

                  {/* Daily Commitment Toggle */}
                  <div className="flex items-center justify-between gap-gutter-md">
                    <span className="font-label text-label-md text-on-surface-muted">
                      Daily Commitment
                    </span>
                    <div className="inline-flex items-center gap-gutter-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setCommitMode('lectures');
                          setCommitValueInput('2');
                        }}
                        className={`px-gutter-md py-gutter-xs rounded border font-label text-label-md ${
                          commitMode === 'lectures'
                            ? 'border-primary bg-primary-tint text-primary'
                            : 'border-border bg-surface-elevated text-on-surface-muted hover:text-on-surface'
                        }`}
                      >
                        Lectures / day
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCommitMode('time');
                          setCommitValueInput('60');
                        }}
                        className={`px-gutter-md py-gutter-xs rounded border font-label text-label-md ${
                          commitMode === 'time'
                            ? 'border-primary bg-primary-tint text-primary'
                            : 'border-border bg-surface-elevated text-on-surface-muted hover:text-on-surface'
                        }`}
                      >
                        Time / day
                      </button>
                    </div>
                  </div>

                  {/* Live Math Check */}
                  <p className="font-mono text-mono-sm text-on-surface-muted bg-surface-elevated border border-border rounded-md px-gutter-md py-gutter-sm tabular-nums">
                    {commitMode === 'lectures'
                      ? `${totalLectures} lectures at ${numericCommit}/day = ${computedDaysFromCommit} days`
                      : `${totalLectures} lectures (${totalSpeedMins} mins) at ${numericCommit} mins/day = ${computedDaysFromCommit} days`}
                  </p>
                </div>
              ) : (
                /* Tab 2: Upload Plan */
                <div className="flex flex-col gap-gutter-md">
                  <label
                    htmlFor="plan-file-input"
                    className="cursor-pointer bg-surface-elevated border border-dashed border-border rounded-md p-gutter-xl flex flex-col items-center justify-center gap-gutter-sm text-center hover:border-border-subtle transition-colors duration-state-change"
                  >
                    <span className="material-symbols-outlined icon-lg text-on-surface-muted" aria-hidden="true">
                      upload_file
                    </span>
                    <span className="font-body text-body-sm text-on-surface">
                      {uploadedFileName
                        ? `Loaded: ${uploadedFileName}`
                        : 'Click to upload plan file (.txt, .md, .csv, .json)'}
                    </span>
                    <input
                      id="plan-file-input"
                      type="file"
                      accept=".txt,.md,.csv,.json"
                      onChange={(e) => void handleFileUpload(e)}
                      className="sr-only"
                    />
                  </label>

                  {/* Clean Preview Box */}
                  <div className="bg-surface-elevated border border-border rounded-md p-gutter-md flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                      EXTRACTED PLAN PREVIEW
                    </span>
                    <div className="flex items-center justify-between gap-gutter-md pt-gutter-xs">
                      <span className="font-body text-body-sm text-on-surface-muted">
                        Target Timeframe
                      </span>
                      <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                        {parsedTargetDate
                          ? formatShortDate(parsedTargetDate) ?? parsedTargetDate
                          : `${targetDaysInput} Days`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-gutter-md">
                      <span className="font-body text-body-sm text-on-surface-muted">
                        Daily Commitment
                      </span>
                      <span className="font-mono text-mono-sm text-primary tabular-nums">
                        {commitValueInput}{' '}
                        {commitMode === 'time' ? 'mins / day' : 'lectures / day'}
                      </span>
                    </div>
                    {uploadResult && uploadResult.warnings.length > 0 ? (
                      <ul className="pt-gutter-xs border-t border-border mt-gutter-xs flex flex-col gap-gutter-xs">
                        {uploadResult.warnings.map((w) => (
                          <li key={w} className="font-body text-body-sm text-on-surface-muted">
                            • {w}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <footer className="px-gutter-xl py-gutter-lg border-t border-border flex items-center justify-end gap-gutter-md">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-gutter-lg py-gutter-sm rounded-md border border-border bg-surface-elevated text-on-surface-muted font-label text-label-lg hover:text-on-surface transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSaving || !selectedPlaylistId}
                onClick={() => void handleSavePlan()}
                className="px-gutter-lg py-gutter-sm rounded-md border border-primary bg-primary text-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50 transition-opacity duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {isSaving ? 'Saving...' : 'Save Plan'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </>
  );
}
