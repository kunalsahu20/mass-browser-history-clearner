/**
 * browser-scanner.js — Detects installed browsers and their profiles on Windows.
 * Supports: Chrome, Edge, Brave, Opera, Vivaldi, Firefox.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const ROAMING = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

const BROWSER_DEFS = [
  {
    id: 'chrome',
    name: 'Google Chrome',
    processName: 'chrome.exe',
    engine: 'chromium',
    color: '#4285F4',
    gradient: 'linear-gradient(135deg, #4285F4, #34A853, #FBBC05, #EA4335)',
    letter: 'C',
    basePath: path.join(LOCAL, 'Google', 'Chrome', 'User Data'),
    historyFile: 'History',
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    processName: 'msedge.exe',
    engine: 'chromium',
    color: '#0078D4',
    gradient: 'linear-gradient(135deg, #0078D4, #00BCF2)',
    letter: 'E',
    basePath: path.join(LOCAL, 'Microsoft', 'Edge', 'User Data'),
    historyFile: 'History',
  },
  {
    id: 'brave',
    name: 'Brave',
    processName: 'brave.exe',
    engine: 'chromium',
    color: '#FB542B',
    gradient: 'linear-gradient(135deg, #FB542B, #A13AB2)',
    letter: 'B',
    basePath: path.join(LOCAL, 'BraveSoftware', 'Brave-Browser', 'User Data'),
    historyFile: 'History',
  },
  {
    id: 'opera',
    name: 'Opera',
    processName: 'opera.exe',
    engine: 'chromium',
    color: '#FF1B2D',
    gradient: 'linear-gradient(135deg, #FF1B2D, #A4070B)',
    letter: 'O',
    basePath: path.join(ROAMING, 'Opera Software', 'Opera Stable'),
    historyFile: 'History',
    singleProfile: true,
  },
  {
    id: 'vivaldi',
    name: 'Vivaldi',
    processName: 'vivaldi.exe',
    engine: 'chromium',
    color: '#EF3939',
    gradient: 'linear-gradient(135deg, #EF3939, #6B3FA0)',
    letter: 'V',
    basePath: path.join(LOCAL, 'Vivaldi', 'User Data'),
    historyFile: 'History',
  },
  {
    id: 'firefox',
    name: 'Mozilla Firefox',
    processName: 'firefox.exe',
    engine: 'gecko',
    color: '#FF7139',
    gradient: 'linear-gradient(135deg, #FF7139, #E66000)',
    letter: 'F',
    basePath: path.join(ROAMING, 'Mozilla', 'Firefox'),
    historyFile: 'places.sqlite',
  },
];

/**
 * Scan the system for installed browsers by checking known paths.
 * Runs all checks in parallel for maximum speed.
 */
async function scanBrowsers() {
  const checks = BROWSER_DEFS.map(async (def) => {
    try {
      await fs.promises.access(def.basePath);
      return {
        id: def.id,
        name: def.name,
        processName: def.processName,
        engine: def.engine,
        color: def.color,
        gradient: def.gradient,
        letter: def.letter,
        installed: true,
      };
    } catch {
      return null;
    }
  });

  const results = await Promise.all(checks);
  return results.filter(Boolean);
}

/**
 * Get all profiles for a specific browser.
 */
async function getProfiles(browserId) {
  const def = BROWSER_DEFS.find((b) => b.id === browserId);
  if (!def) throw new Error(`Unknown browser: ${browserId}`);

  if (def.engine === 'gecko') return getFirefoxProfiles(def);
  if (def.singleProfile) return getOperaProfile(def);
  return getChromiumProfiles(def);
}

/** Enumerate Chromium profiles (Default, Profile 1, Profile 2…) */
async function getChromiumProfiles(def) {
  const profiles = [];
  let entries;
  try {
    entries = await fs.promises.readdir(def.basePath, { withFileTypes: true });
  } catch {
    return profiles;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name !== 'Default' && !entry.name.startsWith('Profile ')) continue;

    const histPath = path.join(def.basePath, entry.name, def.historyFile);
    try {
      await fs.promises.access(histPath);
    } catch {
      continue;
    }

    let displayName = entry.name === 'Default' ? 'Default Profile' : entry.name;
    try {
      const prefsRaw = await fs.promises.readFile(
        path.join(def.basePath, entry.name, 'Preferences'),
        'utf8'
      );
      const prefs = JSON.parse(prefsRaw);
      if (prefs.profile && prefs.profile.name) displayName = prefs.profile.name;
    } catch { /* fallback to folder name */ }

    profiles.push({ name: displayName, folder: entry.name, historyPath: histPath });
  }

  return profiles;
}

/** Opera stores history directly in its base path (no multi-profile) */
async function getOperaProfile(def) {
  const histPath = path.join(def.basePath, def.historyFile);
  try {
    await fs.promises.access(histPath);
    return [{ name: 'Default Profile', folder: '.', historyPath: histPath }];
  } catch {
    return [];
  }
}

/** Enumerate Firefox profiles from the Profiles directory */
async function getFirefoxProfiles(def) {
  const profilesDir = path.join(def.basePath, 'Profiles');
  const profiles = [];

  try {
    const entries = await fs.promises.readdir(profilesDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const histPath = path.join(profilesDir, entry.name, def.historyFile);
      try {
        await fs.promises.access(histPath);
      } catch {
        continue;
      }

      const parts = entry.name.split('.');
      const displayName = parts.length > 1 ? parts.slice(1).join('.') : entry.name;
      profiles.push({ name: displayName, folder: entry.name, historyPath: histPath });
    }
  } catch { /* Profiles dir doesn't exist */ }

  return profiles;
}

module.exports = { scanBrowsers, getProfiles, BROWSER_DEFS };
