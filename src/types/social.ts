export type ProfileVisibility = 'friends' | 'groups';

export interface ProfileDetails {
  id: string;
  display_name: string | null;
  email: string | null;
  bio: string | null;
  current_focus: string | null;
  avatar_url: string | null;
  friend_code: string | null;
  profile_visibility: ProfileVisibility;
  default_anonymous: boolean;
  current_streak: number;
  total_active_days: number;
  last_active_date: string | null;
  primary_playlist_id: string | null;
}

export interface StudyGroupSummary {
  id: string;
  name: string;
  slug: string;
  join_code: string;
  youtube_playlist_id: string;
  playlist_title: string;
  playlist_channel: string | null;
  total_videos: number;
  total_duration_sec: number;
  created_by: string;
  created_at: string;
  is_anonymous: boolean;
  member_count: number;
  your_rank: number;
  your_watch_time_pct: number;
}

export interface LeaderboardRow {
  rank: number;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  is_anonymous: boolean;
  is_current_user: boolean;
  watched_sec: number;
  watch_time_pct: number;
  videos_completed: number;
  total_videos: number;
  total_duration_sec: number;
  current_streak: number;
  verified_videos_completed?: number;
  verified_watched_sec?: number;
  verified_watch_time_pct?: number;
}

export interface FriendCard {
  friendship_id: string;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  current_streak: number;
  mutual_groups_count: number;
  total_checkpoints_done: number;
  total_watched_sec: number;
  top_playlist_title: string | null;
  top_playlist_pct: number;
}

export interface FriendRequestItem {
  id: string;
  requester_id: string;
  addressee_id: string;
  direction: 'incoming' | 'outgoing';
  other_user_id: string;
  other_display_name: string;
  other_avatar_url: string | null;
  other_streak: number;
  created_at: string;
}

export interface FriendSharedPlaylist {
  youtube_playlist_id: string;
  title: string;
  channel_name: string | null;
  total_videos: number;
  total_duration_sec: number;
  friend_pct: number;
  your_pct: number;
}

export interface FriendProfileData {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  current_focus: string | null;
  current_streak: number;
  total_active_days: number;
  is_friend: boolean;
  stats: {
    checkpoints_done: number;
    time_watched_sec: number;
    playlists_completed: number;
    playlists_total: number;
    study_groups_count: number;
  };
  shared_playlists: FriendSharedPlaylist[];
}

export interface GroupInviteItem {
  id: string;
  group_id: string;
  group_name: string;
  group_slug: string;
  join_code: string;
  playlist_title: string;
  inviter_id: string;
  inviter_display_name: string;
  created_at: string;
}

export interface GroupPaceCompletionEvent {
  completed_at: string;
  duration_sec: number;
}

export interface GroupPaceFlowMember {
  member_key: string;
  rank: number;
  display_name: string;
  is_current_user: boolean;
  is_anonymous: boolean;
  videos_completed: number;
  watched_sec: number;
  watch_time_pct: number;
  current_streak: number;
  completions: GroupPaceCompletionEvent[];
}

export interface GroupPaceFlowPayload {
  group_id: string;
  created_at: string;
  target_start_date: string | null;
  target_end_date: string | null;
  total_videos: number;
  total_duration_sec: number;
  is_creator: boolean;
  members: GroupPaceFlowMember[];
}

export interface GroupGoalInput {
  target_start_date: string | null;
  target_end_date: string | null;
}

export type GroupPaceFilterMode = 'top5' | 'all' | 'vs_leader';

