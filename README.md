# 🧹 Browser History Cleaner

A premium desktop utility for **surgical, forensic-grade browser history deletion**. Search by keyword, URL, or time range — then permanently wipe matching entries across all Chromium and Firefox browsers with a single click.

![Electron](https://img.shields.io/badge/Electron-41.x-47848F?logo=electron&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Windows-0078D4?logo=windows&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

---

## ✨ Features

- **🔍 Multi-Browser Detection** — Automatically scans your system for Chrome, Edge, Brave, Opera, Vivaldi, and Firefox
- **👤 Multi-Profile Support** — Enumerates all user profiles per browser (Default, Profile 1, etc.)
- **🎯 Surgical Deletion** — Filter by keyword, URL pattern, or both with configurable time ranges
- **⚡ Batch Clean All** — One keyword, all browsers wiped at once
- **🛡️ Forensic-Grade** — Cleans all related tables (visits, segments, keyword searches, visit sources) and nukes WAL/SHM journal files to prevent history resurrection
- **🎨 Modern UI** — Dark glassmorphism theme with smooth animations and real-time feedback

## 🔒 Security Architecture

| Layer | Implementation |
|---|---|
| Process Isolation | `contextIsolation: true`, `nodeIntegration: false` |
| IPC Hardening | Strict channel whitelist via `contextBridge` — no wildcard IPC |
| Path Validation | All file paths validated against known `AppData` directories before access |
| Content Security Policy | Restrictive CSP blocks all external scripts, connections, and objects |
| SQL Safety | Parameterized queries only — zero string concatenation in SQL |
| Data Integrity | Transactional deletes with WAL checkpoint + journal file removal |

> **Note:** `sandbox: false` is required in the BrowserWindow config because `better-sqlite3` is a native C++ addon that cannot run in a sandboxed renderer. This is a known Electron limitation for apps using native modules.

## ⚠️ Important: Browser Sync

If you have **browser sync enabled** (Chrome Sync, Edge Sync, etc.), deleted history may **reappear** after the browser syncs with Google/Microsoft servers on next launch.

**To prevent this:**
1. Disable sync for "History" in your browser's sync settings, OR
2. Use the browser's built-in "Clear browsing data from your Google Account" option after using this tool

## 📦 Installation

### Prerequisites
- [Node.js](https://nodejs.org/) v20 or later
- Windows 10/11

### Setup

```bash
# Clone the repository
git clone https://github.com/YOUR_USERNAME/browser-history-cleaner.git
cd browser-history-cleaner

# Install dependencies (automatically rebuilds native modules for Electron)
npm install
```

If the native module rebuild fails during install, run manually:
```bash
npx @electron/rebuild -f -w better-sqlite3
```

### Run

```bash
npm start
```

## 🛠️ How It Works

```
1. SCAN     →  Checks known paths in %LOCALAPPDATA% and %APPDATA% for installed browsers
2. PROFILE  →  Enumerates profile directories (Default, Profile 1, etc.) per browser
3. SEARCH   →  Copies the History SQLite DB to a temp file, queries it safely (read-only)
4. DELETE   →  Opens the ORIGINAL DB, runs a transactional multi-table delete:
               visits → keyword_search_terms → segment_usage → segments → visit_source → urls
5. HARDEN   →  Forces WAL checkpoint, switches to DELETE journal mode, VACUUMs,
               then physically removes -wal, -shm, and -journal files
```

## 📁 Project Structure

```
browser-history-cleaner/
├── main.js                  # Electron main process + IPC handlers
├── preload.js               # Secure context bridge (IPC whitelist)
├── package.json
├── lib/
│   ├── browser-scanner.js   # Browser detection + profile enumeration
│   ├── history-reader.js    # Safe read-only history search (temp copy)
│   └── history-cleaner.js   # Forensic deletion + journal nuking
└── src/
    ├── index.html           # App shell with CSP
    ├── js/
    │   └── renderer.js      # UI state machine + event wiring
    └── styles/
        ├── base.css          # Design tokens, reset, typography
        ├── layout.css        # Grid, view transitions, titlebar
        └── components.css    # Cards, pills, modals, animations
```

## 🧪 Supported Browsers

| Browser | Engine | Multi-Profile |
|---|---|---|
| Google Chrome | Chromium | ✅ |
| Microsoft Edge | Chromium | ✅ |
| Brave | Chromium | ✅ |
| Opera | Chromium | ❌ (single profile) |
| Vivaldi | Chromium | ✅ |
| Mozilla Firefox | Gecko | ✅ |

## 📝 License

[MIT](LICENSE)

---

**Built with ❤️ using Electron + better-sqlite3**
