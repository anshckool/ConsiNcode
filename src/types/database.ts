export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type PlanDailyMode = 'lectures' | 'time';

export type ProfileRow = {
  id: string;
  display_name: string | null;
  email: string | null;
  current_streak: number;
  total_active_days: number;
  last_active_date: string | null;
  primary_playlist_id: string | null;
};

export type ProfileInsert = {
  id: string;
  display_name?: string | null;
  email?: string | null;
  current_streak?: number;
  total_active_days?: number;
  last_active_date?: string | null;
  primary_playlist_id?: string | null;
};

export type ProfileUpdate = {
  id?: string;
  display_name?: string | null;
  email?: string | null;
  current_streak?: number;
  total_active_days?: number;
  last_active_date?: string | null;
  primary_playlist_id?: string | null;
};

export type PlaylistRow = {
  youtube_playlist_id: string;
  title: string;
  channel_name: string | null;
  total_videos: number;
  total_duration_sec: number;
  last_synced_at: string;
};

export type PlaylistInsert = {
  youtube_playlist_id: string;
  title: string;
  channel_name?: string | null;
  total_videos: number;
  total_duration_sec: number;
  last_synced_at?: string;
};

export type PlaylistUpdate = {
  youtube_playlist_id?: string;
  title?: string;
  channel_name?: string | null;
  total_videos?: number;
  total_duration_sec?: number;
  last_synced_at?: string;
};

export type PlaylistVideoRow = {
  id: string;
  youtube_playlist_id: string;
  youtube_video_id: string;
  title: string;
  position: number;
  duration_sec: number;
};

export type PlaylistVideoInsert = {
  id?: string;
  youtube_playlist_id: string;
  youtube_video_id: string;
  title: string;
  position: number;
  duration_sec: number;
};

export type PlaylistVideoUpdate = {
  id?: string;
  youtube_playlist_id?: string;
  youtube_video_id?: string;
  title?: string;
  position?: number;
  duration_sec?: number;
};

export type UserPlaylistRow = {
  id: string;
  user_id: string;
  youtube_playlist_id: string;
  playback_speed: number;
  plan_start_date: string | null;
  plan_target_date: string | null;
  plan_daily_mode: PlanDailyMode | null;
  plan_daily_target: number | null;
  added_at: string;
};

export type UserPlaylistInsert = {
  id?: string;
  user_id: string;
  youtube_playlist_id: string;
  playback_speed?: number;
  plan_start_date?: string | null;
  plan_target_date?: string | null;
  plan_daily_mode?: PlanDailyMode | null;
  plan_daily_target?: number | null;
  added_at?: string;
};

export type UserPlaylistUpdate = {
  id?: string;
  user_id?: string;
  youtube_playlist_id?: string;
  playback_speed?: number;
  plan_start_date?: string | null;
  plan_target_date?: string | null;
  plan_daily_mode?: PlanDailyMode | null;
  plan_daily_target?: number | null;
  added_at?: string;
};

export type UserCheckpointRow = {
  user_id: string;
  video_id: string;
  youtube_playlist_id: string;
  is_completed: boolean;
  completed_at: string | null;
  is_verified: boolean;
  verified_watched_sec: number;
  last_position_sec: number;
  watched_buckets: number[];
  last_heartbeat_at?: string | null;
};

export type UserCheckpointInsert = {
  user_id: string;
  video_id: string;
  youtube_playlist_id: string;
  is_completed?: boolean;
  completed_at?: string | null;
  is_verified?: boolean;
  verified_watched_sec?: number;
  last_position_sec?: number;
  watched_buckets?: number[];
  last_heartbeat_at?: string | null;
};

export type UserCheckpointUpdate = {
  user_id?: string;
  video_id?: string;
  youtube_playlist_id?: string;
  is_completed?: boolean;
  completed_at?: string | null;
  is_verified?: boolean;
  verified_watched_sec?: number;
  last_position_sec?: number;
  watched_buckets?: number[];
  last_heartbeat_at?: string | null;
};

export type WatchHeartbeatResult = {
  video_id: string;
  verified_watched_sec: number;
  duration_sec: number;
  watch_pct: number;
  is_completed: boolean;
  is_verified: boolean;
  just_verified: boolean;
  last_position_sec: number;
};

export type RecordWatchHeartbeatArgs = {
  p_youtube_playlist_id: string;
  p_video_id: string;
  p_new_buckets: number[];
  p_current_position_sec: number;
  p_playback_rate: number;
  p_today?: string;
};

export type ToggleManualCheckpointArgs = {
  p_youtube_playlist_id: string;
  p_video_id: string;
  p_is_completed: boolean;
};

export type TaskRow = {
  id: string;
  user_id: string;
  title: string;
  is_completed: boolean;
  deadline: string | null;
  created_at: string;
  completed_at: string | null;
};

export type TaskInsert = {
  id?: string;
  user_id: string;
  title: string;
  is_completed?: boolean;
  deadline?: string | null;
  created_at?: string;
  completed_at?: string | null;
};

export type TaskUpdate = {
  id?: string;
  user_id?: string;
  title?: string;
  is_completed?: boolean;
  deadline?: string | null;
  created_at?: string;
  completed_at?: string | null;
};

export type RecordDailyActivityArgs = {
  /** Local calendar date in ISO YYYY-MM-DD format. */
  p_today: string;
};

export type StreakProtectionType = 'weekly_break' | 'earned_leave';

export type StreakWeekDayState =
  | 'active'
  | 'weekly_break'
  | 'earned_leave'
  | 'today_active'
  | 'today_pending'
  | 'missed'
  | 'upcoming';

export type StreakWeekDay = {
  date: string;
  label: string;
  state: StreakWeekDayState;
};

export type StreakProtectionRecord = {
  protected_date: string;
  protection_type: StreakProtectionType;
};

export type StreakProtectionStatus = {
  weekly_break_available: boolean;
  weekly_break_used_date: string | null;
  earned_leave_days: number;
  surplus_amount: number;
  surplus_unit: 'lectures' | 'mins';
  week_days: StreakWeekDay[];
  recent_protections: StreakProtectionRecord[];
};

export type DailyActivityResult = {
  current_streak: number;
  total_active_days: number;
  last_active_date: string | null;
  protected_days_used: number;
  weekly_breaks_used: number;
  earned_leave_used: number;
  protected_dates: string[];
  streak_reset: boolean;
};

export type StreakProtectionRow = {
  id: string;
  user_id: string;
  protected_date: string;
  protection_type: StreakProtectionType;
  created_at: string;
};

export type DailyActivityLogRow = {
  user_id: string;
  activity_date: string;
  created_at: string;
};

export type RecordDailyActivityReturns = DailyActivityResult[];

export type GetStreakProtectionStatusArgs = {
  /** Local calendar date in ISO YYYY-MM-DD format. */
  p_today: string;
};

export type GetStreakProtectionStatusReturns = StreakProtectionStatus;

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: ProfileInsert;
        Update: ProfileUpdate;
        Relationships: [];
      };
      playlists: {
        Row: PlaylistRow;
        Insert: PlaylistInsert;
        Update: PlaylistUpdate;
        Relationships: [];
      };
      playlist_videos: {
        Row: PlaylistVideoRow;
        Insert: PlaylistVideoInsert;
        Update: PlaylistVideoUpdate;
        Relationships: [
          {
            foreignKeyName: 'playlist_videos_youtube_playlist_id_fkey';
            columns: ['youtube_playlist_id'];
            isOneToOne: false;
            referencedRelation: 'playlists';
            referencedColumns: ['youtube_playlist_id'];
          },
        ];
      };
      user_playlists: {
        Row: UserPlaylistRow;
        Insert: UserPlaylistInsert;
        Update: UserPlaylistUpdate;
        Relationships: [
          {
            foreignKeyName: 'user_playlists_youtube_playlist_id_fkey';
            columns: ['youtube_playlist_id'];
            isOneToOne: false;
            referencedRelation: 'playlists';
            referencedColumns: ['youtube_playlist_id'];
          },
        ];
      };
      user_checkpoints: {
        Row: UserCheckpointRow;
        Insert: UserCheckpointInsert;
        Update: UserCheckpointUpdate;
        Relationships: [
          {
            foreignKeyName: 'user_checkpoints_video_id_fkey';
            columns: ['video_id'];
            isOneToOne: false;
            referencedRelation: 'playlist_videos';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'user_checkpoints_youtube_playlist_id_fkey';
            columns: ['youtube_playlist_id'];
            isOneToOne: false;
            referencedRelation: 'playlists';
            referencedColumns: ['youtube_playlist_id'];
          },
        ];
      };
      tasks: {
        Row: TaskRow;
        Insert: TaskInsert;
        Update: TaskUpdate;
        Relationships: [];
      };
      streak_protections: {
        Row: StreakProtectionRow;
        Insert: Partial<StreakProtectionRow> & {
          user_id: string;
          protected_date: string;
          protection_type: StreakProtectionType;
        };
        Update: Partial<StreakProtectionRow>;
        Relationships: [];
      };
      daily_activity_log: {
        Row: DailyActivityLogRow;
        Insert: Partial<DailyActivityLogRow> & {
          user_id: string;
          activity_date: string;
        };
        Update: Partial<DailyActivityLogRow>;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      record_daily_activity: {
        Args: RecordDailyActivityArgs;
        Returns: RecordDailyActivityReturns;
      };
      get_streak_protection_status: {
        Args: GetStreakProtectionStatusArgs;
        Returns: GetStreakProtectionStatusReturns;
      };
      record_watch_heartbeat: {
        Args: RecordWatchHeartbeatArgs;
        Returns: WatchHeartbeatResult;
      };
      toggle_manual_checkpoint: {
        Args: ToggleManualCheckpointArgs;
        Returns: UserCheckpointRow;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

// Convenience aliases for application code
export type Profile = ProfileRow;
export type Playlist = PlaylistRow;
export type PlaylistVideo = PlaylistVideoRow;
export type UserPlaylist = UserPlaylistRow;
export type UserCheckpoint = UserCheckpointRow;
export type Task = TaskRow;

type PublicSchema = Database['public'];

export type Tables<
  PublicTableNameOrOptions extends
    | keyof (PublicSchema['Tables'] & PublicSchema['Views'])
    | { schema: keyof Database },
  TableName extends PublicTableNameOrOptions extends { schema: keyof Database }
    ? keyof (Database[PublicTableNameOrOptions['schema']]['Tables'] &
        Database[PublicTableNameOrOptions['schema']]['Views'])
    : never = never,
> = PublicTableNameOrOptions extends { schema: keyof Database }
  ? (Database[PublicTableNameOrOptions['schema']]['Tables'] &
      Database[PublicTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : PublicTableNameOrOptions extends keyof (PublicSchema['Tables'] & PublicSchema['Views'])
    ? (PublicSchema['Tables'] & PublicSchema['Views'])[PublicTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  PublicTableNameOrOptions extends
    | keyof PublicSchema['Tables']
    | { schema: keyof Database },
  TableName extends PublicTableNameOrOptions extends { schema: keyof Database }
    ? keyof Database[PublicTableNameOrOptions['schema']]['Tables']
    : never = never,
> = PublicTableNameOrOptions extends { schema: keyof Database }
  ? Database[PublicTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : PublicTableNameOrOptions extends keyof PublicSchema['Tables']
    ? PublicSchema['Tables'][PublicTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  PublicTableNameOrOptions extends
    | keyof PublicSchema['Tables']
    | { schema: keyof Database },
  TableName extends PublicTableNameOrOptions extends { schema: keyof Database }
    ? keyof Database[PublicTableNameOrOptions['schema']]['Tables']
    : never = never,
> = PublicTableNameOrOptions extends { schema: keyof Database }
  ? Database[PublicTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : PublicTableNameOrOptions extends keyof PublicSchema['Tables']
    ? PublicSchema['Tables'][PublicTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;
