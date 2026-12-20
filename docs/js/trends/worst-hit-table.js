/* trends page, worst-hit sources: the ten collections with the biggest share of torrents dead or critical. */

function drawWorstHitTable(rows) {
  var sources = {};
  rows.forEach(function(r) {
    var s = r.source || 'unknown';
    if (!sources[s]) sources[s] = {dead: 0, critical: 0, endangered: 0, healthy: 0, total: 0, tb: 0, dead_tb: 0, crit_tb: 0, endang_tb: 0};
    sources[s][r.danger] = (sources[s][r.danger] || 0) + 1;
    sources[s].total++;
    sources[s].tb += r.data_size_gb;
    if (r.danger === 'dead') sources[s].dead_tb += r.data_size_gb;
    if (r.danger === 'critical') sources[s].crit_tb += r.data_size_gb;
    if (r.danger === 'endangered') sources[s].endang_tb += r.data_size_gb;
  });

  Object.keys(sources).forEach(function(s) {
    var b = sources[s];
    b.tb = +(b.tb / 1024).toFixed(1);
    b.dead_tb = +(b.dead_tb / 1024).toFixed(1);
    b.crit_tb = +(b.crit_tb / 1024).toFixed(1);
    b.endang_tb = +(b.endang_tb / 1024).toFixed(1);
  });

  var names = Object.keys(sources).sort(function(a, b) { return sources[b].total - sources[a].total; });

  var ranked = names.map(function(n) {
    var s = sources[n];
    var pct = s.total > 0 ? ((s.dead + s.critical) / s.total * 100).toFixed(1) : 0;
    return {name: n.replace(/^aa_/, '').replace(/_/g, ' '), dead: s.dead, critical: s.critical, total: s.total, pct: +pct, risk_tb: +(s.dead_tb + s.crit_tb).toFixed(1)};
  }).sort(function(a, b) { return b.pct - a.pct; }).slice(0, 10);

  var html = '<table class="worst-tbl"><thead><tr><th>Source</th><th>Dead or critical</th><th>Dead</th><th>Critical</th><th>Total</th><th>TB</th></tr></thead><tbody>';
  ranked.forEach(function(r) {
    var barColor = r.pct > 75 ? 'var(--red)' : r.pct > 50 ? 'var(--blue)' : r.pct > 25 ? 'var(--orange)' : 'var(--green)';
    html += '<tr><td>' + r.name + '</td><td><div class="pct-bar"><div class="pct-fill" style="width:' + r.pct + '%;background:' + barColor + '"></div><span>' + r.pct + '%</span></div></td><td style="color:var(--red)">' + r.dead + '</td><td style="color:var(--blue)">' + r.critical + '</td><td>' + r.total + '</td><td>' + r.risk_tb + '</td></tr>';
  });
  html += '</tbody></table>';
  document.getElementById('worst-sources').innerHTML = html;
}
