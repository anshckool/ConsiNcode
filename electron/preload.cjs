const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('consincodeDesktop', {
  isDesktop: true,

  // Local SQLite read queries
  getDashboard: (userId) => ipcRenderer.invoke('db:getDashboard', userId),
  getWorkspace: (userId, youtubePlaylistId) =>
    ipcRenderer.invoke('db:getWorkspace', userId, youtubePlaylistId),

  // Local SQLite write mutations (transactional with sync_outbox)
  setCheckpoint: (userId, youtubePlaylistId, videoId, isCompleted, activityDate) =>
    ipcRenderer.invoke('db:setCheckpoint', userId, youtubePlaylistId, videoId, isCompleted, activityDate),
  updatePlaybackSpeed: (userId, youtubePlaylistId, speed) =>
    ipcRenderer.invoke('db:updatePlaybackSpeed', userId, youtubePlaylistId, speed),
  saveStudyPlan: (userId, youtubePlaylistId, plan) =>
    ipcRenderer.invoke('db:saveStudyPlan', userId, youtubePlaylistId, plan),
  deletePlaylist: (userId, youtubePlaylistId) =>
    ipcRenderer.invoke('db:deletePlaylist', userId, youtubePlaylistId),
  setPrimaryPlaylist: (userId, youtubePlaylistId) =>
    ipcRenderer.invoke('db:setPrimaryPlaylist', userId, youtubePlaylistId),
  createTask: (userId, title, deadline) =>
    ipcRenderer.invoke('db:createTask', userId, title, deadline),
  setTaskCompleted: (userId, taskId, isCompleted) =>
    ipcRenderer.invoke('db:setTaskCompleted', userId, taskId, isCompleted),
  updateTaskDeadline: (userId, taskId, deadline) =>
    ipcRenderer.invoke('db:updateTaskDeadline', userId, taskId, deadline),
  deleteTask: (userId, taskId) =>
    ipcRenderer.invoke('db:deleteTask', userId, taskId),

  // Sync outbox & snapshot management
  getPendingMutations: (userId) =>
    ipcRenderer.invoke('db:getPendingMutations', userId),
  markSynced: (mutationIds) =>
    ipcRenderer.invoke('db:markSynced', mutationIds),
  markFailed: (mutationId, errorMessage) =>
    ipcRenderer.invoke('db:markFailed', mutationId, errorMessage),
  mergeSnapshot: (userId, snapshot) =>
    ipcRenderer.invoke('db:mergeSnapshot', userId, snapshot),
  getLastUserId: () => ipcRenderer.invoke('db:getLastUserId'),
  setLastUserId: (userId) => ipcRenderer.invoke('db:setLastUserId', userId),
  getOutboxCounts: (userId) => ipcRenderer.invoke('db:getOutboxCounts', userId),
  clearUserSyncData: (userId) =>
    ipcRenderer.invoke('db:clearUserSyncData', userId),

  // Desktop shell & OAuth callback
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  onAuthCallback: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const listener = (_event, payload) => {
      callback(payload);
    };
    ipcRenderer.on('auth:callback', listener);
    return () => {
      ipcRenderer.removeListener('auth:callback', listener);
    };
  },
});
