const { contextBridge, ipcRenderer } = require('electron');

/**
 * Secure context bridge — exposes only specific IPC channels
 * to the renderer process. No nodeIntegration, no remote module.
 */
contextBridge.exposeInMainWorld('api', {
  scanBrowsers: () => ipcRenderer.invoke('scan-browsers'),
  getProfiles: (browserId) => ipcRenderer.invoke('get-profiles', browserId),
  searchHistory: (opts) => ipcRenderer.invoke('search-history', opts),
  deleteHistory: (opts) => ipcRenderer.invoke('delete-history', opts),
  checkBrowserRunning: (procName) => ipcRenderer.invoke('check-browser-running', procName),
  batchSearchHistory: (opts) => ipcRenderer.invoke('batch-search-history', opts),
  batchDeleteHistory: (opts) => ipcRenderer.invoke('batch-delete-history', opts),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
});
