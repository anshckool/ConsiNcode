import { useRef, useState, type FormEvent } from 'react';
import { formatDurationHM, getInitials, sendGroupInvite } from '../services/socialService';
import type { FriendCard, FriendRequestItem, StudyGroupSummary } from '../types/social';

interface FriendsPageProps {
  currentUserId: string;
  myFriendCode: string | null;
  friends: FriendCard[];
  friendRequests: FriendRequestItem[];
  groups: StudyGroupSummary[];
  onSendFriendRequest: (identifier: string) => Promise<void>;
  onRespondFriendRequest: (friendshipId: string, accept: boolean) => Promise<void>;
  onRemoveFriend: (friendshipId: string) => Promise<void>;
  onNavigate: (path: string) => void;
}

type FriendsTab = 'all' | 'requests' | 'groups';

export function FriendsPage({
  currentUserId,
  myFriendCode,
  friends,
  friendRequests,
  groups,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onNavigate,
}: FriendsPageProps) {
  const [activeTab, setActiveTab] = useState<FriendsTab>('all');
  const [identifierInput, setIdentifierInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sentFeedback, setSentFeedback] = useState(false);
  const [copiedMyCode, setCopiedMyCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteTargetFriend, setInviteTargetFriend] = useState<FriendCard | null>(null);
  const [inviteStatusMsg, setInviteStatusMsg] = useState<string | null>(null);
  const [openMenuFriendId, setOpenMenuFriendId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  const incomingCount = friendRequests.filter((r) => r.direction === 'incoming').length;
  const codeText = myFriendCode ?? null;

  async function handleSendRequest(e: FormEvent) {
    e.preventDefault();
    const trimmed = identifierInput.trim();
    if (!trimmed) {
      inputRef.current?.focus();
      return;
    }

    setError(null);
    setIsSending(true);
    try {
      await onSendFriendRequest(trimmed);
      setIdentifierInput('');
      setSentFeedback(true);
      setTimeout(() => setSentFeedback(false), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send friend request.');
    } finally {
      setIsSending(false);
    }
  }

  function handleCopyMyCode() {
    if (!codeText) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(codeText).catch(() => {});
    }
    setCopiedMyCode(true);
    setTimeout(() => setCopiedMyCode(false), 1500);
  }

  async function handleInviteFriendToGroup(group: StudyGroupSummary) {
    if (!inviteTargetFriend) return;
    setError(null);
    try {
      await sendGroupInvite(group.id, currentUserId, inviteTargetFriend.user_id);
      setInviteStatusMsg(`Invited ${inviteTargetFriend.display_name} to ${group.name}.`);
      setInviteTargetFriend(null);
      setTimeout(() => setInviteStatusMsg(null), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send group invite.');
    }
  }

  return (
    <main className="p-page-margin flex flex-col gap-gutter-xl">
      {/* 1. Page Header Bar */}
      <section
        aria-label="Friends header"
        className="flex flex-wrap items-center justify-between gap-gutter-lg"
      >
        <div className="flex flex-col gap-gutter-xs">
          <h2 className="font-headline text-headline-lg text-on-surface leading-tight">Friends</h2>
          <p className="font-body text-body-sm text-on-surface-muted tabular-nums">
            {friends.length} {friends.length === 1 ? 'friend' : 'friends'} • {incomingCount} pending{' '}
            {incomingCount === 1 ? 'request' : 'requests'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-xl">
          <div
            role="tablist"
            aria-label="Friends filter"
            className="flex items-center gap-gutter-lg border-b border-border"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'all'}
              onClick={() => setActiveTab('all')}
              className={`pb-gutter-sm border-b-2 font-label text-label-md transition-colors duration-state-change focus-visible:outline-none ${
                activeTab === 'all'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-muted hover:text-on-surface'
              }`}
            >
              All Friends
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'requests'}
              onClick={() => setActiveTab('requests')}
              className={`pb-gutter-sm border-b-2 font-label text-label-md transition-colors duration-state-change tabular-nums focus-visible:outline-none ${
                activeTab === 'requests'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-muted hover:text-on-surface'
              }`}
            >
              Requests ({friendRequests.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'groups'}
              onClick={() => setActiveTab('groups')}
              className={`pb-gutter-sm border-b-2 font-label text-label-md transition-colors duration-state-change focus-visible:outline-none ${
                activeTab === 'groups'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-muted hover:text-on-surface'
              }`}
            >
              Shared Groups
            </button>
          </div>

          <button
            type="button"
            onClick={() => inputRef.current?.focus()}
            className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm bg-primary text-on-primary rounded-md font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span>+ Add Friend</span>
          </button>
        </div>
      </section>

      {/* 2. Compact Add Friend Strip */}
      <section
        aria-label="Add a friend"
        className="bg-surface border border-border rounded-lg p-gutter-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-gutter-lg"
      >
        <form
          onSubmit={(e) => void handleSendRequest(e)}
          className="flex flex-1 items-center gap-gutter-md max-w-xl"
        >
          <input
            ref={inputRef}
            type="text"
            value={identifierInput}
            onChange={(e) => setIdentifierInput(e.target.value)}
            placeholder="Enter friend code or email..."
            aria-label="Enter friend code or email"
            className="flex-1 min-w-0 px-gutter-md py-gutter-sm bg-surface-elevated border border-border rounded-md font-body text-body-md text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
          />
          <button
            type="submit"
            disabled={isSending}
            className="px-gutter-lg py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface hover:border-border-subtle disabled:opacity-50 transition-colors duration-state-change shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {isSending ? 'Sending...' : sentFeedback ? 'Request Sent' : 'Send Request'}
          </button>
        </form>

        <div className="flex items-center gap-gutter-md shrink-0">
          <span className="font-label text-label-md text-on-surface-muted">Your Code:</span>
          <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md text-on-surface tabular-nums">
            {codeText ?? '—'}
          </span>
          <button
            type="button"
            disabled={!codeText}
            onClick={handleCopyMyCode}
            className="px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface hover:border-border-subtle disabled:opacity-50 transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {copiedMyCode ? 'Copied' : 'Copy'}
          </button>
        </div>
      </section>

      {error ? (
        <div
          role="alert"
          className="bg-surface-elevated border border-error rounded-md px-gutter-lg py-gutter-sm font-body text-body-sm text-on-surface"
        >
          {error}
        </div>
      ) : null}

      {inviteStatusMsg ? (
        <div
          role="status"
          className="bg-surface-elevated border border-success rounded-md px-gutter-lg py-gutter-sm font-body text-body-sm text-on-surface"
        >
          {inviteStatusMsg}
        </div>
      ) : null}

      {/* 3. Tab Content */}
      {activeTab === 'all' ? (
        friends.length === 0 ? (
          <section className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-md text-on-surface">No friends connected yet</h3>
            <p className="font-body text-body-sm text-on-surface-muted">
              Share your Friend Code ({codeText ?? 'unavailable until migration runs'}) or enter a classmate&apos;s code/email above to
              compare study progress and invite them to groups.
            </p>
          </section>
        ) : (
          <section aria-label="Friends list" className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg">
            {friends.map((friend) => {
              const pct = Math.round(friend.top_playlist_pct);
              const isDone = pct >= 100;
              const isMenuOpen = openMenuFriendId === friend.user_id;

              return (
                <article
                  key={friend.user_id}
                  className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-lg relative"
                >
                  <div className="flex items-start justify-between gap-gutter-md">
                    <div className="flex items-center gap-gutter-md min-w-0">
                      {friend.avatar_url ? (
                        <img
                          src={friend.avatar_url}
                          alt={friend.display_name}
                          className="w-10 h-10 rounded-full border border-border object-cover shrink-0"
                        />
                      ) : (
                        <div
                          className="w-10 h-10 rounded-full bg-surface-elevated border border-border flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          <span className="font-label text-label-lg text-on-surface">
                            {getInitials(friend.display_name)}
                          </span>
                        </div>
                      )}
                      <div className="flex flex-col min-w-0">
                        <h3 className="font-title text-title-md text-on-surface leading-tight truncate">
                          {friend.display_name}
                        </h3>
                        <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
                          {friend.mutual_groups_count} shared{' '}
                          {friend.mutual_groups_count === 1 ? 'group' : 'groups'}
                        </span>
                      </div>
                    </div>

                    <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-primary-tint border border-primary rounded-md text-primary tabular-nums shrink-0">
                      {friend.current_streak}d streak
                    </span>
                  </div>

                  <div className="flex flex-col gap-gutter-sm">
                    <div className="flex items-center justify-between gap-gutter-md">
                      <span className="font-body text-body-md text-on-surface truncate">
                        {friend.top_playlist_title ?? 'No active playlists yet'}
                      </span>
                      <span
                        className={`font-mono text-mono-sm tabular-nums shrink-0 ${
                          isDone ? 'text-success' : 'text-primary'
                        }`}
                      >
                        {pct}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-surface-elevated rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isDone ? 'bg-success' : 'bg-primary'}`}
                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                      />
                    </div>
                  </div>

                  <div className="pt-gutter-md border-t border-border flex flex-wrap items-center justify-between gap-gutter-md">
                    <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
                      {friend.total_checkpoints_done} checkpoints •{' '}
                      {formatDurationHM(friend.total_watched_sec)}
                    </span>

                    <div className="flex items-center gap-gutter-sm shrink-0">
                      <button
                        type="button"
                        onClick={() => setInviteTargetFriend(friend)}
                        className="px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded font-label text-label-md text-on-surface hover:border-border-subtle transition-colors duration-state-change"
                      >
                        Invite to Group
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/friends/${encodeURIComponent(friend.user_id)}`)
                        }
                        className="font-label text-label-md text-on-surface hover:text-primary transition-colors duration-state-change"
                      >
                        View About →
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          aria-label={`More options for ${friend.display_name}`}
                          onClick={() =>
                            setOpenMenuFriendId(isMenuOpen ? null : friend.user_id)
                          }
                          className="w-7 h-7 inline-flex items-center justify-center rounded bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface transition-colors duration-state-change"
                        >
                          <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                            more_horiz
                          </span>
                        </button>
                        {isMenuOpen ? (
                          <div className="absolute right-0 bottom-9 bg-surface-elevated border border-border rounded-md p-gutter-xs z-20 w-36">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuFriendId(null);
                                void onRemoveFriend(friend.friendship_id);
                              }}
                              className="w-full text-left px-gutter-sm py-gutter-xs rounded font-label text-label-md text-error hover:bg-background"
                            >
                              Remove Friend
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )
      ) : activeTab === 'requests' ? (
        <section
          aria-label="Friend requests"
          className="bg-surface border border-border rounded-lg p-gutter-xl flex flex-col gap-gutter-md"
        >
          {friendRequests.length === 0 ? (
            <p className="font-body text-body-sm text-on-surface-muted">
              No pending friend requests.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {friendRequests.map((req) => (
                <li
                  key={req.id}
                  className="py-gutter-md first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-gutter-md"
                >
                  <div className="flex items-center gap-gutter-md min-w-0">
                    {req.other_avatar_url ? (
                      <img
                        src={req.other_avatar_url}
                        alt={req.other_display_name}
                        className="w-9 h-9 rounded-full border border-border object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-surface-elevated border border-border flex items-center justify-center shrink-0">
                        <span className="font-label text-label-md text-on-surface">
                          {getInitials(req.other_display_name)}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-col min-w-0">
                      <span className="font-title text-title-md text-on-surface truncate">
                        {req.other_display_name}
                      </span>
                      <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
                        {req.direction === 'incoming' ? 'Incoming request' : 'Sent request'} •{' '}
                        {req.other_streak}d streak
                      </span>
                    </div>
                  </div>

                  {req.direction === 'incoming' ? (
                    <div className="flex items-center gap-gutter-sm shrink-0">
                      <button
                        type="button"
                        onClick={() => void onRespondFriendRequest(req.id, false)}
                        className="px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded font-label text-label-md text-on-surface-muted hover:text-on-surface"
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        onClick={() => void onRespondFriendRequest(req.id, true)}
                        className="px-gutter-md py-gutter-xs bg-primary text-on-primary rounded font-label text-label-md hover:opacity-90"
                      >
                        Accept
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onRemoveFriend(req.id)}
                      className="px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded font-label text-label-md text-on-surface-muted hover:text-on-surface"
                    >
                      Cancel
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section aria-label="Shared groups" className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg">
          {groups.length === 0 ? (
            <div className="lg:col-span-2 bg-surface border border-border rounded-lg p-gutter-xl">
              <p className="font-body text-body-sm text-on-surface-muted">
                Join or create a study group to collaborate with friends.
              </p>
            </div>
          ) : (
            groups.map((g) => (
              <article
                key={g.id}
                className="bg-surface border border-border rounded-lg p-gutter-xl flex items-center justify-between gap-gutter-md"
              >
                <div className="flex flex-col gap-gutter-xs min-w-0">
                  <div className="flex items-center gap-gutter-sm">
                    <h3 className="font-title text-title-md text-on-surface truncate">{g.name}</h3>
                    <span className="font-mono text-mono-sm px-gutter-sm py-0.5 bg-surface-elevated border border-border rounded text-on-surface-muted">
                      /{g.slug}
                    </span>
                  </div>
                  <span className="font-body text-body-sm text-on-surface-muted truncate">
                    {g.playlist_title} • {g.member_count} members
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(`/groups/${encodeURIComponent(g.slug)}`)}
                  className="font-label text-label-md text-primary hover:underline shrink-0"
                >
                  Open Group →
                </button>
              </article>
            ))
          )}
        </section>
      )}

      {/* Quick Group Picker Modal for "Invite to Group" */}
      {inviteTargetFriend ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pick-group-invite-title"
          className="fixed inset-0 z-50 bg-background/80 flex items-center justify-center p-gutter-xl"
        >
          <div className="w-full max-w-md bg-surface border border-border rounded-lg flex flex-col">
            <div className="px-gutter-xl py-gutter-lg border-b border-border flex items-center justify-between">
              <h3 id="pick-group-invite-title" className="font-headline text-headline-md text-on-surface">
                Invite {inviteTargetFriend.display_name}
              </h3>
              <button
                type="button"
                onClick={() => setInviteTargetFriend(null)}
                aria-label="Close"
                className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface"
              >
                <span className="material-symbols-outlined icon-md" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
            <div className="p-gutter-xl flex flex-col gap-gutter-sm max-h-80 overflow-y-auto">
              {groups.length === 0 ? (
                <p className="font-body text-body-sm text-on-surface-muted">
                  You haven&apos;t joined any study groups yet. Create one in Study Groups first.
                </p>
              ) : (
                groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => void handleInviteFriendToGroup(g)}
                    className="w-full text-left px-gutter-lg py-gutter-md bg-surface-elevated border border-border rounded-md hover:border-primary flex items-center justify-between gap-gutter-md transition-colors duration-state-change"
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="font-title text-title-md text-on-surface truncate">
                        {g.name}
                      </span>
                      <span className="font-body text-body-sm text-on-surface-muted truncate">
                        {g.playlist_title}
                      </span>
                    </div>
                    <span className="font-label text-label-md text-primary shrink-0">Invite</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
