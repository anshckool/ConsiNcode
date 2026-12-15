import { useEffect, useMemo, useRef, useState } from 'react';
import { formatShortMonthDay, GroupPaceFlowChart } from '../components/GroupPaceFlowChart';
import { YouTubeWatchPlayer } from '../components/YouTubeWatchPlayer';
import type { EnrichedUserPlaylist } from '../hooks/useTrackerData';
import { formatDuration } from '../lib/analytics';
import type { WatchHeartbeatPayload } from '../lib/watchTracker';
import { formatDurationHM, getInitials } from '../services/socialService';
import type { PlaylistVideo, UserCheckpoint, WatchHeartbeatResult } from '../types/database';
import type {
  GroupPaceFlowMember,
  GroupPaceFlowPayload,
  LeaderboardRow,
  StudyGroupSummary,
} from '../types/social';

interface GroupDetailPageProps {
  slugOrCode: string;
  groups: StudyGroupSummary[];
  leaderboardsByGroupId: Record<string, LeaderboardRow[]>;
  paceFlowByGroupId: Record<string, GroupPaceFlowPayload>;
  playlists: EnrichedUserPlaylist[];
  playlistVideosByPlaylistId: Record<string, PlaylistVideo[]>;
  checkpoints: UserCheckpoint[];
  onLoadWorkspace: (youtubePlaylistId: string) => Promise<unknown>;
  onSendWatchHeartbeat: (
    youtubePlaylistId: string,
    videoId: string,
    payload: WatchHeartbeatPayload,
  ) => Promise<WatchHeartbeatResult | null>;
  onJoinGroup: (identifier: string) => Promise<{
    id: string;
    name: string;
    slug: string;
    join_code: string;
    youtube_playlist_id: string;
  }>;
  onLoadLeaderboard: (groupId: string) => Promise<LeaderboardRow[]>;
  onSaveGroupGoal: (
    groupId: string,
    startDate: string | null,
    endDate: string | null,
  ) => Promise<void>;
  onToggleAnonymous: (groupId: string, nextValue: boolean) => Promise<void>;
  onLeaveGroup: (groupId: string) => Promise<void>;
  onOpenInviteFriends: (group: StudyGroupSummary) => void;
  onNavigate: (path: string) => void;
}

function resolveLeaderboardMemberMatch(
  row: LeaderboardRow,
  paceMembers: ReadonlyArray<GroupPaceFlowMember>,
): { memberKey: string; maskedName: string } {
  if (row.is_current_user) {
    return { memberKey: 'self', maskedName: row.display_name };
  }
  const byRank = paceMembers.find((m) => m.rank === row.rank && !m.is_current_user);
  if (byRank) {
    return {
      memberKey: byRank.member_key,
      maskedName: row.is_anonymous ? byRank.display_name : row.display_name,
    };
  }
  return {
    memberKey: row.is_anonymous ? `anon_rank_${row.rank}` : row.user_id,
    maskedName: row.is_anonymous ? 'Anonymous' : row.display_name,
  };
}

export function GroupDetailPage({
  slugOrCode,
  groups,
  leaderboardsByGroupId,
  paceFlowByGroupId,
  playlists,
  playlistVideosByPlaylistId,
  checkpoints,
  onLoadWorkspace,
  onSendWatchHeartbeat,
  onJoinGroup,
  onLoadLeaderboard,
  onSaveGroupGoal,
  onToggleAnonymous,
  onLeaveGroup,
  onOpenInviteFriends,
  onNavigate,
}: GroupDetailPageProps) {
  const [isJoiningOrLoading, setIsJoiningOrLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [highlightedMemberKey, setHighlightedMemberKey] = useState<string | null>(null);
  const [pinnedMemberKey, setPinnedMemberKey] = useState<string | null>(null);

  const group = useMemo(() => {
    const normalized = slugOrCode.trim().toLowerCase();
    return (
      groups.find(
        (g) =>
          g.slug.toLowerCase() === normalized || g.join_code.toLowerCase() === normalized,
      ) ?? null
    );
  }, [groups, slugOrCode]);

  useEffect(() => {
    let cancelled = false;

    async function ensureJoinedAndLoad() {
      setError(null);
      if (group) {
        setIsJoiningOrLoading(true);
        try {
          await onLoadLeaderboard(group.id);
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Failed to load leaderboard.');
          }
        } finally {
          if (!cancelled) setIsJoiningOrLoading(false);
        }
        return;
      }

      setIsJoiningOrLoading(true);
      try {
        const joined = await onJoinGroup(slugOrCode);
        if (!cancelled) {
          await onLoadLeaderboard(joined.id);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not join or find study group.');
        }
      } finally {
        if (!cancelled) setIsJoiningOrLoading(false);
      }
    }

    void ensureJoinedAndLoad();

    return () => {
      cancelled = true;
    };
  }, [group?.id, slugOrCode, onJoinGroup, onLoadLeaderboard]);

  const leaderboard = group ? (leaderboardsByGroupId[group.id] ?? []) : [];
  const [isWatchOpen, setIsWatchOpen] = useState(false);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const requestedPlaylistRef = useRef<string | null>(null);

  const groupPlaylistId = group?.youtube_playlist_id ?? '';
  const groupVideos = useMemo(
    () => (groupPlaylistId ? (playlistVideosByPlaylistId[groupPlaylistId] ?? []) : []),
    [groupPlaylistId, playlistVideosByPlaylistId],
  );

  const groupPlaybackSpeed = useMemo(() => {
    if (!groupPlaylistId) return 1;
    const match = playlists.find((p) => p.youtubePlaylistId === groupPlaylistId);
    return match?.userPlaylist.playback_speed ?? 1;
  }, [groupPlaylistId, playlists]);

  const checkpointByVideoId = useMemo(() => {
    const map = new Map<string, UserCheckpoint>();
    for (const cp of checkpoints) {
      if (cp.youtube_playlist_id === groupPlaylistId) {
        map.set(cp.video_id, cp);
      }
    }
    return map;
  }, [checkpoints, groupPlaylistId]);

  useEffect(() => {
    setIsWatchOpen(false);
    setActiveVideoId(null);
    requestedPlaylistRef.current = null;
  }, [group?.id]);

  useEffect(() => {
    if (!groupPlaylistId) return;
    if (groupVideos.length > 0) return;
    if (requestedPlaylistRef.current === groupPlaylistId) return;
    requestedPlaylistRef.current = groupPlaylistId;
    void onLoadWorkspace(groupPlaylistId);
  }, [groupPlaylistId, groupVideos.length, onLoadWorkspace]);

  const handleToggleInTabWatch = () => {
    if (isWatchOpen) {
      setIsWatchOpen(false);
      return;
    }
    if (!activeVideoId && groupVideos.length > 0) {
      const nextUnverified =
        groupVideos.find((v) => !checkpointByVideoId.get(v.id)?.is_verified) ?? groupVideos[0];
      setActiveVideoId(nextUnverified.id);
    }
    setIsWatchOpen(true);
  };

  const handleGroupHeartbeat = async (
    youtubePlaylistId: string,
    videoId: string,
    payload: WatchHeartbeatPayload,
  ): Promise<WatchHeartbeatResult | null> => {
    const result = await onSendWatchHeartbeat(youtubePlaylistId, videoId, payload);
    if (result?.just_verified && group) {
      void onLoadLeaderboard(group.id);
    }
    return result;
  };
  const groupPaceFlow = group ? (paceFlowByGroupId[group.id] ?? null) : null;
  const effectiveHighlightedKey = highlightedMemberKey ?? pinnedMemberKey;

  useEffect(() => {
    setHighlightedMemberKey(null);
    setPinnedMemberKey(null);
  }, [group?.id]);

  function handleCopyInviteLink() {
    if (!group) return;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://consincode.pages.dev';
    const link = `${origin}/groups/${group.slug}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link).catch(() => {});
    }
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 1500);
  }

  async function handleLeave() {
    if (!group) return;
    try {
      await onLeaveGroup(group.id);
      onNavigate('/groups');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to leave study group.');
    }
  }

  if (isJoiningOrLoading && !group) {
    return (
      <main className="p-page-margin">
        <div className="bg-surface border border-border rounded-lg p-gutter-xl flex items-center gap-gutter-md">
          <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" aria-hidden="true" />
          <span className="font-body text-body-sm text-on-surface-muted">
            Joining study group and loading leaderboard...
          </span>
        </div>
      </main>
    );
  }

  if (error && !group) {
    return (
      <main className="p-page-margin flex flex-col gap-gutter-lg">
        <div>
          <button
            type="button"
            onClick={() => onNavigate('/groups')}
            className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-on-surface-muted hover:text-on-surface"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Study Groups</span>
          </button>
        </div>
        <div
          role="alert"
          className="bg-surface border border-error rounded-lg p-gutter-xl flex flex-col gap-gutter-sm"
        >
          <h2 className="font-title text-title-md text-on-surface">Unable to open study group</h2>
          <p className="font-body text-body-sm text-on-surface-muted">{error}</p>
        </div>
      </main>
    );
  }

  if (!group) return null;

  return (
    <main className="p-page-margin flex flex-col gap-gutter-lg">
      {/* 1. Top Breadcrumb */}
      <div className="flex items-center justify-between gap-gutter-md">
        <button
          type="button"
          onClick={() => onNavigate('/groups')}
          className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-on-surface-muted hover:text-on-surface transition-colors duration-state-change"
        >
          <span aria-hidden="true">←</span>
          <span>Back to Study Groups</span>
        </button>

        <button
          type="button"
          onClick={() => void handleLeave()}
          className="font-label text-label-md text-on-surface-muted hover:text-error transition-colors duration-state-change"
        >
          Leave Group
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="bg-surface-elevated border border-error rounded-md px-gutter-lg py-gutter-sm font-body text-body-sm text-on-surface"
        >
          {error}
        </div>
      ) : null}

      {/* 2. Full-Width Group Header Card */}
      <section
        aria-label="Study group summary"
        className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg"
      >
        <div className="flex flex-wrap items-start justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs min-w-0">
            <div className="flex flex-wrap items-center gap-gutter-md">
              <h2 className="font-headline text-headline-lg text-on-surface leading-tight">
                {group.name}
              </h2>
              <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface-muted">
                /{group.slug}
              </span>
            </div>
            <p className="font-body text-body-md text-on-surface-muted">
              {group.playlist_title}
              {group.playlist_channel ? ` • ${group.playlist_channel}` : ''}
            </p>
          </div>

          {groupPaceFlow?.target_start_date && groupPaceFlow?.target_end_date ? (
            <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface tabular-nums shrink-0">
              Group Goal: {formatShortMonthDay(groupPaceFlow.target_start_date)} →{' '}
              {formatShortMonthDay(groupPaceFlow.target_end_date)}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-gutter-lg pt-gutter-md border-t border-border">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface tabular-nums">
              {group.total_videos} Videos
            </span>
            <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface tabular-nums">
              {formatDurationHM(group.total_duration_sec)}
            </span>
            <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface tabular-nums">
              {group.member_count} {group.member_count === 1 ? 'Member' : 'Members'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-md shrink-0">
            <button
              type="button"
              onClick={handleToggleInTabWatch}
              className={`inline-flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded-md font-label text-label-lg transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isWatchOpen
                  ? 'bg-primary-tint border border-primary text-primary'
                  : 'bg-primary text-on-primary hover:opacity-90'
              }`}
            >
              <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                {isWatchOpen ? 'close' : 'play_arrow'}
              </span>
              <span>{isWatchOpen ? 'Close Video Player' : 'Watch Video'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onNavigate(`/playlist/${encodeURIComponent(group.youtube_playlist_id)}`)
              }
              className="inline-flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface hover:border-border-subtle transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span>Open Playlist Workspace</span>
              <span aria-hidden="true">→</span>
            </button>

            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="px-gutter-lg py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface hover:border-border-subtle transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {copiedInvite ? 'Copied Invite Link' : 'Copy Invite Link'}
            </button>

            <button
              type="button"
              onClick={() => onOpenInviteFriends(group)}
              className="px-gutter-lg py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface hover:border-border-subtle transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              + Invite Friends
            </button>

            <span className="font-mono text-mono-sm px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md text-on-surface tabular-nums">
              {group.join_code}
            </span>

            <div className="flex items-center gap-gutter-sm pl-gutter-xs">
              <span className="font-label text-label-md text-on-surface-muted">
                Anonymous Mode: {group.is_anonymous ? 'On' : 'Off'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={group.is_anonymous}
                aria-label="Anonymous Mode"
                onClick={() => void onToggleAnonymous(group.id, !group.is_anonymous)}
                className={`w-10 h-6 rounded-full border p-0.5 flex items-center transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  group.is_anonymous
                    ? 'bg-primary border-primary'
                    : 'bg-surface-elevated border-border'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full transition-transform duration-state-change ${
                    group.is_anonymous
                      ? 'bg-on-primary translate-x-4'
                      : 'bg-on-surface-muted translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2.5 In-Tab Watch Video inside Group */}
      {isWatchOpen && (
        <section
          aria-label="In-Tab Group Video Player"
          className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <span className="font-label text-label-sm uppercase tracking-wider text-primary">
                IN-TAB VERIFIED WATCH
              </span>
              <span className="font-body text-body-sm text-on-surface-muted">
                Watch 85% in-app to count toward Group Pace Flow &amp; streaks
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsWatchOpen(false)}
              className="px-gutter-md py-1 rounded border border-border bg-surface-elevated font-label text-label-md text-on-surface-muted hover:text-on-surface"
            >
              Hide
            </button>
          </div>

          {(() => {
            const activeVideo = activeVideoId
              ? groupVideos.find((v) => v.id === activeVideoId) ?? groupVideos[0] ?? null
              : groupVideos[0] ?? null;

            if (!activeVideo) {
              return (
                <p className="font-body text-body-sm text-on-surface-muted py-gutter-md">
                  Loading playlist videos...
                </p>
              );
            }

            return (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">
                <div className="lg:col-span-2">
                  <YouTubeWatchPlayer
                    youtubePlaylistId={group.youtube_playlist_id}
                    video={activeVideo}
                    checkpoint={checkpointByVideoId.get(activeVideo.id)}
                    playbackSpeed={groupPlaybackSpeed}
                    onSendHeartbeat={handleGroupHeartbeat}
                    onClose={() => setIsWatchOpen(false)}
                  />
                </div>
                <div className="bg-surface-elevated border border-border rounded-lg overflow-hidden">
                  <div className="px-gutter-md py-gutter-sm border-b border-border flex items-center justify-between">
                    <span className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
                      PLAYLIST VIDEOS ({groupVideos.length})
                    </span>
                  </div>
                  <ul className="max-h-80 overflow-y-auto divide-y divide-border">
                    {groupVideos.map((video) => {
                      const cp = checkpointByVideoId.get(video.id);
                      const isVerified = Boolean(cp?.is_verified);
                      const isSelected = video.id === activeVideo.id;
                      const pct =
                        video.duration_sec > 0
                          ? Math.min(
                              100,
                              Math.round(((cp?.verified_watched_sec ?? 0) / video.duration_sec) * 100),
                            )
                          : 0;

                      return (
                        <li key={video.id}>
                          <button
                            type="button"
                            onClick={() => setActiveVideoId(video.id)}
                            className={`w-full text-left px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm transition-colors ${
                              isSelected
                                ? 'bg-primary-tint text-on-surface'
                                : 'hover:bg-surface text-on-surface-muted'
                            }`}
                          >
                            <div className="min-w-0 flex items-center gap-gutter-sm">
                              <span
                                className={`font-mono text-mono-sm tabular-nums shrink-0 ${
                                  isVerified
                                    ? 'text-success'
                                    : isSelected
                                      ? 'text-primary'
                                      : 'text-on-surface-muted'
                                }`}
                              >
                                #{String(video.position).padStart(2, '0')}
                              </span>
                              <span className="font-body text-body-sm truncate">{video.title}</span>
                            </div>
                            <div className="flex items-center gap-gutter-xs shrink-0">
                              {isVerified ? (
                                <span className="font-mono text-label-sm text-success">Verified</span>
                              ) : cp?.is_completed ? (
                                <span className="font-mono text-label-sm text-on-surface-muted">Manual</span>
                              ) : pct > 0 ? (
                                <span className="font-mono text-label-sm text-primary tabular-nums">
                                  {pct}%
                                </span>
                              ) : null}
                              <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                                {formatDuration(video.duration_sec)}
                              </span>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {/* 3. Multi-Member Group Pace Flow */}
      <GroupPaceFlowChart
        payload={groupPaceFlow}
        isLoading={isJoiningOrLoading}
        activeMemberKey={effectiveHighlightedKey}
        onHoverMember={setHighlightedMemberKey}
        onSaveGroupGoal={(startDate, endDate) => onSaveGroupGoal(group.id, startDate, endDate)}
      />

      {/* 4. Main Full-Width Card: PLAYLIST LEADERBOARD */}
      <section
        aria-label="Playlist Leaderboard"
        className="bg-surface border border-border rounded-lg overflow-hidden"
      >
        <header className="px-gutter-xl py-gutter-lg border-b border-border flex items-center justify-between gap-gutter-md">
          <h3 className="font-label text-label-sm uppercase tracking-wider text-on-surface-muted">
            PLAYLIST LEADERBOARD
          </h3>
          <span className="font-body text-body-sm text-on-surface-muted">
            Ranked by verified watch %
          </span>
        </header>

        {/* Mobile Stacked Leaderboard Cards */}
        <div className="md:hidden divide-y divide-border tabular-nums">
          {leaderboard.length === 0 ? (
            <div className="px-gutter-xl py-gutter-xl font-body text-body-sm text-on-surface-muted text-center">
              {isJoiningOrLoading ? 'Loading leaderboard...' : 'No members found yet.'}
            </div>
          ) : (
            leaderboard.map((row) => {
              const pct = Math.round(row.verified_watch_time_pct ?? row.watch_time_pct);
              const totalPct = Math.round(row.watch_time_pct);
              const verifiedVideos = row.verified_videos_completed ?? row.videos_completed;
              const isDone = pct >= 100;
              const isHiddenOther = row.is_anonymous && !row.is_current_user;
              const rankHighlight = row.rank === 1 || row.is_current_user;
              const { memberKey, maskedName } = resolveLeaderboardMemberMatch(
                row,
                groupPaceFlow?.members ?? [],
              );
              const isSpotlighted = effectiveHighlightedKey === memberKey;

              return (
                <div
                  key={`mobile-${row.user_id}`}
                  role="button"
                  tabIndex={0}
                  onMouseEnter={() => setHighlightedMemberKey(memberKey)}
                  onMouseLeave={() => setHighlightedMemberKey(null)}
                  onClick={() =>
                    setPinnedMemberKey((prev) => (prev === memberKey ? null : memberKey))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setPinnedMemberKey((prev) => (prev === memberKey ? null : memberKey));
                    }
                  }}
                  className={`p-gutter-lg flex flex-col gap-gutter-sm transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isSpotlighted
                      ? 'bg-surface-elevated border-l-2 border-l-primary'
                      : row.is_current_user
                        ? 'bg-primary-tint/40'
                        : 'hover:bg-surface-elevated/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-gutter-md">
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <span
                        className={`font-mono text-mono-md shrink-0 ${
                          rankHighlight ? 'text-primary' : 'text-on-surface-muted'
                        }`}
                      >
                        #{row.rank}
                      </span>
                      <span className="font-body text-body-md text-on-surface truncate">
                        {isHiddenOther
                          ? maskedName
                          : row.is_current_user
                            ? row.is_anonymous
                              ? `${row.display_name} (Hidden)`
                              : row.display_name
                            : row.display_name}
                      </span>
                      {row.is_current_user ? (
                        <span className="font-label text-label-sm px-gutter-xs py-0.5 rounded bg-surface-elevated border border-primary text-primary shrink-0">
                          You
                        </span>
                      ) : null}
                    </div>
                    <span
                      className={`font-mono text-mono-sm shrink-0 ${
                        isDone
                          ? 'text-success'
                          : row.is_current_user
                            ? 'text-primary'
                            : 'text-on-surface'
                      }`}
                    >
                      {pct}%
                    </span>
                  </div>

                  <div className="h-1.5 bg-surface-elevated rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isDone ? 'bg-success' : 'bg-primary'}`}
                      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between font-mono text-mono-sm text-on-surface-muted">
                    <span>
                      {verifiedVideos} / {row.total_videos} verified
                      {row.videos_completed > verifiedVideos ? ` (${row.videos_completed} total)` : ''}
                    </span>
                    <span>
                      {formatDurationHM(row.verified_watched_sec ?? row.watched_sec)} • {row.current_streak}d
                      {totalPct > pct ? ` • ${totalPct}% total` : ''}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Leaderboard Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border bg-surface-elevated">
                <th
                  scope="col"
                  className="px-gutter-xl py-gutter-md font-label text-label-sm uppercase tracking-wider text-on-surface-muted w-20"
                >
                  RANK
                </th>
                <th
                  scope="col"
                  className="px-gutter-lg py-gutter-md font-label text-label-sm uppercase tracking-wider text-on-surface-muted"
                >
                  MEMBER
                </th>
                <th
                  scope="col"
                  className="px-gutter-lg py-gutter-md font-label text-label-sm uppercase tracking-wider text-on-surface-muted w-64"
                >
                  PROGRESS
                </th>
                <th
                  scope="col"
                  className="px-gutter-lg py-gutter-md font-label text-label-sm uppercase tracking-wider text-on-surface-muted w-32"
                >
                  VIDEOS
                </th>
                <th
                  scope="col"
                  className="px-gutter-lg py-gutter-md font-label text-label-sm uppercase tracking-wider text-on-surface-muted w-36"
                >
                  TIME WATCHED
                </th>
                <th
                  scope="col"
                  className="px-gutter-xl py-gutter-md font-label text-label-sm uppercase tracking-wider text-on-surface-muted text-right w-24"
                >
                  STREAK
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {leaderboard.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-gutter-xl py-gutter-xl font-body text-body-sm text-on-surface-muted text-center"
                  >
                    {isJoiningOrLoading ? 'Loading leaderboard...' : 'No members found yet.'}
                  </td>
                </tr>
              ) : (
                leaderboard.map((row) => {
                  const pct = Math.round(row.verified_watch_time_pct ?? row.watch_time_pct);
                  const totalPct = Math.round(row.watch_time_pct);
                  const verifiedVideos = row.verified_videos_completed ?? row.videos_completed;
                  const isDone = pct >= 100;
                  const isHiddenOther = row.is_anonymous && !row.is_current_user;
                  const rankHighlight = row.rank === 1 || row.is_current_user;
                  const { memberKey, maskedName } = resolveLeaderboardMemberMatch(
                    row,
                    groupPaceFlow?.members ?? [],
                  );
                  const isSpotlighted = effectiveHighlightedKey === memberKey;

                  return (
                    <tr
                      key={row.user_id}
                      onMouseEnter={() => setHighlightedMemberKey(memberKey)}
                      onMouseLeave={() => setHighlightedMemberKey(null)}
                      onClick={() =>
                        setPinnedMemberKey((prev) => (prev === memberKey ? null : memberKey))
                      }
                      className={`cursor-pointer transition-colors duration-state-change ${
                        isSpotlighted
                          ? 'bg-surface-elevated'
                          : row.is_current_user
                            ? 'bg-primary-tint/40 hover:bg-primary-tint/60'
                            : 'hover:bg-surface-elevated/60'
                      }`}
                    >
                      <td
                        className={`px-gutter-xl py-gutter-lg font-mono text-mono-md ${
                          rankHighlight ? 'text-primary' : 'text-on-surface-muted'
                        }`}
                      >
                        #{row.rank}
                      </td>
                      <td className="px-gutter-lg py-gutter-lg">
                        <div className="flex items-center gap-gutter-md">
                          {isHiddenOther ? (
                            <span
                              className="w-7 h-7 rounded-full bg-surface-elevated border border-border inline-flex items-center justify-center font-label text-label-sm text-on-surface-muted shrink-0"
                              aria-hidden="true"
                            >
                              ?
                            </span>
                          ) : row.avatar_url ? (
                            <img
                              src={row.avatar_url}
                              alt={row.display_name}
                              className={`w-7 h-7 rounded-full border object-cover shrink-0 ${
                                row.is_current_user ? 'border-primary' : 'border-border'
                              }`}
                            />
                          ) : (
                            <span
                              className={`w-7 h-7 rounded-full bg-surface-elevated border inline-flex items-center justify-center font-label text-label-sm shrink-0 ${
                                row.is_current_user
                                  ? 'border-primary text-primary'
                                  : 'border-border text-on-surface'
                              }`}
                              aria-hidden="true"
                            >
                              {getInitials(row.display_name)}
                            </span>
                          )}

                          {isHiddenOther ? (
                            <span className="font-body text-body-md text-on-surface-muted">
                              {maskedName}
                            </span>
                          ) : row.is_current_user ? (
                            <>
                              <span className="font-body text-body-md text-on-surface">
                                {row.is_anonymous ? `${row.display_name} (Hidden)` : row.display_name}
                              </span>
                              <span className="font-label text-label-sm px-gutter-sm py-0.5 rounded bg-surface-elevated border border-primary text-primary">
                                (You)
                              </span>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onNavigate(`/friends/${encodeURIComponent(row.user_id)}`);
                              }}
                              className="font-body text-body-md text-on-surface hover:text-primary transition-colors duration-state-change text-left"
                            >
                              {row.display_name}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-gutter-lg py-gutter-lg">
                        <div className="flex items-center gap-gutter-md">
                          <div className="flex-1 h-1.5 bg-surface-elevated rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                isDone ? 'bg-success' : 'bg-primary'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                            />
                          </div>
                          <span
                            className={`font-mono text-mono-sm w-10 text-right ${
                              isDone
                                ? 'text-success'
                                : row.is_current_user
                                  ? 'text-primary'
                                  : 'text-on-surface'
                            }`}
                          >
                            {pct}%
                          </span>
                        </div>
                      </td>
                      <td className="px-gutter-lg py-gutter-lg font-mono text-mono-sm text-on-surface">
                        <div>
                          {verifiedVideos} / {row.total_videos}
                        </div>
                        {row.videos_completed > verifiedVideos && (
                          <div className="text-label-sm text-on-surface-muted">
                            {row.videos_completed} total ({totalPct}%)
                          </div>
                        )}
                      </td>
                      <td className="px-gutter-lg py-gutter-lg font-mono text-mono-sm text-on-surface">
                        {formatDurationHM(row.verified_watched_sec ?? row.watched_sec)}
                      </td>
                      <td
                        className={`px-gutter-xl py-gutter-lg font-mono text-mono-sm text-right ${
                          row.is_current_user ? 'text-primary' : 'text-on-surface-muted'
                        }`}
                      >
                        {row.current_streak}d
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
