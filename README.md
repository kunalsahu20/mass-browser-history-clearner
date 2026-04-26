# Mass Browser History Cleaner

A desktop utility for targeted browser history deletion on Windows. Search by keyword, URL pattern, or time range, preview matching entries, then permanently wipe them across Chromium and Firefox-based browsers.

Built with Electron and better-sqlite3.

![Electron](https://img.shields.io/badge/Electron-41.x-47848F?logo=electron&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Windows-0078D4?logo=windows&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

---

## Features

- **Multi-browser detection** -- automatically scans for Chrome, Edge, Brave, Opera, Vivaldi, and Firefox
- **Multi-profile support** -- enumerates all user profiles per browser (Default, Profile 1, etc.)
- **Keyword and URL filtering** -- search by keyword, URL pattern, or both simultaneously
- **Flexible time ranges** -- filter by 1 hour, 24 hours, 7/30/90 days, lifetime, or a custom date range (from/to)
- **Batch clean** -- one keyword, all installed browsers wiped at once
- **Forensic-grade deletion** -- cleans all related tables (visits, segments, keyword searches, visit sources) and removes WAL/SHM journal files to prevent history resurrection
- **Preview before delete** -- see exactly what will be removed before committing

## Supported Browsers

| Browser | Engine | Multi-Profile |
|---|---|---|
| Google Chrome | Chromium | Yes |
| Microsoft Edge | Chromium | Yes |
| Brave | Chromium | Yes |
| Opera | Chromium | No (single profile) |
| Vivaldi | Chromium | Yes |
| Mozilla Firefox | Gecko | Yes |

## Installation

### Prerequisites

- [Node.js](https://nodejs.org/) v20 or later
- Windows 10 or 11

### Setup

```bash
git clone https://github.com/kunalsahu20/mass-browser-history-clearner.git
cd mass-browser-history-clearner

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

## How It Works

1. **Scan** -- checks known paths in `%LOCALAPPDATA%` and `%APPDATA%` for installed browsers
2. **Profile enumeration** -- discovers profile directories (Default, Profile 1, etc.) per browser
3. **Search** -- copies the History SQLite DB to a temp file and queries it safely (read-only)
4. **Delete** -- opens the original DB and runs a transactional multi-table delete across visits, keyword_search_terms, segment_usage, segments, visit_source, and urls
5. **Harden** -- forces WAL checkpoint, switches to DELETE journal mode, VACUUMs the database, then physically removes leftover journal files

## Project Structure

```
mass-browser-history-clearner/
  main.js                  -- Electron main process and IPC handlers
  preload.js               -- secure context bridge (IPC whitelist)
  package.json
  lib/
    browser-scanner.js     -- browser detection and profile enumeration
    history-reader.js      -- safe read-only history search (temp copy)
    history-cleaner.js     -- forensic deletion and journal cleanup
  src/
    index.html             -- app shell with CSP
    js/
      renderer.js          -- UI state machine and event wiring
    styles/
      base.css             -- design tokens, reset, typography
      layout.css           -- grid, view transitions, titlebar
      components.css       -- cards, pills, modals, animations
```

## Security

| Layer | Implementation |
|---|---|
| Process Isolation | `contextIsolation: true`, `nodeIntegration: false` |
| IPC Hardening | Strict channel whitelist via `contextBridge` |
| Path Validation | All file paths validated against known AppData directories |
| Content Security Policy | Restrictive CSP blocks external scripts, connections, and objects |
| SQL Safety | Parameterized queries only, no string concatenation |
| Data Integrity | Transactional deletes with WAL checkpoint and journal file removal |

> `sandbox: false` is required because `better-sqlite3` is a native C++ addon that cannot run in a sandboxed renderer. This is a known Electron limitation for native modules.

## Known Limitations

- **Browser sync**: if you have Chrome Sync, Edge Sync, or similar enabled, deleted history may reappear after the browser syncs on next launch. Disable history sync or clear server-side data separately.
- **Windows only**: the scanner uses Windows-specific paths and `tasklist` for process detection.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

[MIT](LICENSE)
