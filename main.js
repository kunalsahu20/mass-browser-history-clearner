/**
 * main.js — Electron main process.
 * Creates the BrowserWindow and registers all IPC handlers
 * for browser scanning, history reading, and deletion.
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { scanBrowsers, getProfiles, BROWSER_DEFS } = require('./lib/browser-scanner');
const { searchHistory } = require('./lib/history-reader');
const { deleteHistory, isBrowserRunning } = require('./lib/history-cleaner');
const os = require('os');

let mainWindow = null;

/**
 * Security: validate that a historyPath resolves to a known AppData location.
 * Prevents a compromised renderer from targeting arbitrary files via IPC.
 */
const ALLOWED_ROOTS = [
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
].map((p) => path.resolve(p).toLowerCase());

function validateHistoryPath(historyPath) {
  const resolved = path.resolve(historyPath).toLowerCase();
  const isSafe = ALLOWED_ROOTS.some((root) => resolved.startsWith(root));
  if (!isSafe) {
    throw new Error('Access denied: path is outside allowed browser data directories.');
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: 800,
    minHeight: 600,
    frame: false,
    transparent: false,
    backgroundColor: '#0a0a0f',
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    show: false,
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/* ── IPC Handlers ─────────────────────────────────────────── */

ipcMain.handle('scan-browsers', async () => {
  return scanBrowsers();
});

ipcMain.handle('get-profiles', async (_event, browserId) => {
  return getProfiles(browserId);
});

ipcMain.handle('search-history', async (_event, opts) => {
  const def = BROWSER_DEFS.find((b) => b.id === opts.browserId);
  if (!def) throw new Error(`Unknown browser: ${opts.browserId}`);
  validateHistoryPath(opts.historyPath);
  return searchHistory(def.engine, opts.historyPath, {
    keyword: opts.keyword || '',
    url: opts.url || '',
    range: opts.range || 'lifetime',
    rangeTo: opts.rangeTo || null,
  });
});

ipcMain.handle('delete-history', async (_event, opts) => {
  const def = BROWSER_DEFS.find((b) => b.id === opts.browserId);
  if (!def) throw new Error(`Unknown browser: ${opts.browserId}`);
  validateHistoryPath(opts.historyPath);
  return deleteHistory(def.engine, opts.historyPath, {
    keyword: opts.keyword || '',
    url: opts.url || '',
    range: opts.range || 'lifetime',
    rangeTo: opts.rangeTo || null,
  });
});

ipcMain.handle('check-browser-running', async (_event, processName) => {
  return isBrowserRunning(processName);
});

/**
 * Batch search: scans ALL installed browsers + ALL profiles for matching history.
 * Returns grouped results: [{ browserId, browserName, profileName, entries[], ... }]
 */
ipcMain.handle('batch-search-history', async (_event, opts) => {
  const browsers = await scanBrowsers();
  const groups = [];

  for (const browser of browsers) {
    const def = BROWSER_DEFS.find((b) => b.id === browser.id);
    if (!def) continue;

    const profiles = await getProfiles(browser.id);
    for (const profile of profiles) {
      try {
        const entries = searchHistory(def.engine, profile.historyPath, {
          keyword: opts.keyword || '',
          url: opts.url || '',
          range: opts.range || 'lifetime',
          rangeTo: opts.rangeTo || null,
        });

        if (entries.length > 0) {
          groups.push({
            browserId: browser.id,
            browserName: browser.name,
            browserColor: browser.color,
            browserGradient: browser.gradient,
            browserLetter: browser.letter,
            processName: browser.processName,
            engine: def.engine,
            profileName: profile.name,
            historyPath: profile.historyPath,
            entries,
            count: entries.length,
          });
        }
      } catch { /* skip unreadable profiles */ }
    }
  }

  return groups;
});

/**
 * Batch delete: deletes matching history from a list of browser/profile combos.
 * Checks each browser process before deletion — skips running ones.
 * Returns per-group results: [{ browserName, profileName, deleted, skipped, reason }]
 */
ipcMain.handle('batch-delete-history', async (_event, opts) => {
  const results = [];

  for (const group of opts.groups) {
    const running = isBrowserRunning(group.processName);
    if (running) {
      results.push({
        browserName: group.browserName,
        browserColor: group.browserColor,
        browserLetter: group.browserLetter,
        profileName: group.profileName,
        skipped: true,
        deleted: 0,
        reason: `${group.browserName} is currently running`,
      });
      continue;
    }

    try {
      validateHistoryPath(group.historyPath);
      const result = deleteHistory(group.engine, group.historyPath, {
        keyword: opts.keyword || '',
        url: opts.url || '',
        range: opts.range || 'lifetime',
        rangeTo: opts.rangeTo || null,
      });

      results.push({
        browserName: group.browserName,
        browserColor: group.browserColor,
        browserLetter: group.browserLetter,
        profileName: group.profileName,
        skipped: false,
        deleted: result.deleted,
        reason: '',
      });
    } catch (err) {
      results.push({
        browserName: group.browserName,
        browserColor: group.browserColor,
        browserLetter: group.browserLetter,
        profileName: group.profileName,
        skipped: true,
        deleted: 0,
        reason: err.message,
      });
    }
  }

  return results;
});

/* ── Window Controls ──────────────────────────────────────── */

ipcMain.handle('window:minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle('window:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});

ipcMain.handle('window:close', () => {
  if (mainWindow) mainWindow.close();
});

/* ── App Lifecycle ────────────────────────────────────────── */

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
