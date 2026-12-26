const path = require('node:path');
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { startLocalServer, DEFAULT_PORT } = require('./server.cjs');
const { createLocalDb } = require('./db.cjs');

const isDev = !app.isPackaged || process.env.ELECTRON_DEV === '1';
const DEV_URL = 'http://localhost:5173';
const PROD_URL = `http://127.0.0.1:${DEFAULT_PORT}`;

const ALLOWED_ORIGINS = new Set([PROD_URL]);
if (isDev) {
  ALLOWED_ORIGINS.add(DEV_URL);
}

let mainWindow = null;
let localServer = null;
let localDb = null;

function isExternalHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isAllowedInAppUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return ALLOWED_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
}

function registerIpcHandlers(db) {
  ipcMain.handle('db:getDashboard', (_event, userId) => db.getDashboard(userId));
  ipcMain.handle('db:getWorkspace', (_event, userId, youtubePlaylistId) =>
    db.getWorkspace(userId, youtubePlaylistId),
  );
  ipcMain.handle(
    'db:setCheckpoint',
    (_event, userId, youtubePlaylistId, videoId, isCompleted, activityDate) =>
      db.setCheckpoint(userId, youtubePlaylistId, videoId, isCompleted, activityDate),
  );
  ipcMain.handle('db:updatePlaybackSpeed', (_event, userId, youtubePlaylistId, speed) =>
    db.updatePlaybackSpeed(userId, youtubePlaylistId, speed),
  );
  ipcMain.handle('db:saveStudyPlan', (_event, userId, youtubePlaylistId, plan) =>
    db.saveStudyPlan(userId, youtubePlaylistId, plan),
  );
  ipcMain.handle('db:deletePlaylist', (_event, userId, youtubePlaylistId) =>
    db.deletePlaylist(userId, youtubePlaylistId),
  );
  ipcMain.handle('db:setPrimaryPlaylist', (_event, userId, youtubePlaylistId) =>
    db.setPrimaryPlaylist(userId, youtubePlaylistId),
  );
  ipcMain.handle('db:createTask', (_event, userId, title, deadline) =>
    db.createTask(userId, title, deadline),
  );
  ipcMain.handle('db:setTaskCompleted', (_event, userId, taskId, isCompleted) =>
    db.setTaskCompleted(userId, taskId, isCompleted),
  );
  ipcMain.handle('db:updateTaskDeadline', (_event, userId, taskId, deadline) =>
    db.updateTaskDeadline(userId, taskId, deadline),
  );
  ipcMain.handle('db:deleteTask', (_event, userId, taskId) =>
    db.deleteTask(userId, taskId),
  );
  ipcMain.handle('db:getPendingMutations', (_event, userId) =>
    db.getPendingMutations(userId),
  );
  ipcMain.handle('db:markSynced', (_event, mutationIds) =>
    db.markSynced(mutationIds),
  );
  ipcMain.handle('db:markFailed', (_event, mutationId, errorMessage) =>
    db.markFailed(mutationId, errorMessage),
  );
  ipcMain.handle('db:mergeSnapshot', (_event, userId, snapshot) =>
    db.mergeSnapshot(userId, snapshot),
  );
  ipcMain.handle('db:getLastUserId', () => db.getLastUserId());
  ipcMain.handle('db:setLastUserId', (_event, userId) =>
    db.setLastUserId(userId),
  );
  ipcMain.handle('db:getOutboxCounts', (_event, userId) =>
    db.getOutboxCounts(userId),
  );
  ipcMain.handle('db:clearUserSyncData', (_event, userId) =>
    db.clearUserSyncData(userId),
  );

  ipcMain.handle('app:openExternal', async (_event, url) => {
    if (!isExternalHttpUrl(url)) {
      throw new Error('Blocked non-HTTP(S) external URL.');
    }
    await shell.openExternal(url);
  });
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#090B10',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalHttpUrl(url)) {
      shell.openExternal(url).catch((err) => {
        console.error('[electron/main] shell.openExternal error:', err);
      });
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (isAllowedInAppUrl(url)) {
      return;
    }
    event.preventDefault();
    if (isExternalHttpUrl(url)) {
      shell.openExternal(url).catch((err) => {
        console.error('[electron/main] shell.openExternal error:', err);
      });
    }
  });

  const startUrl = isDev ? DEV_URL : PROD_URL;
  win.loadURL(startUrl);

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  return win;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    try {
      const dbPath = path.join(app.getPath('appData'), 'consiNcode', 'consincode.db');
      localDb = createLocalDb(dbPath);
      registerIpcHandlers(localDb);

      localServer = await startLocalServer({
        port: DEFAULT_PORT,
        distDir: path.join(__dirname, '..', 'dist'),
        onAuthCallback: (payload) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) {
              mainWindow.restore();
            }
            mainWindow.focus();
            mainWindow.webContents.send('auth:callback', payload);
          }
        },
      });

      mainWindow = createMainWindow();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[electron/main] Startup failed:', message);
      dialog.showErrorBox('consiNcode Startup Error', message);
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && localServer && localDb) {
      mainWindow = createMainWindow();
    }
  });

  app.on('will-quit', () => {
    if (localServer) {
      localServer.close().catch(() => {});
      localServer = null;
    }
    if (localDb) {
      try {
        localDb.close();
      } catch {
        // Ignore close errors on shutdown
      }
      localDb = null;
    }
  });
}
