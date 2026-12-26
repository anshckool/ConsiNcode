import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const require = createRequire(import.meta.url);
const { createLocalDb } = require(path.join(ROOT, 'electron', 'db.cjs'));

async function loadSyncEngineModule() {
  const result = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'lib', 'syncEngine.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    plugins: [
      {
        name: 'mock-supabase-and-localdb',
        setup(build) {
          build.onResolve({ filter: /^\.\/supabase$/ }, () => ({
            path: 'mock-supabase',
            namespace: 'mock-ns',
          }));
          build.onResolve({ filter: /^\.\/localDb$/ }, () => ({
            path: 'mock-localdb',
            namespace: 'mock-ns',
          }));
          build.onLoad({ filter: /.*/, namespace: 'mock-ns' }, () => ({
            contents: 'export const supabase = {}; export const localDb = { isAvailable: () => false };',
            loader: 'js',
          }));
        },
      },
    ],
  });

  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

function makeLocalDbAdapter(db) {
  return {
    isAvailable: () => true,
    getPendingMutations: async (userId) => db.getPendingMutations(userId),
    markSynced: async (ids) => db.markSynced(ids),
    markFailed: async (id, err) => db.markFailed(id, err),
    mergeSnapshot: async (userId, snapshot) => db.mergeSnapshot(userId, snapshot),
    getOutboxCounts: async (userId) => db.getOutboxCounts(userId),
  };
}

function seedPlaylist(db, playlistId = 'PL_1', videoId = '11111111-1111-1111-1111-111111111111') {
  db.mergeSnapshot('user-1', {
    profile: {
      id: 'user-1',
      display_name: 'Test User',
      email: 'test@example.com',
      current_streak: 0,
      total_active_days: 0,
      last_active_date: null,
      primary_playlist_id: null,
    },
    playlists: [
      {
        youtube_playlist_id: playlistId,
        title: 'Algorithms',
        channel_name: 'CS',
        source_type: 'playlist',
        total_videos: 1,
        total_duration_sec: 600,
        last_synced_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    playlistVideos: [
      {
        id: videoId,
        youtube_playlist_id: playlistId,
        youtube_video_id: 'vid1',
        title: 'Lecture 1',
        position: 0,
        duration_sec: 600,
        start_sec: null,
        end_sec: null,
      },
    ],
    userPlaylists: [
      {
        id: 'up-1',
        user_id: 'user-1',
        youtube_playlist_id: playlistId,
        playback_speed: 1,
        plan_start_date: null,
        plan_target_date: null,
        plan_daily_mode: null,
        plan_daily_target: null,
        added_at: '2026-01-01T00:00:00.000Z',
      },
    ],
  });
}

test('Edge Case 1: seq-ordered push and single-flight lock', async () => {
  const { createSyncEngine } = await loadSyncEngineModule();
  const db = createLocalDb(':memory:');
  try {
    const t1 = db.createTask('user-1', 'First task');
    const t2 = db.createTask('user-1', 'Second task');
    db.setTaskCompleted('user-1', t1.id, true);

    const pushedOrder = [];
    let pullCalls = 0;

    const engine = createSyncEngine({
      localDb: makeLocalDbAdapter(db),
      remote: {
        async applyMutation(args) {
          pushedOrder.push({
            id: args.p_record_id,
            completed: args.p_payload.is_completed,
          });
          await new Promise((r) => setTimeout(r, 10));
          return { error: null };
        },
        async pullSnapshot() {
          pullCalls += 1;
          return {};
        },
      },
      isOnline: () => true,
    });

    // Fire two concurrent syncNow calls; single-flight lock must coalesce them
    const [s1, s2] = await Promise.all([engine.syncNow('user-1'), engine.syncNow('user-1')]);

    assert.equal(pullCalls, 1);
    assert.equal(s1.state, 'synced');
    assert.equal(s2.state, 'synced');
    assert.deepEqual(pushedOrder, [
      { id: t1.id, completed: false },
      { id: t2.id, completed: false },
      { id: t1.id, completed: true },
    ]);
    assert.deepEqual(db.getOutboxCounts('user-1'), { pending: 0, failed: 0, total: 0 });
  } finally {
    db.close();
  }
});

test('Edge Case 2: exponential backoff on network error preserves pending outbox', async () => {
  const { createSyncEngine } = await loadSyncEngineModule();
  const db = createLocalDb(':memory:');
  try {
    db.createTask('user-1', 'Offline task');

    const sleepCalls = [];
    let applyAttempts = 0;
    let pullCalled = false;

    const engine = createSyncEngine({
      localDb: makeLocalDbAdapter(db),
      remote: {
        async applyMutation() {
          applyAttempts += 1;
          return { error: { message: 'TypeError: Failed to fetch' } };
        },
        async pullSnapshot() {
          pullCalled = true;
          return {};
        },
      },
      isOnline: () => true,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
      backoffBaseMs: 100,
      maxNetworkRetries: 2,
    });

    const status = await engine.syncNow('user-1');

    assert.equal(applyAttempts, 3); // 1 initial + 2 retries
    assert.deepEqual(sleepCalls, [100, 200]);
    assert.equal(pullCalled, false);
    assert.equal(status.state, 'offline');
    assert.equal(status.pendingCount, 1);
    assert.equal(status.failedCount, 0);
  } finally {
    db.close();
  }
});

test('Edge Case 3: failed mutation holds later changes to same record_id while continuing others', async () => {
  const { createSyncEngine } = await loadSyncEngineModule();
  const db = createLocalDb(':memory:');
  try {
    const taskA = db.createTask('user-1', 'Task A');
    db.setTaskCompleted('user-1', taskA.id, true);
    const taskB = db.createTask('user-1', 'Task B');

    const pushed = [];

    const engine = createSyncEngine({
      localDb: makeLocalDbAdapter(db),
      remote: {
        async applyMutation(args) {
          pushed.push({
            recordId: args.p_record_id,
            completed: args.p_payload.is_completed,
          });
          if (args.p_record_id === taskA.id) {
            return { error: { message: 'RPC validation failed', code: '22023' } };
          }
          return { error: null };
        },
        async pullSnapshot() {
          return {};
        },
      },
      isOnline: () => true,
    });

    const status = await engine.syncNow('user-1');

    // First mutation for taskA failed; second mutation for taskA was held; taskB succeeded
    assert.deepEqual(pushed, [
      { recordId: taskA.id, completed: false },
      { recordId: taskB.id, completed: false },
    ]);
    assert.equal(status.state, 'error');
    assert.equal(status.failedCount, 1);
    assert.equal(status.pendingCount, 1);

    const remaining = db.getPendingMutations('user-1');
    assert.equal(remaining.length, 2);
    assert.equal(remaining[0].status, 'failed');
    assert.equal(remaining[0].record_id, taskA.id);
    assert.equal(remaining[1].status, 'pending');
    assert.equal(remaining[1].record_id, taskA.id);
  } finally {
    db.close();
  }
});

test('Edge Case 4: pull does not overwrite pending local records', async () => {
  const { createSyncEngine } = await loadSyncEngineModule();
  const db = createLocalDb(':memory:');
  try {
    const videoId = '11111111-1111-1111-1111-111111111111';
    seedPlaylist(db, 'PL_1', videoId);

    // Local offline mutation marks checkpoint complete; suppose push fails so it remains in outbox
    db.setCheckpoint('user-1', 'PL_1', videoId, true, '2026-05-01');

    const engine = createSyncEngine({
      localDb: makeLocalDbAdapter(db),
      remote: {
        async applyMutation() {
          return { error: { message: 'Rejected temporarily', code: '40001' } };
        },
        async pullSnapshot() {
          return {
            checkpoints: [
              {
                user_id: 'user-1',
                video_id: videoId,
                youtube_playlist_id: 'PL_1',
                is_completed: false,
                completed_at: null,
                client_updated_at: '2026-04-30T10:00:00.000Z',
              },
            ],
            tasks: [
              {
                id: '22222222-2222-2222-2222-222222222222',
                user_id: 'user-1',
                title: 'Remote task',
                is_completed: false,
                deadline: null,
                created_at: '2026-05-01T00:00:00.000Z',
                completed_at: null,
                client_updated_at: '2026-05-01T00:00:00.000Z',
                deleted_at: null,
              },
            ],
          };
        },
      },
      isOnline: () => true,
    });

    await engine.syncNow('user-1');

    const dashboard = db.getDashboard('user-1');
    const cp = dashboard.checkpoints.find((c) => c.video_id === videoId);
    assert.equal(cp?.is_completed, true); // Local pending state preserved!
    assert.equal(dashboard.tasks.length, 1); // Remote non-pending task still merged!
    assert.equal(dashboard.tasks[0].title, 'Remote task');
  } finally {
    db.close();
  }
});

test('Edge Case 5: pull applies soft deletes and hides deleted rows from dashboard/workspace', async () => {
  const { createSyncEngine } = await loadSyncEngineModule();
  const db = createLocalDb(':memory:');
  try {
    seedPlaylist(db, 'PL_1');
    db.mergeSnapshot('user-1', {
      tasks: [
        {
          id: '33333333-3333-3333-3333-333333333333',
          user_id: 'user-1',
          title: 'To be deleted remotely',
          is_completed: false,
          deadline: null,
          created_at: '2026-05-01T00:00:00.000Z',
          completed_at: null,
          client_updated_at: '2026-05-01T00:00:00.000Z',
          deleted_at: null,
        },
      ],
    });

    assert.equal(db.getDashboard('user-1').userPlaylists.length, 1);
    assert.equal(db.getDashboard('user-1').tasks.length, 1);

    const engine = createSyncEngine({
      localDb: makeLocalDbAdapter(db),
      remote: {
        async applyMutation() {
          return { error: null };
        },
        async pullSnapshot() {
          return {
            userPlaylists: [
              {
                id: 'up-1',
                user_id: 'user-1',
                youtube_playlist_id: 'PL_1',
                playback_speed: 1,
                plan_start_date: null,
                plan_target_date: null,
                plan_daily_mode: null,
                plan_daily_target: null,
                added_at: '2026-01-01T00:00:00.000Z',
                client_updated_at: '2026-05-02T00:00:00.000Z',
                deleted_at: '2026-05-02T00:00:00.000Z',
              },
            ],
            tasks: [
              {
                id: '33333333-3333-3333-3333-333333333333',
                user_id: 'user-1',
                title: 'To be deleted remotely',
                is_completed: false,
                deadline: null,
                created_at: '2026-05-01T00:00:00.000Z',
                completed_at: null,
                client_updated_at: '2026-05-02T00:00:00.000Z',
                deleted_at: '2026-05-02T00:00:00.000Z',
              },
            ],
          };
        },
      },
      isOnline: () => true,
    });

    await engine.syncNow('user-1');

    const dashboard = db.getDashboard('user-1');
    assert.equal(dashboard.userPlaylists.length, 0);
    assert.equal(dashboard.tasks.length, 0);
    assert.equal(db.getWorkspace('user-1', 'PL_1').userPlaylist, null);
  } finally {
    db.close();
  }
});
