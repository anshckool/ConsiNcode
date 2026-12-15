import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  createStudyGroup,
  fetchFriendRequests,
  fetchFriendsOverview,
  fetchGroupLeaderboard,
  fetchGroupPaceFlow,
  fetchMyGroupInvites,
  fetchMyProfileDetails,
  fetchMyStudyGroups,
  joinStudyGroup,
  leaveStudyGroup,
  removeFriend,
  respondToFriendRequest,
  respondToGroupInvite,
  sendFriendRequest,
  toggleGroupAnonymousMode,
  updateGroupGoal,
  updateMyProfileDetails,
} from '../services/socialService';
import type {
  FriendCard,
  FriendRequestItem,
  GroupInviteItem,
  GroupPaceFlowPayload,
  LeaderboardRow,
  ProfileDetails,
  ProfileVisibility,
  StudyGroupSummary,
} from '../types/social';

export interface UseSocialDataResult {
  profileDetails: ProfileDetails | null;
  groups: StudyGroupSummary[];
  groupInvites: GroupInviteItem[];
  friends: FriendCard[];
  friendRequests: FriendRequestItem[];
  leaderboardsByGroupId: Record<string, LeaderboardRow[]>;
  paceFlowByGroupId: Record<string, GroupPaceFlowPayload>;
  isLoading: boolean;
  error: string | null;
  clearError: () => void;
  refreshAll: () => Promise<void>;
  updateProfile: (
    patch: Partial<{
      display_name: string | null;
      bio: string | null;
      current_focus: string | null;
      profile_visibility: ProfileVisibility;
      default_anonymous: boolean;
    }>,
  ) => Promise<ProfileDetails>;
  createGroup: (params: {
    name: string;
    slug: string;
    youtubePlaylistId?: string;
    playlistUrl?: string;
    targetStartDate?: string | null;
    targetEndDate?: string | null;
  }) => Promise<{
    id: string;
    name: string;
    slug: string;
    join_code: string;
    youtube_playlist_id: string;
  }>;
  joinGroup: (identifier: string) => Promise<{
    id: string;
    name: string;
    slug: string;
    join_code: string;
    youtube_playlist_id: string;
  }>;
  loadLeaderboard: (groupId: string) => Promise<LeaderboardRow[]>;
  loadGroupPaceFlow: (groupId: string) => Promise<GroupPaceFlowPayload>;
  saveGroupGoal: (
    groupId: string,
    startDate: string | null,
    endDate: string | null,
  ) => Promise<void>;
  toggleGroupAnonymous: (groupId: string, nextValue: boolean) => Promise<void>;
  leaveGroup: (groupId: string) => Promise<void>;
  respondGroupInvite: (invite: GroupInviteItem, accept: boolean) => Promise<void>;
  sendFriendReq: (identifier: string) => Promise<void>;
  respondFriendReq: (friendshipId: string, accept: boolean) => Promise<void>;
  removeFriendById: (friendshipId: string) => Promise<void>;
}

export function useSocialData(): UseSocialDataResult {
  const { user, getAccessToken } = useAuth();
  const [profileDetails, setProfileDetails] = useState<ProfileDetails | null>(null);
  const [groups, setGroups] = useState<StudyGroupSummary[]>([]);
  const [groupInvites, setGroupInvites] = useState<GroupInviteItem[]>([]);
  const [friends, setFriends] = useState<FriendCard[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequestItem[]>([]);
  const [leaderboardsByGroupId, setLeaderboardsByGroupId] = useState<
    Record<string, LeaderboardRow[]>
  >({});
  const [paceFlowByGroupId, setPaceFlowByGroupId] = useState<
    Record<string, GroupPaceFlowPayload>
  >({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const refreshAll = useCallback(async () => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    const results = await Promise.allSettled([
      fetchMyProfileDetails(user.id),
      fetchMyStudyGroups(),
      fetchMyGroupInvites(),
      fetchFriendsOverview(),
      fetchFriendRequests(),
    ]);

    const errors: string[] = [];

    if (results[0].status === 'fulfilled') {
      setProfileDetails(results[0].value);
    } else {
      errors.push(results[0].reason instanceof Error ? results[0].reason.message : 'Failed to load profile.');
    }

    if (results[1].status === 'fulfilled') {
      setGroups(results[1].value);
    } else {
      errors.push(results[1].reason instanceof Error ? results[1].reason.message : 'Failed to load groups.');
    }

    if (results[2].status === 'fulfilled') {
      setGroupInvites(results[2].value);
    } else {
      errors.push(results[2].reason instanceof Error ? results[2].reason.message : 'Failed to load group invites.');
    }

    if (results[3].status === 'fulfilled') {
      setFriends(results[3].value);
    } else {
      errors.push(results[3].reason instanceof Error ? results[3].reason.message : 'Failed to load friends.');
    }

    if (results[4].status === 'fulfilled') {
      setFriendRequests(results[4].value);
    } else {
      errors.push(results[4].reason instanceof Error ? results[4].reason.message : 'Failed to load friend requests.');
    }

    if (errors.length > 0) {
      setError(errors[0]);
    }
    setIsLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    const handleFocus = () => {
      void refreshAll();
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refreshAll]);

  const updateProfile = useCallback(
    async (
      patch: Partial<{
        display_name: string | null;
        bio: string | null;
        current_focus: string | null;
        profile_visibility: ProfileVisibility;
        default_anonymous: boolean;
      }>,
    ) => {
      if (!user?.id) {
        throw new Error('Not authenticated.');
      }
      const updated = await updateMyProfileDetails(user.id, patch);
      setProfileDetails(updated);
      return updated;
    },
    [user?.id],
  );

  const createGroup = useCallback(
    async (params: {
      name: string;
      slug: string;
      youtubePlaylistId?: string;
      playlistUrl?: string;
      targetStartDate?: string | null;
      targetEndDate?: string | null;
    }) => {
      const token = (await getAccessToken()) ?? '';
      const created = await createStudyGroup({
        name: params.name,
        slug: params.slug,
        youtubePlaylistId: params.youtubePlaylistId,
        playlistUrl: params.playlistUrl,
        accessToken: token,
      });
      if (params.targetStartDate && params.targetEndDate) {
        await updateGroupGoal(created.id, params.targetStartDate, params.targetEndDate);
      }
      const updatedGroups = await fetchMyStudyGroups();
      setGroups(updatedGroups);
      return created;
    },
    [getAccessToken],
  );

  const joinGroup = useCallback(async (identifier: string) => {
    const joined = await joinStudyGroup(identifier);
    const [updatedGroups, updatedInvites] = await Promise.all([
      fetchMyStudyGroups(),
      fetchMyGroupInvites(),
    ]);
    setGroups(updatedGroups);
    setGroupInvites(updatedInvites);
    return joined;
  }, []);

  const loadGroupPaceFlow = useCallback(async (groupId: string) => {
    const payload = await fetchGroupPaceFlow(groupId);
    setPaceFlowByGroupId((prev) => ({
      ...prev,
      [groupId]: payload,
    }));
    return payload;
  }, []);

  const loadLeaderboard = useCallback(async (groupId: string) => {
    const pacePromise = fetchGroupPaceFlow(groupId)
      .then((pacePayload) => {
        setPaceFlowByGroupId((prev) => ({
          ...prev,
          [groupId]: pacePayload,
        }));
      })
      .catch(() => null);

    const rows = await fetchGroupLeaderboard(groupId);
    setLeaderboardsByGroupId((prev) => ({
      ...prev,
      [groupId]: rows,
    }));

    await pacePromise;
    return rows;
  }, []);

  const saveGroupGoal = useCallback(
    async (groupId: string, startDate: string | null, endDate: string | null) => {
      await updateGroupGoal(groupId, startDate, endDate);
      const payload = await fetchGroupPaceFlow(groupId);
      setPaceFlowByGroupId((prev) => ({
        ...prev,
        [groupId]: payload,
      }));
    },
    [],
  );

  const toggleGroupAnonymous = useCallback(
    async (groupId: string, nextValue: boolean) => {
      if (!user?.id) return;

      const prevGroups = groups;
      const prevBoard = leaderboardsByGroupId[groupId];
      const prevPaceFlow = paceFlowByGroupId[groupId];

      setGroups((curr) =>
        curr.map((g) => (g.id === groupId ? { ...g, is_anonymous: nextValue } : g)),
      );
      if (prevBoard) {
        setLeaderboardsByGroupId((curr) => ({
          ...curr,
          [groupId]: (curr[groupId] ?? []).map((row) =>
            row.is_current_user ? { ...row, is_anonymous: nextValue } : row,
          ),
        }));
      }
      if (prevPaceFlow) {
        setPaceFlowByGroupId((curr) => {
          const existing = curr[groupId];
          if (!existing) return curr;
          return {
            ...curr,
            [groupId]: {
              ...existing,
              members: existing.members.map((m) =>
                m.is_current_user ? { ...m, is_anonymous: nextValue } : m,
              ),
            },
          };
        });
      }

      try {
        await toggleGroupAnonymousMode(groupId, user.id, nextValue);
      } catch (err) {
        setGroups(prevGroups);
        if (prevBoard) {
          setLeaderboardsByGroupId((curr) => ({
            ...curr,
            [groupId]: prevBoard,
          }));
        }
        if (prevPaceFlow) {
          setPaceFlowByGroupId((curr) => ({
            ...curr,
            [groupId]: prevPaceFlow,
          }));
        }
        setError(err instanceof Error ? err.message : 'Failed to update Anonymous Mode.');
      }
    },
    [groups, leaderboardsByGroupId, paceFlowByGroupId, user?.id],
  );

  const leaveGroup = useCallback(
    async (groupId: string) => {
      if (!user?.id) return;
      await leaveStudyGroup(groupId, user.id);
      setGroups((curr) => curr.filter((g) => g.id !== groupId));
    },
    [user?.id],
  );

  const respondGroupInvite = useCallback(
    async (invite: GroupInviteItem, accept: boolean) => {
      await respondToGroupInvite(invite.id, accept, invite.group_slug);
      const [updatedGroups, updatedInvites] = await Promise.all([
        fetchMyStudyGroups(),
        fetchMyGroupInvites(),
      ]);
      setGroups(updatedGroups);
      setGroupInvites(updatedInvites);
    },
    [],
  );

  const sendFriendReq = useCallback(async (identifier: string) => {
    await sendFriendRequest(identifier);
    const [updatedFriends, updatedRequests] = await Promise.all([
      fetchFriendsOverview(),
      fetchFriendRequests(),
    ]);
    setFriends(updatedFriends);
    setFriendRequests(updatedRequests);
  }, []);

  const respondFriendReq = useCallback(async (friendshipId: string, accept: boolean) => {
    await respondToFriendRequest(friendshipId, accept);
    const [updatedFriends, updatedRequests] = await Promise.all([
      fetchFriendsOverview(),
      fetchFriendRequests(),
    ]);
    setFriends(updatedFriends);
    setFriendRequests(updatedRequests);
  }, []);

  const removeFriendById = useCallback(async (friendshipId: string) => {
    await removeFriend(friendshipId);
    setFriends((curr) => curr.filter((f) => f.friendship_id !== friendshipId));
  }, []);

  return {
    profileDetails,
    groups,
    groupInvites,
    friends,
    friendRequests,
    leaderboardsByGroupId,
    paceFlowByGroupId,
    isLoading,
    error,
    clearError,
    refreshAll,
    updateProfile,
    createGroup,
    joinGroup,
    loadLeaderboard,
    loadGroupPaceFlow,
    saveGroupGoal,
    toggleGroupAnonymous,
    leaveGroup,
    respondGroupInvite,
    sendFriendReq,
    respondFriendReq,
    removeFriendById,
  };
}
