import { useEffect, useMemo, useState } from 'react';
import { formatShortMonthDay, GroupPaceFlowChart } from '../components/GroupPaceFlowChart';
import { formatDurationHM, getInitials } from '../services/socialService';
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
        <div className="brutal-card rounded-md p-gutter-xl flex items-center gap-gutter-md">
          <span className="w-2.5 h-2.5 rounded-full bg-brutal-blue shrink-0" aria-hidden="true" />
          <span className="font-body text-body-sm text-brutal-muted">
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
            className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-brutal-muted hover:text-brutal-ink"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Study Groups</span>
          </button>
        </div>
        <div
          role="alert"
          className="bg-brutal-surface border border-brutal-accent rounded-lg p-gutter-xl flex flex-col gap-gutter-sm"
        >
          <h2 className="font-title text-title-md text-brutal-ink">Unable to open study group</h2>
          <p className="font-body text-body-sm text-brutal-muted">{error}</p>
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
          className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-brutal-muted hover:text-brutal-ink transition-colors duration-state-change"
        >
          <span aria-hidden="true">←</span>
          <span>Back to Study Groups</span>
        </button>

        <button
          type="button"
          onClick={() => void handleLeave()}
          className="font-label text-label-md text-brutal-muted hover:text-brutal-accent transition-colors duration-state-change"
        >
          Leave Group
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="bg-brutal-bg border border-brutal-accent rounded-md px-gutter-lg py-gutter-sm font-body text-body-sm text-brutal-ink"
        >
          {error}
        </div>
      ) : null}

      {/* 2. Full-Width Group Header Card */}
      <section
        aria-label="Study group summary"
        className="brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-lg"
      >
        <div className="flex flex-wrap items-start justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs min-w-0">
            <div className="flex flex-wrap items-center gap-gutter-md">
              <h2 className="font-headline text-headline-lg text-brutal-ink leading-tight">
                {group.name}
              </h2>
              <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded-md text-brutal-muted">
                /{group.slug}
              </span>
            </div>
            <p className="font-body text-body-md text-brutal-muted">
              {group.playlist_title}
              {group.playlist_channel ? ` • ${group.playlist_channel}` : ''}
            </p>
          </div>

          {groupPaceFlow?.target_start_date && groupPaceFlow?.target_end_date ? (
            <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded-md text-brutal-ink tabular-nums shrink-0">
              Group Goal: {formatShortMonthDay(groupPaceFlow.target_start_date)} →{' '}
              {formatShortMonthDay(groupPaceFlow.target_end_date)}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-gutter-lg pt-gutter-md border-t-2 border-brutal-ink">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded-md text-brutal-ink tabular-nums">
              {group.total_videos} Videos
            </span>
            <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded-md text-brutal-ink tabular-nums">
              {formatDurationHM(group.total_duration_sec)}
            </span>
            <span className="font-label text-label-md px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded-md text-brutal-ink tabular-nums">
              {group.member_count} {group.member_count === 1 ? 'Member' : 'Members'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-md shrink-0">
            <button
              type="button"
              onClick={() =>
                onNavigate(`/playlist/${encodeURIComponent(group.youtube_playlist_id)}`)
              }
              className="inline-flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm bg-brutal-accent text-white brutal-btn rounded-md font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
            >
              <span>Open Playlist Workspace</span>
              <span aria-hidden="true">→</span>
            </button>

            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="px-gutter-lg py-gutter-sm bg-brutal-bg border-2 border-brutal-ink rounded-md font-label text-label-md text-brutal-ink hover:border-brutal-ink transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
            >
              {copiedInvite ? 'Copied Invite Link' : 'Copy Invite Link'}
            </button>

            <button
              type="button"
              onClick={() => onOpenInviteFriends(group)}
              className="px-gutter-lg py-gutter-sm bg-brutal-bg border-2 border-brutal-ink rounded-md font-label text-label-md text-brutal-ink hover:border-brutal-ink transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
            >
              + Invite Friends
            </button>

            <span className="font-mono text-mono-sm px-gutter-md py-gutter-sm bg-brutal-bg border-2 border-brutal-ink rounded-md text-brutal-ink tabular-nums">
              {group.join_code}
            </span>

            <div className="flex items-center gap-gutter-sm pl-gutter-xs">
              <span className="font-label text-label-md text-brutal-muted">
                Anonymous Mode: {group.is_anonymous ? 'On' : 'Off'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={group.is_anonymous}
                aria-label="Anonymous Mode"
                onClick={() => void onToggleAnonymous(group.id, !group.is_anonymous)}
                className={`w-10 h-6 rounded-full border p-0.5 flex items-center transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent ${
                  group.is_anonymous
                    ? 'bg-brutal-blue border-brutal-accent'
                    : 'bg-brutal-bg border-brutal-ink'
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
        className="brutal-card rounded-md overflow-hidden"
      >
        <header className="px-gutter-xl py-gutter-lg border-b-2 border-brutal-ink flex items-center justify-between gap-gutter-md">
          <h3 className="font-label text-label-sm uppercase tracking-wider text-brutal-muted">
            PLAYLIST LEADERBOARD
          </h3>
          <span className="font-body text-body-sm text-brutal-muted">
            Ranked by watch-time %
          </span>
        </header>

        {/* Mobile Stacked Leaderboard Cards */}
        <div className="md:hidden divide-y-2 divide-brutal-ink tabular-nums">
          {leaderboard.length === 0 ? (
            <div className="px-gutter-xl py-gutter-xl font-body text-body-sm text-brutal-muted text-center">
              {isJoiningOrLoading ? 'Loading leaderboard...' : 'No members found yet.'}
            </div>
          ) : (
            leaderboard.map((row) => {
              const pct = Math.round(row.watch_time_pct);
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
                  className={`p-gutter-lg flex flex-col gap-gutter-sm transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent ${
                    isSpotlighted
                      ? 'bg-brutal-bg border-l-2 border-l-primary'
                      : row.is_current_user
                        ? 'bg-brutal-bg/40'
                        : 'hover:bg-brutal-bg/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-gutter-md">
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <span
                        className={`font-mono text-mono-md shrink-0 ${
                          rankHighlight ? 'text-brutal-accent' : 'text-brutal-muted'
                        }`}
                      >
                        #{row.rank}
                      </span>
                      <span className="font-body text-body-md text-brutal-ink truncate">
                        {isHiddenOther
                          ? maskedName
                          : row.is_current_user
                            ? row.is_anonymous
                              ? `${row.display_name} (Hidden)`
                              : row.display_name
                            : row.display_name}
                      </span>
                      {row.is_current_user ? (
                        <span className="font-label text-label-sm px-gutter-xs py-0.5 rounded bg-brutal-bg border border-brutal-accent text-brutal-accent shrink-0">
                          You
                        </span>
                      ) : null}
                    </div>
                    <span
                      className={`font-mono text-mono-sm shrink-0 ${
                        isDone
                          ? 'text-brutal-green'
                          : row.is_current_user
                            ? 'text-brutal-accent'
                            : 'text-brutal-ink'
                      }`}
                    >
                      {pct}%
                    </span>
                  </div>

                  <div className="h-1.5 bg-brutal-bg rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isDone ? 'bg-brutal-green' : 'bg-brutal-blue'}`}
                      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between font-mono text-mono-sm text-brutal-muted">
                    <span>
                      {row.videos_completed} / {row.total_videos} videos
                    </span>
                    <span>
                      {formatDurationHM(row.watched_sec)} • {row.current_streak}d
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
              <tr className="border-b-2 border-brutal-ink bg-brutal-bg">
                <th
                  scope="col"
                  className="px-gutter-xl py-gutter-md font-label text-label-sm uppercase tracking-wider text-brutal-muted w-20"
                >
                  RANK
                </th>
                <th
                  scope="col"
                  className="px-gutter-lg py-gutter-md font-label text-label-sm uppercase tracking-wider text-brutal-muted"
                >
                  MEMBER
                </th>
                <th
                  scope="col"
                  className="px-gutter-lg py-gutter-md font-label text-label-sm uppercase tracking-wider text-brutal-muted w-64"
                >
                  PROGRESS
                </th>
                <th
                  scope="col"
                  className="px-gutter-lg py-gutter-md font-label text-label-sm uppercase tracking-wider text-brutal-muted w-32"
                >
                  VIDEOS
                </th>
                <th
                  scope="col"
                  className="px-gutter-lg py-gutter-md font-label text-label-sm uppercase tracking-wider text-brutal-muted w-36"
                >
                  TIME WATCHED
                </th>
                <th
                  scope="col"
                  className="px-gutter-xl py-gutter-md font-label text-label-sm uppercase tracking-wider text-brutal-muted text-right w-24"
                >
                  STREAK
                </th>
              </tr>
            </thead>
            <tbody className="divide-y-2 divide-brutal-ink tabular-nums">
              {leaderboard.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-gutter-xl py-gutter-xl font-body text-body-sm text-brutal-muted text-center"
                  >
                    {isJoiningOrLoading ? 'Loading leaderboard...' : 'No members found yet.'}
                  </td>
                </tr>
              ) : (
                leaderboard.map((row) => {
                  const pct = Math.round(row.watch_time_pct);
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
                          ? 'bg-brutal-bg'
                          : row.is_current_user
                            ? 'bg-brutal-bg hover:bg-brutal-bg'
                            : 'hover:bg-brutal-bg/60'
                      }`}
                    >
                      <td
                        className={`px-gutter-xl py-gutter-lg font-mono text-mono-md ${
                          rankHighlight ? 'text-brutal-accent' : 'text-brutal-muted'
                        }`}
                      >
                        #{row.rank}
                      </td>
                      <td className="px-gutter-lg py-gutter-lg">
                        <div className="flex items-center gap-gutter-md">
                          {isHiddenOther ? (
                            <span
                              className="w-7 h-7 rounded-full bg-brutal-bg border-2 border-brutal-ink inline-flex items-center justify-center font-label text-label-sm text-brutal-muted shrink-0"
                              aria-hidden="true"
                            >
                              ?
                            </span>
                          ) : row.avatar_url ? (
                            <img
                              src={row.avatar_url}
                              alt={row.display_name}
                              className={`w-7 h-7 rounded-full border object-cover shrink-0 ${
                                row.is_current_user ? 'border-brutal-accent' : 'border-brutal-ink'
                              }`}
                            />
                          ) : (
                            <span
                              className={`w-7 h-7 rounded-full bg-brutal-bg border inline-flex items-center justify-center font-label text-label-sm shrink-0 ${
                                row.is_current_user
                                  ? 'border-brutal-accent text-brutal-accent'
                                  : 'border-brutal-ink text-brutal-ink'
                              }`}
                              aria-hidden="true"
                            >
                              {getInitials(row.display_name)}
                            </span>
                          )}

                          {isHiddenOther ? (
                            <span className="font-body text-body-md text-brutal-muted">
                              {maskedName}
                            </span>
                          ) : row.is_current_user ? (
                            <>
                              <span className="font-body text-body-md text-brutal-ink">
                                {row.is_anonymous ? `${row.display_name} (Hidden)` : row.display_name}
                              </span>
                              <span className="font-label text-label-sm px-gutter-sm py-0.5 rounded bg-brutal-bg border border-brutal-accent text-brutal-accent">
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
                              className="font-body text-body-md text-brutal-ink hover:text-brutal-accent transition-colors duration-state-change text-left"
                            >
                              {row.display_name}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-gutter-lg py-gutter-lg">
                        <div className="flex items-center gap-gutter-md">
                          <div className="flex-1 h-1.5 bg-brutal-bg rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                isDone ? 'bg-brutal-green' : 'bg-brutal-blue'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                            />
                          </div>
                          <span
                            className={`font-mono text-mono-sm w-10 text-right ${
                              isDone
                                ? 'text-brutal-green'
                                : row.is_current_user
                                  ? 'text-brutal-accent'
                                  : 'text-brutal-ink'
                            }`}
                          >
                            {pct}%
                          </span>
                        </div>
                      </td>
                      <td className="px-gutter-lg py-gutter-lg font-mono text-mono-sm text-brutal-ink">
                        {row.videos_completed} / {row.total_videos}
                      </td>
                      <td className="px-gutter-lg py-gutter-lg font-mono text-mono-sm text-brutal-ink">
                        {formatDurationHM(row.watched_sec)}
                      </td>
                      <td
                        className={`px-gutter-xl py-gutter-lg font-mono text-mono-sm text-right ${
                          row.is_current_user ? 'text-brutal-accent' : 'text-brutal-muted'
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
