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
        <div className="brutal-card rounded-md p-gutter-xl flex items-center gap-gutter-md">
          <span className="w-2.5 h-2.5 rounded-full bg-brutal-blue shrink-0" aria-hidden="true" />
          <span className="font-body text-body-sm text-brutal-muted">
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
            className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-brutal-muted hover:text-brutal-ink"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Friends</span>
          </button>
        </div>
        <div
          role="alert"
          className="bg-brutal-surface border border-brutal-accent rounded-lg p-gutter-xl flex flex-col gap-gutter-sm"
        >
          <h2 className="font-title text-title-md text-brutal-ink">Profile unavailable</h2>
          <p className="font-body text-body-sm text-brutal-muted">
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
          className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-brutal-muted hover:text-brutal-ink transition-colors duration-state-change"
        >
          <span aria-hidden="true">←</span>
          <span>Back to Friends</span>
        </button>
      </div>

      {/* Top Profile Header Card */}
      <section
        aria-label="Friend profile overview"
        className="brutal-card rounded-md p-gutter-xl flex flex-col md:flex-row md:items-center md:justify-between gap-gutter-xl"
      >
        <div className="flex items-start gap-gutter-xl min-w-0">
          {data.avatar_url ? (
            <img
              src={data.avatar_url}
              alt={data.display_name}
              className="w-14 h-14 rounded-full border border-brutal-ink object-cover shrink-0"
            />
          ) : (
            <div
              className="w-14 h-14 rounded-full bg-brutal-bg border-2 border-brutal-ink flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <span className="font-title text-title-md text-brutal-ink">
                {getInitials(data.display_name)}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-gutter-sm min-w-0">
            <h2 className="font-headline text-headline-lg text-brutal-ink leading-tight">
              {data.display_name}
            </h2>
            <p className="font-body text-body-md text-brutal-ink">
              {data.bio || 'Focused on consistent YouTube playlist learning.'}
            </p>
            <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
              <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-brutal-bg border border-brutal-accent rounded-md text-brutal-accent tabular-nums">
                {data.current_streak}-day streak
              </span>
              <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded-md text-brutal-muted tabular-nums">
                {data.total_active_days} days active
              </span>
              {data.is_friend ? (
                <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded-md text-brutal-green">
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
        <article className="brutal-card rounded-md p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-brutal-muted">
            CHECKPOINTS DONE
          </span>
          <span className="font-headline text-headline-lg font-bold text-brutal-accent tabular-nums leading-none">
            {data.stats.checkpoints_done}
          </span>
          <span className="font-body text-body-sm text-brutal-muted tabular-nums">
            across {data.stats.playlists_total}{' '}
            {data.stats.playlists_total === 1 ? 'playlist' : 'playlists'}
          </span>
        </article>

        <article className="brutal-card rounded-md p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-brutal-muted">
            TIME WATCHED
          </span>
          <span className="font-headline text-headline-lg font-bold text-brutal-accent tabular-nums leading-none">
            {formatDurationHM(data.stats.time_watched_sec)}
          </span>
          <span className="font-body text-body-sm text-brutal-muted">total study time</span>
        </article>

        <article className="brutal-card rounded-md p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-brutal-muted">
            PLAYLISTS COMPLETED
          </span>
          <span className="font-headline text-headline-lg font-bold text-brutal-accent tabular-nums leading-none">
            {data.stats.playlists_completed} / {data.stats.playlists_total}
          </span>
          <span className="font-body text-body-sm text-brutal-muted">completed</span>
        </article>

        <article className="brutal-card rounded-md p-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm uppercase tracking-wider text-brutal-muted">
            STUDY GROUPS
          </span>
          <span className="font-headline text-headline-lg font-bold text-brutal-accent tabular-nums leading-none">
            {data.stats.study_groups_count}
          </span>
          <span className="font-body text-body-sm text-brutal-muted">active groups</span>
        </article>
      </section>

      {/* Current Focus + Shared Playlists Comparison */}
      <section className="grid grid-cols-1 lg:grid-cols-5 gap-gutter-lg items-start">
        <article className="lg:col-span-2 brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-md">
          <header className="pb-gutter-md border-b-2 border-brutal-ink">
            <h3 className="font-label text-label-sm uppercase tracking-wider text-brutal-muted">
              CURRENT FOCUS
            </h3>
          </header>
          <p className="font-body text-body-md text-brutal-ink">
            {data.current_focus || 'No current focus specified.'}
          </p>
        </article>

        <article className="lg:col-span-3 brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-xl">
          <header className="pb-gutter-md border-b-2 border-brutal-ink flex items-center justify-between gap-gutter-md">
            <h3 className="font-label text-label-sm uppercase tracking-wider text-brutal-muted">
              SHARED PLAYLISTS COMPARISON
            </h3>
            <span className="font-mono text-mono-sm text-brutal-muted tabular-nums">
              {data.shared_playlists.length} SHARED
            </span>
          </header>

          {data.shared_playlists.length === 0 ? (
            <p className="font-body text-body-sm text-brutal-muted">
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
                      idx > 0 ? 'pt-gutter-md border-t-2 border-brutal-ink' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-gutter-md">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/playlist/${encodeURIComponent(pl.youtube_playlist_id)}`)
                        }
                        className="text-left font-title text-title-md text-brutal-ink hover:text-brutal-accent truncate"
                      >
                        {pl.title}
                      </button>
                      <span className="font-body text-body-sm text-brutal-muted shrink-0 tabular-nums">
                        {pl.total_videos} videos
                      </span>
                    </div>

                    <div className="flex flex-col gap-gutter-xs">
                      <div className="flex items-center justify-between text-body-sm">
                        <span className="text-brutal-muted">{data.display_name}</span>
                        <span
                          className={`font-mono text-mono-sm tabular-nums ${
                            friendPct >= 100 ? 'text-brutal-green' : 'text-brutal-accent'
                          }`}
                        >
                          {friendPct}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-brutal-bg rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            friendPct >= 100 ? 'bg-brutal-green' : 'bg-brutal-blue'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, friendPct))}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-gutter-xs">
                      <div className="flex items-center justify-between text-body-sm">
                        <span className="text-brutal-muted">You</span>
                        <span
                          className={`font-mono text-mono-sm tabular-nums ${
                            yourPct >= 100 ? 'text-brutal-green' : 'text-brutal-ink'
                          }`}
                        >
                          {yourPct}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-brutal-bg rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            yourPct >= 100 ? 'bg-brutal-green' : 'bg-on-surface-muted'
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
