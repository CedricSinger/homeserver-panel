'use strict';

/* =====================================================================
   Homeserver-Panel – Oberfläche (ohne Build-Schritt, reines JavaScript)
   ===================================================================== */

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const svg = (path, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const ICON = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9"/><path d="M10 13h4"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  check: '<path d="M5 12l5 5L20 7"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  spin: '<path d="M21 12a9 9 0 1 1-9-9"/>',
};

const ROUTES = [
  { id: '', label: 'Übersicht', icon: 'home' },
  { id: 'dienste', label: 'Dienste', icon: 'box' },
  { id: 'backups', label: 'Backups', icon: 'archive' },
  { id: 'pihole', label: 'Pi-hole', icon: 'shield' },
  { id: 'system', label: 'System', icon: 'server' },
];

/* ---------- Formatierung ---------- */
const nf = new Intl.NumberFormat('de-DE');
const num = (n) => (n == null ? '–' : nf.format(n));
function bytes(n) {
  if (n == null || isNaN(n)) return '–';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = Number(n);
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return `${v.toLocaleString('de-DE', { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${u[i]}`;
}
function toDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v);
  const d = new Date(v);
  return isNaN(d) ? null : d;
}
function when(v) {
  const d = toDate(v);
  if (!d) return '–';
  const now = new Date();
  const hm = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `heute ${hm}`;
  if (diff === 1) return `gestern ${hm}`;
  return `${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })} ${hm}`;
}
function ago(v) {
  const d = toDate(v);
  if (!d) return '–';
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 90) return 'gerade eben';
  if (s < 3600) return `vor ${Math.round(s / 60)} min`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} h`;
  return `vor ${Math.round(s / 86400)} Tagen`;
}
function since(v) {
  const d = toDate(v);
  if (!d) return '';
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  const days = Math.round(s / 86400);
  return days === 1 ? '1 Tag' : `${days} Tage`;
}
function duration(s) {
  if (s == null) return '–';
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toLocaleString('de-DE', { maximumFractionDigits: 1 })} h`;
}
const pct = (a, b) => (b ? Math.min(100, Math.max(0, (a / b) * 100)) : 0);

/* ---------- API ---------- */
async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', credentials: 'same-origin', headers: { 'X-Panel': '1' } };
  if (opts.body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, init);
  if (res.status === 401 && path !== '/api/login') {
    showLogin();
    throw new Error('Bitte anmelden');
  }
  const type = res.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error((data && data.error) || `Fehler ${res.status}`);
  return data;
}

/* ---------- Toasts, Modal ---------- */
function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3500);
}

let modalOnClose = null;
function openModal(title, bodyHtml, actions = []) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = bodyHtml;
  const box = $('#modal-actions');
  box.innerHTML = '';
  for (const a of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn ${a.cls || ''}`;
    b.textContent = a.label;
    b.addEventListener('click', a.onClick);
    box.append(b);
  }
  $('#modal').hidden = false;
  ($('#modal-actions .btn') || $('#modal-close')).focus();
}
function closeModal() {
  $('#modal').hidden = true;
  if (modalOnClose) { const fn = modalOnClose; modalOnClose = null; fn(); }
}
$('#modal-close').addEventListener('click', closeModal);
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

function confirmBox(title, text, okLabel = 'Bestätigen', cls = 'primary') {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    modalOnClose = () => finish(false);
    openModal(title, `<p style="margin:0">${esc(text)}</p>`, [
      { label: 'Abbrechen', onClick: () => closeModal() },
      { label: okLabel, cls, onClick: () => { finish(true); modalOnClose = null; closeModal(); } },
    ]);
  });
}

/* Langlaufende Vorgänge (Updates, Blocklisten, apt) live verfolgen */
function watchJob(job, onDone) {
  let stopped = false;
  modalOnClose = () => { stopped = true; };
  openModal(job.title, `<p class="small muted" id="job-state">Läuft …</p><pre class="logbox tall" id="job-log"></pre>`, [
    { label: 'Im Hintergrund weiterlaufen lassen', onClick: () => closeModal() },
  ]);
  const tick = async () => {
    if (stopped) return;
    try {
      const j = await api(`/api/jobs/${encodeURIComponent(job.id)}`);
      const log = $('#job-log');
      if (log) {
        const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
        log.textContent = j.log.join('\n');
        if (atEnd) log.scrollTop = log.scrollHeight;
      }
      if (j.state !== 'running') {
        const st = $('#job-state');
        if (st) st.textContent = j.state === 'ok' ? `Fertig: ${j.result || ''}` : 'Fehlgeschlagen, siehe Protokoll';
        toast(j.state === 'ok' ? (j.result || `${j.title}: fertig`) : `${j.title}: fehlgeschlagen`, j.state === 'ok' ? 'ok' : 'error');
        const actions = $('#modal-actions');
        if (actions && !$('#modal').hidden) actions.innerHTML = '';
        if (onDone) onDone(j);
        rerender();
        return;
      }
    } catch (err) {
      if (!stopped) toast(err.message, 'error');
    }
    setTimeout(tick, 1500);
  };
  tick();
}

async function runAction(btn, fn, okMsg) {
  if (btn) btn.disabled = true;
  try {
    const res = await fn();
    if (res && res.job) watchJob(res.job);
    else if (okMsg) toast(okMsg, 'ok');
    rerender();
    return res;
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
  return null;
}

/* ---------- Navigation ---------- */
function currentRoute() {
  return (location.hash.replace(/^#\/?/, '').split('?')[0]) || '';
}
function renderNav() {
  const r = currentRoute();
  const item = (x, side) => `<a href="#/${x.id}" ${x.id === r ? 'aria-current="page"' : ''}>${svg(ICON[x.icon], side ? 20 : 22)}<span>${x.label}</span></a>`;
  $('#bottom-nav').innerHTML = ROUTES.map((x) => item(x, false)).join('');
  $('#side-nav').innerHTML = [...ROUTES, { id: 'terminal', label: 'Terminal', icon: 'terminal' }].map((x) => item(x, true)).join('');
}

const views = {};
let timer = null;
let cleanup = null;
let renderToken = 0;

async function route() {
  if (timer) { clearInterval(timer); timer = null; }
  if (cleanup) { const c = cleanup; cleanup = null; c(); }
  renderNav();
  const id = currentRoute();
  const view = views[id] || views[''];
  const main = $('#view');
  main.innerHTML = '<div class="skeleton"></div>';
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  await rerender(true);
  if (view.interval) timer = setInterval(() => rerender(), view.interval);
}

async function rerender(first = false) {
  const id = currentRoute();
  const view = views[id] || views[''];
  if (!first && !view.load) return; // z. B. Terminal nicht neu aufbauen
  const token = ++renderToken;
  try {
    const data = view.load ? await view.load() : null;
    if (token !== renderToken || (views[currentRoute()] || views['']) !== view) return;
    if (!first && document.activeElement && document.activeElement.matches('input, textarea') && $('#view').contains(document.activeElement)) return;
    const y = window.scrollY;
    $('#view').innerHTML = view.render(data);
    if (!first) window.scrollTo(0, y);
    if (view.after) view.after(data, first);
  } catch (err) {
    if (token !== renderToken) return;
    if (first) $('#view').innerHTML = `<div class="notice error"><div><div class="t">Laden fehlgeschlagen</div><div class="d">${esc(err.message)}</div></div></div>`;
  }
}

/* Klicks über data-action verteilen */
const actions = {};
$('#view').addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || !$('#view').contains(el)) return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el, e); }
});

const head = (eyebrow, title, extra = '') => `
  <div class="page-head">
    <div><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1></div>
    <div class="head-actions">${extra}<button class="icon-btn" data-action="refresh" aria-label="Aktualisieren">${svg(ICON.refresh, 20)}</button></div>
  </div>`;
actions.refresh = () => rerender();

/* =====================================================================
   Übersicht
   ===================================================================== */
const levelClass = (l) => (l === 'error' ? 'error' : l === 'warn' ? 'warn' : '');

views[''] = {
  interval: 15000,
  load: () => api('/api/overview'),
  render(d) {
    const b = d.backup || {};
    const bs = b.status;
    const firstProblem = (d.alerts || []).find((a) => a.level === 'error') || (d.alerts || []).find((a) => a.level === 'warn');
    let banner;
    if (d.health === 'ok') {
      banner = { cls: 'ok', icon: ICON.check, title: 'Alles in Ordnung', sub: `${d.services.running} Dienste laufen${bs && bs.last_success ? ` · letztes Backup ${when(bs.last_success)}` : ''}` };
    } else {
      banner = { cls: d.health, icon: ICON.alert, title: d.health === 'error' ? 'Problem erkannt' : 'Es gibt Hinweise', sub: firstProblem ? firstProblem.title : '' };
    }
    const h = d.host || {};
    const nas = h.nas || {};
    const ph = d.pihole;
    const ts = d.tailscale;
    const svcDot = d.services.running === d.services.total ? 'ok' : 'error';
    const bDot = !bs ? 'warn' : bs.state === 'error' ? 'error' : bs.state === 'warning' ? 'warn' : 'ok';

    const tiles = [
      `<a class="tile" href="#/dienste"><div class="label"><span class="dot ${svcDot}"></span>Dienste</div>
        <div class="value">${d.services.running} / ${d.services.total}</div>
        <div class="foot ${d.services.updates ? 'warn' : ''}">${d.services.updates ? `${d.services.updates} Update(s) verfügbar` : 'alle aktuell'}</div></a>`,
      `<a class="tile" href="#/backups"><div class="label"><span class="dot ${b.running ? 'warn' : bDot}"></span>Backup</div>
        <div class="value">${b.running ? 'läuft …' : bs ? esc(when(bs.finished).replace(/^heute /, '')) : '–'}</div>
        <div class="foot">${bs ? `+${bytes(bs.data_added_bytes)} · ${duration(bs.duration_s)}` : 'noch keins'}</div></a>`,
      `<a class="tile" href="#/system"><div class="label"><span class="dot ${nas.mounted ? 'ok' : 'error'}"></span>${esc(d.nas_name)}</div>
        <div class="value">${nas.mounted ? bytes(nas.avail) : 'getrennt'}</div>
        <div class="foot">${nas.mounted ? `frei von ${bytes(nas.size)}` : '/mnt/nas fehlt'}</div></a>`,
      `<a class="tile" href="#/pihole"><div class="label"><span class="dot ${ph ? 'ok' : 'warn'}"></span>Pi-hole</div>
        <div class="value">${ph ? `${ph.percent.toLocaleString('de-DE')} %` : '–'}</div>
        <div class="foot">${ph ? 'heute blockiert' : 'nicht erreichbar'}</div></a>`,
      `<a class="tile" href="#/system"><div class="label"><span class="dot ${ts && ts.online ? 'ok' : 'warn'}"></span>Tailscale</div>
        <div class="value sm">${ts ? (ts.online ? 'Verbunden' : 'Getrennt') : '–'}</div>
        <div class="foot">${ts ? `${ts.devices.filter((x) => x.online).length} Geräte online` : 'kein Status'}</div></a>`,
    ];
    if (d.couchdb && d.couchdb.exists) {
      tiles.push(`<a class="tile" href="#/dienste"><div class="label"><span class="dot ${d.couchdb.running ? 'ok' : 'error'}"></span>Obsidian Sync</div>
        <div class="value sm">${d.couchdb.running ? 'Aktiv' : 'Gestoppt'}</div><div class="foot">CouchDB</div></a>`);
    }

    const meters = [
      { k: 'CPU', v: h.cpu == null ? '–' : `${h.cpu.toLocaleString('de-DE')} %`, p: h.cpu || 0 },
      { k: 'Arbeitsspeicher', v: h.mem ? `${bytes(h.mem.used)} / ${bytes(h.mem.total)}` : '–', p: h.mem ? pct(h.mem.used, h.mem.total) : 0 },
      { k: 'SSD', v: h.disk ? `${bytes(h.disk.used)} / ${bytes(h.disk.total)}` : '–', p: h.disk ? pct(h.disk.used, h.disk.total) : 0 },
      { k: 'Temperatur', v: h.temp_c == null ? '–' : `${Math.round(h.temp_c)} °C`, p: h.temp_c ? pct(h.temp_c, 85) : 0 },
    ];
    const alerts = (d.alerts || []).map((a) => `
      <a class="notice ${levelClass(a.level)}" href="#/${esc(a.view)}">
        <div><div class="t">${esc(a.title)}</div>${a.detail ? `<div class="d">${esc(a.detail)}</div>` : ''}</div>
        <span class="go">Ansehen</span></a>`).join('');
    const colors = ['#7DD3FC', '#A5B4FC', '#F9A8D4', '#FCD34D', '#C4B5FD', '#86EFAC'];
    const links = (d.links || []).map((l, i) => `
      <a href="${esc(l.url)}" target="_blank" rel="noopener"><span class="badge" style="background:${colors[i % colors.length]}">${esc((l.name || '?')[0])}</span>${esc(l.name)}</a>`).join('');

    return `${head(ts && ts.self && ts.self.name ? `${ts.self.name} · aktualisiert ${ago(d.time)}` : 'Homeserver', 'Übersicht')}
      <div class="stack">
        <div class="banner ${banner.cls}"><div class="icon">${svg(banner.icon, 24)}</div>
          <div><div class="title">${esc(banner.title)}</div><div class="sub">${esc(banner.sub)}</div></div></div>
        <div class="tiles">${tiles.join('')}</div>
        <div class="grid two">
          <div class="card"><h2>Raspberry Pi</h2>
            ${meters.map((m) => `<div class="meter"><div class="kv"><span>${m.k}</span><span class="mono">${esc(m.v)}</span></div>
              <div class="bar"><div class="${m.p > 85 ? 'warn' : ''}" style="width:${m.p.toFixed(0)}%"></div></div></div>`).join('')}
          </div>
          <div class="col">
            <div class="stack" style="gap:8px"><h2 style="margin:0;font-size:15px">Hinweise</h2>${alerts || '<div class="empty">Keine Hinweise.</div>'}</div>
          </div>
        </div>
        ${links ? `<div class="stack" style="gap:8px"><h2 style="margin:0;font-size:15px">Schnellzugriff</h2><div class="links">${links}</div></div>` : ''}
      </div>`;
  },
};

/* =====================================================================
   Dienste
   ===================================================================== */
const svcState = { open: null, logs: {} };

views.dienste = {
  interval: 20000,
  load: () => api('/api/services'),
  render(d) {
    const nUpd = d.services.filter((s) => s.update).length;
    const jobsHtml = Object.values(d.jobs || {}).map((j) => `
      <button class="notice warn" data-action="watch" data-job="${esc(j.id)}" style="text-align:left;width:100%;cursor:pointer">
        <div><div class="t">${esc(j.title)} läuft …</div><div class="d">Antippen für das Protokoll</div></div><span class="go">Ansehen</span></button>`).join('');
    const items = d.services.map((s) => {
      const open = svcState.open === s.name;
      const running = s.state === 'running';
      const dot = !running ? 'error' : s.health === 'unhealthy' ? 'warn' : s.update ? 'warn' : 'ok';
      return `<div class="svc">
        <button class="svc-head" data-action="toggle" data-name="${esc(s.name)}" aria-expanded="${open}">
          <span class="dot big ${dot}"></span>
          <span class="grow"><span class="name">${esc(s.label)}</span><span class="img">${esc(s.image)}</span></span>
          ${s.update ? '<span class="pill warn">Update</span>' : ''}
          ${!s.updatable && !s.self ? '<span class="pill muted">eigener Build</span>' : ''}
          <span class="up">${running ? esc(since(s.started_at)) : esc(s.state)}</span>
        </button>
        ${open ? `<div class="svc-body">
          <div class="row small muted" style="justify-content:flex-start;gap:16px">
            <span>CPU <span class="mono" style="color:var(--text)">${esc(s.cpu || '–')}</span></span>
            <span>RAM <span class="mono" style="color:var(--text)">${esc(s.mem || '–')}</span></span>
            ${s.restart_count ? `<span>Neustarts <span class="mono" style="color:var(--text)">${s.restart_count}</span></span>` : ''}
          </div>
          <pre class="logbox" id="log-${esc(s.name)}">${esc(svcState.logs[s.name] || 'Lade Logs …')}</pre>
          <div class="btn-row">
            <button class="btn sm" data-action="restart" data-name="${esc(s.name)}" data-self="${s.self}">Neustart</button>
            <button class="btn sm" data-action="logs" data-name="${esc(s.name)}" data-label="${esc(s.label)}">Alle Logs</button>
            ${s.update ? `<button class="btn sm warn" data-action="update" data-svc="${esc(s.service)}" data-label="${esc(s.label)}">Update</button>` : ''}
          </div></div>` : ''}
      </div>`;
    }).join('');
    return `${head(`Stack · ${d.services.length} Container`, 'Dienste')}
      <div class="stack">
        <div class="btn-row">
          ${nUpd ? `<button class="btn warn" data-action="update-all">${nUpd} Update${nUpd > 1 ? 's' : ''} installieren</button>` : ''}
          <button class="btn" data-action="check">Nach Updates suchen</button>
        </div>
        <div class="small dim">${d.updates_checked ? `Zuletzt geprüft ${when(d.updates_checked)}` : 'Noch nicht nach Updates gesucht'} · automatisch jede Nacht</div>
        ${jobsHtml}
        ${items || '<div class="empty">Keine Container gefunden.</div>'}
        <div class="small dim">Vor Updates von Nextcloud oder MariaDB wird automatisch ein Datenbank-Dump gezogen. Eigene Builds (Caddy) und das Panel selbst werden hier nicht aktualisiert.</div>
      </div>`;
  },
  after() {
    if (svcState.open) loadSvcLog(svcState.open);
  },
};

async function loadSvcLog(name) {
  try {
    const text = await api(`/api/services/${encodeURIComponent(name)}/logs?tail=15`);
    svcState.logs[name] = text.trim() || '(keine Ausgabe)';
    const box = document.getElementById(`log-${name}`);
    if (box) { box.textContent = svcState.logs[name]; box.scrollTop = box.scrollHeight; }
  } catch (err) {
    const box = document.getElementById(`log-${name}`);
    if (box) box.textContent = err.message;
  }
}

actions.toggle = (el) => {
  svcState.open = svcState.open === el.dataset.name ? null : el.dataset.name;
  rerender();
};
actions.watch = (el) => watchJob({ id: el.dataset.job, title: 'Vorgang' });
actions.check = (el) => runAction(el, () => api('/api/updates/check', { method: 'POST' }));
actions['update-all'] = async (el) => {
  if (!(await confirmBox('Updates installieren', 'Alle verfügbaren Updates werden geladen und die betroffenen Dienste neu gestartet. Vorher wird die Nextcloud-Datenbank gesichert.', 'Installieren', 'warn'))) return;
  runAction(el, () => api('/api/updates/apply', { method: 'POST' }));
};
actions.update = async (el) => {
  if (!(await confirmBox(`${el.dataset.label} aktualisieren`, 'Das neue Image wird geladen und der Dienst kurz neu gestartet.', 'Aktualisieren', 'warn'))) return;
  runAction(el, () => api(`/api/services/${encodeURIComponent(el.dataset.svc)}/update`, { method: 'POST' }));
};
actions.restart = async (el) => {
  const self = el.dataset.self === 'true';
  const ok = await confirmBox('Neu starten?', self ? 'Das Panel startet sich selbst neu und ist ein paar Sekunden nicht erreichbar.' : 'Der Dienst ist für ein paar Sekunden nicht erreichbar.', 'Neu starten');
  if (!ok) return;
  runAction(el, () => api(`/api/services/${encodeURIComponent(el.dataset.name)}/restart`, { method: 'POST' }), 'Neu gestartet');
};
actions.logs = async (el) => {
  openModal(`Logs: ${el.dataset.label}`, '<pre class="logbox tall" id="full-log">Lade …</pre>', [
    { label: 'Neu laden', onClick: () => actions.logs(el) },
  ]);
  try {
    const text = await api(`/api/services/${encodeURIComponent(el.dataset.name)}/logs?tail=400`);
    const box = $('#full-log');
    if (box) { box.textContent = text || '(keine Ausgabe)'; box.scrollTop = box.scrollHeight; }
  } catch (err) { toast(err.message, 'error'); }
};

/* =====================================================================
   Backups
   ===================================================================== */
views.backups = {
  interval: 15000,
  load: () => api('/api/backups'),
  render(d) {
    const s = d.status;
    let banner;
    if (d.running) banner = { cls: 'warn', title: 'Backup läuft gerade', sub: 'Das kann beim ersten Mal länger dauern.' };
    else if (!s) banner = { cls: 'warn', title: 'Noch kein Backup gelaufen', sub: 'Starte das erste Backup mit „Jetzt sichern“.' };
    else if (s.state === 'error') banner = { cls: 'error', title: 'Letztes Backup fehlgeschlagen', sub: `${when(s.finished)} · Schritt: ${s.step}` };
    else if (s.state === 'warning') banner = { cls: 'warn', title: 'Backup mit Warnung', sub: s.warning || '' };
    else banner = { cls: 'ok', title: 'Letztes Backup erfolgreich', sub: `${when(s.finished)} · Dauer ${duration(s.duration_s)}${s.snapshot ? ` · Snapshot ${s.snapshot.slice(0, 8)}` : ''}` };
    const nextTime = (String(d.next || '').match(/(\d{2}:\d{2})/) || [])[1] || '–';

    // 14 Tage
    const byDay = {};
    const rank = { ok: 1, warning: 2, error: 3 };
    for (const h of d.history || []) {
      const t = toDate(h.finished);
      if (!t) continue;
      const k = t.toISOString().slice(0, 10);
      if (!byDay[k] || rank[h.state] > rank[byDay[k]]) byDay[k] = h.state;
    }
    const days = [];
    let okCount = 0, warnCount = 0, errCount = 0;
    for (let i = 13; i >= 0; i--) {
      const t = new Date(Date.now() - i * 86400000);
      const k = t.toISOString().slice(0, 10);
      const st = byDay[k];
      if (st === 'ok') okCount++; else if (st === 'warning') warnCount++; else if (st === 'error') errCount++;
      const label = `${t.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}: ${st === 'ok' ? 'erfolgreich' : st === 'warning' ? 'mit Warnung' : st === 'error' ? 'fehlgeschlagen' : 'kein Backup'}`;
      days.push(`<div class="${st || ''}" title="${label}" aria-label="${label}"></div>`);
    }
    const first = new Date(Date.now() - 13 * 86400000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
    const snaps = [...(d.snapshots || [])].sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, 10);

    return `${head('restic · verschlüsselt · auf dem NAS', 'Backups')}
      <div class="grid two">
        <div class="col">
          <div class="banner ${banner.cls}" style="flex-direction:column;align-items:stretch;gap:12px">
            <div><div class="title">${d.running ? `${svg(ICON.spin, 16).replace('<svg', '<svg class="spin"')} ` : ''}${esc(banner.title)}</div><div class="sub">${esc(banner.sub)}</div></div>
            <div class="stats3">
              <div><div class="k">Neu gesichert</div><div class="v">${s ? bytes(s.data_added_bytes) : '–'}</div></div>
              <div><div class="k">Repository</div><div class="v">${s && s.repo_size_bytes ? bytes(s.repo_size_bytes) : '–'}</div></div>
              <div><div class="k">Nächstes</div><div class="v">${esc(nextTime)}</div></div>
            </div>
          </div>
          <div class="btn-row">
            <button class="btn primary" data-action="backup-run" ${d.running ? 'disabled' : ''}>Jetzt sichern</button>
            <button class="btn" data-action="backup-log">Protokoll</button>
            <button class="btn" data-action="restore-help">Wiederherstellen</button>
          </div>
          <div class="card">
            <div class="card-head"><h2>Letzte 14 Tage</h2><span class="small">${okCount} ok${warnCount ? ` · ${warnCount} Warnung` : ''}${errCount ? ` · ${errCount} Fehler` : ''}</span></div>
            <div class="days">${days.join('')}</div>
            <div class="row small dim"><span>${first}</span><span>heute</span></div>
          </div>
          ${pcCopyCard(d)}
          ${d.offsite ? '' : d.pc_copy_enabled
            ? '<div class="small dim">Alle Kopien liegen im selben Haus. Gegen Brand oder Diebstahl hilft nur eine Kopie an einem anderen Ort.</div>'
            : `<div class="notice warn"><div><div class="t">Zweite Kopie fehlt</div><div class="d">Vaultwarden, Datenbank und Configs liegen nur auf dem NAS.</div></div></div>`}
        </div>
        <div class="col">
          <div class="card">
            <h2>Was gesichert wird</h2>
            <div class="stack divided" style="gap:8px">
              <div><div>Vaultwarden</div><div class="small muted">SQLite-Backup, auf Fehler geprüft</div></div>
              <div><div>Nextcloud-Datenbank</div><div class="small muted">vollständiger Dump</div></div>
              <div><div>Nextcloud-Dateien</div><div class="small muted">vom NAS, nur Änderungen</div></div>
              <div><div>Configs (~/docker)</div><div class="small muted">Compose, Caddy, Pi-hole, Panel, .env</div></div>
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h2>Snapshots</h2><span class="small">7 täglich · 4 wöchentlich · 6 monatlich</span></div>
            <div class="stack divided" style="gap:6px">
              ${snaps.map((x) => `<div class="row small"><span>${esc(when(x.time))}</span><span class="mono muted">${esc(x.short_id || (x.id || '').slice(0, 8))}</span>
                <span class="mono">${x.summary && x.summary.data_added != null ? `+${bytes(x.summary.data_added)}` : ''}</span></div>`).join('') || '<div class="empty">Noch keine Snapshots.</div>'}
            </div>
          </div>
          <div class="small dim">Sonntags prüft das Backup zusätzlich eine Stichprobe von 5 % der gesicherten Daten.</div>
        </div>
      </div>`;
  },
};
function pcCopyCard(d) {
  if (!d.pc_copy_enabled) return '';
  const pc = d.pc_copy;
  if (!pc) {
    return `<div class="card"><div class="card-head"><h2>Kopie auf dem PC</h2><span class="small"><span class="dot warn"></span> wartet</span></div>
      <div class="small muted">Der PC hat sich noch nicht gemeldet. Die Kopie läuft täglich um 12:30 und nach der Anmeldung.</div></div>`;
  }
  const maxAge = 72 * 3600;
  const fresh = pc.last_success && (Date.now() / 1000 - pc.last_success) < maxAge;
  const dot = pc.state === 'error' || !fresh ? 'warn' : 'ok';
  const lastState = pc.state === 'ok' ? 'erfolgreich' : pc.state === 'skipped' ? 'übersprungen' : 'fehlgeschlagen';
  return `<div class="card">
    <div class="card-head"><h2>Kopie auf dem PC</h2><span class="small"><span class="dot ${dot}"></span> ${esc(pc.computer || '')}</span></div>
    <div class="kv"><span>Zuletzt aktuell</span><span>${pc.last_success ? esc(when(pc.last_success)) : 'noch nie'}</span></div>
    <div class="kv"><span>Letzter Lauf</span><span>${esc(when(pc.received))} · ${lastState}</span></div>
    ${pc.target_bytes != null ? `<div class="kv"><span>Größe der Kopie</span><span>${bytes(pc.target_bytes)}</span></div>` : ''}
    ${pc.free_bytes != null ? `<div class="kv"><span>Frei auf dem PC-Laufwerk</span><span>${bytes(pc.free_bytes)}</span></div>` : ''}
    ${pc.state !== 'ok' && pc.message ? `<div class="small" style="color:var(--warn-text)">${esc(pc.message)}</div>` : ''}
  </div>`;
}
actions['backup-run'] = async (el) => {
  if (!(await confirmBox('Backup starten', 'Das Backup läuft im Hintergrund. Den Fortschritt siehst du hier und im Protokoll.', 'Jetzt sichern'))) return;
  runAction(el, () => api('/api/backups/run', { method: 'POST' }), 'Backup gestartet');
};
actions['backup-log'] = async () => {
  openModal('Backup-Protokoll', '<pre class="logbox tall" id="blog">Lade …</pre>', []);
  try {
    const text = await api('/api/backups/log');
    const box = $('#blog');
    if (box) { box.textContent = text; box.scrollTop = box.scrollHeight; }
  } catch (err) { toast(err.message, 'error'); }
};
actions['restore-help'] = () => {
  const r = 'sudo restic -r /mnt/nas/backups/restic --password-file /root/.config/restic/password';
  openModal('Wiederherstellen', `
    <p style="margin:0" class="small muted">Wiederherstellen ist bewusst ein Schritt im Terminal, damit nichts aus Versehen überschrieben wird. Die Daten landen erst in einem eigenen Ordner.</p>
    <div class="small">Snapshots anzeigen:</div><pre class="logbox">${esc(r)} snapshots</pre>
    <div class="small">Vaultwarden aus dem letzten Snapshot nach /tmp/restore holen:</div>
    <pre class="logbox">${esc(r)} restore latest --target /tmp/restore --include /var/backups/homeserver-staging/vaultwarden</pre>
    <div class="small">Nextcloud-Datenbank-Dump holen:</div>
    <pre class="logbox">${esc(r)} restore latest --target /tmp/restore --include /var/backups/homeserver-staging/nextcloud_db.sql</pre>`,
  [{ label: 'Terminal öffnen', cls: 'primary', onClick: () => { closeModal(); location.hash = '#/terminal'; } }]);
};

/* =====================================================================
   Pi-hole
   ===================================================================== */
const listName = (l) => {
  if (l.comment) return l.comment;
  try { const u = new URL(l.address); return u.hostname + (u.pathname.length > 1 ? u.pathname.split('/').slice(-1)[0].replace(/^/, ' · ') : ''); } catch { return l.address; }
};

views.pihole = {
  interval: 30000,
  load: () => api('/api/pihole'),
  render(d) {
    if (d.error) {
      return `${head('Pi-hole', 'Pi-hole')}<div class="notice error"><div><div class="t">Pi-hole nicht erreichbar</div><div class="d">${esc(d.error)}</div></div></div>`;
    }
    const s = d.summary;
    const paused = d.blocking && !d.blocking.enabled;
    const devices = (d.devices || []).map((x) => `
      <div class="row">
        <div style="min-width:0"><div style="font-weight:500">${esc(x.name)}</div><div class="small muted">${esc(x.ip)}${x.online ? '' : ' · offline'}</div></div>
        <button class="switch" role="switch" aria-checked="${x.filtered}" aria-label="Filter für ${esc(x.name)}" data-action="device" data-ip="${esc(x.ip)}" data-name="${esc(x.name)}" data-filtered="${x.filtered}"></button>
      </div>`).join('');
    const lists = (d.lists || []).map((l) => `
      <div class="row">
        <div style="min-width:0"><div style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(listName(l))}</div>
          <div class="small muted">${num(l.number)} Domains · ${esc(when(l.updated))}${l.enabled ? '' : ' · deaktiviert'}</div></div>
        <div class="row" style="gap:10px;flex-shrink:0">
          ${l.delta == null ? '' : `<span class="mono small ${l.delta >= 0 ? 'delta-plus' : 'delta-minus'}">${l.delta >= 0 ? '+' : '−'}${num(Math.abs(l.delta))}</span>`}
          <button class="btn sm" data-action="list-del" data-address="${esc(l.address)}" aria-label="Liste entfernen">Entfernen</button>
        </div>
      </div>`).join('');
    const recs = (d.recommended || []).map((r) => `
      <div class="row">
        <div style="min-width:0"><div style="font-weight:500">${esc(r.name)}</div><div class="small muted">${esc(r.note)}</div></div>
        <button class="btn sm ${r.added ? 'ghost-ok' : ''}" ${r.added ? 'disabled' : ''} data-action="list-add" data-address="${esc(r.address)}" data-name="${esc(r.name)}">${r.added ? 'Abonniert' : 'Hinzufügen'}</button>
      </div>`).join('');
    const blocked = (d.blocked || []).map((b) => `
      <div class="row">
        <div style="min-width:0"><div class="domain">${esc(b.domain)}</div>
          <div class="small muted">${[b.client, b.last ? ago(b.last) : '', b.count ? `${b.count}×` : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
        <button class="btn sm" data-action="allow" data-domain="${esc(b.domain)}">Erlauben</button>
      </div>`).join('');

    return `${head('Filtert die Geräte im Tailnet', 'Pi-hole')}
      <div class="stack">
        ${paused ? `<div class="notice warn"><div><div class="t">Filter pausiert</div><div class="d">${d.blocking.timer ? `noch ${Math.ceil(d.blocking.timer / 60)} min` : 'bis zum Einschalten'}</div></div>
          <button class="btn sm warn" data-action="blocking-on">Wieder einschalten</button></div>` : ''}
        <div class="tiles">
          <div class="tile"><div class="label">Anfragen heute</div><div class="value sm">${num(s.queries)}</div></div>
          <div class="tile"><div class="label">Blockiert</div><div class="value sm">${s.percent.toLocaleString('de-DE')} %</div></div>
          <div class="tile"><div class="label">Domains auf Listen</div><div class="value sm">${num(s.domains)}</div></div>
        </div>
        <div class="grid two">
          <div class="col">
            <div class="card">
              <h2>Gefilterte Geräte</h2>
              <div class="stack divided" style="gap:10px">${devices || '<div class="empty">Keine Tailscale-Geräte gefunden.</div>'}</div>
              ${d.clients_error ? `<div class="small" style="color:var(--warn-text)">${esc(d.clients_error)}</div>` : ''}
              <div class="small dim">Gefiltert werden nur Geräte, die Pi-hole als DNS nutzen, also deine Geräte im Tailnet. Alle anderen im Haus nutzen weiter den Router.</div>
              ${paused ? '' : '<button class="btn sm" data-action="pause">Filter 5 Minuten pausieren (alle Geräte)</button>'}
            </div>
            <div class="card">
              <div class="card-head"><h2>Zuletzt blockiert</h2><span class="small">Seite kaputt? Hier erlauben</span></div>
              <div class="stack divided" style="gap:8px">${blocked || '<div class="empty">Noch nichts blockiert.</div>'}</div>
            </div>
          </div>
          <div class="col">
            <div class="card">
              <div class="card-head"><h2>Abonnierte Listen</h2><span class="small">${s.gravity_updated ? `aktualisiert ${esc(when(s.gravity_updated))}` : ''}</span></div>
              <div class="stack divided" style="gap:10px">${lists || '<div class="empty">Keine Listen abonniert.</div>'}</div>
              ${d.gravity_job ? `<button class="btn sm" data-action="watch" data-job="${esc(d.gravity_job.id)}">Aktualisierung läuft …</button>`
                : '<button class="btn sm primary" data-action="gravity">Listen jetzt aktualisieren</button>'}
              <div class="small dim">Pi-hole lädt die Listen zusätzlich jeden Sonntagmorgen automatisch neu. Die Zahl neben der Liste zeigt, wie viele Domains sich beim letzten Update verändert haben.</div>
            </div>
            <div class="card">
              <h2>Empfohlene Listen</h2>
              <div class="stack divided" style="gap:10px">${recs}</div>
              <form class="stack" style="gap:8px" data-form="custom-list">
                <label class="small muted" for="custom-list">Eigene Liste (Adresse)</label>
                <div class="row"><input class="input" id="custom-list" type="url" placeholder="https://…" required>
                <button class="btn sm" type="submit">Hinzufügen</button></div>
              </form>
            </div>
          </div>
        </div>
      </div>`;
  },
  after() {
    const f = document.querySelector('[data-form="custom-list"]');
    if (f) f.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#custom-list');
      const address = input.value.trim();
      input.blur();
      runAction(f.querySelector('button'), () => api('/api/pihole/lists', { method: 'POST', body: { address, comment: '' } }));
    });
  },
};
actions.device = (el) => {
  const filtered = el.dataset.filtered !== 'true';
  el.setAttribute('aria-checked', String(filtered));
  runAction(el, () => api('/api/pihole/device', { method: 'POST', body: { ip: el.dataset.ip, name: el.dataset.name, filtered } }),
    filtered ? `${el.dataset.name} wird gefiltert` : `${el.dataset.name} wird nicht mehr gefiltert`);
};
actions.pause = (el) => runAction(el, () => api('/api/pihole/blocking', { method: 'POST', body: { enabled: false, seconds: 300 } }), 'Filter für 5 Minuten pausiert');
actions['blocking-on'] = (el) => runAction(el, () => api('/api/pihole/blocking', { method: 'POST', body: { enabled: true } }), 'Filter wieder aktiv');
actions.gravity = (el) => runAction(el, () => api('/api/pihole/gravity', { method: 'POST' }));
actions['list-add'] = async (el) => {
  if (!(await confirmBox(`${el.dataset.name} abonnieren`, 'Die Liste wird hinzugefügt und Pi-hole lädt danach alle Listen neu. Das dauert ein paar Minuten.', 'Hinzufügen'))) return;
  runAction(el, () => api('/api/pihole/lists', { method: 'POST', body: { address: el.dataset.address, comment: el.dataset.name } }));
};
actions['list-del'] = async (el) => {
  if (!(await confirmBox('Liste entfernen?', el.dataset.address, 'Entfernen', 'danger'))) return;
  await runAction(el, () => api(`/api/pihole/lists?address=${encodeURIComponent(el.dataset.address)}`, { method: 'DELETE' }), 'Liste entfernt. Wirkt nach dem nächsten Listen-Update.');
};
actions.allow = async (el) => {
  if (!(await confirmBox('Domain erlauben?', `${el.dataset.domain} wird ab sofort nicht mehr blockiert.`, 'Erlauben'))) return;
  runAction(el, () => api('/api/pihole/allow', { method: 'POST', body: { domain: el.dataset.domain } }), `${el.dataset.domain} erlaubt`);
};

/* =====================================================================
   System
   ===================================================================== */
views.system = {
  interval: 20000,
  load: async () => {
    const d = await api('/api/system');
    if (d.host && d.host.error) {
      try { d.pub = await api('/api/system/pubkey'); } catch { /* egal */ }
    }
    return d;
  },
  render(d) {
    const h = d.host || {};
    const nas = h.nas || {};
    const apt = d.apt;
    const ts = d.tailscale;
    const nasLink = (d.links || []).find((l) => /nas/i.test(l.name));
    const hostErr = h.error ? `<div class="notice error"><div style="min-width:0"><div class="t">Pi per SSH nicht erreichbar</div>
        <div class="d">${esc(h.error)}</div>
        ${d.pub ? `<div class="d" style="margin-top:8px">Einmal auf dem Pi ausführen, damit das Panel sich verbinden darf:</div><pre class="logbox" style="margin-top:6px">echo '${esc(d.pub.pubkey)}' >> ~/.ssh/authorized_keys</pre>` : ''}
      </div></div>` : '';
    const uptime = h.uptime_s ? since(Date.now() - h.uptime_s * 1000) : '–';
    return `${head('Pi, NAS und Netzwerk', 'System')}
      <div class="stack">
        ${hostErr}
        <div class="grid two">
          <div class="col">
            <div class="card">
              <div class="card-head"><h2>Raspberry Pi</h2><span class="small">läuft seit ${esc(uptime)}</span></div>
              <div class="kv"><span>Stromversorgung</span><span>${h.throttled == null ? '–' : h.throttled === '0x0' ? 'in Ordnung' : `auffällig (${esc(h.throttled)})`}</span></div>
              <div class="kv"><span>Temperatur</span><span>${h.temp_c == null ? '–' : `${Math.round(h.temp_c)} °C`}</span></div>
              <div class="kv"><span>Betriebssystem</span><span>${esc(h.os || '–')}</span></div>
              <div class="kv"><span>Kernel</span><span class="mono small">${esc(h.kernel || '–')}</span></div>
              <div class="notice wrap ${apt && apt.upgradable ? 'warn' : ''}" style="padding:10px 12px">
                <div><div class="t" style="font-size:13px">${apt ? (apt.upgradable ? `${apt.upgradable} Systemupdates` : 'System ist aktuell') : 'Updatestatus unbekannt'}</div>
                  <div class="d">${apt ? `${apt.security ? `davon ${apt.security} Sicherheitsupdates · ` : ''}Paketlisten ${esc(when(apt.lists_updated))}` : ''}</div></div>
                <div class="row" style="gap:6px;flex-shrink:0">
                  <button class="btn sm" data-action="apt-check">Suchen</button>
                  ${apt && apt.upgradable ? '<button class="btn sm warn" data-action="apt-upgrade">Installieren</button>' : ''}
                </div>
              </div>
            </div>
            <div class="card">
              <div class="card-head"><h2>Terminal</h2><span class="small">Shell als ${esc(d.host_user || "")}</span></div>
              <div class="small muted">Für alles, was das Panel nicht direkt kann. Funktioniert auch am Handy, mit Zusatztasten für Esc, Tab und Strg.</div>
              <a class="btn primary" href="#/terminal">${svg(ICON.terminal, 18)} Terminal öffnen</a>
            </div>
            <div class="btn-row">
              <button class="btn" data-action="power" data-power="reboot">Pi neu starten</button>
              <button class="btn danger" data-action="power" data-power="poweroff">Herunterfahren</button>
            </div>
            <button class="btn" data-action="logout">Vom Panel abmelden</button>
          </div>
          <div class="col">
            <div class="card">
              <div class="card-head"><h2>${esc(d.nas_name || 'NAS')}</h2><span class="small" style="color:${nas.mounted ? 'var(--ok)' : 'var(--err)'}">${nas.mounted ? 'eingebunden' : 'nicht erreichbar'}</span></div>
              ${nas.mounted ? `<div class="meter"><div class="kv"><span>Belegt</span><span class="mono">${bytes(nas.used)} / ${bytes(nas.size)}</span></div>
                <div class="bar"><div style="width:${pct(nas.used, nas.size).toFixed(0)}%"></div></div></div>
                <div class="kv"><span>Frei</span><span>${bytes(nas.avail)}</span></div>` : '<div class="small muted">/mnt/nas ist nicht eingebunden. Läuft das NAS?</div>'}
              ${d.nas_note ? `<div class="small" style="color:var(--warn-text)">${esc(d.nas_note)}</div>` : ''}
              ${nasLink ? `<a class="btn sm" href="${esc(nasLink.url)}" target="_blank" rel="noopener">NAS-Oberfläche öffnen</a>` : ''}
            </div>
            <div class="card">
              <div class="card-head"><h2>Tailscale</h2><span class="small" style="color:${ts && ts.online ? 'var(--ok)' : 'var(--warn)'}">${ts ? (ts.online ? 'verbunden' : 'getrennt') : 'unbekannt'}</span></div>
              ${ts ? `<div class="kv"><span>Dieser Pi</span><span class="mono small">${esc(ts.self.ip || '–')}</span></div>
                <div class="stack divided" style="gap:8px">${ts.devices.map((x) => `<div class="row small"><span><span class="dot ${x.online ? 'ok' : ''}"></span> ${esc(x.name)}</span><span class="mono muted">${esc(x.ip)}</span></div>`).join('')}</div>` : '<div class="small muted">Kein Status verfügbar.</div>'}
            </div>
          </div>
        </div>
      </div>`;
  },
};
actions['apt-check'] = (el) => runAction(el, () => api('/api/system/apt', { method: 'POST' }));
actions['apt-upgrade'] = async (el) => {
  if (!(await confirmBox('Systemupdates installieren', 'Die Updates werden mit apt installiert. Das kann einige Minuten dauern. Die Dienste laufen dabei weiter.', 'Installieren', 'warn'))) return;
  runAction(el, () => api('/api/system/apt?upgrade=true', { method: 'POST' }));
};
actions.power = async (el) => {
  const reboot = el.dataset.power === 'reboot';
  const ok = await confirmBox(reboot ? 'Pi neu starten?' : 'Pi herunterfahren?',
    reboot ? 'Alle Dienste sind für ein bis zwei Minuten nicht erreichbar.' : 'Der Pi geht aus. Wieder einschalten geht nur direkt am Gerät (Stecker ziehen und wieder einstecken).',
    reboot ? 'Neu starten' : 'Herunterfahren', 'danger');
  if (!ok) return;
  runAction(el, () => api('/api/system/power', { method: 'POST', body: { action: el.dataset.power, confirm: true } }), reboot ? 'Pi startet neu …' : 'Pi fährt herunter …');
};

/* =====================================================================
   Terminal
   ===================================================================== */
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error(`${src} nicht ladbar`));
    document.head.append(s);
  });
}
function loadCss(href) {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = href;
  document.head.append(l);
}

views.terminal = {
  render() {
    const keys = [['Esc', '\x1b'], ['Tab', '\t'], ['Strg+C', '\x03'], ['Strg+D', '\x04'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C'], ['|', '|'], ['/', '/'], ['~', '~'], ['-', '-']];
    return `<div class="page-head"><div><div class="eyebrow">Shell auf dem Server</div><h1>Terminal</h1></div>
        <div class="head-actions"><button class="btn sm" data-action="term-reconnect">Neu verbinden</button></div></div>
      <div class="term-wrap">
        <div class="term" id="term"></div>
        <div class="keys">${keys.map(([l, seq]) => `<button type="button" data-key="${esc(seq)}">${esc(l)}</button>`).join('')}</div>
      </div>`;
  },
  async after() {
    loadCss('/vendor/xterm.css');
    try {
      await loadScript('/vendor/xterm.js');
      await loadScript('/vendor/addon-fit.js');
    } catch (err) {
      $('#term').innerHTML = `<div class="notice error"><div><div class="t">Terminal-Bibliothek fehlt</div><div class="d">${esc(err.message)}</div></div></div>`;
      return;
    }
    startTerminal();
  },
};

let termCtx = null;
function startTerminal() {
  if (termCtx) termCtx.dispose();
  const el = $('#term');
  if (!el) return;
  el.innerHTML = '';
  const term = new window.Terminal({
    cursorBlink: true, fontSize: window.innerWidth < 600 ? 12 : 14, fontFamily: 'JetBrains Mono, ui-monospace, Menlo, monospace',
    theme: { background: '#000000', foreground: '#E6E9EE', cursor: '#7DD3FC' }, scrollback: 5000,
  });
  const fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(el);
  fit.fit();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/api/terminal?cols=${term.cols}&rows=${term.rows}`);
  ws.binaryType = 'arraybuffer';
  const send = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  ws.onmessage = (ev) => {
    if (typeof ev.data === 'string') {
      try { const m = JSON.parse(ev.data); if (m.type === 'error') term.write(`\r\n\x1b[31m${m.message}\x1b[0m\r\n`); } catch { term.write(ev.data); }
    } else term.write(new Uint8Array(ev.data));
  };
  ws.onclose = () => term.write('\r\n\x1b[33m[Verbindung beendet – „Neu verbinden“ antippen]\x1b[0m\r\n');
  const dataSub = term.onData((data) => send({ type: 'input', data }));
  const ro = new ResizeObserver(() => { try { fit.fit(); send({ type: 'resize', cols: term.cols, rows: term.rows }); } catch { /* ignorieren */ } });
  ro.observe(el);
  const keyHandler = (e) => {
    const b = e.target.closest('[data-key]');
    if (!b) return;
    e.preventDefault();
    send({ type: 'input', data: b.dataset.key });
    term.focus();
  };
  $('#view').addEventListener('click', keyHandler);
  term.focus();
  termCtx = {
    dispose() {
      ro.disconnect(); dataSub.dispose(); $('#view').removeEventListener('click', keyHandler);
      try { ws.close(); } catch { /* egal */ }
      term.dispose(); termCtx = null;
    },
  };
  cleanup = () => { if (termCtx) termCtx.dispose(); };
}
actions['term-reconnect'] = () => startTerminal();

/* =====================================================================
   Anmeldung und Start
   ===================================================================== */
function showLogin() {
  $('#login').hidden = false;
  $('#app').hidden = true;
  if (timer) { clearInterval(timer); timer = null; }
  setTimeout(() => $('#login-pw').focus(), 50);
}
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  $('#login-error').textContent = '';
  try {
    await api('/api/login', { method: 'POST', body: { password: $('#login-pw').value } });
    $('#login-pw').value = '';
    $('#login').hidden = true;
    $('#app').hidden = false;
    route();
  } catch (err) {
    $('#login-error').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});
async function logout() {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  showLogin();
}
$('#logout').addEventListener('click', logout);
actions.logout = logout;

window.addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden) rerender(); });

(async () => {
  try {
    const me = await api('/api/me');
    if (!me.auth) { showLogin(); return; }
    route();
  } catch {
    showLogin();
  }
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
