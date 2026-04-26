/**
 * history-reader.js — Reads browser history from SQLite databases.
 * Copies the DB to a temp location for safe reading while the browser is open.
 * Handles both Chromium (urls/visits) and Firefox (moz_places/moz_historyvisits) schemas.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const Database = require('better-sqlite3');

/* Chrome epoch offset: microseconds between 1601-01-01 and 1970-01-01 */
const CHROME_EPOCH_OFFSET = 11644473600000000n;

/** Convert JS Date → Chrome internal timestamp (µs since 1601) */
function dateToChromeTime(date) {
  return BigInt(date.getTime()) * 1000n + CHROME_EPOCH_OFFSET;
}

/** Convert Chrome internal timestamp → JS Date */
function chromeTimeToDate(chromeTime) {
  const unixMicro = BigInt(chromeTime) - CHROME_EPOCH_OFFSET;
  return new Date(Number(unixMicro / 1000n));
}

/** Convert JS Date → Firefox internal timestamp (µs since Unix epoch) */
function dateToFirefoxTime(date) {
  return BigInt(date.getTime()) * 1000n;
}

/** Convert Firefox internal timestamp → JS Date */
function firefoxTimeToDate(ffTime) {
  return new Date(Number(BigInt(ffTime) / 1000n));
}

/**
 * Calculate cutoff Date from a range string.
 * @param {string} range - 'lifetime' | '1h' | '24h' | '7d' | '30d' | '90d' | ISO date string
 * @returns {Date|null} null means no cutoff (lifetime)
 */
function getCutoffDate(range) {
  if (range === 'lifetime') return null;

  const ms = {
    '1h': 3600000,
    '24h': 86400000,
    '7d': 604800000,
    '30d': 2592000000,
    '90d': 7776000000,
  };

  if (ms[range]) return new Date(Date.now() - ms[range]);

  const parsed = new Date(range);
  if (isNaN(parsed.getTime())) throw new Error(`Invalid range: ${range}`);
  return parsed;
}

/**
 * Copy DB + WAL/SHM files to temp directory for safe reading.
 * Returns the path to the temp copy.
 */
function copyToTemp(historyPath) {
  const tmpDir = path.join(os.tmpdir(), 'browser-cleaner');
  fs.mkdirSync(tmpDir, { recursive: true });

  const tmpFile = path.join(tmpDir, `hist_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.db`);
  fs.copyFileSync(historyPath, tmpFile);

  for (const ext of ['-wal', '-shm']) {
    const src = historyPath + ext;
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, tmpFile + ext);
    }
  }

  return tmpFile;
}

/** Clean up temp DB files */
function cleanupTemp(tmpFile) {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(tmpFile + suffix); } catch { /* ignore */ }
  }
}

/**
 * Build WHERE conditions and params from search options.
 * @param {Object} opts - { keyword, url, range, rangeTo }
 * @param {string} urlCol - column name for URL
 * @param {string} titleCol - column name for title
 * @param {string} timeCol - column name for timestamp
 * @param {Function} timeFn - date-to-db-time converter
 */
function buildConditions(opts, urlCol, titleCol, timeCol, timeFn) {
  const conditions = [];
  const params = [];

  if (opts.keyword) {
    conditions.push(`(${titleCol} LIKE ? COLLATE NOCASE OR ${urlCol} LIKE ? COLLATE NOCASE)`);
    params.push(`%${opts.keyword}%`, `%${opts.keyword}%`);
  }

  if (opts.url) {
    conditions.push(`(${urlCol} LIKE ? COLLATE NOCASE)`);
    params.push(`%${opts.url}%`);
  }

  const cutoff = getCutoffDate(opts.range || 'lifetime');
  if (cutoff) {
    conditions.push(`${timeCol} >= ?`);
    params.push(timeFn(cutoff).toString());
  }

  /* Upper-bound for custom date ranges */
  if (opts.rangeTo) {
    const upperBound = new Date(opts.rangeTo);
    if (!isNaN(upperBound.getTime())) {
      conditions.push(`${timeCol} <= ?`);
      params.push(timeFn(upperBound).toString());
    }
  }

  return { conditions, params };
}

/** Search history in a Chromium-based browser */
function searchChromium(historyPath, opts) {
  const tmpFile = copyToTemp(historyPath);
  try {
    const db = new Database(tmpFile, { readonly: true });
    const { conditions, params } = buildConditions(
      opts, 'u.url', 'u.title', 'u.last_visit_time', dateToChromeTime
    );

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT u.id, u.url, u.title, u.last_visit_time, u.visit_count
      FROM urls u ${where}
      ORDER BY u.last_visit_time DESC
    `).all(...params);

    db.close();

    return rows.map((r) => ({
      id: r.id,
      url: r.url,
      title: r.title || '(No title)',
      lastVisit: chromeTimeToDate(r.last_visit_time).toISOString(),
      visitCount: r.visit_count,
    }));
  } finally {
    cleanupTemp(tmpFile);
  }
}

/** Search history in Firefox */
function searchFirefox(historyPath, opts) {
  const tmpFile = copyToTemp(historyPath);
  try {
    const db = new Database(tmpFile, { readonly: true });
    const { conditions, params } = buildConditions(
      opts, 'p.url', 'p.title', 'p.last_visit_date', dateToFirefoxTime
    );

    conditions.push('p.visit_count > 0');

    const where = `WHERE ${conditions.join(' AND ')}`;
    const rows = db.prepare(`
      SELECT p.id, p.url, p.title, p.last_visit_date, p.visit_count
      FROM moz_places p ${where}
      ORDER BY p.last_visit_date DESC
    `).all(...params);

    db.close();

    return rows.map((r) => ({
      id: r.id,
      url: r.url,
      title: r.title || '(No title)',
      lastVisit: firefoxTimeToDate(r.last_visit_date).toISOString(),
      visitCount: r.visit_count,
    }));
  } finally {
    cleanupTemp(tmpFile);
  }
}

/**
 * Unified search entry point.
 * @param {string} engine - 'chromium' | 'gecko'
 * @param {string} historyPath - absolute path to the history DB
 * @param {Object} opts - { keyword?, url?, range }
 */
function searchHistory(engine, historyPath, opts) {
  if (engine === 'gecko') return searchFirefox(historyPath, opts);
  return searchChromium(historyPath, opts);
}

module.exports = { searchHistory, dateToChromeTime, dateToFirefoxTime, getCutoffDate };
