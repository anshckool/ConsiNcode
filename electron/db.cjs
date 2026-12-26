const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA_VERSION = 1;

function getLocalDateYYYYMMDD(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function resolveDefaultDbPath() {
  let appDataDir = process.env.APPDATA;
  if (!appDataDir) {
    try {
      const electron = require('electron');
      if (electron && electron.app && typeof electron.app.getPath === 'function') {
        appDataDir = electron.app.getPath('appData');
      }
    } catch {
      // Fallback when running outside Electron (e.g. unit tests)
    }
  }
  if (!appDataDir) {
    appDataDir = path.join(os.homedir(), 'AppData', 'Roaming');
  }
  return path.join(appDataDir, 'consiNcode', 'consincode.db');
}

function toBool(value) {
  return value === 1 || value === true;
}

function toNumOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function mapProfileRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    display_name: row.display_name ?? null,
    email: row.email ?? null,
    current_streak: Number(row.current_streak ?? 0),
    total_active_days: Number(row.total_active_days ?? 0),
    last_active_date: row.last_active_date ?? null,
    primary_playlist_id: row.primary_playlist_id ?? null,
  };
}

function mapPlaylistRow(row) {
  if (!row) return null;
  return {
    youtube_playlist_id: row.youtube_playlist_id,
    title: row.title,
    channel_name: row.channel_name ?? null,
    source_type: row.source_type === 'video' ? 'video' : 'playlist',
    total_videos: Number(row.total_videos ?? 0),
    total_duration_sec: Number(row.total_duration_sec ?? 0),
    last_synced_at: row.last_synced_at,
  };
}

function mapPlaylistVideoRow(row) {
  return {
    id: row.id,
    youtube_playlist_id: row.youtube_playlist_id,
    youtube_video_id: row.youtube_video_id,
    title: row.title,
    position: Number(row.position ?? 0),
    duration_sec: Number(row.duration_sec ?? 0),
    start_sec: toNumOrNull(row.start_sec),
    end_sec: toNumOrNull(row.end_sec),
  };
}

function mapUserPlaylistRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    youtube_playlist_id: row.youtube_playlist_id,
    playback_speed: Number(row.playback_speed) || 1,
    plan_start_date: row.plan_start_date ?? null,
    plan_target_date: row.plan_target_date ?? null,
    plan_daily_mode: row.plan_daily_mode ?? null,
    plan_daily_target: toNumOrNull(row.plan_daily_target),
    added_at: row.added_at,
  };
}

function mapCheckpointRow(row) {
  return {
    user_id: row.user_id,
    video_id: row.video_id,
    youtube_playlist_id: row.youtube_playlist_id,
    is_completed: toBool(row.is_completed),
    completed_at: row.completed_at ?? null,
  };
}

function mapTaskRow(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    title: row.title,
    is_completed: toBool(row.is_completed),
    deadline: row.deadline ?? null,
    created_at: row.created_at,
    completed_at: row.completed_at ?? null,
  };
}

function migrateSchema(db) {
  const versionRow = db.prepare('PRAGMA user_version').get();
  const currentVersion = Number(versionRow ? versionRow.user_version : 0);

  if (currentVersion >= SCHEMA_VERSION) {
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    if (currentVersion < 1) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS profiles (
          id TEXT PRIMARY KEY,
          display_name TEXT,
          email TEXT,
          current_streak INTEGER NOT NULL DEFAULT 0,
          total_active_days INTEGER NOT NULL DEFAULT 0,
          last_active_date TEXT,
          primary_playlist_id TEXT
        );

        CREATE TABLE IF NOT EXISTS playlists (
          youtube_playlist_id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          channel_name TEXT,
          source_type TEXT NOT NULL DEFAULT 'playlist',
          total_videos INTEGER NOT NULL DEFAULT 0,
          total_duration_sec INTEGER NOT NULL DEFAULT 0,
          last_synced_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS playlist_videos (
          id TEXT PRIMARY KEY,
          youtube_playlist_id TEXT NOT NULL,
          youtube_video_id TEXT NOT NULL,
          title TEXT NOT NULL,
          position INTEGER NOT NULL,
          duration_sec INTEGER NOT NULL DEFAULT 0,
          start_sec INTEGER,
          end_sec INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_playlist_videos_playlist_pos
          ON playlist_videos (youtube_playlist_id, position);

        CREATE TABLE IF NOT EXISTS user_playlists (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          youtube_playlist_id TEXT NOT NULL,
          playback_speed REAL NOT NULL DEFAULT 1,
          plan_start_date TEXT,
          plan_target_date TEXT,
          plan_daily_mode TEXT,
          plan_daily_target REAL,
          added_at TEXT NOT NULL,
          client_updated_at TEXT NOT NULL,
          deleted_at TEXT,
          UNIQUE (user_id, youtube_playlist_id)
        );
        CREATE INDEX IF NOT EXISTS idx_user_playlists_user
          ON user_playlists (user_id, deleted_at, added_at);

        CREATE TABLE IF NOT EXISTS user_checkpoints (
          user_id TEXT NOT NULL,
          video_id TEXT NOT NULL,
          youtube_playlist_id TEXT NOT NULL,
          is_completed INTEGER NOT NULL DEFAULT 0,
          completed_at TEXT,
          client_updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, video_id)
        );
        CREATE INDEX IF NOT EXISTS idx_user_checkpoints_user_playlist
          ON user_checkpoints (user_id, youtube_playlist_id);

        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          title TEXT NOT NULL,
          is_completed INTEGER NOT NULL DEFAULT 0,
          deadline TEXT,
          created_at TEXT NOT NULL,
          completed_at TEXT,
          client_updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_tasks_user
          ON tasks (user_id, deleted_at, created_at);

        CREATE TABLE IF NOT EXISTS streak_protections (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          protected_date TEXT NOT NULL,
          protection_type TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_streak_protections_user
          ON streak_protections (user_id, protected_date);

        CREATE TABLE IF NOT EXISTS social_cache (
          user_id TEXT NOT NULL,
          cache_key TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, cache_key)
        );

        CREATE TABLE IF NOT EXISTS sync_outbox (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          mutation_id TEXT UNIQUE NOT NULL,
          user_id TEXT NOT NULL,
          entity TEXT NOT NULL,
          record_id TEXT NOT NULL,
          action TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          client_updated_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_sync_outbox_user_status_seq
          ON sync_outbox (user_id, status, seq);

        CREATE TABLE IF NOT EXISTS app_meta (
          key TEXT PRIMARY KEY,
          value TEXT
        );

        PRAGMA user_version = 1;
      `);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function createLocalDb(dbPath = resolveDefaultDbPath()) {
  const dir = path.dirname(dbPath);
  if (dbPath !== ':memory:') {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  migrateSchema(db);

  function withTransaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function enqueueOutbox({ userId, entity, recordId, action, payload, clientUpdatedAt }) {
    const mutationId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO sync_outbox (
        mutation_id, user_id, entity, record_id, action, payload_json, client_updated_at, status, attempts, last_error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, NULL)`,
    ).run(
      mutationId,
      userId,
      entity,
      recordId,
      action,
      JSON.stringify(payload),
      clientUpdatedAt,
    );
    return mutationId;
  }

  function getDashboard(userId) {
    if (!userId) {
      throw new Error('userId is required for getDashboard');
    }

    const profileRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(userId);
    const userPlaylistRows = db
      .prepare(
        `SELECT * FROM user_playlists
         WHERE user_id = ? AND deleted_at IS NULL
         ORDER BY added_at ASC`,
      )
      .all(userId);

    const playlistIds = Array.from(
      new Set(userPlaylistRows.map((row) => row.youtube_playlist_id)),
    );

    const playlistsById = new Map();
    const playlistVideosByPlaylistId = {};

    if (playlistIds.length > 0) {
      const placeholders = playlistIds.map(() => '?').join(', ');
      const playlistRows = db
        .prepare(`SELECT * FROM playlists WHERE youtube_playlist_id IN (${placeholders})`)
        .all(...playlistIds);
      for (const pRow of playlistRows) {
        playlistsById.set(pRow.youtube_playlist_id, mapPlaylistRow(pRow));
      }

      for (const pid of playlistIds) {
        playlistVideosByPlaylistId[pid] = [];
      }
      const videoRows = db
        .prepare(
          `SELECT * FROM playlist_videos
           WHERE youtube_playlist_id IN (${placeholders})
           ORDER BY position ASC`,
        )
        .all(...playlistIds);
      for (const vRow of videoRows) {
        const mapped = mapPlaylistVideoRow(vRow);
        if (!playlistVideosByPlaylistId[mapped.youtube_playlist_id]) {
          playlistVideosByPlaylistId[mapped.youtube_playlist_id] = [];
        }
        playlistVideosByPlaylistId[mapped.youtube_playlist_id].push(mapped);
      }
    }

    const userPlaylists = userPlaylistRows.map((row) => ({
      ...mapUserPlaylistRow(row),
      playlists: playlistsById.get(row.youtube_playlist_id) ?? null,
    }));

    const checkpointRows = db
      .prepare('SELECT * FROM user_checkpoints WHERE user_id = ?')
      .all(userId);

    const taskRows = db
      .prepare(
        `SELECT * FROM tasks
         WHERE user_id = ? AND deleted_at IS NULL
         ORDER BY created_at DESC`,
      )
      .all(userId);

    return {
      profile: mapProfileRow(profileRow),
      userPlaylists,
      playlistVideosByPlaylistId,
      checkpoints: checkpointRows.map(mapCheckpointRow),
      tasks: taskRows.map(mapTaskRow),
    };
  }

  function getWorkspace(userId, youtubePlaylistId) {
    if (!userId || !youtubePlaylistId) {
      throw new Error('userId and youtubePlaylistId are required for getWorkspace');
    }

    const playlistRow = db
      .prepare('SELECT * FROM playlists WHERE youtube_playlist_id = ?')
      .get(youtubePlaylistId);

    const videoRows = db
      .prepare(
        `SELECT * FROM playlist_videos
         WHERE youtube_playlist_id = ?
         ORDER BY position ASC`,
      )
      .all(youtubePlaylistId);

    const userPlaylistRow = db
      .prepare(
        `SELECT * FROM user_playlists
         WHERE user_id = ? AND youtube_playlist_id = ? AND deleted_at IS NULL`,
      )
      .get(userId, youtubePlaylistId);

    const checkpointRows = db
      .prepare(
        `SELECT * FROM user_checkpoints
         WHERE user_id = ? AND youtube_playlist_id = ?`,
      )
      .all(userId, youtubePlaylistId);

    return {
      playlist: mapPlaylistRow(playlistRow),
      videos: videoRows.map(mapPlaylistVideoRow),
      userPlaylist: mapUserPlaylistRow(userPlaylistRow),
      checkpoints: checkpointRows.map(mapCheckpointRow),
    };
  }

  function setCheckpoint(userId, youtubePlaylistId, videoId, isCompleted, activityDate) {
    const now = new Date().toISOString();
    const completedFlag = Boolean(isCompleted);
    const completedAt = completedFlag ? now : null;
    const localDate = activityDate || getLocalDateYYYYMMDD();

    return withTransaction(() => {
      db.prepare(
        `INSERT INTO user_checkpoints (
          user_id, video_id, youtube_playlist_id, is_completed, completed_at, client_updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, video_id) DO UPDATE SET
          youtube_playlist_id = excluded.youtube_playlist_id,
          is_completed = excluded.is_completed,
          completed_at = excluded.completed_at,
          client_updated_at = excluded.client_updated_at`,
      ).run(userId, videoId, youtubePlaylistId, completedFlag ? 1 : 0, completedAt, now);

      const checkpointRow = db
        .prepare('SELECT * FROM user_checkpoints WHERE user_id = ? AND video_id = ?')
        .get(userId, videoId);

      enqueueOutbox({
        userId,
        entity: 'user_checkpoints',
        recordId: videoId,
        action: 'upsert',
        payload: {
          user_id: userId,
          video_id: videoId,
          youtube_playlist_id: youtubePlaylistId,
          is_completed: completedFlag,
          completed_at: completedAt,
          activity_date: completedFlag ? localDate : null,
        },
        clientUpdatedAt: now,
      });

      return {
        checkpoint: mapCheckpointRow(checkpointRow),
        profile: null,
        activityResult: null,
      };
    });
  }

  function updatePlaybackSpeed(userId, youtubePlaylistId, speed) {
    if (!Number.isFinite(speed) || speed <= 0) {
      throw new Error('Playback speed must be greater than 0.');
    }
    const now = new Date().toISOString();

    return withTransaction(() => {
      const existing = db
        .prepare(
          `SELECT * FROM user_playlists
           WHERE user_id = ? AND youtube_playlist_id = ? AND deleted_at IS NULL`,
        )
        .get(userId, youtubePlaylistId);

      if (!existing) {
        throw new Error('Tracked playlist not found.');
      }

      db.prepare(
        `UPDATE user_playlists
         SET playback_speed = ?, client_updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(speed, now, existing.id, userId);

      const updated = db
        .prepare('SELECT * FROM user_playlists WHERE id = ? AND user_id = ?')
        .get(existing.id, userId);

      enqueueOutbox({
        userId,
        entity: 'user_playlists',
        recordId: existing.id,
        action: 'update',
        payload: {
          id: existing.id,
          user_id: userId,
          youtube_playlist_id: youtubePlaylistId,
          playback_speed: speed,
        },
        clientUpdatedAt: now,
      });

      return mapUserPlaylistRow(updated);
    });
  }

  function saveStudyPlan(userId, youtubePlaylistId, plan = {}) {
    const now = new Date().toISOString();
    const planStartDate = plan.plan_start_date ?? plan.startDate ?? null;
    const planTargetDate = plan.plan_target_date ?? plan.targetDate ?? null;
    const planDailyMode = plan.plan_daily_mode ?? plan.dailyMode ?? null;
    const rawTarget = plan.plan_daily_target ?? plan.dailyTarget ?? null;
    const planDailyTarget = rawTarget !== null && rawTarget !== undefined ? Number(rawTarget) : null;

    return withTransaction(() => {
      const existing = db
        .prepare(
          `SELECT * FROM user_playlists
           WHERE user_id = ? AND youtube_playlist_id = ? AND deleted_at IS NULL`,
        )
        .get(userId, youtubePlaylistId);

      if (!existing) {
        throw new Error('Tracked playlist not found.');
      }

      db.prepare(
        `UPDATE user_playlists
         SET plan_start_date = ?,
             plan_target_date = ?,
             plan_daily_mode = ?,
             plan_daily_target = ?,
             client_updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(
        planStartDate,
        planTargetDate,
        planDailyMode,
        planDailyTarget,
        now,
        existing.id,
        userId,
      );

      const updated = db
        .prepare('SELECT * FROM user_playlists WHERE id = ? AND user_id = ?')
        .get(existing.id, userId);

      enqueueOutbox({
        userId,
        entity: 'user_playlists',
        recordId: existing.id,
        action: 'update',
        payload: {
          id: existing.id,
          user_id: userId,
          youtube_playlist_id: youtubePlaylistId,
          plan_start_date: planStartDate,
          plan_target_date: planTargetDate,
          plan_daily_mode: planDailyMode,
          plan_daily_target: planDailyTarget,
        },
        clientUpdatedAt: now,
      });

      return mapUserPlaylistRow(updated);
    });
  }

  function deletePlaylist(userId, youtubePlaylistId) {
    const now = new Date().toISOString();

    return withTransaction(() => {
      const existing = db
        .prepare(
          `SELECT * FROM user_playlists
           WHERE user_id = ? AND youtube_playlist_id = ? AND deleted_at IS NULL`,
        )
        .get(userId, youtubePlaylistId);

      if (!existing) {
        return;
      }

      db.prepare(
        `UPDATE user_playlists
         SET deleted_at = ?, client_updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(now, now, existing.id, userId);

      enqueueOutbox({
        userId,
        entity: 'user_playlists',
        recordId: existing.id,
        action: 'delete',
        payload: {
          id: existing.id,
          user_id: userId,
          youtube_playlist_id: youtubePlaylistId,
          deleted_at: now,
        },
        clientUpdatedAt: now,
      });
    });
  }

  function setPrimaryPlaylist(userId, youtubePlaylistId) {
    const now = new Date().toISOString();

    return withTransaction(() => {
      const existing = db.prepare('SELECT * FROM profiles WHERE id = ?').get(userId);
      if (!existing) {
        db.prepare(
          `INSERT INTO profiles (id, primary_playlist_id) VALUES (?, ?)`,
        ).run(userId, youtubePlaylistId ?? null);
      } else {
        db.prepare(
          `UPDATE profiles SET primary_playlist_id = ? WHERE id = ?`,
        ).run(youtubePlaylistId ?? null, userId);
      }

      const updated = db.prepare('SELECT * FROM profiles WHERE id = ?').get(userId);

      enqueueOutbox({
        userId,
        entity: 'profiles',
        recordId: userId,
        action: 'update',
        payload: {
          id: userId,
          primary_playlist_id: youtubePlaylistId ?? null,
        },
        clientUpdatedAt: now,
      });

      return mapProfileRow(updated);
    });
  }

  function createTask(userId, title, deadline = null) {
    const trimmedTitle = typeof title === 'string' ? title.trim() : '';
    if (!trimmedTitle) {
      throw new Error('Task title cannot be empty.');
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    return withTransaction(() => {
      db.prepare(
        `INSERT INTO tasks (
          id, user_id, title, is_completed, deadline, created_at, completed_at, client_updated_at, deleted_at
        ) VALUES (?, ?, ?, 0, ?, ?, NULL, ?, NULL)`,
      ).run(id, userId, trimmedTitle, deadline ?? null, now, now);

      const created = db
        .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
        .get(id, userId);

      enqueueOutbox({
        userId,
        entity: 'tasks',
        recordId: id,
        action: 'upsert',
        payload: {
          id,
          user_id: userId,
          title: trimmedTitle,
          is_completed: false,
          deadline: deadline ?? null,
          created_at: now,
          completed_at: null,
        },
        clientUpdatedAt: now,
      });

      return mapTaskRow(created);
    });
  }

  function setTaskCompleted(userId, taskId, isCompleted) {
    const now = new Date().toISOString();
    const completedFlag = Boolean(isCompleted);
    const completedAt = completedFlag ? now : null;

    return withTransaction(() => {
      const existing = db
        .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
        .get(taskId, userId);

      if (!existing) {
        throw new Error('Task not found.');
      }

      db.prepare(
        `UPDATE tasks
         SET is_completed = ?, completed_at = ?, client_updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(completedFlag ? 1 : 0, completedAt, now, taskId, userId);

      const updated = db
        .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
        .get(taskId, userId);

      enqueueOutbox({
        userId,
        entity: 'tasks',
        recordId: taskId,
        action: 'upsert',
        payload: {
          id: taskId,
          user_id: userId,
          title: updated.title,
          is_completed: completedFlag,
          deadline: updated.deadline ?? null,
          created_at: updated.created_at,
          completed_at: completedAt,
        },
        clientUpdatedAt: now,
      });

      return {
        task: mapTaskRow(updated),
        profile: null,
        activityResult: null,
      };
    });
  }

  function updateTaskDeadline(userId, taskId, deadline = null) {
    const now = new Date().toISOString();

    return withTransaction(() => {
      const existing = db
        .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
        .get(taskId, userId);

      if (!existing) {
        throw new Error('Task not found.');
      }

      db.prepare(
        `UPDATE tasks
         SET deadline = ?, client_updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(deadline ?? null, now, taskId, userId);

      const updated = db
        .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
        .get(taskId, userId);

      enqueueOutbox({
        userId,
        entity: 'tasks',
        recordId: taskId,
        action: 'upsert',
        payload: {
          id: taskId,
          user_id: userId,
          title: updated.title,
          is_completed: toBool(updated.is_completed),
          deadline: updated.deadline ?? null,
          created_at: updated.created_at,
          completed_at: updated.completed_at ?? null,
        },
        clientUpdatedAt: now,
      });

      return mapTaskRow(updated);
    });
  }

  function deleteTask(userId, taskId) {
    const now = new Date().toISOString();

    return withTransaction(() => {
      const existing = db
        .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
        .get(taskId, userId);

      if (!existing) {
        return;
      }

      db.prepare(
        `UPDATE tasks
         SET deleted_at = ?, client_updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(now, now, taskId, userId);

      enqueueOutbox({
        userId,
        entity: 'tasks',
        recordId: taskId,
        action: 'delete',
        payload: {
          id: taskId,
          user_id: userId,
          deleted_at: now,
        },
        clientUpdatedAt: now,
      });
    });
  }

  function getPendingMutations(userId) {
    return db
      .prepare(
        `SELECT * FROM sync_outbox
         WHERE user_id = ? AND status IN ('pending', 'failed')
         ORDER BY seq ASC`,
      )
      .all(userId);
  }

  function markSynced(mutationIds) {
    if (!Array.isArray(mutationIds) || mutationIds.length === 0) return;
    withTransaction(() => {
      const stmt = db.prepare('DELETE FROM sync_outbox WHERE mutation_id = ?');
      for (const mutationId of mutationIds) {
        stmt.run(mutationId);
      }
    });
  }

  function markFailed(mutationId, errorMessage) {
    db.prepare(
      `UPDATE sync_outbox
       SET status = 'failed',
           attempts = attempts + 1,
           last_error = ?
       WHERE mutation_id = ?`,
    ).run(String(errorMessage ?? 'Unknown sync error'), mutationId);
  }

  function mergeSnapshot(userId, snapshot = {}) {
    if (!userId) {
      throw new Error('userId is required for mergeSnapshot');
    }

    return withTransaction(() => {
      const pendingRows = db
        .prepare(
          `SELECT entity, record_id FROM sync_outbox
           WHERE user_id = ? AND status IN ('pending', 'failed')`,
        )
        .all(userId);

      const pendingSet = new Set(
        pendingRows.map((row) => `${row.entity}:${row.record_id}`),
      );

      if (snapshot.profile && !pendingSet.has(`profiles:${userId}`)) {
        const p = snapshot.profile;
        db.prepare(
          `INSERT INTO profiles (
            id, display_name, email, current_streak, total_active_days, last_active_date, primary_playlist_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET
            display_name = excluded.display_name,
            email = excluded.email,
            current_streak = excluded.current_streak,
            total_active_days = excluded.total_active_days,
            last_active_date = excluded.last_active_date,
            primary_playlist_id = excluded.primary_playlist_id`,
        ).run(
          p.id,
          p.display_name ?? null,
          p.email ?? null,
          Number(p.current_streak ?? 0),
          Number(p.total_active_days ?? 0),
          p.last_active_date ?? null,
          p.primary_playlist_id ?? null,
        );
      }

      if (Array.isArray(snapshot.playlists)) {
        const upsertPlaylist = db.prepare(
          `INSERT INTO playlists (
            youtube_playlist_id, title, channel_name, source_type, total_videos, total_duration_sec, last_synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (youtube_playlist_id) DO UPDATE SET
            title = excluded.title,
            channel_name = excluded.channel_name,
            source_type = excluded.source_type,
            total_videos = excluded.total_videos,
            total_duration_sec = excluded.total_duration_sec,
            last_synced_at = excluded.last_synced_at`,
        );

        for (const pl of snapshot.playlists) {
          if (!pl) continue;
          upsertPlaylist.run(
            pl.youtube_playlist_id,
            pl.title,
            pl.channel_name ?? null,
            pl.source_type === 'video' ? 'video' : 'playlist',
            Number(pl.total_videos ?? 0),
            Number(pl.total_duration_sec ?? 0),
            pl.last_synced_at ?? new Date().toISOString(),
          );
        }
      }

      if (Array.isArray(snapshot.playlistVideos)) {
        const upsertVideo = db.prepare(
          `INSERT INTO playlist_videos (
            id, youtube_playlist_id, youtube_video_id, title, position, duration_sec, start_sec, end_sec
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET
            youtube_playlist_id = excluded.youtube_playlist_id,
            youtube_video_id = excluded.youtube_video_id,
            title = excluded.title,
            position = excluded.position,
            duration_sec = excluded.duration_sec,
            start_sec = excluded.start_sec,
            end_sec = excluded.end_sec`,
        );

        for (const v of snapshot.playlistVideos) {
          if (!v) continue;
          upsertVideo.run(
            v.id,
            v.youtube_playlist_id,
            v.youtube_video_id,
            v.title,
            Number(v.position ?? 0),
            Number(v.duration_sec ?? 0),
            toNumOrNull(v.start_sec),
            toNumOrNull(v.end_sec),
          );
        }
      }

      if (Array.isArray(snapshot.userPlaylists)) {
        const upsertUp = db.prepare(
          `INSERT INTO user_playlists (
            id, user_id, youtube_playlist_id, playback_speed,
            plan_start_date, plan_target_date, plan_daily_mode, plan_daily_target,
            added_at, client_updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET
            user_id = excluded.user_id,
            youtube_playlist_id = excluded.youtube_playlist_id,
            playback_speed = excluded.playback_speed,
            plan_start_date = excluded.plan_start_date,
            plan_target_date = excluded.plan_target_date,
            plan_daily_mode = excluded.plan_daily_mode,
            plan_daily_target = excluded.plan_daily_target,
            added_at = excluded.added_at,
            client_updated_at = excluded.client_updated_at,
            deleted_at = excluded.deleted_at`,
        );

        for (const up of snapshot.userPlaylists) {
          if (!up || up.user_id !== userId) continue;
          if (pendingSet.has(`user_playlists:${up.id}`)) continue;
          upsertUp.run(
            up.id,
            up.user_id,
            up.youtube_playlist_id,
            Number(up.playback_speed) || 1,
            up.plan_start_date ?? null,
            up.plan_target_date ?? null,
            up.plan_daily_mode ?? null,
            toNumOrNull(up.plan_daily_target),
            up.added_at ?? new Date().toISOString(),
            up.client_updated_at ?? up.added_at ?? new Date().toISOString(),
            up.deleted_at ?? null,
          );
        }
      }

      if (Array.isArray(snapshot.checkpoints)) {
        const upsertCp = db.prepare(
          `INSERT INTO user_checkpoints (
            user_id, video_id, youtube_playlist_id, is_completed, completed_at, client_updated_at
          ) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (user_id, video_id) DO UPDATE SET
            youtube_playlist_id = excluded.youtube_playlist_id,
            is_completed = excluded.is_completed,
            completed_at = excluded.completed_at,
            client_updated_at = excluded.client_updated_at`,
        );

        for (const cp of snapshot.checkpoints) {
          if (!cp || cp.user_id !== userId) continue;
          if (pendingSet.has(`user_checkpoints:${cp.video_id}`)) continue;
          upsertCp.run(
            cp.user_id,
            cp.video_id,
            cp.youtube_playlist_id,
            cp.is_completed ? 1 : 0,
            cp.completed_at ?? null,
            cp.client_updated_at ?? cp.completed_at ?? new Date().toISOString(),
          );
        }
      }

      if (Array.isArray(snapshot.tasks)) {
        const upsertTask = db.prepare(
          `INSERT INTO tasks (
            id, user_id, title, is_completed, deadline, created_at, completed_at, client_updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET
            user_id = excluded.user_id,
            title = excluded.title,
            is_completed = excluded.is_completed,
            deadline = excluded.deadline,
            created_at = excluded.created_at,
            completed_at = excluded.completed_at,
            client_updated_at = excluded.client_updated_at,
            deleted_at = excluded.deleted_at`,
        );

        for (const t of snapshot.tasks) {
          if (!t || t.user_id !== userId) continue;
          if (pendingSet.has(`tasks:${t.id}`)) continue;
          upsertTask.run(
            t.id,
            t.user_id,
            t.title,
            t.is_completed ? 1 : 0,
            t.deadline ?? null,
            t.created_at ?? new Date().toISOString(),
            t.completed_at ?? null,
            t.client_updated_at ?? t.created_at ?? new Date().toISOString(),
            t.deleted_at ?? null,
          );
        }
      }

      if (Array.isArray(snapshot.streakProtections)) {
        db.prepare('DELETE FROM streak_protections WHERE user_id = ?').run(userId);
        const insertSp = db.prepare(
          `INSERT INTO streak_protections (
            id, user_id, protected_date, protection_type, created_at
          ) VALUES (?, ?, ?, ?, ?)`,
        );
        for (const sp of snapshot.streakProtections) {
          if (!sp || sp.user_id !== userId) continue;
          insertSp.run(
            sp.id ?? crypto.randomUUID(),
            sp.user_id,
            sp.protected_date,
            sp.protection_type,
            sp.created_at ?? new Date().toISOString(),
          );
        }
      }
    });
  }

  function getLastUserId() {
    const row = db
      .prepare("SELECT value FROM app_meta WHERE key = 'last_user_id'")
      .get();
    return row ? row.value : null;
  }

  function setLastUserId(userId) {
    if (!userId) {
      db.prepare("DELETE FROM app_meta WHERE key = 'last_user_id'").run();
      return null;
    }
    db.prepare(
      `INSERT INTO app_meta (key, value) VALUES ('last_user_id', ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    ).run(String(userId));
    return String(userId);
  }

  function getOutboxCounts(userId) {
    const rows = db
      .prepare(
        `SELECT status, COUNT(*) AS count
         FROM sync_outbox
         WHERE user_id = ? AND status IN ('pending', 'failed')
         GROUP BY status`,
      )
      .all(userId);

    let pending = 0;
    let failed = 0;
    for (const row of rows) {
      if (row.status === 'pending') pending = Number(row.count);
      if (row.status === 'failed') failed = Number(row.count);
    }
    return {
      pending,
      failed,
      total: pending + failed,
    };
  }

  function clearUserSyncData(userId) {
    if (!userId) return;
    withTransaction(() => {
      db.prepare('DELETE FROM sync_outbox WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM user_checkpoints WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM user_playlists WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM tasks WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM streak_protections WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM social_cache WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM profiles WHERE id = ?').run(userId);
    });
  }

  function close() {
    db.close();
  }

  return {
    dbPath,
    getDashboard,
    getWorkspace,
    setCheckpoint,
    updatePlaybackSpeed,
    saveStudyPlan,
    deletePlaylist,
    setPrimaryPlaylist,
    createTask,
    setTaskCompleted,
    updateTaskDeadline,
    deleteTask,
    getPendingMutations,
    markSynced,
    markFailed,
    mergeSnapshot,
    getLastUserId,
    setLastUserId,
    getOutboxCounts,
    clearUserSyncData,
    close,
  };
}

module.exports = {
  SCHEMA_VERSION,
  resolveDefaultDbPath,
  createLocalDb,
};
