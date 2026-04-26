/**
 * history-cleaner.js — Deletes matching history entries from browser SQLite databases.
 * 
 * Key design decisions:
 * - Deletes from ALL related tables (visits, keyword_search_terms, segments, segment_usage)
 *   so Chrome doesn't have orphaned references that could resurface entries.
 * - Forces WAL checkpoint + deletes WAL/SHM files after VACUUM to prevent
 *   Chrome from replaying old journal writes that would restore deleted entries.
 * - Uses transactions for atomicity.
 */
const fs = require('fs');
const { execSync } = require('child_process');
const Database = require('better-sqlite3');
const { dateToChromeTime, dateToFirefoxTime, getCutoffDate } = require('./history-reader');

/**
 * Check if a browser process is currently running.
 * @param {string} processName - e.g. 'chrome.exe', 'firefox.exe'
 * @returns {boolean}
 */
function isBrowserRunning(processName) {
  try {
    const output = execSync(
      `tasklist /FI "IMAGENAME eq ${processName}" /NH`,
      { encoding: 'utf8', windowsHide: true }
    );
    return output.toLowerCase().includes(processName.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Build WHERE clause fragments for deletion queries.
 * Mirrors the search logic from history-reader but operates on the original DB.
 */
function buildDeleteConditions(opts, urlCol, titleCol, timeCol, timeFn) {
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

/**
 * Safely attempt to run a SQL statement. Returns silently if the table doesn't exist.
 * Chrome's schema varies between versions — not all tables are guaranteed to exist.
 */
function safeRun(db, sql, params) {
  try {
    db.prepare(sql).run(...params);
  } catch { /* table may not exist — that's fine */ }
}

/**
 * Delete WAL and SHM journal files for a database.
 * This is CRITICAL for Chromium browsers: Chrome uses WAL mode, and if WAL/SHM
 * files remain after our deletion + VACUUM, Chrome can replay uncommitted writes
 * from the WAL on next launch, effectively restoring deleted entries.
 */
function nukeJournalFiles(dbPath) {
  for (const ext of ['-wal', '-shm', '-journal']) {
    try { fs.unlinkSync(dbPath + ext); } catch { /* may not exist */ }
  }
}

/**
 * Delete matching history from a Chromium-based browser.
 * Cleans ALL related tables to prevent any orphaned references.
 * Order: visits → keyword_search_terms → segment_usage → segments → urls
 */
function deleteChromium(historyPath, opts) {
  const db = new Database(historyPath);

  try {
    const { conditions, params } = buildDeleteConditions(
      opts, 'url', 'title', 'last_visit_time', dateToChromeTime
    );

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    /* Count matches before deletion for the summary */
    const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM urls ${where}`).get(...params);
    const matchCount = countRow ? countRow.cnt : 0;

    if (matchCount === 0) {
      db.close();
      return { deleted: 0, message: 'No matching entries found.' };
    }

    /* Transactional delete across ALL related tables */
    const deleteTransaction = db.transaction(() => {
      /* 1. Delete individual visit records linked to matching URLs */
      db.prepare(`
        DELETE FROM visits WHERE url IN (SELECT id FROM urls ${where})
      `).run(...params);

      /* 2. Delete keyword search terms (Google searches associated with these URLs) */
      safeRun(db, `
        DELETE FROM keyword_search_terms WHERE url_id IN (SELECT id FROM urls ${where})
      `, params);

      /* 3. Delete segment usage data (Chrome's internal URL grouping) */
      safeRun(db, `
        DELETE FROM segment_usage WHERE segment_id IN (
          SELECT id FROM segments WHERE url_id IN (SELECT id FROM urls ${where})
        )
      `, params);

      /* 4. Delete segments themselves */
      safeRun(db, `
        DELETE FROM segments WHERE url_id IN (SELECT id FROM urls ${where})
      `, params);

      /* 5. Delete from visit_source if it exists (tracks visit origins) */
      safeRun(db, `
        DELETE FROM visit_source WHERE id IN (
          SELECT id FROM visits WHERE url IN (SELECT id FROM urls ${where})
        )
      `, params);

      /* 6. Finally delete the URL entries themselves */
      const result = db.prepare(`DELETE FROM urls ${where}`).run(...params);
      return result.changes;
    });

    const deleted = deleteTransaction();

    /*
     * Force WAL checkpoint to flush all changes into the main DB file,
     * then switch to DELETE journal mode and VACUUM to compact.
     * This ensures Chrome can't replay old WAL entries on next launch.
     */
    try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* may not be in WAL mode */ }
    db.pragma('journal_mode = DELETE');
    db.exec('VACUUM');
    db.close();

    /* Nuke leftover WAL/SHM files so Chrome starts clean */
    nukeJournalFiles(historyPath);

    return { deleted, message: `Successfully deleted ${deleted} entries.` };
  } catch (err) {
    try { db.close(); } catch { /* ignore */ }
    throw err;
  }
}

/**
 * Delete matching history from Firefox.
 * Deletes moz_historyvisits first (FK on moz_places.id), then moz_places.
 * Also cleans moz_inputhistory (URL bar autocomplete suggestions).
 */
function deleteFirefox(historyPath, opts) {
  const db = new Database(historyPath);

  try {
    const { conditions, params } = buildDeleteConditions(
      opts, 'url', 'title', 'last_visit_date', dateToFirefoxTime
    );

    conditions.push('visit_count > 0');
    const where = `WHERE ${conditions.join(' AND ')}`;

    const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM moz_places ${where}`).get(...params);
    const matchCount = countRow ? countRow.cnt : 0;

    if (matchCount === 0) {
      db.close();
      return { deleted: 0, message: 'No matching entries found.' };
    }

    const deleteTransaction = db.transaction(() => {
      /* Delete visit records linked to matching places */
      db.prepare(`
        DELETE FROM moz_historyvisits WHERE place_id IN (SELECT id FROM moz_places ${where})
      `).run(...params);

      /* Delete URL bar autocomplete suggestions */
      safeRun(db, `
        DELETE FROM moz_inputhistory WHERE place_id IN (SELECT id FROM moz_places ${where})
      `, params);

      /* Delete the place entries */
      const result = db.prepare(`DELETE FROM moz_places ${where}`).run(...params);
      return result.changes;
    });

    const deleted = deleteTransaction();

    try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* ignore */ }
    db.pragma('journal_mode = DELETE');
    db.exec('VACUUM');
    db.close();

    nukeJournalFiles(historyPath);

    return { deleted, message: `Successfully deleted ${deleted} entries.` };
  } catch (err) {
    try { db.close(); } catch { /* ignore */ }
    throw err;
  }
}

/**
 * Unified delete entry point.
 * @param {string} engine - 'chromium' | 'gecko'
 * @param {string} historyPath - absolute path to the history DB
 * @param {Object} opts - { keyword?, url?, range }
 */
function deleteHistory(engine, historyPath, opts) {
  if (engine === 'gecko') return deleteFirefox(historyPath, opts);
  return deleteChromium(historyPath, opts);
}

module.exports = { deleteHistory, isBrowserRunning };
