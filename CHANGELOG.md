# Changelog

All notable changes to this project will be documented in this file.

## [1.0.0] - 2026-04-26

### Added
- Multi-browser scanning (Chrome, Edge, Brave, Opera, Vivaldi, Firefox)
- Multi-profile support per browser
- Keyword and URL pattern search filters
- Time range filtering (1h, 24h, 7d, 30d, 90d, lifetime, custom date range)
- Custom date range with From and To date inputs
- Batch clean mode for wiping across all browsers at once
- Preview table showing matched entries before deletion
- Forensic-grade deletion across all related Chromium and Firefox tables
- WAL checkpoint, VACUUM, and journal file cleanup post-deletion
- Process detection to prevent deleting from running browsers
- Context-isolated Electron architecture with IPC whitelist
- Path validation against known AppData directories
- Content Security Policy in renderer
- Dark glassmorphism UI with animations
