import { useEffect, useState } from 'react';
import { formatDuration, formatShortDate } from '../lib/analytics';
import type { EnrichedUserPlaylist } from '../hooks/useTrackerData';

interface MyPlaylistsPageProps {
  playlists: EnrichedUserPlaylist[];
  primaryPlaylistId: string | null;
  onNavigate: (path: string) => void;
  onOpenAddPlaylist: () => void;
  onDeletePlaylist: (youtubePlaylistId: string) => Promise<void>;
  onSelectPrimaryPlaylist: (youtubePlaylistId: string | null) => Promise<void>;
}

type FilterTab = 'all' | 'in-progress' | 'completed';

export function MyPlaylistsPage({
  playlists,
  primaryPlaylistId,
  onNavigate,
  onOpenAddPlaylist,
  onDeletePlaylist,
  onSelectPrimaryPlaylist,
}: MyPlaylistsPageProps) {
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  useEffect(() => {
    const closeMenu = () => setOpenMenuId(null);
    document.addEventListener('click', closeMenu);
    return () => document.removeEventListener('click', closeMenu);
  }, []);

  const filtered = playlists.filter(
    (entry) => activeFilter === 'all' || entry.status === activeFilter,
  );

  return (
    <main className="p-page-margin flex flex-col gap-gutter-xl">
      {/* Page Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-lg">
        <div className="flex items-baseline gap-gutter-md">
          <h1 className="font-headline text-headline-lg font-bold uppercase text-on-surface">
            My Playlists
          </h1>
          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
            {playlists.length} {playlists.length === 1 ? 'playlist' : 'playlists'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-lg">
          {/* Brutalist Filter Tabs */}
          <div className="flex items-center gap-gutter-sm" role="tablist" aria-label="Filter playlists">
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'in-progress', label: 'In Progress' },
                { key: 'completed', label: 'Completed' },
              ] as const
            ).map((tab) => {
              const isSelected = activeFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveFilter(tab.key)}
                  className={`px-gutter-md py-gutter-xs rounded-md font-mono text-mono-sm font-semibold border transition-colors duration-state-change ${
                    isSelected
                      ? 'bg-bp-blue text-white border-bp-border-soft bp-btn'
                      : 'text-on-surface border-bp-border-soft bg-surface hover:bg-surface-elevated'
                  }`}
                >
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Primary + Add Playlist Button */}
          <button
            type="button"
            onClick={onOpenAddPlaylist}
            className="inline-flex items-center justify-center px-gutter-lg py-gutter-sm bg-bp-blue text-white rounded-md bp-btn font-mono text-mono-sm font-semibold uppercase"
          >
            <span>+ Add Playlist</span>
          </button>
        </div>
      </div>

      {/* Playlists Grid or Empty State */}
      {filtered.length === 0 ? (
        <section
          aria-label="Empty playlists state"
          className="bp-card rounded-md p-section flex flex-col items-center justify-center gap-gutter-lg text-center"
        >
          <p className="font-body text-body-md text-on-surface-muted">
            {playlists.length === 0 ? 'No playlists added yet' : 'No playlists match this filter'}
          </p>
          <button
            type="button"
            onClick={onOpenAddPlaylist}
            className="inline-flex items-center justify-center px-gutter-lg py-gutter-sm bg-bp-blue text-white rounded-md bp-btn font-mono text-mono-sm font-semibold uppercase"
          >
            <span>+ Add Playlist</span>
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-xl">
          {filtered.map((entry) => {
            const { analytics, userPlaylist, playlist, youtubePlaylistId } = entry;
            const isCompleted = analytics.completionPercent === 100;
            const isPrimary = primaryPlaylistId === youtubePlaylistId;
            const pacePill =
              userPlaylist.plan_daily_mode && userPlaylist.plan_daily_target
                ? userPlaylist.plan_daily_mode === 'time'
                  ? `${userPlaylist.plan_daily_target}m/day`
                  : `${userPlaylist.plan_daily_target}/day`
                : `${analytics.playbackSpeed}x`;
            const targetDateLabel = userPlaylist.plan_target_date
              ? formatShortDate(userPlaylist.plan_target_date) ?? userPlaylist.plan_target_date
              : 'No target';

            return (
              <article
                key={youtubePlaylistId}
                onClick={(e) => {
                  const target = e.target as HTMLElement;
                  if (target.closest('button') || target.closest('a')) return;
                  onNavigate(`/playlist/${encodeURIComponent(youtubePlaylistId)}`);
                }}
                className="cursor-pointer bp-card rounded-md p-gutter-xl flex flex-col justify-between gap-gutter-lg hover:-translate-y-0.5 transition-transform duration-state-change"
              >
                <div className="flex flex-col gap-gutter-lg">
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs min-w-0">
                      <h2 className="font-headline text-headline-md font-bold text-on-surface">
                        {playlist?.title ?? youtubePlaylistId}
                      </h2>
                      <p className="font-body text-body-sm text-on-surface-muted">
                        {playlist?.channel_name || 'YouTube'}
                        {isPrimary ? ' · Primary' : ''}
                      </p>
                    </div>

                    {/* Minimal Menu Button */}
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        aria-label="Playlist options"
                        aria-expanded={openMenuId === youtubePlaylistId}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId((cur) =>
                            cur === youtubePlaylistId ? null : youtubePlaylistId,
                          );
                        }}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface text-on-surface bp-btn"
                      >
                        <span className="material-symbols-outlined icon-md" aria-hidden="true">
                          more_horiz
                        </span>
                      </button>

                      {openMenuId === youtubePlaylistId ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 mt-gutter-xs w-44 bp-card-sm rounded-md py-gutter-xs z-20"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              onNavigate(`/study-plans?playlist=${encodeURIComponent(youtubePlaylistId)}`);
                            }}
                            className="w-full text-left block px-gutter-md py-gutter-sm font-body text-body-sm text-on-surface hover:bg-surface-elevated"
                          >
                            Edit Study Plan
                          </button>
                          {!isPrimary ? (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                void onSelectPrimaryPlaylist(youtubePlaylistId);
                              }}
                              className="w-full text-left block px-gutter-md py-gutter-sm font-body text-body-sm text-on-surface hover:bg-surface-elevated"
                            >
                              Set as Primary
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              void onDeletePlaylist(youtubePlaylistId);
                            }}
                            className="w-full text-left px-gutter-md py-gutter-sm font-body text-body-sm text-red-400 font-semibold hover:bg-surface-elevated"
                          >
                            Delete Playlist
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Metadata Pills */}
                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-bp-border-soft rounded text-on-surface font-semibold tabular-nums">
                      {analytics.totalVideos} Videos
                    </span>
                    <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-bp-border-soft rounded text-on-surface font-semibold tabular-nums">
                      {formatDuration(analytics.adjustedTotalSec)}
                    </span>
                    <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-bp-border-soft rounded text-bp-blue-soft font-semibold tabular-nums">
                      {pacePill}
                    </span>
                  </div>

                  {/* Progress Section */}
                  <div className="flex flex-col gap-gutter-sm">
                    <div className="flex items-center justify-between gap-gutter-md">
                      <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
                        {analytics.completedCount} / {analytics.totalVideos} checkpoints
                      </span>
                      <span
                        className={`font-mono text-mono-md font-bold tabular-nums ${
                          isCompleted ? 'text-success' : 'text-bp-blue-soft'
                        }`}
                      >
                        {analytics.completionPercent}%
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-surface-elevated border border-bp-border-soft rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isCompleted ? 'bg-success' : 'bg-bp-blue'}`}
                        style={{ width: `${analytics.completionPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Bottom Row */}
                <footer className="pt-gutter-md border-t border-bp-border-soft flex items-center justify-between gap-gutter-md">
                  <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                    {formatDuration(analytics.adjustedRemainingSec)} left · Target: {targetDateLabel}
                  </span>
                  <a
                    href={`/playlist/${encodeURIComponent(youtubePlaylistId)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/playlist/${encodeURIComponent(youtubePlaylistId)}`);
                    }}
                    className="font-mono text-mono-sm font-bold text-red-400 hover:underline shrink-0"
                  >
                    OPEN →
                  </a>
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
