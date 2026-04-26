/**
 * renderer.js — UI orchestration, state machine, and all event wiring.
 * Manages view transitions, single-browser flow, and batch-clean-all flow.
 */

/* ── State ── */
const state = {
  browsers: [],
  selectedBrowser: null,
  profiles: [],
  selectedProfile: null,
  filterType: 'keyword',
  range: 'lifetime',
  results: [],
  /** Batch mode: one keyword → all browsers wiped at once */
  batchMode: false,
  /** Batch search results: [{browserId, browserName, entries[], ...}] */
  batchGroups: [],
};

/* ── DOM refs ── */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const views = {
  scanning: $('#view-scanning'),
  browsers: $('#view-browsers'),
  profiles: $('#view-profiles'),
  filter: $('#view-filter'),
  preview: $('#view-preview'),
  deleting: $('#view-deleting'),
  result: $('#view-result'),
};

/* ── View Transitions ── */
function showView(name) {
  Object.values(views).forEach((v) => v.classList.remove('active'));
  views[name].classList.add('active');
}

/* ── Titlebar Controls ── */
$('#btn-minimize').addEventListener('click', () => window.api.minimizeWindow());
$('#btn-maximize').addEventListener('click', () => window.api.maximizeWindow());
$('#btn-close').addEventListener('click', () => window.api.closeWindow());

/* ═══════════════════════════════════════════════════════
   1. SCANNING
   ═══════════════════════════════════════════════════════ */
async function startScan() {
  showView('scanning');

  try {
    state.browsers = await window.api.scanBrowsers();
    /* Small artificial delay so the pulse animation feels satisfying */
    await sleep(800);
    renderBrowserCards();
    showView('browsers');
  } catch (err) {
    console.error('Scan failed:', err);
    alert('Failed to scan browsers: ' + err.message);
  }
}

function renderBrowserCards() {
  const grid = $('#browser-grid');
  grid.innerHTML = '';

  state.browsers.forEach((b) => {
    const card = document.createElement('div');
    card.className = 'browser-card';
    card.dataset.id = b.id;
    card.innerHTML = `
      <div class="browser-icon" style="background: ${b.gradient}">
        ${b.letter}
      </div>
      <span class="browser-name">${b.name}</span>
    `;
    card.addEventListener('click', () => selectBrowser(b));
    grid.appendChild(card);
  });
}

/* ═══════════════════════════════════════════════════════
   2. BROWSER SELECTION → PROFILES
   ═══════════════════════════════════════════════════════ */
async function selectBrowser(browser) {
  state.batchMode = false;
  state.selectedBrowser = browser;
  showView('scanning');
  $('#profile-browser-name').textContent = browser.name;

  try {
    state.profiles = await window.api.getProfiles(browser.id);
    await sleep(400);

    if (state.profiles.length === 1) {
      /* Skip profile selection if only one exists */
      selectProfile(state.profiles[0]);
      return;
    }

    renderProfiles();
    showView('profiles');
  } catch (err) {
    console.error('Profile fetch failed:', err);
    alert('Failed to load profiles: ' + err.message);
    showView('browsers');
  }
}

function renderProfiles() {
  const list = $('#profile-list');
  list.innerHTML = '';

  state.profiles.forEach((p, i) => {
    const item = document.createElement('div');
    item.className = 'profile-item';
    item.style.animationDelay = `${i * 0.06}s`;
    item.innerHTML = `
      <div class="profile-avatar">${p.name.charAt(0).toUpperCase()}</div>
      <span class="profile-name">${p.name}</span>
    `;
    item.addEventListener('click', () => selectProfile(p));
    list.appendChild(item);
  });
}

/* ═══════════════════════════════════════════════════════
   3. PROFILE SELECTION → FILTER
   ═══════════════════════════════════════════════════════ */
function selectProfile(profile) {
  state.selectedProfile = profile;
  $('#filter-context').textContent =
    `${state.selectedBrowser.name} — ${profile.name}`;
  showView('filter');
}

/* ═══════════════════════════════════════════════════════
   3b. BATCH MODE → FILTER (skip browser/profile selection)
   ═══════════════════════════════════════════════════════ */
$('#btn-batch-clean').addEventListener('click', () => {
  state.batchMode = true;
  state.selectedBrowser = null;
  state.selectedProfile = null;
  state.batchGroups = [];
  const browserCount = state.browsers.length;
  $('#filter-context').textContent =
    `⚡ Batch Clean — ${browserCount} browser${browserCount !== 1 ? 's' : ''} detected`;
  showView('filter');
});

/* ── Filter Type Pills ── */
$$('.filter-type-pills .pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    $$('.filter-type-pills .pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    state.filterType = pill.dataset.type;
    updateFilterInputs();
  });
});

function updateFilterInputs() {
  const kw = $('#keyword-group');
  const url = $('#url-group');

  kw.classList.toggle('hidden', state.filterType === 'url');
  url.classList.toggle('hidden', state.filterType === 'keyword');
}

/* ── Range Pills ── */
$$('.range-pills .pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    $$('.range-pills .pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    state.range = pill.dataset.range;
    $('#custom-range').classList.toggle('hidden', state.range !== 'custom');
  });
});

/* ── Search Button ── */
$('#btn-search').addEventListener('click', async () => {
  const keyword = state.filterType !== 'url' ? $('#input-keyword').value.trim() : '';
  const url = state.filterType !== 'keyword' ? $('#input-url').value.trim() : '';

  if (!keyword && !url) {
    alert('Please enter at least a keyword or URL pattern.');
    return;
  }

  let range = state.range;
  let rangeTo = null;

  if (range === 'custom') {
    const from = $('#input-date-from').value;
    const to = $('#input-date-to').value;
    if (!from) { alert('Please select a start date.'); return; }
    range = new Date(from).toISOString();
    if (to) {
      /* Set to end-of-day so the To date is inclusive */
      const toDate = new Date(to);
      toDate.setHours(23, 59, 59, 999);
      rangeTo = toDate.toISOString();
    }
  }

  showView('scanning');

  if (state.batchMode) {
    await doBatchSearch(keyword, url, range, rangeTo);
  } else {
    await doSingleSearch(keyword, url, range, rangeTo);
  }
});

/** Single browser search */
async function doSingleSearch(keyword, url, range, rangeTo) {
  try {
    state.results = await window.api.searchHistory({
      browserId: state.selectedBrowser.id,
      historyPath: state.selectedProfile.historyPath,
      keyword,
      url,
      range,
      rangeTo,
    });

    renderPreview();
    showView('preview');
  } catch (err) {
    console.error('Search failed:', err);
    alert('Search failed: ' + err.message);
    showView('filter');
  }
}

/** Batch search: one keyword → ALL browsers, ALL profiles */
async function doBatchSearch(keyword, url, range, rangeTo) {
  try {
    state.batchGroups = await window.api.batchSearchHistory({ keyword, url, range, rangeTo });

    /* Flatten all entries for preview table display */
    state.results = [];
    for (const group of state.batchGroups) {
      for (const entry of group.entries) {
        state.results.push({
          ...entry,
          _browserName: group.browserName,
          _browserLetter: group.browserLetter,
          _profileName: group.profileName,
        });
      }
    }

    renderPreview();
    showView('preview');
  } catch (err) {
    console.error('Batch search failed:', err);
    alert('Batch search failed: ' + err.message);
    showView('filter');
  }
}

/* ═══════════════════════════════════════════════════════
   4. PREVIEW
   ═══════════════════════════════════════════════════════ */
function renderPreview() {
  const tbody = $('#preview-body');
  const noResults = $('#no-results');
  const deleteBtn = $('#btn-delete');
  const table = $('#preview-table');

  tbody.innerHTML = '';

  const totalCount = state.results.length;
  const matchLabel = state.batchMode
    ? `${totalCount} matches across ${state.batchGroups.length} browser${state.batchGroups.length !== 1 ? 's' : ''}`
    : `${totalCount} matches`;

  $('#match-count').textContent = matchLabel;

  if (totalCount === 0) {
    noResults.classList.remove('hidden');
    deleteBtn.classList.add('hidden');
    table.classList.add('hidden');
    return;
  }

  noResults.classList.add('hidden');
  deleteBtn.classList.remove('hidden');
  table.classList.remove('hidden');

  /* In batch mode, show browser column in table header */
  const thead = table.querySelector('thead tr');
  if (state.batchMode) {
    thead.innerHTML = `
      <th>Browser</th>
      <th>Title</th>
      <th>URL</th>
      <th>Last Visit</th>
      <th>Visits</th>
    `;
  } else {
    thead.innerHTML = `
      <th>Title</th>
      <th>URL</th>
      <th>Last Visit</th>
      <th>Visits</th>
    `;
  }

  /* Limit rows rendered for huge results (UI perf safety net) */
  const MAX_PREVIEW = 500;
  const slice = state.results.slice(0, MAX_PREVIEW);

  slice.forEach((r) => {
    const tr = document.createElement('tr');
    const visitDate = new Date(r.lastVisit);

    if (state.batchMode) {
      tr.innerHTML = `
        <td><span class="badge" style="background: ${getBatchColor(r._browserLetter)}">${r._browserLetter}</span></td>
        <td title="${escapeHtml(r.title)}">${escapeHtml(truncate(r.title, 35))}</td>
        <td class="mono" title="${escapeHtml(r.url)}">${escapeHtml(truncate(r.url, 40))}</td>
        <td>${formatDate(visitDate)}</td>
        <td>${r.visitCount}</td>
      `;
    } else {
      tr.innerHTML = `
        <td title="${escapeHtml(r.title)}">${escapeHtml(r.title)}</td>
        <td class="mono" title="${escapeHtml(r.url)}">${escapeHtml(truncate(r.url, 50))}</td>
        <td>${formatDate(visitDate)}</td>
        <td>${r.visitCount}</td>
      `;
    }

    tbody.appendChild(tr);
  });

  if (state.results.length > MAX_PREVIEW) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="${state.batchMode ? 5 : 4}" style="text-align:center;color:var(--text-muted);font-style:italic;">
      +${state.results.length - MAX_PREVIEW} more entries (not shown for performance)
    </td>`;
    tbody.appendChild(tr);
  }
}

/** Map browser letter to a quick color for badge */
function getBatchColor(letter) {
  const map = { C: '#4285F4', E: '#0078D4', B: '#FB542B', O: '#FF1B2D', V: '#EF3939', F: '#FF7139' };
  return map[letter] || 'var(--accent)';
}

/* ═══════════════════════════════════════════════════════
   5. DELETION FLOW
   ═══════════════════════════════════════════════════════ */
$('#btn-delete').addEventListener('click', async () => {
  const totalCount = state.results.length;
  $('#modal-count').textContent = totalCount;

  if (state.batchMode) {
    /* Batch mode: check which browsers are running */
    const browserNames = [...new Set(state.batchGroups.map((g) => g.browserName))];
    const runningChecks = await Promise.all(
      [...new Set(state.batchGroups.map((g) => g.processName))].map((p) => window.api.checkBrowserRunning(p))
    );
    const processNames = [...new Set(state.batchGroups.map((g) => g.processName))];
    const runningBrowsers = processNames.filter((_, i) => runningChecks[i]);

    if (runningBrowsers.length > 0) {
      const runningNames = state.batchGroups
        .filter((g) => runningBrowsers.includes(g.processName))
        .map((g) => g.browserName);
      const uniqueRunning = [...new Set(runningNames)];
      $('#modal-browser-warning').textContent =
        `⚠ These browsers are running and will be SKIPPED: ${uniqueRunning.join(', ')}. Close them for full cleanup.`;
    } else {
      $('#modal-browser-warning').textContent =
        '✅ All target browsers are closed — safe to proceed.';
    }

    $('#modal-batch-info').textContent = ` across ${browserNames.length} browser${browserNames.length !== 1 ? 's' : ''}`;
    $('#btn-confirm-delete').disabled = false;
  } else {
    /* Single browser mode (existing logic) */
    const running = await window.api.checkBrowserRunning(state.selectedBrowser.processName);
    $('#modal-browser-warning').textContent = running
      ? `⚠ ${state.selectedBrowser.name} is currently running. Please close it first!`
      : `${state.selectedBrowser.name} is not running — safe to proceed.`;
    $('#modal-batch-info').textContent = '';
    $('#btn-confirm-delete').disabled = running;
  }

  const modal = $('#modal-confirm');
  modal.classList.remove('hidden');
  requestAnimationFrame(() => modal.classList.add('visible'));
});

$('#btn-cancel-delete').addEventListener('click', closeModal);

$('#btn-confirm-delete').addEventListener('click', async () => {
  closeModal();
  showView('deleting');

  const keyword = state.filterType !== 'url' ? $('#input-keyword').value.trim() : '';
  const url = state.filterType !== 'keyword' ? $('#input-url').value.trim() : '';
  let range = state.range;
  let rangeTo = null;

  if (range === 'custom') {
    range = new Date($('#input-date-from').value).toISOString();
    const toVal = $('#input-date-to').value;
    if (toVal) {
      const toDate = new Date(toVal);
      toDate.setHours(23, 59, 59, 999);
      rangeTo = toDate.toISOString();
    }
  }

  if (state.batchMode) {
    await doBatchDelete(keyword, url, range, rangeTo);
  } else {
    await doSingleDelete(keyword, url, range, rangeTo);
  }
});

/** Single browser delete */
async function doSingleDelete(keyword, url, range, rangeTo) {
  try {
    const result = await window.api.deleteHistory({
      browserId: state.selectedBrowser.id,
      historyPath: state.selectedProfile.historyPath,
      keyword,
      url,
      range,
      rangeTo,
    });

    $('#stat-deleted').textContent = result.deleted;
    $('#result-message').textContent = result.message;
    $('#batch-breakdown').classList.add('hidden');
    showView('result');
  } catch (err) {
    console.error('Delete failed:', err);
    alert('Deletion failed: ' + err.message);
    showView('preview');
  }
}

/** Batch delete: wipe from all browsers at once */
async function doBatchDelete(keyword, url, range, rangeTo) {
  try {
    const batchResults = await window.api.batchDeleteHistory({
      keyword,
      url,
      range,
      rangeTo,
      groups: state.batchGroups.map((g) => ({
        browserId: g.browserId,
        browserName: g.browserName,
        browserColor: g.browserColor,
        browserLetter: g.browserLetter,
        processName: g.processName,
        engine: g.engine,
        profileName: g.profileName,
        historyPath: g.historyPath,
      })),
    });

    const totalDeleted = batchResults.reduce((sum, r) => sum + (r.deleted || 0), 0);
    const skipped = batchResults.filter((r) => r.skipped);
    const succeeded = batchResults.filter((r) => !r.skipped);

    $('#stat-deleted').textContent = totalDeleted;

    if (skipped.length > 0) {
      $('#result-title').textContent = 'Partially Done';
      $('#result-message').textContent =
        `Deleted ${totalDeleted} entries. ${skipped.length} browser${skipped.length !== 1 ? 's were' : ' was'} skipped.`;
    } else {
      $('#result-title').textContent = 'All Clean! ⚡';
      $('#result-message').textContent =
        `Wiped ${totalDeleted} entries across ${succeeded.length} browser profile${succeeded.length !== 1 ? 's' : ''}.`;
    }

    renderBatchBreakdown(batchResults);
    showView('result');
  } catch (err) {
    console.error('Batch delete failed:', err);
    alert('Batch deletion failed: ' + err.message);
    showView('preview');
  }
}

/** Render per-browser breakdown cards in the result view */
function renderBatchBreakdown(results) {
  const container = $('#batch-breakdown');
  container.innerHTML = '';
  container.classList.remove('hidden');

  const title = document.createElement('div');
  title.className = 'batch-breakdown-title';
  title.textContent = 'Per-Browser Breakdown';
  container.appendChild(title);

  results.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = `batch-row ${r.skipped ? 'skipped' : ''}`;
    row.style.animationDelay = `${i * 0.08}s`;

    const color = r.browserColor || getBatchColor(r.browserLetter);

    row.innerHTML = `
      <div class="batch-row-icon" style="background: ${color}">${r.browserLetter}</div>
      <div class="batch-row-info">
        <span class="batch-row-browser">${escapeHtml(r.browserName)}</span>
        <span class="batch-row-profile">${escapeHtml(r.profileName)}</span>
      </div>
      ${r.skipped
        ? `<span class="batch-row-stat skipped">⚠ ${escapeHtml(r.reason)}</span>`
        : `<span class="batch-row-stat success">-${r.deleted}</span>`
      }
    `;

    container.appendChild(row);
  });
}

function closeModal() {
  const modal = $('#modal-confirm');
  modal.classList.remove('visible');
  setTimeout(() => modal.classList.add('hidden'), 300);
}

/* ═══════════════════════════════════════════════════════
   6. NAVIGATION
   ═══════════════════════════════════════════════════════ */
$('#btn-rescan').addEventListener('click', startScan);
$('#btn-back-browsers').addEventListener('click', () => showView('browsers'));
$('#btn-back-profiles').addEventListener('click', () => {
  if (state.batchMode) {
    showView('browsers');
  } else if (state.profiles.length > 1) {
    showView('profiles');
  } else {
    showView('browsers');
  }
});
$('#btn-back-filter').addEventListener('click', () => showView('filter'));
$('#btn-start-over').addEventListener('click', () => {
  resetState();
  startScan();
});

function resetState() {
  state.selectedBrowser = null;
  state.selectedProfile = null;
  state.results = [];
  state.filterType = 'keyword';
  state.range = 'lifetime';
  state.batchMode = false;
  state.batchGroups = [];
  $('#input-keyword').value = '';
  $('#input-url').value = '';
  $('#input-date-from').value = '';

  $$('.filter-type-pills .pill').forEach((p) => p.classList.remove('active'));
  $('.filter-type-pills .pill[data-type="keyword"]').classList.add('active');
  $$('.range-pills .pill').forEach((p) => p.classList.remove('active'));
  $('.range-pills .pill[data-range="lifetime"]').classList.add('active');
  updateFilterInputs();
  $('#custom-range').classList.add('hidden');
  $('#batch-breakdown').classList.add('hidden');
}

/* ═══════════════════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════════════════ */
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

function truncate(str, max) {
  if (!str) return '';
  return str.length > max ? str.slice(0, max) + '…' : str;
}

function formatDate(date) {
  const now = new Date();
  const diff = now - date;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/* ── Boot ── */
startScan();
