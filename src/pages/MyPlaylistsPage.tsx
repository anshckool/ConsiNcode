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
          <h1 className="font-headline text-headline-lg text-on-surface">My Playlists</h1>
          <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
            {playlists.length} {playlists.length === 1 ? 'playlist' : 'playlists'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-lg">
          {/* Minimal Text Filter Tabs */}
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
                  className={`px-gutter-md py-gutter-xs rounded font-label text-label-md border transition-colors duration-state-change ${
                    isSelected
                      ? 'text-primary bg-primary-tint border-primary'
                      : 'text-on-surface-muted border-border bg-surface hover:text-on-surface'
                  }`}
                >
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Solid Yellow + Add Playlist Button */}
          <button
            type="button"
            onClick={onOpenAddPlaylist}
            className="inline-flex items-center justify-center px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-md border border-primary font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span>+ Add Playlist</span>
          </button>
        </div>
      </div>

      {/* Playlists Grid or Empty State */}
      {filtered.length === 0 ? (
        <section
          aria-label="Empty playlists state"
          className="bg-surface border border-border rounded-lg p-section flex flex-col items-center justify-center gap-gutter-lg text-center"
        >
          <p className="font-body text-body-md text-on-surface-muted">
            {playlists.length === 0 ? 'No playlists added yet' : 'No playlists match this filter'}
          </p>
          <button
            type="button"
            onClick={onOpenAddPlaylist}
            className="inline-flex items-center justify-center px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-md border border-primary font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change"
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
                className="cursor-pointer bg-surface border border-border rounded-lg p-gutter-xl flex flex-col justify-between gap-gutter-lg hover:border-border-subtle transition-colors duration-state-change"
              >
                <div className="flex flex-col gap-gutter-lg">
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs min-w-0">
                      <h2 className="font-headline text-headline-md text-on-surface">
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
                        className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface hover:border-border-subtle transition-colors duration-state-change"
                      >
                        <span className="material-symbols-outlined icon-md" aria-hidden="true">
                          more_horiz
                        </span>
                      </button>

                      {openMenuId === youtubePlaylistId ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 mt-gutter-xs w-44 bg-surface-elevated border border-border rounded-md py-gutter-xs z-20"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              onNavigate(`/study-plans?playlist=${encodeURIComponent(youtubePlaylistId)}`);
                            }}
                            className="w-full text-left block px-gutter-md py-gutter-sm font-body text-body-sm text-on-surface hover:bg-surface"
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
                              className="w-full text-left block px-gutter-md py-gutter-sm font-body text-body-sm text-on-surface hover:bg-surface"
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
                            className="w-full text-left px-gutter-md py-gutter-sm font-body text-body-sm text-error hover:bg-surface"
                          >
                            Delete Playlist
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Metadata Pills */}
                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded text-on-surface-muted tabular-nums">
                      {analytics.totalVideos} Videos
                    </span>
                    <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded text-on-surface-muted tabular-nums">
                      {formatDuration(analytics.adjustedTotalSec)}
                    </span>
                    <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded text-on-surface-muted tabular-nums">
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
                        className={`font-mono text-mono-md tabular-nums ${
                          isCompleted ? 'text-success' : 'text-primary'
                        }`}
                      >
                        {analytics.completionPercent}%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-surface-elevated border border-border rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isCompleted ? 'bg-success' : 'bg-primary'}`}
                        style={{ width: `${analytics.completionPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Bottom Row */}
                <footer className="pt-gutter-md border-t border-border flex items-center justify-between gap-gutter-md">
                  <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                    {formatDuration(analytics.adjustedRemainingSec)} left · Target: {targetDateLabel}
                  </span>
                  <a
                    href={`/playlist/${encodeURIComponent(youtubePlaylistId)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/playlist/${encodeURIComponent(youtubePlaylistId)}`);
                    }}
                    className="font-label text-label-lg text-on-surface hover:text-primary transition-colors duration-state-change shrink-0"
                  >
                    Open →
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
