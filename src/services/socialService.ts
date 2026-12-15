import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type {
  FriendCard,
  FriendProfileData,
  FriendRequestItem,
  GroupGoalInput,
  GroupInviteItem,
  GroupPaceFlowPayload,
  LeaderboardRow,
  ProfileDetails,
  ProfileVisibility,
  StudyGroupSummary,
} from '../types/social';

// Untyped client view for additive social tables & RPCs defined in 002_social_and_groups.sql
const db = supabase as unknown as SupabaseClient;

const PLAYLIST_ID_REGEX = /[?&]list=([A-Za-z0-9_-]{2,})(?:&|$)/;

export function formatDurationHM(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  return `${hours}h ${String(minutes).padStart(2, '0')}m`;
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function normalizeSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractYouTubePlaylistId(url: string): string | null {
  const match = PLAYLIST_ID_REGEX.exec(url.trim());
  return match ? match[1] : null;
}

export async function ensurePlaylistCached(
  playlistUrl: string,
  accessToken: string,
): Promise<string> {
  const trimmed = playlistUrl.trim();
  if (!trimmed) {
    throw new Error('Please provide a YouTube playlist URL.');
  }

  const extractedId = extractYouTubePlaylistId(trimmed);
  if (extractedId) {
    const { data: existing } = await db
      .from('playlists')
      .select('youtube_playlist_id')
      .eq('youtube_playlist_id', extractedId)
      .maybeSingle();

    if (existing?.youtube_playlist_id) {
      return existing.youtube_playlist_id as string;
    }
  }

  if (!accessToken) {
    throw new Error('Authentication required to import a new YouTube playlist.');
  }

  const response = await fetch('/api/playlist', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ url: trimmed }),
  });

  const payload = (await response.json().catch(() => null)) as {
    error?: string;
    playlist?: { youtube_playlist_id?: string };
  } | null;

  if (!response.ok || !payload?.playlist?.youtube_playlist_id) {
    throw new Error(payload?.error || 'Failed to fetch YouTube playlist.');
  }

  return payload.playlist.youtube_playlist_id;
}

export async function fetchMyProfileDetails(userId: string): Promise<ProfileDetails | null> {
  const { data, error } = await db
    .from('profiles')
    .select(
      'id, display_name, email, bio, current_focus, avatar_url, friend_code, profile_visibility, default_anonymous, current_streak, total_active_days, last_active_date, primary_playlist_id',
    )
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return (data as ProfileDetails | null) ?? null;
}

export async function updateMyProfileDetails(
  userId: string,
  patch: Partial<{
    display_name: string | null;
    bio: string | null;
    current_focus: string | null;
    profile_visibility: ProfileVisibility;
    default_anonymous: boolean;
  }>,
): Promise<ProfileDetails> {
  const { data, error } = await db
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select(
      'id, display_name, email, bio, current_focus, avatar_url, friend_code, profile_visibility, default_anonymous, current_streak, total_active_days, last_active_date, primary_playlist_id',
    )
    .single();

  if (error) {
    throw new Error(error.message);
  }
  return data as ProfileDetails;
}

export async function fetchMyStudyGroups(): Promise<StudyGroupSummary[]> {
  const { data, error } = await db.rpc('get_my_study_groups');
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as StudyGroupSummary[]).map((g) => ({
    ...g,
    your_watch_time_pct: Number(g.your_watch_time_pct ?? 0),
  }));
}

export async function createStudyGroup(params: {
  name: string;
  slug: string;
  youtubePlaylistId?: string;
  playlistUrl?: string;
  accessToken: string;
}): Promise<{
  id: string;
  name: string;
  slug: string;
  join_code: string;
  youtube_playlist_id: string;
}> {
  let resolvedPlaylistId = params.youtubePlaylistId?.trim() ?? '';
  if (params.playlistUrl?.trim()) {
    resolvedPlaylistId = await ensurePlaylistCached(params.playlistUrl, params.accessToken);
  }

  if (!resolvedPlaylistId) {
    throw new Error('Please select a playlist or paste a YouTube playlist URL.');
  }

  const { data, error } = await db.rpc('create_study_group', {
    p_name: params.name.trim(),
    p_slug: normalizeSlug(params.slug || params.name),
    p_youtube_playlist_id: resolvedPlaylistId,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as {
    id: string;
    name: string;
    slug: string;
    join_code: string;
    youtube_playlist_id: string;
  };
}

export async function joinStudyGroup(
  identifier: string,
  isAnonymous: boolean | null = null,
): Promise<{
  id: string;
  name: string;
  slug: string;
  join_code: string;
  youtube_playlist_id: string;
}> {
  const { data, error } = await db.rpc('join_group', {
    p_identifier: identifier.trim(),
    p_is_anonymous: isAnonymous,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as {
    id: string;
    name: string;
    slug: string;
    join_code: string;
    youtube_playlist_id: string;
  };
}

export async function fetchGroupLeaderboard(groupId: string): Promise<LeaderboardRow[]> {
  const { data, error } = await db.rpc('get_group_leaderboard', {
    p_group_id: groupId,
  });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as LeaderboardRow[]).map((row) => ({
    ...row,
    watch_time_pct: Number(row.watch_time_pct ?? 0),
    verified_videos_completed: Number(row.verified_videos_completed ?? row.videos_completed ?? 0),
    verified_watched_sec: Number(row.verified_watched_sec ?? row.watched_sec ?? 0),
    verified_watch_time_pct: Number(row.verified_watch_time_pct ?? row.watch_time_pct ?? 0),
  }));
}

export async function fetchGroupPaceFlow(groupId: string): Promise<GroupPaceFlowPayload> {
  const { data, error } = await db.rpc('get_group_pace_flow', {
    p_group_id: groupId,
  });

  if (error) {
    throw new Error(error.message);
  }

  const raw = data as GroupPaceFlowPayload;
  return {
    ...raw,
    total_videos: Number(raw.total_videos ?? 0),
    total_duration_sec: Number(raw.total_duration_sec ?? 0),
    is_creator: Boolean(raw.is_creator),
    members: (raw.members ?? []).map((m) => ({
      ...m,
      rank: Number(m.rank),
      videos_completed: Number(m.videos_completed ?? 0),
      watched_sec: Number(m.watched_sec ?? 0),
      watch_time_pct: Number(m.watch_time_pct ?? 0),
      current_streak: Number(m.current_streak ?? 0),
      completions: (m.completions ?? []).map((c) => ({
        completed_at: c.completed_at,
        duration_sec: Number(c.duration_sec ?? 0),
      })),
    })),
  };
}

export async function updateGroupGoal(
  groupId: string,
  startDate: string | null,
  endDate: string | null,
): Promise<{ group_id: string } & GroupGoalInput> {
  const { data, error } = await db.rpc('update_group_goal', {
    p_group_id: groupId,
    p_target_start_date: startDate || null,
    p_target_end_date: endDate || null,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as { group_id: string } & GroupGoalInput;
}

export async function toggleGroupAnonymousMode(
  groupId: string,
  userId: string,
  isAnonymous: boolean,
): Promise<void> {
  const { error } = await db
    .from('group_members')
    .update({ is_anonymous: isAnonymous })
    .eq('group_id', groupId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function leaveStudyGroup(groupId: string, userId: string): Promise<void> {
  const { error } = await db
    .from('group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function fetchGroupMemberAndInviteStatus(groupId: string): Promise<{
  memberIds: Set<string>;
  invitedIds: Set<string>;
}> {
  const [membersRes, invitesRes] = await Promise.all([
    db.from('group_members').select('user_id').eq('group_id', groupId),
    db
      .from('group_invites')
      .select('invitee_id, status')
      .eq('group_id', groupId)
      .eq('status', 'pending'),
  ]);

  if (membersRes.error) {
    throw new Error(membersRes.error.message);
  }
  if (invitesRes.error) {
    throw new Error(invitesRes.error.message);
  }

  const memberIds = new Set<string>(
    ((membersRes.data ?? []) as { user_id: string }[]).map((r) => r.user_id),
  );
  const invitedIds = new Set<string>(
    ((invitesRes.data ?? []) as { invitee_id: string }[]).map((r) => r.invitee_id),
  );

  return { memberIds, invitedIds };
}

export async function sendGroupInvite(
  groupId: string,
  inviterId: string,
  inviteeId: string,
): Promise<void> {
  const { error } = await db.from('group_invites').upsert(
    {
      group_id: groupId,
      inviter_id: inviterId,
      invitee_id: inviteeId,
      status: 'pending',
    },
    { onConflict: 'group_id,invitee_id' },
  );

  if (error) {
    throw new Error(error.message);
  }
}

export async function fetchMyGroupInvites(): Promise<GroupInviteItem[]> {
  const { data, error } = await db.rpc('get_my_group_invites');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as GroupInviteItem[];
}

export async function respondToGroupInvite(
  inviteId: string,
  accept: boolean,
  groupSlugOrCode?: string,
): Promise<void> {
  if (accept && groupSlugOrCode) {
    await joinStudyGroup(groupSlugOrCode);
    return;
  }

  const { error } = await db
    .from('group_invites')
    .update({ status: accept ? 'accepted' : 'declined' })
    .eq('id', inviteId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function fetchFriendsOverview(): Promise<FriendCard[]> {
  const { data, error } = await db.rpc('get_friends_overview');
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as FriendCard[]).map((f) => ({
    ...f,
    top_playlist_pct: Number(f.top_playlist_pct ?? 0),
  }));
}

export async function fetchFriendRequests(): Promise<FriendRequestItem[]> {
  const { data, error } = await db.rpc('get_friend_requests');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as FriendRequestItem[];
}

export async function sendFriendRequest(identifier: string): Promise<void> {
  const { error } = await db.rpc('send_friend_request', {
    p_identifier: identifier.trim(),
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function respondToFriendRequest(
  friendshipId: string,
  accept: boolean,
): Promise<void> {
  const { error } = await db
    .from('friendships')
    .update({
      status: accept ? 'accepted' : 'declined',
      updated_at: new Date().toISOString(),
    })
    .eq('id', friendshipId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function removeFriend(friendshipId: string): Promise<void> {
  const { error } = await db.from('friendships').delete().eq('id', friendshipId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function fetchFriendProfile(targetUserId: string): Promise<FriendProfileData> {
  const { data, error } = await db.rpc('get_friend_profile', {
    p_target_user_id: targetUserId,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as FriendProfileData;
}
