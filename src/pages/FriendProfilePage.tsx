import { useEffect, useState } from 'react';
import { fetchFriendProfile, formatDurationHM, getInitials } from '../services/socialService';
import type { FriendProfileData } from '../types/social';

interface FriendProfilePageProps {
  targetUserId: string;
  onNavigate: (path: string) => void;
}

export function FriendProfilePage({ targetUserId, onNavigate }: FriendProfilePageProps) {
  const [data, setData] = useState<FriendProfileData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    void fetchFriendProfile(targetUserId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load friend profile.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [targetUserId]);

  if (isLoading) {
    return (
      <main className="p-page-margin">
        <div className="bg-surface border border-border rounded-lg p-gutter-xl flex items-center gap-gutter-md">
          <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" aria-hidden="true" />
          <span className="font-body text-body-sm text-on-surface-muted">
            Loading learner profile...
          </span>
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="p-page-margin flex flex-col gap-gutter-lg">
        <div>
          <button
            type="button"
            onClick={() => onNavigate('/friends')}
            className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-on-surface-muted hover:text-on-surface"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Friends</span>
          </button>
        </div>
        <div
          role="alert"
          className="bg-surface border border-error rounded-lg p-gutter-xl flex flex-col gap-gutter-sm"
        >
          <h2 className="font-title text-title-md text-on-surface">Profile unavailable</h2>
          <p className="font-body text-body-sm text-on-surface-muted">
            {error ?? 'This profile is private.'}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="p-page-margin flex flex-col gap-gutter-xl">
      <div>
        <button
          type="button"
          onClick={() => onNavigate('/friends')}
          className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-on-surface-muted hover:text-on-surface transition-colors duration-state-change"
        >
          <span aria-hidden="true">←</span>
          <span>Back to Friends</span>
        </button>
      </div>

      {/* Top Profile Header Card */}
      <section
        aria-label="Friend profile overview"
        className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-xl"
      >
        <div className="flex items-start gap-gutter-xl min-w-0">
          {data.avatar_url ? (
            <img
              src={data.avatar_url}
              alt={data.display_name}
              className="w-14 h-14 rounded-full border border-border object-cover shrink-0"
            />
          ) : (
            <div
              className="w-14 h-14 rounded-full bg-surface-elevated border border-border flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <span className="font-title text-title-md text-on-surface">
                {getInitials(data.display_name)}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-gutter-sm min-w-0">
            <h2 className="font-headline text-headline-lg text-on-surface leading-tight">
              {data.display_name}
            </h2>
            <p className="font-body text-body-md text-on-surface">
              {data.bio || 'Focused on consistent YouTube playlist learning.'}
            </p>
            <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
              <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-primary-tint border border-primary rounded-md text-primary tabular-nums">
                {data.current_streak}-day streak
              </span>
              <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface-muted tabular-nums">
                {data.total_active_days} days active
              </span>
              {data.is_friend ? (
                <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-success">
                  Friend
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* 4 KPI Stat Cards */}
      <section
        aria-label="Friend statistics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-lg"
      >
        <article className="bg-surface border border-border rounded-lg p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            CHECKPOINTS DONE
          </span>
          <span className="font-headline text-headline-lg font-bold text-primary tabular-nums leading-none">
            {data.stats.checkpoints_done}
          </span>
          <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
            across {data.stats.playlists_total}{' '}
            {data.stats.playlists_total === 1 ? 'playlist' : 'playlists'}
          </span>
        </article>

        <article className="bg-surface border border-border rounded-lg p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            TIME WATCHED
          </span>
          <span className="font-headline text-headline-lg font-bold text-primary tabular-nums leading-none">
            {formatDurationHM(data.stats.time_watched_sec)}
          </span>
          <span className="font-body text-body-sm text-on-surface-muted">total study time</span>
        </article>

        <article className="bg-surface border border-border rounded-lg p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            PLAYLISTS COMPLETED
          </span>
          <span className="font-headline text-headline-lg font-bold text-primary tabular-nums leading-none">
            {data.stats.playlists_completed} / {data.stats.playlists_total}
          </span>
          <span className="font-body text-body-sm text-on-surface-muted">completed</span>
        </article>

        <article className="bg-surface border border-border rounded-lg p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            STUDY GROUPS
          </span>
          <span className="font-headline text-headline-lg font-bold text-primary tabular-nums leading-none">
            {data.stats.study_groups_count}
          </span>
          <span className="font-body text-body-sm text-on-surface-muted">active groups</span>
        </article>
      </section>

      {/* Current Focus + Shared Playlists Comparison */}
      <section className="grid grid-cols-1 lg:grid-cols-5 gap-gutter-lg items-start">
        <article className="lg:col-span-2 bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-md">
          <header className="pb-gutter-md border-b border-border">
            <h3 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              CURRENT FOCUS
            </h3>
          </header>
          <p className="font-body text-body-md text-on-surface">
            {data.current_focus || 'No current focus specified.'}
          </p>
        </article>

        <article className="lg:col-span-3 bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-xl">
          <header className="pb-gutter-md border-b border-border flex items-center justify-between gap-gutter-md">
            <h3 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
              SHARED PLAYLISTS COMPARISON
            </h3>
            <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
              {data.shared_playlists.length} SHARED
            </span>
          </header>

          {data.shared_playlists.length === 0 ? (
            <p className="font-body text-body-sm text-on-surface-muted">
              You and {data.display_name} do not share any playlists yet.
            </p>
          ) : (
            <div className="flex flex-col gap-gutter-lg">
              {data.shared_playlists.map((pl, idx) => {
                const friendPct = Math.round(Number(pl.friend_pct ?? 0));
                const yourPct = Math.round(Number(pl.your_pct ?? 0));
                return (
                  <div
                    key={pl.youtube_playlist_id}
                    className={`flex flex-col gap-gutter-md ${
                      idx > 0 ? 'pt-gutter-md border-t border-border' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-gutter-md">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/playlist/${encodeURIComponent(pl.youtube_playlist_id)}`)
                        }
                        className="text-left font-title text-title-md text-on-surface hover:text-primary truncate"
                      >
                        {pl.title}
                      </button>
                      <span className="font-body text-body-sm text-on-surface-muted shrink-0 tabular-nums">
                        {pl.total_videos} videos
                      </span>
                    </div>

                    <div className="flex flex-col gap-gutter-xs">
                      <div className="flex items-center justify-between text-body-sm">
                        <span className="text-on-surface-muted">{data.display_name}</span>
                        <span
                          className={`font-mono text-mono-sm tabular-nums ${
                            friendPct >= 100 ? 'text-success' : 'text-primary'
                          }`}
                        >
                          {friendPct}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-surface-elevated rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            friendPct >= 100 ? 'bg-success' : 'bg-primary'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, friendPct))}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-gutter-xs">
                      <div className="flex items-center justify-between text-body-sm">
                        <span className="text-on-surface-muted">You</span>
                        <span
                          className={`font-mono text-mono-sm tabular-nums ${
                            yourPct >= 100 ? 'text-success' : 'text-on-surface'
                          }`}
                        >
                          {yourPct}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-surface-elevated rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            yourPct >= 100 ? 'bg-success' : 'bg-on-surface-muted'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, yourPct))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>
      </section>
    </main>
  );
}
