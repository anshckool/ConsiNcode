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
};

export type UserCheckpointInsert = {
  user_id: string;
  video_id: string;
  youtube_playlist_id: string;
  is_completed?: boolean;
  completed_at?: string | null;
};

export type UserCheckpointUpdate = {
  user_id?: string;
  video_id?: string;
  youtube_playlist_id?: string;
  is_completed?: boolean;
  completed_at?: string | null;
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

export type RecordDailyActivityReturns = ProfileRow;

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
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      record_daily_activity: {
        Args: RecordDailyActivityArgs;
        Returns: RecordDailyActivityReturns;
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
