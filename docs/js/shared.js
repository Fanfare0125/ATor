/* ATor shared utilities */

function timeAgo(isoStr) {
  if (!isoStr) return 'unknown';
  const diff = Date.now() - new Date(isoStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return mins + 'm';
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs + 'h';
  const days = Math.floor(hrs / 24);
  if (days === 1) return '1 day';
  return days + ' days';
}

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function dl(name, content, type) {
  const b = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = name;
  a.click();
}

const DATA_URL_LOCAL = 'swarm_triage.json';
const DATA_URL_REMOTE = 'https://raw.githubusercontent.com/Project-ELYX/ATor/data/swarm_triage.json';

async function loadSwarmData() {
  let r = await fetch(DATA_URL_LOCAL);
  if (!r.ok) r = await fetch(DATA_URL_REMOTE);
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

function injectNav(activePage) {
  const depth = { dashboard: './', search: '../', trends: '../' }[activePage] || './';
  const nav = document.createElement('nav');
  nav.className = 'site-nav';
  nav.innerHTML =
    '<span class="nav-brand"><span style="color:var(--red)">&#9760;</span> ATor</span>' +
    '<a href="' + depth + '"' + (activePage === 'dashboard' ? ' class="active"' : '') + '><span class="icon icon-gauge"></span> Dashboard</a>' +
    '<a href="' + depth + 'search/"' + (activePage === 'search' ? ' class="active"' : '') + '><span class="icon icon-book-search"></span> Book Search</a>' +
    '<a href="' + depth + 'trends/"' + (activePage === 'trends' ? ' class="active"' : '') + '><span class="icon icon-trending-up"></span> Trends</a>' +
    '<span class="nav-downtime" id="nav-downtime"></span>';
  document.body.prepend(nav);
  startDowntimeTimer();
}

function startDowntimeTimer() {
  var down = new Date('2026-12-16T00:00:00Z');
  function tick() {
    var ms = Date.now() - down.getTime();
    var d = Math.floor(ms / 86400000);
    var h = Math.floor((ms % 86400000) / 3600000);
    var m = Math.floor((ms % 3600000) / 60000);
    var s = Math.floor((ms % 60000) / 1000);
    var el = document.getElementById('nav-downtime');
    if (el) el.innerHTML = '<span class="downtime-label">Anna\'s been dark for</span> ' +
      '<span class="downtime-num">' + d + 'd ' + h + 'h ' + m + 'm ' + s + 's</span>';
  }
  tick();
  setInterval(tick, 1000);
}
