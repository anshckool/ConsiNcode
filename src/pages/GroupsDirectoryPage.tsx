import { useState, type FormEvent } from 'react';
import type { GroupInviteItem, StudyGroupSummary } from '../types/social';

interface GroupsDirectoryPageProps {
  groups: StudyGroupSummary[];
  groupInvites: GroupInviteItem[];
  onJoinGroup: (identifier: string) => Promise<{
    id: string;
    name: string;
    slug: string;
    join_code: string;
    youtube_playlist_id: string;
  }>;
  onRespondGroupInvite: (invite: GroupInviteItem, accept: boolean) => Promise<void>;
  onOpenCreateGroup: () => void;
  onOpenInviteFriends: (group: StudyGroupSummary) => void;
  onNavigate: (path: string) => void;
}

export function GroupsDirectoryPage({
  groups,
  groupInvites,
  onJoinGroup,
  onRespondGroupInvite,
  onOpenCreateGroup,
  onOpenInviteFriends,
  onNavigate,
}: GroupsDirectoryPageProps) {
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null);
  const [respondingInviteId, setRespondingInviteId] = useState<string | null>(null);

  async function handleJoinSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = joinCodeInput.trim();
    if (!trimmed || isJoining) return;

    setJoinError(null);
    setIsJoining(true);
    try {
      const joined = await onJoinGroup(trimmed);
      setJoinCodeInput('');
      onNavigate(`/groups/${encodeURIComponent(joined.slug)}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Failed to join study group.');
    } finally {
      setIsJoining(false);
    }
  }

  function handleCopyInvite(group: StudyGroupSummary) {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://consincode.pages.dev';
    const link = `${origin}/groups/${group.slug}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link).catch(() => {});
    }
    setCopiedGroupId(group.id);
    setTimeout(() => setCopiedGroupId(null), 1500);
  }

  async function handleInviteResponse(invite: GroupInviteItem, accept: boolean) {
    setRespondingInviteId(invite.id);
    setJoinError(null);
    try {
      await onRespondGroupInvite(invite, accept);
      if (accept) {
        onNavigate(`/groups/${encodeURIComponent(invite.group_slug)}`);
      }
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Failed to respond to invite.');
    } finally {
      setRespondingInviteId(null);
    }
  }

  return (
    <main className="p-page-margin flex flex-col gap-gutter-xl">
      {/* 1. Page Header Bar */}
      <section
        aria-label="Study Groups header"
        className="flex flex-wrap items-center justify-between gap-gutter-lg"
      >
        <div className="flex flex-col gap-gutter-xs">
          <h2 className="font-headline text-headline-lg text-brutal-ink leading-tight">
            Study Groups
          </h2>
          <p className="font-body text-body-sm text-brutal-muted tabular-nums">
            {groups.length} {groups.length === 1 ? 'group' : 'groups'} joined
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-md">
          <form onSubmit={(e) => void handleJoinSubmit(e)} className="flex items-center gap-gutter-sm">
            <input
              type="text"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value)}
              placeholder="Enter join code..."
              aria-label="Enter join code"
              className="w-48 px-gutter-md py-gutter-sm bg-brutal-bg border-2 border-brutal-ink rounded-md font-body text-body-sm text-brutal-ink placeholder:text-brutal-muted focus:outline-none focus:border-brutal-accent focus-visible:ring-2 focus-visible:ring-brutal-accent"
            />
            <button
              type="submit"
              disabled={isJoining}
              className="px-gutter-lg py-gutter-sm bg-brutal-bg border-2 border-brutal-ink rounded-md font-label text-label-md text-brutal-ink hover:border-brutal-ink disabled:opacity-50 transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
            >
              {isJoining ? 'Joining...' : 'Join'}
            </button>
          </form>

          <button
            type="button"
            onClick={onOpenCreateGroup}
            className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm bg-brutal-accent text-white brutal-btn rounded-md font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
          >
            <span>+ Create Group</span>
          </button>
        </div>
      </section>

      {joinError ? (
        <div
          role="alert"
          className="bg-brutal-bg border border-brutal-accent rounded-md px-gutter-lg py-gutter-sm font-body text-body-sm text-brutal-ink"
        >
          {joinError}
        </div>
      ) : null}

      {/* Pending Group Invites Banner */}
      {groupInvites.length > 0 ? (
        <section
          aria-label="Pending group invites"
          className="bg-brutal-surface border border-brutal-accent rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
        >
          <div className="flex items-center justify-between gap-gutter-md">
            <span className="font-label text-label-sm uppercase tracking-wider text-brutal-accent">
              PENDING GROUP INVITES ({groupInvites.length})
            </span>
          </div>
          <div className="flex flex-col divide-y-2 divide-brutal-ink">
            {groupInvites.map((invite) => {
              const isBusy = respondingInviteId === invite.id;
              return (
                <div
                  key={invite.id}
                  className="py-gutter-sm first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-gutter-md"
                >
                  <div className="flex flex-col min-w-0">
                    <span className="font-title text-title-md text-brutal-ink truncate">
                      {invite.group_name}
                    </span>
                    <span className="font-body text-body-sm text-brutal-muted truncate">
                      Invited by {invite.inviter_display_name} • {invite.playlist_title}
                    </span>
                  </div>
                  <div className="flex items-center gap-gutter-sm shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleInviteResponse(invite, false)}
                      className="px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded font-label text-label-md text-brutal-muted hover:text-brutal-ink disabled:opacity-50"
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleInviteResponse(invite, true)}
                      className="px-gutter-md py-gutter-xs bg-brutal-accent text-white brutal-btn rounded font-label text-label-md hover:opacity-90 disabled:opacity-50"
                    >
                      Accept &amp; Join
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 2. My Groups Grid */}
      {groups.length === 0 ? (
        <section className="brutal-card rounded-md p-gutter-xl flex flex-col items-start gap-gutter-md">
          <h3 className="font-title text-title-md text-brutal-ink">No study groups yet</h3>
          <p className="font-body text-body-sm text-brutal-muted">
            Create a group for any YouTube playlist or enter a join code above to compete on a
            live watch-time leaderboard.
          </p>
          <button
            type="button"
            onClick={onOpenCreateGroup}
            className="px-gutter-lg py-gutter-sm bg-brutal-accent text-white brutal-btn rounded-md font-label text-label-lg hover:opacity-90"
          >
            + Create Group
          </button>
        </section>
      ) : (
        <section aria-label="My Study Groups" className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg">
          {groups.map((group) => {
            const pct = Math.round(group.your_watch_time_pct);
            const isDone = pct >= 100;
            return (
              <article
                key={group.id}
                className="brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-lg"
              >
                <div className="flex flex-col gap-gutter-xs">
                  <div className="flex items-center justify-between gap-gutter-md">
                    <div className="flex flex-wrap items-center gap-gutter-sm min-w-0">
                      <h3 className="font-title text-title-md text-brutal-ink truncate">
                        {group.name}
                      </h3>
                      <span className="font-mono text-mono-sm px-gutter-sm py-0.5 bg-brutal-bg border-2 border-brutal-ink rounded text-brutal-muted">
                        /{group.slug}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-mono-sm tabular-nums shrink-0 ${
                        isDone ? 'text-brutal-green' : 'text-brutal-accent'
                      }`}
                    >
                      {pct}%
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-brutal-muted truncate">
                    {group.playlist_title}
                    {group.playlist_channel ? ` • ${group.playlist_channel}` : ''}
                  </p>
                </div>

                <div className="flex flex-col gap-gutter-sm">
                  <p className="font-body text-body-sm text-brutal-muted tabular-nums">
                    {group.member_count} {group.member_count === 1 ? 'member' : 'members'} • Your
                    Rank:{' '}
                    <strong className="font-mono text-brutal-accent font-semibold">
                      #{group.your_rank}
                    </strong>
                  </p>
                  <div className="w-full h-1.5 bg-brutal-bg rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isDone ? 'bg-brutal-green' : 'bg-brutal-blue'}`}
                      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                    />
                  </div>
                </div>

                <div className="pt-gutter-md border-t-2 border-brutal-ink flex flex-wrap items-center justify-between gap-gutter-md">
                  <div className="flex items-center gap-gutter-sm">
                    <button
                      type="button"
                      onClick={() => handleCopyInvite(group)}
                      className="px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded font-label text-label-md text-brutal-ink hover:border-brutal-ink transition-colors duration-state-change"
                    >
                      {copiedGroupId === group.id ? 'Copied' : 'Copy Invite'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenInviteFriends(group)}
                      className="px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded font-label text-label-md text-brutal-ink hover:border-brutal-ink transition-colors duration-state-change"
                    >
                      + Invite Friends
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/groups/${encodeURIComponent(group.slug)}`)}
                    className="font-label text-label-md text-brutal-ink hover:text-brutal-accent transition-colors duration-state-change"
                  >
                    Open Group →
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
