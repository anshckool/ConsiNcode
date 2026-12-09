import { useEffect, useState } from 'react';
import {
  fetchGroupMemberAndInviteStatus,
  getInitials,
  sendGroupInvite,
} from '../services/socialService';
import type { FriendCard } from '../types/social';

interface InviteFriendsModalProps {
  isOpen: boolean;
  onClose: () => void;
  group: { id: string; name: string; slug: string } | null;
  friends: FriendCard[];
  currentUserId: string;
}

export function InviteFriendsModal({
  isOpen,
  onClose,
  group,
  friends,
  currentUserId,
}: InviteFriendsModalProps) {
  const [memberIds, setMemberIds] = useState<Set<string>>(new Set());
  const [invitedIds, setInvitedIds] = useState<Set<string>>(new Set());
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !group?.id) return;
    let cancelled = false;
    setLoadingStatus(true);
    setError(null);

    void fetchGroupMemberAndInviteStatus(group.id)
      .then((res) => {
        if (cancelled) return;
        setMemberIds(res.memberIds);
        setInvitedIds(res.invitedIds);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load group status.');
      })
      .finally(() => {
        if (!cancelled) setLoadingStatus(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, group?.id]);

  if (!isOpen || !group) return null;

  async function handleInvite(friendUserId: string) {
    if (!group) return;
    setSendingId(friendUserId);
    setError(null);
    try {
      await sendGroupInvite(group.id, currentUserId, friendUserId);
      setInvitedIds((prev) => new Set(prev).add(friendUserId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send invite.');
    } finally {
      setSendingId(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-friends-modal-title"
      className="fixed inset-0 z-50 bg-background/80 flex items-center justify-center p-gutter-xl"
    >
      <div className="w-full max-w-lg bg-surface border border-border rounded-lg flex flex-col">
        <div className="px-gutter-xl py-gutter-lg border-b border-border flex items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2
              id="invite-friends-modal-title"
              className="font-headline text-headline-md text-on-surface truncate"
            >
              Invite Friends
            </h2>
            <p className="font-body text-body-sm text-on-surface-muted truncate">
              {group.name} • /{group.slug}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface transition-colors duration-state-change shrink-0"
          >
            <span className="material-symbols-outlined icon-md" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="p-gutter-xl flex flex-col gap-gutter-md max-h-[60vh] overflow-y-auto">
          {error ? (
            <div
              role="alert"
              className="bg-surface-elevated border border-error rounded-md px-gutter-md py-gutter-sm font-body text-body-sm text-on-surface"
            >
              {error}
            </div>
          ) : null}

          {loadingStatus ? (
            <p className="font-body text-body-sm text-on-surface-muted">
              Checking group membership...
            </p>
          ) : friends.length === 0 ? (
            <p className="font-body text-body-sm text-on-surface-muted">
              You have no accepted friends yet. Add friends first using their Friend Code.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {friends.map((friend) => {
                const isMember = memberIds.has(friend.user_id);
                const isInvited = invitedIds.has(friend.user_id);
                const isBusy = sendingId === friend.user_id;

                return (
                  <li
                    key={friend.user_id}
                    className="py-gutter-md first:pt-0 last:pb-0 flex items-center justify-between gap-gutter-md"
                  >
                    <div className="flex items-center gap-gutter-md min-w-0">
                      {friend.avatar_url ? (
                        <img
                          src={friend.avatar_url}
                          alt={friend.display_name}
                          className="w-9 h-9 rounded-full border border-border object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-surface-elevated border border-border flex items-center justify-center shrink-0">
                          <span className="font-label text-label-md text-on-surface">
                            {getInitials(friend.display_name)}
                          </span>
                        </div>
                      )}
                      <div className="flex flex-col min-w-0">
                        <span className="font-title text-title-md text-on-surface truncate">
                          {friend.display_name}
                        </span>
                        <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
                          {friend.current_streak}d streak
                        </span>
                      </div>
                    </div>

                    {isMember ? (
                      <span className="px-gutter-md py-gutter-xs bg-surface-elevated border border-border rounded font-label text-label-md text-on-surface-muted shrink-0">
                        Already in Group
                      </span>
                    ) : isInvited ? (
                      <span className="px-gutter-md py-gutter-xs bg-primary-tint border border-primary rounded font-label text-label-md text-primary shrink-0">
                        Invited
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleInvite(friend.user_id)}
                        className="px-gutter-md py-gutter-xs bg-primary text-on-primary rounded font-label text-label-md hover:opacity-90 disabled:opacity-50 shrink-0"
                      >
                        {isBusy ? 'Inviting...' : 'Invite'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="px-gutter-xl py-gutter-lg border-t border-border flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-gutter-lg py-gutter-sm bg-surface-elevated border border-border rounded-md font-label text-label-md text-on-surface hover:border-border-subtle"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
