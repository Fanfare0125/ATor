/* ATor dashboard logic */

let allRows = [], filtered = [], sortCol = 'live_seeders', sortDir = 'asc';
const PAGE = window.matchMedia('(max-width: 768px)').matches ? 25 : 100;
let page = 0;
let bulkSelected = [];
const LEVELS = ['dead', 'critical', 'endangered', 'healthy'];

async function init() {
  try {
    const d = await loadSwarmData();
    allRows = d.rows.map(r => {
      if (r.live_seeders <= 0 && r.live_leechers > 0) r.swarm_state = 'fragment';
      else if (r.live_seeders > 0 && r.live_leechers > r.live_seeders) r.swarm_state = 'supply-limited';
      else if (r.live_seeders > 0) r.swarm_state = 'stable';
      else r.swarm_state = 'gone';
      return r;
    });
    const s = d.stats;

    setScrapePill(s.scrape_time);
    document.getElementById('s-total').textContent = s.total.toLocaleString();
    document.getElementById('s-dead').textContent = s.dead.toLocaleString();
    document.getElementById('s-critical').textContent = s.critical.toLocaleString();
    document.getElementById('s-endangered').textContent = s.endangered.toLocaleString();
    document.getElementById('s-healthy').textContent = s.healthy.toLocaleString();
    document.getElementById('s-dead-tb').textContent = s.dead_tb;
    document.getElementById('s-crit-tb').textContent = s.critical_tb;
    document.getElementById('s-total-tb').textContent = s.total_tb.toLocaleString();
    document.getElementById('s-endang-tb').textContent = s.endangered_tb;
    document.getElementById('s-healthy-tb').textContent = s.healthy_tb;
    LEVELS.forEach(function(k) {
      const pct = 100 * s[k] / s.total;
      document.querySelectorAll('.level.' + k + ' .level-gauge i, .level-gauge.split i.' + k).forEach(i => { i.style.width = pct + '%'; });
      document.getElementById('p-' + k).textContent = Math.round(pct) + '%';
    });

    const sources = [...new Set(allRows.map(r => r.source))].sort();
    const sel = document.getElementById('f-source');
    sources.forEach(src => { const o = document.createElement('option'); o.value = src; o.textContent = src; sel.appendChild(o); });

    document.getElementById('loading').style.display = 'none';
    document.getElementById('table-wrap').style.display = '';
    render();
  } catch (e) {
    document.getElementById('loading').innerHTML =
      '<div style="color:var(--red)">Failed to load data: ' + e.message +
      '</div><div style="margin-top:8px">Make sure swarm_triage.json is in the same directory.</div>';
  }
}

function render() {
  const danger = document.getElementById('f-danger').value;
  const source = document.getElementById('f-source').value;
  const type = document.getElementById('f-type').value;
  const minGB = parseFloat(document.getElementById('f-min').value) || 0;
  const maxGB = parseFloat(document.getElementById('f-max').value) || Infinity;
  const annaMin = parseFloat(document.getElementById('f-anna-min').value);
  const annaMax = parseFloat(document.getElementById('f-anna-max').value);
  const hasAnnaMin = !isNaN(annaMin);
  const hasAnnaMax = !isNaN(annaMax);
  const search = document.getElementById('f-search').value.toLowerCase();

  document.querySelectorAll('#levels .level').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === danger)));

  filtered = allRows.filter(r => {
    if (danger === 'obsolete') { if (!r.obsolete) return false; }
    else if (danger) { if (r.danger !== danger || r.obsolete) return false; }
    else { if (r.obsolete) return false; }
    if (source && r.source !== source) return false;
    if (type === 'content' && r.is_metadata) return false;
    if (type === 'metadata' && !r.is_metadata) return false;
    if (r.data_size_gb < minGB || r.data_size_gb > maxGB) return false;
    if (hasAnnaMin && (r.anna_score < 0 || r.anna_score < annaMin)) return false;
    if (hasAnnaMax && (r.anna_score < 0 || r.anna_score > annaMax)) return false;
    if (search && !r.name.toLowerCase().includes(search)) return false;
    return true;
  });

  const dOrder = { dead: 0, critical: 1, endangered: 2, healthy: 3, unknown: 4 };
  filtered.sort((a, b) => {
    let va, vb;
    switch (sortCol) {
      case 'danger': va = dOrder[a.danger] ?? 4; vb = dOrder[b.danger] ?? 4; break;
      case 'change':
        va = a.live_seeders >= 0 ? a.live_seeders - (a.prev_seeders !== undefined ? a.prev_seeders : a.live_seeders) : -1e9;
        vb = b.live_seeders >= 0 ? b.live_seeders - (b.prev_seeders !== undefined ? b.prev_seeders : b.live_seeders) : -1e9;
        break;
      case 'source': case 'name':
        va = a[sortCol]; vb = b[sortCol];
        return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      case 'swarm_state':
        var sOrder = { 'supply-limited': 0, fragment: 1, stable: 2, gone: 3 };
        va = sOrder[a.swarm_state] ?? 3; vb = sOrder[b.swarm_state] ?? 3;
        break;
      case 'trend':
        var tOrder = { hemorrhaging: 0, bleeding: 1, 'new': 2, stable: 3, recovering: 4, rallying: 5 };
        va = tOrder[a.trend] ?? 3; vb = tOrder[b.trend] ?? 3;
        break;
      case 'delta':
        va = a.live_seeders >= 0 ? a.live_seeders - a.old_seeders : null;
        vb = b.live_seeders >= 0 ? b.live_seeders - b.old_seeders : null;
        break;
      default: va = a[sortCol]; vb = b[sortCol];
    }
    if (va === null || va === undefined || !Number.isFinite(va)) {
      va = sortDir === 'asc' ? Infinity : -Infinity;
    }
    if (vb === null || vb === undefined || !Number.isFinite(vb)) {
      vb = sortDir === 'asc' ? Infinity : -Infinity;
    }
    return sortDir === 'asc' ? va - vb : vb - va;
  });

  var activeCount = allRows.filter(function(r) { return !r.obsolete; }).length;
  document.getElementById('count-line').textContent =
    'Showing ' + filtered.length.toLocaleString() + ' of ' + activeCount.toLocaleString() + ' torrents';

  var obsBanner = document.getElementById('obsolete-banner');
  if (obsBanner) obsBanner.style.display = danger === 'obsolete' ? '' : 'none';

  document.querySelectorAll('th').forEach(th => th.classList.remove('sort-asc', 'sort-desc'));
  document.querySelectorAll('th').forEach(th => {
    if (th.dataset.col === sortCol) th.classList.add(sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
  });

  page = 0;
  renderPage();
}

function renderPage() {
  const tbody = document.getElementById('tbody');
  const start = page * PAGE;
  const end = Math.min(start + PAGE, filtered.length);
  let h = '';
  for (let i = start; i < end; i++) {
    const r = filtered[i];
    const prev = r.prev_seeders !== undefined ? r.prev_seeders : r.live_seeders;
    const chg = r.live_seeders >= 0 ? r.live_seeders - prev : null;
    const chgHtml = chg === null ? '\u2014' : chg < 0 ? '<span class="delta-neg">' + chg + '</span>' : chg > 0 ? '<span class="delta-pos">+' + chg + '</span>' : '<span class="delta-zero">\u00B10</span>';
    const bl = r.live_seeders >= 0 ? r.live_seeders - r.old_seeders : null;
    const blHtml = bl === null ? '' : bl < 0 ? '<span class="delta-neg">' + bl + '</span>' : bl > 0 ? '<span class="delta-pos">+' + bl + '</span>' : '<span class="delta-zero">\u00B10</span>';
    var swarmBadge = { fragment: 'badge-fragment', 'supply-limited': 'badge-supply', stable: 'badge-stable', gone: 'badge-gone' }[r.swarm_state] || '';
    var swarmLabel = { fragment: 'fragments', 'supply-limited': 'need seeds', stable: 'stable', gone: 'gone' }[r.swarm_state] || '\u2014';
    var trendBadge = { hemorrhaging: 'badge-hemorrhaging', bleeding: 'badge-bleeding', stable: 'badge-trend-stable', recovering: 'badge-recovering', rallying: 'badge-rallying', 'new': 'badge-trend-new' }[r.trend] || '';
    var trendLabel = r.trend || '\u2014';
    h += '<tr class="danger-' + r.danger + '">' +
      '<td data-l="Status"><span class="badge badge-' + r.danger + '">' + r.danger + '</span></td>' +
      '<td data-l="Seeders">' + (r.live_seeders >= 0 ? r.live_seeders : '\u2014') + '</td>' +
      '<td data-l="Change">' + chgHtml + '</td>' +
      '<td data-l="Trend"><span class="badge ' + trendBadge + '">' + trendLabel + '</span></td>' +
      '<td data-l="Leechers">' + (r.live_leechers >= 0 ? r.live_leechers : '\u2014') + '</td>' +
      '<td data-l="Swarm"><span class="badge ' + swarmBadge + '">' + swarmLabel + '</span></td>' +
      '<td data-l="Baseline">' + r.old_seeders + ' ' + blHtml + '</td>' +
      '<td data-l="Size GB">' + r.data_size_gb + '</td>' +
      '<td data-l="Anna score">' + (r.anna_score >= 0 ? r.anna_score.toFixed(1) : '\u2014') + '</td>' +
      '<td data-l="Source">' + esc(String(r.source ?? '')) + '</td>' +
      '<td class="name-col" title="' + esc(r.name) + '">' + esc(r.name) + '</td>' +
      '<td class="mag-col"><button class="mag" data-i="' + i + '">copy</button></td>' +
      '</tr>';
  }
  tbody.innerHTML = h;
  document.getElementById('table-wrap').scrollTop = 0;
  renderPager(start, end);
}

function pageCount() { return Math.max(1, Math.ceil(filtered.length / PAGE)); }

function renderPager(start, end) {
  const n = pageCount();
  document.getElementById('pager').hidden = false;
  document.getElementById('pager-range').textContent = filtered.length
    ? (start + 1).toLocaleString() + '\u2013' + end.toLocaleString() + ' of ' + filtered.length.toLocaleString()
    : 'Nothing matches these filters';
  document.getElementById('pager-btns').hidden = n < 2;
  document.getElementById('pager-count').textContent = n.toLocaleString();
  const box = document.getElementById('pager-page');
  box.max = n;
  box.value = page + 1;
  document.querySelectorAll('#pager-btns button').forEach(b => {
    b.disabled = (b.dataset.go === 'first' || b.dataset.go === 'prev') ? page === 0 : page === n - 1;
  });
}

function goToPage(p) {
  page = Math.min(Math.max(0, p), pageCount() - 1);
  renderPage();
  const wrap = document.getElementById('table-wrap');
  if (wrap.getBoundingClientRect().top < 0) wrap.scrollIntoView();
}

function setSort(col) {
  if (sortCol === col) {
    sortDir = sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    sortCol = col;
    sortDir = 'asc';
  }
  render();
}

document.getElementById('f-sort').addEventListener('change', function () {
  const v = this.value.split('_');
  sortCol = { seeders: 'live_seeders', anna: 'anna_score', size: 'data_size_gb', change: 'change' }[v[0]] || v[0];
  sortDir = v[1];
  render();
});

function exportMagnets() {
  const m = filtered.filter(r => r.magnet).map(r => r.magnet).join('\n');
  dl('anna_magnets.txt', m, 'text/plain');
}

function exportCSV() {
  const cols = ['btih', 'danger', 'live_seeders', 'prev_seeders', 'trend', 'live_leechers', 'old_seeders', 'data_size_gb', 'anna_score', 'source', 'name', 'magnet'];
  let c = cols.join(',') + '\n';
  filtered.forEach(r => {
    c += cols.map(k => { let v = r[k]; return typeof v === 'string' && (v.includes(',') || v.includes('"')) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',') + '\n';
  });
  dl('anna_triage.csv', c, 'text/csv');
}

/* Bulk Seed Generator */
function generateBulk() {
  const spaceVal = parseFloat(document.getElementById('bulk-space').value);
  const msg = document.getElementById('bulk-msg');
  if (!spaceVal || spaceVal <= 0) { msg.textContent = 'Pick a size above, or type your own.'; document.getElementById('bulk-space').focus(); return; }
  msg.textContent = '';
  const unit = document.getElementById('bulk-unit').value;
  const budgetGB = unit === 'tb' ? spaceVal * 1024 : spaceVal;
  const strategy = document.getElementById('bulk-strategy').value;
  const skipDead = document.getElementById('bulk-skip-dead').checked;

  if (bulkSelected.length) { render(); }
  let candidates = filtered.filter(r => r.magnet && r.data_size_gb > 0 && !r.obsolete);
  if (skipDead) candidates = candidates.filter(r => r.danger !== 'dead');

  const dOrder = { dead: 0, critical: 1, endangered: 2, healthy: 3, unknown: 4 };
  var sBonus = { 'supply-limited': -2, stable: 0, fragment: 5, gone: 10 };
  var tBonus = { hemorrhaging: -3, bleeding: -1, 'new': 0, stable: 0, recovering: 1, rallying: 3 };
  var jitter = function () { return (Math.random() - 0.5) * 3; };

  if (strategy === 'mixed-rescue') {
    const buckets = { dead: [], critical: [], endangered: [], healthy: [] };
    candidates.forEach(r => { if (buckets[r.danger]) buckets[r.danger].push(r); });
    Object.values(buckets).forEach(b => b.sort((a, b) =>
      (a.live_seeders + 0.3 * (a.live_leechers || 0) + (sBonus[a.swarm_state] || 0) + (tBonus[a.trend] || 0)) - (b.live_seeders + 0.3 * (b.live_leechers || 0) + (sBonus[b.swarm_state] || 0) + (tBonus[b.trend] || 0)) + jitter()
    ));
    const order = skipDead ? ['critical', 'endangered', 'healthy'] : ['critical', 'endangered', 'dead'];
    const indices = { dead: 0, critical: 0, endangered: 0, healthy: 0 };
    bulkSelected = [];
    let usedGB = 0, stuck = 0;
    while (stuck < order.length) {
      stuck = 0;
      for (const level of order) {
        const bucket = buckets[level];
        let added = false;
        while (indices[level] < bucket.length) {
          const r = bucket[indices[level]];
          indices[level]++;
          if (usedGB + r.data_size_gb <= budgetGB) {
            bulkSelected.push(r);
            usedGB += r.data_size_gb;
            added = true;
            break;
          }
        }
        if (!added) stuck++;
      }
    }
  } else {
    switch (strategy) {
      case 'danger-first':
        candidates.sort((a, b) => {
          const da = dOrder[a.danger] ?? 4, db = dOrder[b.danger] ?? 4;
          if (da !== db) return da - db;
          return (a.live_seeders + 0.3 * (a.live_leechers || 0) + (sBonus[a.swarm_state] || 0) + (tBonus[a.trend] || 0)) - (b.live_seeders + 0.3 * (b.live_leechers || 0) + (sBonus[b.swarm_state] || 0) + (tBonus[b.trend] || 0)) + jitter();
        });
        break;
      case 'anna-formula':
        candidates.sort((a, b) => {
          var sa = (sBonus[a.swarm_state] || 0), sb = (sBonus[b.swarm_state] || 0);
          if (sa !== sb) return sa - sb;
          var va = a.anna_score >= 0 ? a.anna_score : 1e9;
          var vb = b.anna_score >= 0 ? b.anna_score : 1e9;
          return va - vb + jitter();
        });
        break;
      case 'smallest-first':
        candidates.sort((a, b) => {
          var sa = (sBonus[a.swarm_state] || 0), sb = (sBonus[b.swarm_state] || 0);
          if (sa !== sb) return sa - sb;
          return a.data_size_gb - b.data_size_gb + jitter() * 0.5;
        });
        break;
      case 'biggest-impact':
        candidates.sort((a, b) => {
          var sa = (sBonus[a.swarm_state] || 0), sb = (sBonus[b.swarm_state] || 0);
          if (sa !== sb) return sa - sb;
          const da = dOrder[a.danger] ?? 4, db = dOrder[b.danger] ?? 4;
          if (da !== db) return da - db;
          return b.data_size_gb - a.data_size_gb + jitter();
        });
        break;
    }
    bulkSelected = [];
    let usedGB = 0;
    for (const r of candidates) {
      if (usedGB + r.data_size_gb > budgetGB) continue;
      bulkSelected.push(r);
      usedGB += r.data_size_gb;
    }
  }

  const totalGB = bulkSelected.reduce((s, r) => s + r.data_size_gb, 0);
  const counts = { dead: 0, critical: 0, endangered: 0, healthy: 0 };
  bulkSelected.forEach(r => { if (counts[r.danger] !== undefined) counts[r.danger]++; });

  document.getElementById('bulk-count').textContent = bulkSelected.length.toLocaleString();
  document.getElementById('bulk-size').textContent = totalGB >= 1024 ? (totalGB / 1024).toFixed(1) + ' TB' : totalGB.toFixed(1) + ' GB';
  document.getElementById('bulk-dead').textContent = counts.dead.toLocaleString();
  document.getElementById('bulk-crit').textContent = counts.critical.toLocaleString();
  document.getElementById('bulk-result').style.display = '';
  document.getElementById('bulk-clear-btn').style.display = '';
  document.getElementById('bulk-gen-btn').textContent = '\u21BB Pick again';

  const selectedBtihs = new Set(bulkSelected.map(r => r.btih));
  filtered = filtered.filter(r => selectedBtihs.has(r.btih));
  document.getElementById('count-line').textContent =
    'Showing ' + filtered.length.toLocaleString() + ' selected of ' + allRows.filter(r => !r.obsolete).length.toLocaleString() + ' torrents (seed generator active)';
  document.getElementById('table-wrap').classList.add('bulk-filtered');
  page = 0;
  renderPage();
}

function clearBulk() {
  bulkSelected = [];
  document.getElementById('bulk-result').style.display = 'none';
  document.getElementById('bulk-clear-btn').style.display = 'none';
  document.getElementById('bulk-gen-btn').textContent = 'Pick torrents for me';
  document.getElementById('table-wrap').classList.remove('bulk-filtered');
  render();
}

function downloadBulkMagnets() {
  if (!bulkSelected.length) return;
  const content = bulkSelected.map(r => '# ' + r.name + ' (' + r.data_size_gb + ' GB, ' + r.danger + ')\n' + r.magnet).join('\n\n');
  dl('ator_seed_pack.txt', content, 'text/plain');
}

function copyBulkMagnets() {
  if (!bulkSelected.length) return;
  const magnets = bulkSelected.map(r => r.magnet).join('\n');
  navigator.clipboard.writeText(magnets).then(() => {
    const btn = document.getElementById('bulk-copy-btn');
    const orig = btn.textContent;
    btn.textContent = '\u2713 Copied!';
    setTimeout(() => btn.textContent = orig, 2000);
  });
}

document.getElementById('pager-btns').addEventListener('click', function(e) {
  var b = e.target.closest('button');
  if (b) goToPage({ first: 0, prev: page - 1, next: page + 1, last: pageCount() - 1 }[b.dataset.go]);
});
document.getElementById('pager-page').addEventListener('change', function() { goToPage((parseInt(this.value, 10) || 1) - 1); });

document.getElementById('levels').addEventListener('click', function(e) {
  var b = e.target.closest('.level');
  if (!b) return;
  var sel = document.getElementById('f-danger');
  sel.value = sel.value === b.dataset.level ? '' : b.dataset.level;
  if (bulkSelected.length) clearBulk(); else render();
});

document.getElementById('bulk-presets').addEventListener('click', function(e) {
  var b = e.target.closest('button');
  if (!b) return;
  document.getElementById('bulk-space').value = b.dataset.n;
  document.getElementById('bulk-unit').value = b.dataset.u;
  markPreset();
});

function markPreset() {
  var n = document.getElementById('bulk-space').value, u = document.getElementById('bulk-unit').value;
  document.querySelectorAll('#bulk-presets button').forEach(function(b) {
    b.setAttribute('aria-pressed', String(b.dataset.n === n && b.dataset.u === u));
  });
}
document.getElementById('bulk-space').addEventListener('input', markPreset);
document.getElementById('bulk-unit').addEventListener('change', markPreset);

document.getElementById('bulk-gen').addEventListener('submit', function(e) { e.preventDefault(); generateBulk(); });
document.getElementById('bulk-clear-btn').addEventListener('click', clearBulk);
document.getElementById('bulk-download-btn').addEventListener('click', downloadBulkMagnets);
document.getElementById('bulk-copy-btn').addEventListener('click', copyBulkMagnets);
document.getElementById('export-magnets-btn').addEventListener('click', exportMagnets);
document.getElementById('export-csv-btn').addEventListener('click', exportCSV);

['f-search', 'f-min', 'f-max', 'f-anna-min', 'f-anna-max'].forEach(function(id) {
  document.getElementById(id).addEventListener('input', render);
});
['f-danger', 'f-source', 'f-type', 'f-sort'].forEach(function(id) {
  document.getElementById(id).addEventListener('change', render);
});

document.querySelectorAll('th[data-sort]').forEach(function(th) {
  th.addEventListener('click', function() { setSort(this.getAttribute('data-sort')); });
});

document.getElementById('tbody').addEventListener('click', function(e) {
  var btn = e.target.closest('button.mag[data-i]');
  if (!btn) return;
  var idx = parseInt(btn.getAttribute('data-i'), 10);
  var r = filtered[idx];
  if (r && r.magnet) {
    navigator.clipboard.writeText(r.magnet).then(function() {
      btn.textContent = '\u2713'; btn.classList.add('ok');
      setTimeout(function() { btn.textContent = 'copy'; btn.classList.remove('ok'); }, 1500);
    });
  }
});

init();
