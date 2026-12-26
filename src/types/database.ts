export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type PlanDailyMode = 'lectures' | 'time';

export type PlaylistSourceType = 'playlist' | 'video';

export type VideoBreakdownMode = 'chapters' | 'chunks';

export type AllowedChunkMinutes = 15 | 20 | 30 | 45;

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
  source_type: PlaylistSourceType;
  total_videos: number;
  total_duration_sec: number;
  last_synced_at: string;
};

export type PlaylistInsert = {
  youtube_playlist_id: string;
  title: string;
  channel_name?: string | null;
  source_type?: PlaylistSourceType;
  total_videos: number;
  total_duration_sec: number;
  last_synced_at?: string;
};

export type PlaylistUpdate = {
  youtube_playlist_id?: string;
  title?: string;
  channel_name?: string | null;
  source_type?: PlaylistSourceType;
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
  start_sec: number | null;
  end_sec: number | null;
};

export type PlaylistVideoInsert = {
  id?: string;
  youtube_playlist_id: string;
  youtube_video_id: string;
  title: string;
  position: number;
  duration_sec: number;
  start_sec?: number | null;
  end_sec?: number | null;
};

export type PlaylistVideoUpdate = {
  id?: string;
  youtube_playlist_id?: string;
  youtube_video_id?: string;
  title?: string;
  position?: number;
  duration_sec?: number;
  start_sec?: number | null;
  end_sec?: number | null;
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
  client_updated_at?: string;
  deleted_at?: string | null;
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
  client_updated_at?: string;
  deleted_at?: string | null;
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
  client_updated_at?: string;
  deleted_at?: string | null;
};

export type UserCheckpointRow = {
  user_id: string;
  video_id: string;
  youtube_playlist_id: string;
  is_completed: boolean;
  completed_at: string | null;
  client_updated_at?: string;
};

export type UserCheckpointInsert = {
  user_id: string;
  video_id: string;
  youtube_playlist_id: string;
  is_completed?: boolean;
  completed_at?: string | null;
  client_updated_at?: string;
};

export type UserCheckpointUpdate = {
  user_id?: string;
  video_id?: string;
  youtube_playlist_id?: string;
  is_completed?: boolean;
  completed_at?: string | null;
  client_updated_at?: string;
};

export type TaskRow = {
  id: string;
  user_id: string;
  title: string;
  is_completed: boolean;
  deadline: string | null;
  created_at: string;
  completed_at: string | null;
  client_updated_at?: string;
  deleted_at?: string | null;
};

export type TaskInsert = {
  id?: string;
  user_id: string;
  title: string;
  is_completed?: boolean;
  deadline?: string | null;
  created_at?: string;
  completed_at?: string | null;
  client_updated_at?: string;
  deleted_at?: string | null;
};

export type TaskUpdate = {
  id?: string;
  user_id?: string;
  title?: string;
  is_completed?: boolean;
  deadline?: string | null;
  created_at?: string;
  completed_at?: string | null;
  client_updated_at?: string;
  deleted_at?: string | null;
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

export type SyncEntity =
  | 'user_checkpoints'
  | 'user_playlists'
  | 'tasks'
  | 'profiles';

export type SyncAction = 'upsert' | 'update' | 'delete';

export type ApplyMutationArgs = {
  p_mutation_id: string;
  p_entity: SyncEntity | string;
  p_record_id: string;
  p_action: SyncAction | string;
  p_payload: Json;
  p_client_updated_at: string;
};

export type ApplyMutationResult = {
  applied: boolean;
  duplicate: boolean;
  mutation_id: string;
  effective_ts?: string;
};

export type OutboxMutationStatus = 'pending' | 'failed';

export type OutboxMutation = {
  seq: number;
  mutation_id: string;
  user_id: string;
  entity: SyncEntity | string;
  record_id: string;
  action: SyncAction | string;
  payload_json: string;
  client_updated_at: string;
  status: OutboxMutationStatus;
  attempts: number;
  last_error: string | null;
};

export type OutboxCounts = {
  pending: number;
  failed: number;
  total: number;
};

export type SyncStatusState = 'synced' | 'syncing' | 'offline' | 'error';

export type SyncStatus = {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  state: SyncStatusState;
};

export type DesktopSyncSnapshot = {
  profile?: ProfileRow | null;
  playlists?: PlaylistRow[];
  playlistVideos?: PlaylistVideoRow[];
  userPlaylists?: UserPlaylistRow[];
  checkpoints?: UserCheckpointRow[];
  tasks?: TaskRow[];
  streakProtections?: StreakProtectionRow[];
};

export type DesktopAuthCallbackPayload = {
  code: string | null;
  error?: string | null;
  errorDescription?: string | null;
};

export interface DesktopBridge {
  isDesktop: true;
  getDashboard(userId: string): Promise<import('../services/trackerService').DashboardData>;
  getWorkspace(
    userId: string,
    youtubePlaylistId: string,
  ): Promise<import('../services/trackerService').PlaylistWorkspaceData>;
  setCheckpoint(
    userId: string,
    youtubePlaylistId: string,
    videoId: string,
    isCompleted: boolean,
    activityDate?: string,
  ): Promise<import('../services/trackerService').CheckpointToggleResult>;
  updatePlaybackSpeed(
    userId: string,
    youtubePlaylistId: string,
    speed: number,
  ): Promise<UserPlaylistRow>;
  saveStudyPlan(
    userId: string,
    youtubePlaylistId: string,
    plan: import('../services/trackerService').StudyPlanPayload,
  ): Promise<UserPlaylistRow>;
  deletePlaylist(userId: string, youtubePlaylistId: string): Promise<void>;
  setPrimaryPlaylist(userId: string, youtubePlaylistId: string | null): Promise<ProfileRow>;
  createTask(userId: string, title: string, deadline?: string | null): Promise<TaskRow>;
  setTaskCompleted(
    userId: string,
    taskId: string,
    isCompleted: boolean,
  ): Promise<import('../services/trackerService').TaskToggleResult>;
  updateTaskDeadline(userId: string, taskId: string, deadline: string | null): Promise<TaskRow>;
  deleteTask(userId: string, taskId: string): Promise<void>;
  getPendingMutations(userId: string): Promise<OutboxMutation[]>;
  markSynced(mutationIds: string[]): Promise<void>;
  markFailed(mutationId: string, errorMessage: string): Promise<void>;
  mergeSnapshot(userId: string, snapshot: DesktopSyncSnapshot): Promise<void>;
  getLastUserId(): Promise<string | null>;
  setLastUserId(userId: string | null): Promise<string | null>;
  getOutboxCounts(userId: string): Promise<OutboxCounts>;
  clearUserSyncData(userId: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  onAuthCallback(callback: (payload: DesktopAuthCallbackPayload) => void): () => void;
}

declare global {
  interface Window {
    consincodeDesktop?: DesktopBridge;
  }
}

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
      apply_mutation: {
        Args: ApplyMutationArgs;
        Returns: ApplyMutationResult;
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
