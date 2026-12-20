/* ATor trends page */

var HISTORY_URL = 'https://raw.githubusercontent.com/Project-ELYX/ATor/data/history.jsonl';

Chart.defaults.color = '#8b949e';
Chart.defaults.borderColor = '#21262d';
Chart.defaults.font.family = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

function fmtDate(iso) {
  var d = new Date(iso);
  return d.toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) + ' ' +
    d.toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit'});
}

async function loadTrends() {
  try {
    var r = await fetch(HISTORY_URL);
    if (!r.ok) throw new Error(r.status);
    var text = await r.text();
    var lines = text.trim().split('\n').filter(Boolean).map(function(l) { return JSON.parse(l); });

    if (lines.length < 2) {
      document.getElementById('loading').style.display = 'none';
      document.getElementById('trends-status').style.display = '';
      return;
    }

    document.getElementById('loading').style.display = 'none';
    document.getElementById('charts').style.display = '';
    document.getElementById('snapshot').style.display = '';
    document.getElementById('timeline').style.display = '';

    var latest = lines[lines.length - 1];
    document.getElementById('snap-dead').textContent = latest.dead.toLocaleString();
    document.getElementById('snap-critical').textContent = latest.critical.toLocaleString();
    document.getElementById('snap-endangered').textContent = latest.endangered.toLocaleString();
    document.getElementById('snap-healthy').textContent = latest.healthy.toLocaleString();
    document.getElementById('snap-total').textContent = latest.total.toLocaleString();
    var riskTb = (latest.dead_tb + latest.critical_tb + latest.endangered_tb).toFixed(1);
    document.getElementById('snap-risk-tb').textContent = riskTb;

    document.getElementById('tl-points').textContent = lines.length;
    document.getElementById('tl-first').textContent = fmtDate(lines[0].scrape_time);
    document.getElementById('tl-last').textContent = fmtDate(latest.scrape_time);

    var labels = lines.map(function(s) { return fmtDate(s.scrape_time); });

    new Chart(document.getElementById('chart-health'), {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          {label: 'Endangered', data: lines.map(function(s){return s.endangered;}), borderColor: '#d29922', backgroundColor: '#d2992218', fill: true, tension: 0.3, pointRadius: 3, borderWidth: 2},
          {label: 'Critical', data: lines.map(function(s){return s.critical;}), borderColor: '#58a6ff', backgroundColor: '#58a6ff18', fill: true, tension: 0.3, pointRadius: 3, borderWidth: 2},
          {label: 'Dead', data: lines.map(function(s){return s.dead;}), borderColor: '#f85149', backgroundColor: '#f8514918', fill: true, tension: 0.3, pointRadius: 3, borderWidth: 2},
          {label: 'Healthy', data: lines.map(function(s){return s.healthy;}), borderColor: '#3fb950', backgroundColor: '#3fb95018', fill: true, tension: 0.3, pointRadius: 3, borderWidth: 2}
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: {position: 'top', labels: {usePointStyle: true, padding: 16}},
          tooltip: {mode: 'index', intersect: false}
        },
        scales: {
          x: {grid: {color: '#21262d'}, ticks: {maxRotation: 45, maxTicksLimit: 10}},
          y: {grid: {color: '#21262d'}, beginAtZero: true}
        },
        interaction: {mode: 'nearest', axis: 'x', intersect: false}
      }
    });

    new Chart(document.getElementById('chart-tb'), {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          {label: 'Endangered TB', data: lines.map(function(s){return s.endangered_tb;}), borderColor: '#d29922', backgroundColor: '#d2992218', fill: true, tension: 0.3, pointRadius: 3, borderWidth: 2},
          {label: 'Critical TB', data: lines.map(function(s){return s.critical_tb;}), borderColor: '#58a6ff', backgroundColor: '#58a6ff18', fill: true, tension: 0.3, pointRadius: 3, borderWidth: 2},
          {label: 'Dead TB', data: lines.map(function(s){return s.dead_tb;}), borderColor: '#f85149', backgroundColor: '#f8514918', fill: true, tension: 0.3, pointRadius: 3, borderWidth: 2}
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: {position: 'top', labels: {usePointStyle: true, padding: 16}},
          tooltip: {mode: 'index', intersect: false, callbacks: {label: function(c) { return c.dataset.label + ': ' + c.parsed.y.toFixed(1) + ' TB'; }}}
        },
        scales: {
          x: {grid: {color: '#21262d'}, ticks: {maxRotation: 45, maxTicksLimit: 10}},
          y: {grid: {color: '#21262d'}, beginAtZero: true, ticks: {callback: function(v) { return v + ' TB'; }}}
        },
        interaction: {mode: 'nearest', axis: 'x', intersect: false}
      }
    });
  } catch(e) {
    document.getElementById('loading').style.display = 'none';
    document.getElementById('trends-status').style.display = '';
  }
}

var SOURCE_COLORS = [
  '#4a90d9','#e05545','#2ab09e','#9b4dca','#e07020','#3a9ec2',
  '#d44080','#6faa18','#5558d0','#b08818','#1a9070','#b740c0',
  '#d04848','#2888b0','#d08030','#28b0b0','#a070e0','#40b060'
];

async function loadSourceCharts() {
  try {
    var d = await loadSwarmData();
    var rows = d.rows;

    var sources = {};
    rows.forEach(function(r) {
      var s = r.source || 'unknown';
      if (!sources[s]) sources[s] = {dead: 0, critical: 0, endangered: 0, healthy: 0, total: 0, tb: 0, dead_tb: 0, crit_tb: 0};
      sources[s][r.danger] = (sources[s][r.danger] || 0) + 1;
      sources[s].total++;
      sources[s].tb += r.data_size_gb;
      if (r.danger === 'dead') sources[s].dead_tb += r.data_size_gb;
      if (r.danger === 'critical') sources[s].crit_tb += r.data_size_gb;
    });

    Object.keys(sources).forEach(function(s) {
      var b = sources[s];
      b.tb = +(b.tb / 1024).toFixed(1);
      b.dead_tb = +(b.dead_tb / 1024).toFixed(1);
      b.crit_tb = +(b.crit_tb / 1024).toFixed(1);
    });

    var names = Object.keys(sources).sort(function(a, b) { return sources[b].total - sources[a].total; });
    var shortNames = names.map(function(n) { return n.replace(/^aa_/, '').replace(/_/g, ' '); });

    document.getElementById('source-heading').style.display = '';
    document.getElementById('source-charts').style.display = '';
    document.getElementById('source-extra').style.display = '';

    new Chart(document.getElementById('chart-source-health'), {
      type: 'bar',
      data: {
        labels: shortNames,
        datasets: [
          {label: 'Dead', data: names.map(function(n){return sources[n].dead;}), backgroundColor: '#f85149'},
          {label: 'Critical', data: names.map(function(n){return sources[n].critical;}), backgroundColor: '#58a6ff'},
          {label: 'Endangered', data: names.map(function(n){return sources[n].endangered;}), backgroundColor: '#d29922'},
          {label: 'Healthy', data: names.map(function(n){return sources[n].healthy;}), backgroundColor: '#3fb950'}
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, indexAxis: 'y',
        plugins: {legend: {position: 'top', labels: {usePointStyle: true, padding: 12}}, tooltip: {mode: 'index', intersect: false}},
        scales: {x: {stacked: true, grid: {color: '#21262d'}}, y: {stacked: true, grid: {color: '#21262d'}, ticks: {font: {size: 11}}}}
      }
    });

    new Chart(document.getElementById('chart-source-tb'), {
      type: 'bar',
      data: {
        labels: shortNames,
        datasets: [
          {label: 'Dead TB', data: names.map(function(n){return +sources[n].dead_tb.toFixed(1);}), backgroundColor: '#f85149'},
          {label: 'Critical TB', data: names.map(function(n){return +sources[n].crit_tb.toFixed(1);}), backgroundColor: '#58a6ff'},
          {label: 'Other TB', data: names.map(function(n){return +(sources[n].tb - sources[n].dead_tb - sources[n].crit_tb).toFixed(1);}), backgroundColor: '#3fb950'}
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, indexAxis: 'y',
        plugins: {
          legend: {position: 'top', labels: {usePointStyle: true, padding: 12}},
          tooltip: {mode: 'index', intersect: false, callbacks: {label: function(c) { return c.dataset.label + ': ' + c.parsed.x.toFixed(1) + ' TB'; }}}
        },
        scales: {x: {stacked: true, grid: {color: '#21262d'}, ticks: {callback: function(v){return v+' TB';}}}, y: {stacked: true, grid: {color: '#21262d'}, ticks: {font: {size: 11}}}}
      }
    });

    var topBySize = names.slice(0, 12);
    var otherTb = 0;
    names.slice(12).forEach(function(n) { otherTb += sources[n].tb; });
    var pieData = topBySize.map(function(n) { return +sources[n].tb.toFixed(1); });
    var pieLabels = topBySize.map(function(n) { return n.replace(/^aa_/, '').replace(/_/g, ' '); });
    if (otherTb > 0) { pieData.push(+(otherTb.toFixed(1))); pieLabels.push('other'); }

    new Chart(document.getElementById('chart-source-pie'), {
      type: 'doughnut',
      data: {
        labels: pieLabels,
        datasets: [{data: pieData, backgroundColor: SOURCE_COLORS.slice(0, pieLabels.length), borderColor: '#0d1117', borderWidth: 2}]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: {position: 'right', labels: {usePointStyle: true, padding: 8, font: {size: 11}}},
          tooltip: {callbacks: {label: function(c) { return c.label + ': ' + c.parsed + ' TB'; }}}
        }
      }
    });

    var ranked = names.map(function(n) {
      var s = sources[n];
      var pct = s.total > 0 ? ((s.dead + s.critical) / s.total * 100).toFixed(1) : 0;
      return {name: n.replace(/^aa_/, '').replace(/_/g, ' '), dead: s.dead, critical: s.critical, total: s.total, pct: +pct, risk_tb: +(s.dead_tb + s.crit_tb).toFixed(1)};
    }).sort(function(a, b) { return b.pct - a.pct; }).slice(0, 10);

    var html = '<table class="worst-tbl"><thead><tr><th>Source</th><th>Dead+Crit %</th><th>Dead</th><th>Critical</th><th>Total</th><th>TB at Risk</th></tr></thead><tbody>';
    ranked.forEach(function(r) {
      var barColor = r.pct > 75 ? 'var(--red)' : r.pct > 50 ? 'var(--blue)' : r.pct > 25 ? 'var(--orange)' : 'var(--green)';
      html += '<tr><td>' + r.name + '</td><td><div class="pct-bar"><div class="pct-fill" style="width:' + r.pct + '%;background:' + barColor + '"></div><span>' + r.pct + '%</span></div></td><td style="color:var(--red)">' + r.dead + '</td><td style="color:var(--blue)">' + r.critical + '</td><td>' + r.total + '</td><td>' + r.risk_tb + '</td></tr>';
    });
    html += '</tbody></table>';
    document.getElementById('worst-sources').innerHTML = html;

  } catch(e) { /* source charts are supplemental, fail silently */ }
}

var sourceTrendsExpanded = false;
var sourceTrendsData = null;

function buildSourceTrendsChart(canvasId, valueFn, labelSuffix, top) {
  var canvas = document.getElementById(canvasId);
  if (canvas._chartInstance) canvas._chartInstance.destroy();

  var d = sourceTrendsData;
  if (!d) return;

  var sources = d.allSources.slice(0, top);
  var datasets = sources.map(function(src, i) {
    return {
      label: src.replace(/^aa_/, '').replace(/_/g, ' '),
      data: d.points.map(function(p) { var s = p.by_source[src]; return s ? valueFn(s) : 0; }),
      borderColor: SOURCE_COLORS[i % SOURCE_COLORS.length],
      backgroundColor: SOURCE_COLORS[i % SOURCE_COLORS.length] + '18',
      fill: false, tension: 0.3, pointRadius: 2, borderWidth: 2
    };
  });

  canvas._chartInstance = new Chart(canvas, {
    type: 'line',
    data: { labels: d.labels, datasets: datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: {position: 'top', labels: {usePointStyle: true, padding: 10, font: {size: 11}}},
        tooltip: {mode: 'index', intersect: false, callbacks: {label: function(c) { return c.dataset.label + ': ' + c.parsed.y + (labelSuffix || ''); }}}
      },
      scales: {
        x: {grid: {color: '#21262d'}, ticks: {maxRotation: 45, maxTicksLimit: 10}},
        y: {grid: {color: '#21262d'}, beginAtZero: true, ticks: labelSuffix === ' TB' ? {callback: function(v){return v + ' TB';}} : {}}
      },
      interaction: {mode: 'nearest', axis: 'x', intersect: false}
    }
  });
}

function toggleSourceTrends() {
  sourceTrendsExpanded = !sourceTrendsExpanded;
  var top = sourceTrendsExpanded ? sourceTrendsData.allSources.length : 10;
  buildSourceTrendsChart('chart-source-trends', function(s) { return s.dead + s.critical; }, '', top);
  buildSourceTrendsChart('chart-source-tb-trends', function(s) { return +((s.dead_tb + s.crit_tb) / 1024).toFixed(1); }, ' TB', top);
  document.getElementById('source-trends-toggle').textContent = sourceTrendsExpanded ? 'Show top 10' : 'Show all sources';
}

async function loadSourceTrends() {
  try {
    var r = await fetch(HISTORY_URL);
    if (!r.ok) return;
    var text = await r.text();
    var lines = text.trim().split('\n').filter(Boolean).map(function(l) { return JSON.parse(l); });

    var withSources = lines.filter(function(l) { return l.by_source; });
    if (withSources.length < 2) return;

    var sourceTotals = {};
    withSources.forEach(function(p) {
      Object.keys(p.by_source).forEach(function(src) {
        var s = p.by_source[src];
        if (!sourceTotals[src]) sourceTotals[src] = 0;
        sourceTotals[src] += s.dead + s.critical;
      });
    });

    var allSources = Object.keys(sourceTotals).sort(function(a, b) { return sourceTotals[b] - sourceTotals[a]; });

    sourceTrendsData = {
      points: withSources,
      labels: withSources.map(function(s) { return fmtDate(s.scrape_time); }),
      allSources: allSources
    };

    document.getElementById('source-trends-heading').style.display = '';
    document.getElementById('source-trends').style.display = '';

    buildSourceTrendsChart('chart-source-trends', function(s) { return s.dead + s.critical; }, '', 10);
    buildSourceTrendsChart('chart-source-tb-trends', function(s) { return +((s.dead_tb + s.crit_tb) / 1024).toFixed(1); }, ' TB', 10);
  } catch(e) { /* source trends are supplemental */ }
}

document.getElementById('source-trends-toggle').addEventListener('click', toggleSourceTrends);

loadTrends();
loadSourceCharts();
loadSourceTrends();
