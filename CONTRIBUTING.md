# Contributing

Thanks for your interest in contributing to Mass Browser History Cleaner.

## Getting Started

1. Fork the repository
2. Clone your fork locally
3. Run `npm install` to set up dependencies
4. Run `npm start` to launch the app in development mode

## Making Changes

- Create a feature branch from `master` (`git checkout -b feature/your-feature`)
- Keep commits focused and descriptive
- Test your changes against at least one Chromium-based browser and Firefox if possible
- Make sure the app launches without errors before submitting

## Code Style

- Use ES6+ syntax
- Keep files under 400 lines; refactor if approaching that limit
- Use parameterized SQL queries only (never concatenate user input into SQL strings)
- Preserve existing comments and docstrings unless they are directly related to your changes

## Pull Requests

- Open a PR against the `master` branch
- Describe what the change does and why
- Reference any related issues

## Reporting Bugs

Open an issue with:
- Steps to reproduce
- Expected vs actual behavior
- Your OS version and Node.js version
- Which browser(s) were involved

## Security Issues

If you discover a security vulnerability, please do NOT open a public issue. See [SECURITY.md](SECURITY.md) for reporting instructions.
