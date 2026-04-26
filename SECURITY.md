# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| 1.x | Yes |

## Reporting a Vulnerability

If you discover a security vulnerability in this project, please report it responsibly.

**Do not open a public GitHub issue for security vulnerabilities.**

Instead, email the maintainer directly at: kunalsahu20 (via GitHub profile contact)

Include:
- A description of the vulnerability
- Steps to reproduce the issue
- The potential impact
- Any suggested fix (optional but appreciated)

You should receive a response within 72 hours. Once the issue is confirmed and fixed, a security advisory will be published alongside the patched release.

## Security Measures in Place

- Context isolation and disabled Node integration in renderer
- Strict IPC channel whitelist via contextBridge
- File path validation against known AppData directories
- Content Security Policy blocking external resources
- Parameterized SQL queries throughout
- Transactional database operations with journal cleanup
