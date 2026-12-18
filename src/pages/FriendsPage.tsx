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
          <h2 className="font-headline text-headline-lg text-brutal-ink leading-tight">Friends</h2>
          <p className="font-body text-body-sm text-brutal-muted tabular-nums">
            {friends.length} {friends.length === 1 ? 'friend' : 'friends'} • {incomingCount} pending{' '}
            {incomingCount === 1 ? 'request' : 'requests'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-xl">
          <div
            role="tablist"
            aria-label="Friends filter"
            className="flex items-center gap-gutter-lg border-b-2 border-brutal-ink"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'all'}
              onClick={() => setActiveTab('all')}
              className={`pb-gutter-sm border-b-2 font-label text-label-md transition-colors duration-state-change focus-visible:outline-none ${
                activeTab === 'all'
                  ? 'border-brutal-accent text-brutal-accent'
                  : 'border-transparent text-brutal-muted hover:text-brutal-ink'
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
                  ? 'border-brutal-accent text-brutal-accent'
                  : 'border-transparent text-brutal-muted hover:text-brutal-ink'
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
                  ? 'border-brutal-accent text-brutal-accent'
                  : 'border-transparent text-brutal-muted hover:text-brutal-ink'
              }`}
            >
              Shared Groups
            </button>
          </div>

          <button
            type="button"
            onClick={() => inputRef.current?.focus()}
            className="inline-flex items-center gap-gutter-xs px-gutter-lg py-gutter-sm bg-brutal-accent text-white brutal-btn rounded-md font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
          >
            <span>+ Add Friend</span>
          </button>
        </div>
      </section>

      {/* 2. Compact Add Friend Strip */}
      <section
        aria-label="Add a friend"
        className="brutal-card rounded-md p-gutter-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-gutter-lg"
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
            className="flex-1 min-w-0 px-gutter-md py-gutter-sm bg-brutal-bg border-2 border-brutal-ink rounded-md font-body text-body-md text-brutal-ink placeholder:text-brutal-muted focus:outline-none focus:border-brutal-accent focus-visible:ring-2 focus-visible:ring-brutal-accent"
          />
          <button
            type="submit"
            disabled={isSending}
            className="px-gutter-lg py-gutter-sm bg-brutal-bg border-2 border-brutal-ink rounded-md font-label text-label-md text-brutal-ink hover:border-brutal-ink disabled:opacity-50 transition-colors duration-state-change shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
          >
            {isSending ? 'Sending...' : sentFeedback ? 'Request Sent' : 'Send Request'}
          </button>
        </form>

        <div className="flex items-center gap-gutter-md shrink-0">
          <span className="font-label text-label-md text-brutal-muted">Your Code:</span>
          <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded-md text-brutal-ink tabular-nums">
            {codeText ?? '—'}
          </span>
          <button
            type="button"
            disabled={!codeText}
            onClick={handleCopyMyCode}
            className="px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded-md font-label text-label-md text-brutal-ink hover:border-brutal-ink disabled:opacity-50 transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brutal-accent"
          >
            {copiedMyCode ? 'Copied' : 'Copy'}
          </button>
        </div>
      </section>

      {error ? (
        <div
          role="alert"
          className="bg-brutal-bg border border-brutal-accent rounded-md px-gutter-lg py-gutter-sm font-body text-body-sm text-brutal-ink"
        >
          {error}
        </div>
      ) : null}

      {inviteStatusMsg ? (
        <div
          role="status"
          className="bg-brutal-bg border border-success rounded-md px-gutter-lg py-gutter-sm font-body text-body-sm text-brutal-ink"
        >
          {inviteStatusMsg}
        </div>
      ) : null}

      {/* 3. Tab Content */}
      {activeTab === 'all' ? (
        friends.length === 0 ? (
          <section className="brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-md text-brutal-ink">No friends connected yet</h3>
            <p className="font-body text-body-sm text-brutal-muted">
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
                  className="brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-lg relative"
                >
                  <div className="flex items-start justify-between gap-gutter-md">
                    <div className="flex items-center gap-gutter-md min-w-0">
                      {friend.avatar_url ? (
                        <img
                          src={friend.avatar_url}
                          alt={friend.display_name}
                          className="w-10 h-10 rounded-full border border-brutal-ink object-cover shrink-0"
                        />
                      ) : (
                        <div
                          className="w-10 h-10 rounded-full bg-brutal-bg border-2 border-brutal-ink flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          <span className="font-label text-label-lg text-brutal-ink">
                            {getInitials(friend.display_name)}
                          </span>
                        </div>
                      )}
                      <div className="flex flex-col min-w-0">
                        <h3 className="font-title text-title-md text-brutal-ink leading-tight truncate">
                          {friend.display_name}
                        </h3>
                        <span className="font-body text-body-sm text-brutal-muted tabular-nums">
                          {friend.mutual_groups_count} shared{' '}
                          {friend.mutual_groups_count === 1 ? 'group' : 'groups'}
                        </span>
                      </div>
                    </div>

                    <span className="font-mono text-mono-sm px-gutter-md py-gutter-xs bg-brutal-bg border border-brutal-accent rounded-md text-brutal-accent tabular-nums shrink-0">
                      {friend.current_streak}d streak
                    </span>
                  </div>

                  <div className="flex flex-col gap-gutter-sm">
                    <div className="flex items-center justify-between gap-gutter-md">
                      <span className="font-body text-body-md text-brutal-ink truncate">
                        {friend.top_playlist_title ?? 'No active playlists yet'}
                      </span>
                      <span
                        className={`font-mono text-mono-sm tabular-nums shrink-0 ${
                          isDone ? 'text-brutal-green' : 'text-brutal-accent'
                        }`}
                      >
                        {pct}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-brutal-bg rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isDone ? 'bg-brutal-green' : 'bg-brutal-blue'}`}
                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                      />
                    </div>
                  </div>

                  <div className="pt-gutter-md border-t-2 border-brutal-ink flex flex-wrap items-center justify-between gap-gutter-md">
                    <span className="font-body text-body-sm text-brutal-muted tabular-nums">
                      {friend.total_checkpoints_done} checkpoints •{' '}
                      {formatDurationHM(friend.total_watched_sec)}
                    </span>

                    <div className="flex items-center gap-gutter-sm shrink-0">
                      <button
                        type="button"
                        onClick={() => setInviteTargetFriend(friend)}
                        className="px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded font-label text-label-md text-brutal-ink hover:border-brutal-ink transition-colors duration-state-change"
                      >
                        Invite to Group
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/friends/${encodeURIComponent(friend.user_id)}`)
                        }
                        className="font-label text-label-md text-brutal-ink hover:text-brutal-accent transition-colors duration-state-change"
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
                          className="w-7 h-7 inline-flex items-center justify-center rounded bg-brutal-bg border-2 border-brutal-ink text-brutal-muted hover:text-brutal-ink transition-colors duration-state-change"
                        >
                          <span className="material-symbols-outlined icon-sm" aria-hidden="true">
                            more_horiz
                          </span>
                        </button>
                        {isMenuOpen ? (
                          <div className="absolute right-0 bottom-9 bg-brutal-bg border-2 border-brutal-ink rounded-md p-gutter-xs z-20 w-36">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuFriendId(null);
                                void onRemoveFriend(friend.friendship_id);
                              }}
                              className="w-full text-left px-gutter-sm py-gutter-xs rounded font-label text-label-md text-brutal-accent hover:bg-brutal-bg"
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
          className="brutal-card rounded-md p-gutter-xl flex flex-col gap-gutter-md"
        >
          {friendRequests.length === 0 ? (
            <p className="font-body text-body-sm text-brutal-muted">
              No pending friend requests.
            </p>
          ) : (
            <ul className="flex flex-col divide-y-2 divide-brutal-ink">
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
                        className="w-9 h-9 rounded-full border border-brutal-ink object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-brutal-bg border-2 border-brutal-ink flex items-center justify-center shrink-0">
                        <span className="font-label text-label-md text-brutal-ink">
                          {getInitials(req.other_display_name)}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-col min-w-0">
                      <span className="font-title text-title-md text-brutal-ink truncate">
                        {req.other_display_name}
                      </span>
                      <span className="font-body text-body-sm text-brutal-muted tabular-nums">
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
                        className="px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded font-label text-label-md text-brutal-muted hover:text-brutal-ink"
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        onClick={() => void onRespondFriendRequest(req.id, true)}
                        className="px-gutter-md py-gutter-xs bg-brutal-accent text-white brutal-btn rounded font-label text-label-md hover:opacity-90"
                      >
                        Accept
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onRemoveFriend(req.id)}
                      className="px-gutter-md py-gutter-xs bg-brutal-bg border-2 border-brutal-ink rounded font-label text-label-md text-brutal-muted hover:text-brutal-ink"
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
            <div className="lg:col-span-2 brutal-card rounded-md p-gutter-xl">
              <p className="font-body text-body-sm text-brutal-muted">
                Join or create a study group to collaborate with friends.
              </p>
            </div>
          ) : (
            groups.map((g) => (
              <article
                key={g.id}
                className="brutal-card rounded-md p-gutter-xl flex items-center justify-between gap-gutter-md"
              >
                <div className="flex flex-col gap-gutter-xs min-w-0">
                  <div className="flex items-center gap-gutter-sm">
                    <h3 className="font-title text-title-md text-brutal-ink truncate">{g.name}</h3>
                    <span className="font-mono text-mono-sm px-gutter-sm py-0.5 bg-brutal-bg border-2 border-brutal-ink rounded text-brutal-muted">
                      /{g.slug}
                    </span>
                  </div>
                  <span className="font-body text-body-sm text-brutal-muted truncate">
                    {g.playlist_title} • {g.member_count} members
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(`/groups/${encodeURIComponent(g.slug)}`)}
                  className="font-label text-label-md text-brutal-accent hover:underline shrink-0"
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
          className="fixed inset-0 z-50 bg-brutal-bg/80 flex items-center justify-center p-gutter-xl"
        >
          <div className="w-full max-w-md brutal-card rounded-md flex flex-col">
            <div className="px-gutter-xl py-gutter-lg border-b-2 border-brutal-ink flex items-center justify-between">
              <h3 id="pick-group-invite-title" className="font-headline text-headline-md text-brutal-ink">
                Invite {inviteTargetFriend.display_name}
              </h3>
              <button
                type="button"
                onClick={() => setInviteTargetFriend(null)}
                aria-label="Close"
                className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-brutal-bg border-2 border-brutal-ink text-brutal-muted hover:text-brutal-ink"
              >
                <span className="material-symbols-outlined icon-md" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
            <div className="p-gutter-xl flex flex-col gap-gutter-sm max-h-80 overflow-y-auto">
              {groups.length === 0 ? (
                <p className="font-body text-body-sm text-brutal-muted">
                  You haven&apos;t joined any study groups yet. Create one in Study Groups first.
                </p>
              ) : (
                groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => void handleInviteFriendToGroup(g)}
                    className="w-full text-left px-gutter-lg py-gutter-md bg-brutal-bg border-2 border-brutal-ink rounded-md hover:border-brutal-accent flex items-center justify-between gap-gutter-md transition-colors duration-state-change"
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="font-title text-title-md text-brutal-ink truncate">
                        {g.name}
                      </span>
                      <span className="font-body text-body-sm text-brutal-muted truncate">
                        {g.playlist_title}
                      </span>
                    </div>
                    <span className="font-label text-label-md text-brutal-accent shrink-0">Invite</span>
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
