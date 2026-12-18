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

/* Symbole für Schnellzugriff und Dienste (eigene, vereinfachte Zeichnungen) */
const BRAND = {
  nextcloud: { color: '#0082C9', body:
    '<circle cx="12" cy="12" r="4.3" stroke-width="2.4"/><circle cx="3.9" cy="12" r="2.2" stroke-width="1.8"/><circle cx="20.1" cy="12" r="2.2" stroke-width="1.8"/>' },
  vault: { color: '#2F7BFF', body:
    '<path d="M4.5 3.5h15v8c0 4.6-3.4 7.6-7.5 9.5-4.1-1.9-7.5-4.9-7.5-9.5z" stroke-width="1.8"/>' +
    '<path d="M12 6.5h4.5v5c0 2.6-1.8 4.6-4.5 6z" fill="currentColor" stroke="none"/>' },
  blackhole: { color: '#B57BFF', body:
    '<circle cx="12" cy="12" r="11" fill="url(#bh-glow)" stroke="none"/>' +
    '<path d="M14.20 12.00 L14.40 12.51 L14.45 13.09 L14.34 13.70 L14.07 14.30 L13.65 14.86 L13.08 15.32 L12.39 15.66 L11.59 15.85 L10.74 15.86 L9.88 15.68 L9.04 15.29 L8.27 14.71 L7.62 13.95 L7.14 13.03 L6.85 12.00 L6.79 10.89 L6.98 9.76 L7.41 8.66 L8.09 7.65 L8.99 6.79 L10.09 6.11 L11.33 5.67 L12.68 5.50 L14.07 5.63 L15.43 6.05 L16.71 6.77 L17.83 7.77 L18.73 9.00 L19.37 10.43 L19.70 12.00 L19.70 13.64 L19.34 15.27 L18.63 16.82 L17.59 18.21 L16.26 19.38 L14.68 20.26 L12.92 20.80 L11.06 20.96 L9.17 20.72 L7.34 20.08 L5.65 19.05 L4.19 17.67 L3.04 15.99 L2.25 14.07 L1.87 12.00 L1.94 9.86 L2.46 7.75 L3.42 5.77" stroke-width="1.8"/>' +
    '<path d="M9.80 12.00 L9.60 11.49 L9.55 10.91 L9.66 10.30 L9.93 9.70 L10.35 9.14 L10.92 8.68 L11.61 8.34 L12.41 8.15 L13.26 8.14 L14.12 8.32 L14.96 8.71 L15.73 9.29 L16.38 10.05 L16.86 10.97 L17.15 12.00 L17.21 13.11 L17.02 14.24 L16.59 15.34 L15.91 16.35 L15.01 17.21 L13.91 17.89 L12.67 18.33 L11.32 18.50 L9.93 18.37 L8.57 17.95 L7.29 17.23 L6.17 16.23 L5.27 15.00 L4.63 13.57 L4.30 12.00 L4.30 10.36 L4.66 8.73 L5.37 7.18 L6.41 5.79 L7.74 4.62 L9.32 3.74 L11.08 3.20 L12.94 3.04 L14.83 3.28 L16.66 3.92 L18.35 4.95 L19.81 6.33 L20.96 8.01 L21.75 9.93 L22.13 12.00 L22.06 14.14 L21.54 16.25 L20.58 18.23" stroke-width="1.8" opacity="0.8"/>' +
    '<circle cx="12" cy="12" r="2.6" fill="#000" stroke="#D9B8FF" stroke-width="0.8"/>' },
  disk: { color: '#A9B4C4', body:
    '<rect x="4" y="2.5" width="16" height="19" rx="2.2" stroke-width="1.6"/><circle cx="12" cy="10" r="4.6" stroke-width="1.4"/>' +
    '<circle cx="12" cy="10" r="1.1" fill="currentColor" stroke="none"/><path d="M15.8 17.8l-3.2-6.6" stroke-width="1.5"/>' +
    '<circle cx="15.8" cy="17.8" r="1" fill="currentColor" stroke="none"/><path d="M6.5 18.5h2.5" stroke-width="1.4"/>' },
  gauge: { color: '#4C9BFF', body:
    '<path d="M4.6 17.5a8.5 8.5 0 1 1 14.8 0" stroke-width="1.8"/><path d="M12 13.2l4.2-4.6" stroke-width="2"/>' +
    '<circle cx="12" cy="13.5" r="1.6" fill="currentColor" stroke="none"/><path d="M7.2 9.2l.9.7M12 5.6v1.1M16.8 9.2l-.9.7" stroke-width="1.4"/>' },
  database: { color: '#C9A27E', body:
    '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" stroke-width="1.7"/><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13" stroke-width="1.7"/>' +
    '<path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" stroke-width="1.5"/>' },
  stack: { color: '#E5483B', body:
    '<path d="M12 3.5l8.5 4-8.5 4-8.5-4z" stroke-width="1.7"/><path d="M3.5 12l8.5 4 8.5-4" stroke-width="1.7"/><path d="M3.5 16.5l8.5 4 8.5-4" stroke-width="1.7"/>' },
  lock: { color: '#2FBF71', body:
    '<rect x="4.5" y="10.5" width="15" height="10.5" rx="2.2" stroke-width="1.8"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" stroke-width="1.8"/>' +
    '<circle cx="12" cy="15.3" r="1.4" fill="currentColor" stroke="none"/><path d="M12 16.5v1.8" stroke-width="1.6"/>' },
  couch: { color: '#E8484A', body:
    '<path d="M6 11V8a2.5 2.5 0 0 1 2.5-2.5h7A2.5 2.5 0 0 1 18 8v3" stroke-width="1.7"/>' +
    '<path d="M3.5 12.5a2 2 0 0 1 4 0v1.5h9v-1.5a2 2 0 0 1 4 0V18h-17z" stroke-width="1.7"/><path d="M5.5 18v2M18.5 18v2" stroke-width="1.7"/>' },
  box: { color: '#8B95A3', body: ICON.box },
};
const BRAND_DEFS = '<defs><radialGradient id="bh-glow"><stop offset="0.15" stop-color="#7C3AED" stop-opacity="0.7"/><stop offset="1" stop-color="#7C3AED" stop-opacity="0"/></radialGradient></defs>';
/* Reihenfolge zählt: Datenbank und Redis vor Nextcloud, sonst bekäme nextcloud_db das Nextcloud-Symbol */
const BRAND_RULES = [
  [/mariadb|mysql|postgres/i, 'database'],
  [/redis|valkey/i, 'stack'],
  [/nextcloud/i, 'nextcloud'],
  [/vault|bitwarden/i, 'vault'],
  [/pi-?hole/i, 'blackhole'],
  [/caddy|traefik|nginx/i, 'lock'],
  [/couch/i, 'couch'],
  [/\bnas\b|synology|diskstation|truenas|openmediavault|\bomv\b/i, 'disk'],
  [/cockpit|:9090\b/i, 'gauge'],
];
const brandFor = (...texts) => {
  const hit = BRAND_RULES.find(([re]) => texts.some((t) => re.test(t || '')));
  return hit ? BRAND[hit[1]] : null;
};
const brandSvg = (b, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BRAND_DEFS}${b.body}</svg>`;
const BADGE_COLORS = ['#1A8CFF', '#A5B4FC', '#F9A8D4', '#FCD34D', '#C4B5FD', '#86EFAC'];
function linkBadge(l, i) {
  const hit = brandFor(l.name, l.url);
  const color = hit ? hit.color : BADGE_COLORS[i % BADGE_COLORS.length];
  const inner = hit ? brandSvg(hit, 26) : esc((l.name || '?')[0].toUpperCase());
  return `<span class="badge" style="--c:${color}">${inner}</span>`;
}
/* Dienst: Symbol mit Statuspunkt in der Ecke; das Panel selbst bekommt das Himbeer-Logo */
function serviceBadge(s, dot) {
  const inner = s.self ? '<span class="logo-mask"></span>' : brandSvg(brandFor(s.service, s.image) || BRAND.box, 22);
  const color = s.self ? 'var(--accent)' : (brandFor(s.service, s.image) || BRAND.box).color;
  return `<span class="svc-badge" style="--c:${color}">${inner}<span class="dot ${dot}"></span></span>`;
}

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
  if (!res.ok) {
    const err = new Error((data && data.error) || `Fehler ${res.status}`);
    if (data && data.job) err.job = data.job; // 409: ein anderer Vorgang läuft schon
    throw err;
  }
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
/* ---------- Vorgänge (Jobs) ----------
   Ein Vorgang wird weiter verfolgt, auch wenn sein Fenster zu ist („im Hintergrund“):
   oben auf jeder Seite steht dann ein Hinweis, passende Knöpfe sind gesperrt, und am Ende
   kommt eine Meldung. Der Server lässt Vorgänge derselben Gruppe ohnehin nur einzeln laufen. */
let activeJobs = [];
const watchers = new Map();
const jobGroup = (kind) => (/^(update|git|apt)/.test(kind || '') ? 'system' : kind);
const busyJob = (group = 'system') => activeJobs.find((j) => jobGroup(j.kind) === group) || null;
const busyAttr = (group = 'system') => {
  const j = busyJob(group);
  return j ? `disabled title="${esc(`Es läuft gerade: ${j.title}`)}"` : '';
};
function jobStrip() {
  return activeJobs.map((j) => `<button class="notice warn job-strip" data-action="watch" data-job="${esc(j.id)}" data-title="${esc(j.title)}">
      <div class="row" style="gap:10px;justify-content:flex-start">${svg(ICON.spin, 16).replace('<svg', '<svg class="spin"')}<div class="t">${esc(j.title)} läuft …</div></div>
      <span class="go">Ansehen</span></button>`).join('');
}
function pollJob(id, w) {
  const tick = async () => {
    let j;
    try {
      j = await api(`/api/jobs/${encodeURIComponent(id)}`);
    } catch (err) {
      // Unbekannt (z. B. Panel neu gestartet) oder abgemeldet: nicht weiter verfolgen
      if (/Unbekannter Vorgang|anmelden/.test(err.message)) { watchers.delete(id); rerender(); return; }
      setTimeout(tick, 4000); // Panel startet gerade neu o. Ä.: leise weiter versuchen
      return;
    }
    w.last = j;
    const log = $('#job-log');
    const shown = w.visible && log && log.dataset.job === id && !$('#modal').hidden;
    if (shown) {
      $('#modal-title').textContent = j.title;
      const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
      log.textContent = j.log.join('\n');
      if (atEnd) log.scrollTop = log.scrollHeight;
    }
    if (j.state === 'running') {
      setTimeout(tick, w.visible ? 1500 : 4000);
      return;
    }
    watchers.delete(id);
    if (shown) {
      const st = $('#job-state');
      if (st) st.textContent = j.state === 'ok' ? `Fertig: ${j.result || ''}` : 'Fehlgeschlagen, siehe Protokoll';
      $('#modal-actions').innerHTML = '';
    }
    toast(j.state === 'ok' ? (j.result || `${j.title}: fertig`) : `${j.title}: fehlgeschlagen`, j.state === 'ok' ? 'ok' : 'error');
    if (w.onDone) w.onDone(j);
    rerender();
  };
  tick();
}
/* Im Hintergrund verfolgen, ohne Fenster (z. B. nach dem Neuladen der Seite) */
function trackJob(job, onDone) {
  let w = watchers.get(job.id);
  if (!w) {
    w = { visible: false, onDone };
    watchers.set(job.id, w);
    pollJob(job.id, w);
  } else if (onDone) w.onDone = onDone;
  return w;
}
function watchJob(job, onDone) {
  const w = trackJob(job, onDone);
  w.visible = true;
  const log = w.last ? w.last.log.join('\n') : '';
  openModal(job.title || 'Vorgang', `<p class="small muted" id="job-state">Läuft …</p><pre class="logbox tall" id="job-log" data-job="${esc(job.id)}">${esc(log)}</pre>`, [
    { label: 'Im Hintergrund weiterlaufen lassen', onClick: () => closeModal() },
  ]);
  modalOnClose = () => { w.visible = false; rerender(); };
  const el = $('#job-log');
  if (el) el.scrollTop = el.scrollHeight;
}
/* Läuft schon etwas Unvereinbares, zeigt der Server es mit (409): dann dieses Fenster öffnen */
function jobError(err) {
  toast(err.message, 'error');
  if (err.job) watchJob(err.job);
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
    jobError(err);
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
    const [data, act] = await Promise.all([
      view.load ? view.load() : null,
      api('/api/jobs/active').catch(() => activeJobs),
    ]);
    activeJobs = Array.isArray(act) ? act : [];
    for (const j of activeJobs) trackJob(j);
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

/* Klicks (data-action), Auswahlfelder (data-change) und Formulare (data-form)
   in der Seite und im Dialog verteilen */
const actions = {};
const changes = {};
const forms = {};
for (const root of [$('#view'), $('#modal-body')]) {
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || !root.contains(el)) return;
    const fn = actions[el.dataset.action];
    if (fn) { e.preventDefault(); fn(el, e); }
  });
  root.addEventListener('change', (e) => {
    const el = e.target.closest('[data-change]');
    if (!el || !root.contains(el)) return;
    const fn = changes[el.dataset.change];
    if (fn) fn(el, e);
  });
  root.addEventListener('submit', (e) => {
    const fn = forms[e.target.dataset.form];
    if (fn) { e.preventDefault(); fn(e.target, null); }
  });
}

const head = (eyebrow, title, extra = '') => `
  <div class="page-head">
    <div><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1></div>
    <div class="head-actions">${extra}<button class="icon-btn" data-action="refresh" aria-label="Aktualisieren">${svg(ICON.refresh, 20)}</button></div>
  </div>${jobStrip()}`;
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
        <div class="foot ${d.services.updates ? 'warn' : ''}">${d.services.updates ? `${d.services.updates} Update(s) verfügbar` : 'alle aktuell'}${d.services.off ? ` · ${d.services.off} aus` : ''}</div></a>`,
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
    const links = (d.links || []).map((l, i) => `
      <a href="${esc(l.url)}" target="_blank" rel="noopener">${linkBadge(l, i)}${esc(l.name)}</a>`).join('');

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
    const busy = busyAttr();
    const items = d.services.map((s) => {
      const open = svcState.open === s.name;
      const running = s.state === 'running';
      const off = s.on_demand && (s.state === 'exited' || s.state === 'created');
      const dot = off ? '' : !running ? 'error' : s.health === 'unhealthy' ? 'warn' : s.update ? 'warn' : 'ok';
      const head = `<button class="svc-head" data-action="toggle" data-name="${esc(s.name)}" aria-expanded="${open}">
          ${serviceBadge(s, dot)}
          <span class="grow"><span class="name">${esc(s.label)}</span><span class="img">${esc(s.image)}</span></span>
          ${s.update ? '<span class="pill warn">Update</span>' : ''}
          ${!s.updatable && !s.self && !s.on_demand ? '<span class="pill muted">eigener Build</span>' : ''}
          <span class="up">${running ? esc(since(s.started_at)) : off ? 'aus' : esc(s.state)}</span>
        </button>`;
      // Bei-Bedarf-Dienste (Label homeserver.on-demand): An/Aus direkt in der Kopfzeile
      const power = s.on_demand
        ? `<button class="btn sm ${off ? 'ghost-ok' : ''}" data-action="power" data-name="${esc(s.name)}" data-label="${esc(s.label)}" data-on="${off}">${off ? 'Einschalten' : 'Ausschalten'}</button>`
        : '';
      return `<div class="svc">
        ${power ? `<div class="svc-headrow">${head}${power}</div>` : head}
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
            ${s.update ? `<button class="btn sm warn" data-action="update" data-svc="${esc(s.service)}" data-label="${esc(s.label)}" ${busy}>Update</button>` : ''}
          </div></div>` : ''}
      </div>`;
    }).join('');
    return `${head(`Stack · ${d.services.length} Container`, 'Dienste')}
      <div class="stack">
        <div class="btn-row">
          ${nUpd ? `<button class="btn warn" data-action="update-all" ${busy}>${nUpd} Update${nUpd > 1 ? 's' : ''} installieren</button>` : ''}
          <button class="btn" data-action="check" ${busy}>Nach Updates suchen</button>
        </div>
        <div class="small dim">${d.updates_checked ? `Zuletzt geprüft ${when(d.updates_checked)}` : 'Noch nicht nach Updates gesucht'} · automatisch jede Nacht</div>
        ${items || '<div class="empty">Keine Container gefunden.</div>'}
        <div class="small dim">Vor Updates von Nextcloud oder MariaDB wird automatisch ein Datenbank-Dump gezogen. Eigene Builds (Caddy) werden hier nicht aktualisiert, das Panel selbst unter System → Code-Stand.</div>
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
actions.watch = (el) => watchJob({ id: el.dataset.job, title: el.dataset.title || 'Vorgang' });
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
actions.power = async (el) => {
  const on = el.dataset.on === 'true';
  if (!on && !(await confirmBox(`${el.dataset.label} ausschalten?`, 'Der Dienst bleibt aus, bis du ihn wieder einschaltest, auch nach einem Neustart des Pi.', 'Ausschalten'))) return;
  runAction(el, () => api(`/api/services/${encodeURIComponent(el.dataset.name)}/${on ? 'start' : 'stop'}`, { method: 'POST' }),
    on ? `${el.dataset.label} eingeschaltet` : `${el.dataset.label} ausgeschaltet`);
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

/* Zustand der Pi-hole-Seite: letzte Daten und die gerade bearbeitete Gruppe */
const phState = { data: null, group: null, dirty: false };
const groupLabel = (g) => (g.id === 0 ? 'Standard' : g.name);
function sortedGroups(d) {
  return [...(d.groups || [])].sort((a, b) => (a.id === 0 ? -1 : b.id === 0 ? 1 : a.name.localeCompare(b.name, 'de')));
}
function groupStats(d, gid) {
  const has = (x) => (x.groups || []).includes(gid);
  return {
    lists: (d.lists || []).filter((l) => has(l) && l.enabled).length,
    deny: (d.domains || []).filter((x) => has(x) && x.type === 'deny').length,
    allow: (d.domains || []).filter((x) => has(x) && x.type === 'allow').length,
    devices: (d.devices || []).filter(has).length,
  };
}
function groupSelect(d, current, attrs, cls = 'input select') {
  const groups = sortedGroups(d);
  const cur = current && current.length ? current : [0];
  const opts = groups.map((g) => `<option value="${g.id}" ${cur.length === 1 && cur[0] === g.id ? 'selected' : ''}>${esc(groupLabel(g))}</option>`);
  if (!groups.some((g) => g.name === d.unfiltered_group)) opts.push(`<option value="-1">${esc(d.unfiltered_group || 'ungefiltert')}</option>`);
  if (cur.length > 1) opts.unshift('<option value="" selected disabled>mehrere</option>');
  return `<select class="${cls}" ${attrs}>${opts.join('')}</select>`;
}
/* "(\.|^)example\.com$" ist Pi-holes Schreibweise für example.com inkl. Subdomains */
function wildcardOf(e) {
  if (e.kind !== 'regex') return null;
  const m = e.domain.match(/^\(\\\.\|\^\)(.+)\$$/);
  if (!m) return null;
  const plain = m[1].replace(/\\\./g, '.');
  return /^[a-z0-9_.-]+$/i.test(plain) ? plain : null;
}
async function phDo(el, fn, okMsg) {
  phState.dirty = true;
  return runAction(el, fn, okMsg);
}

function openGroupModal(gid) {
  const g = ((phState.data && phState.data.groups) || []).find((x) => x.id === gid);
  if (!g) return;
  phState.group = gid;
  openModal(`Gruppe: ${groupLabel(g)}`, '', gid === 0 ? [] : [
    { label: 'Gruppe löschen', cls: 'danger', onClick: () => deleteGroup(gid) },
  ]);
  modalOnClose = () => { phState.group = null; };
  renderGroupModal();
  $('#modal-close').focus();
}
function renderGroupModal() {
  const d = phState.data;
  const g = (d.groups || []).find((x) => x.id === phState.group);
  if (!g) { closeModal(); return; }
  const has = (x) => (x.groups || []).includes(g.id);
  const lists = (d.lists || []).map((l) => `
    <div class="row">
      <div style="min-width:0"><div style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(listName(l))}</div>
        <div class="small muted">${num(l.number)} Domains${l.enabled ? '' : ' · deaktiviert'}</div></div>
      <button class="switch" role="switch" aria-checked="${has(l)}" aria-label="${esc(listName(l))} in ${esc(groupLabel(g))}" data-action="glist" data-address="${esc(l.address)}" data-member="${has(l)}"></button>
    </div>`).join('');
  const entries = (d.domains || []).filter(has)
    .sort((a, b) => (a.type === b.type ? a.domain.localeCompare(b.domain) : a.type === 'deny' ? -1 : 1))
    .map((e) => {
      const w = wildcardOf(e);
      const others = e.groups.length - 1;
      const info = [e.type === 'deny' ? 'blockiert' : 'erlaubt', w ? 'inkl. Subdomains' : e.kind === 'regex' ? 'Regex' : '',
        e.enabled ? '' : 'deaktiviert', others ? `auch in ${others} weiteren Gruppe${others > 1 ? 'n' : ''}` : ''].filter(Boolean).join(' · ');
      return `<div class="row">
        <div style="min-width:0"><div class="domain"><span class="dot ${e.type === 'deny' ? 'error' : 'ok'}"></span> ${esc(w ? `*.${w}` : e.domain)}</div>
          <div class="small muted">${esc(info)}</div></div>
        <button class="icon-btn sm" data-action="entry-del" data-domain="${esc(e.domain)}" data-type="${esc(e.type)}" data-kind="${esc(e.kind)}" aria-label="Eintrag entfernen">${svg(ICON.x, 16)}</button>
      </div>`;
    }).join('');
  const devs = (d.devices || []).filter(has).map((x) => x.name);
  $('#modal-title').textContent = `Gruppe: ${groupLabel(g)}`;
  $('#modal-body').innerHTML = `
    ${g.id === 0 ? '<div class="small muted">Gilt für alle Geräte, die keiner anderen Gruppe zugeordnet sind.</div>' : `
      <form class="row" style="gap:8px" data-form="group-rename">
        <input class="input" id="group-name" value="${esc(g.name)}" maxlength="40" aria-label="Name der Gruppe" required>
        <button class="btn sm" type="submit">Umbenennen</button>
      </form>`}
    <div class="small muted">Geräte: ${devs.length ? esc(devs.join(', ')) : 'keine'}</div>
    <h3 class="sub-h">Blocklisten</h3>
    <div class="stack divided" style="gap:10px">${lists || '<div class="empty">Noch keine Listen abonniert.</div>'}</div>
    <h3 class="sub-h">Eigene Einträge</h3>
    <div class="stack divided" style="gap:8px">${entries || '<div class="empty">Keine eigenen Einträge.</div>'}</div>
    <form class="stack" style="gap:8px" data-form="entry-add">
      <input class="input" id="entry-domain" placeholder="z. B. werbung.example.com" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Domain" required>
      <div class="row" style="gap:10px;justify-content:flex-start;flex-wrap:wrap">
        <select class="input select" id="entry-action" aria-label="Aktion"><option value="deny">Blockieren</option><option value="allow">Erlauben</option></select>
        <label class="check"><input type="checkbox" id="entry-wild" checked> inkl. Subdomains</label>
        <button class="btn sm primary" type="submit" style="margin-left:auto">Hinzufügen</button>
      </div>
    </form>
    <div class="small dim">Änderungen wirken sofort, ein Listen-Update ist nicht nötig. Erlaubte Einträge haben Vorrang vor Blocklisten und blockierten Einträgen.</div>`;
}
async function deleteGroup(gid) {
  const g = (phState.data.groups || []).find((x) => x.id === gid);
  if (!g) return;
  phState.group = null;
  const ok = await confirmBox('Gruppe löschen?', `„${g.name}“ wird gelöscht. Geräte darin kommen in „Standard“, eigene Einträge nur dieser Gruppe werden entfernt.`, 'Löschen', 'danger');
  if (!ok) { openGroupModal(gid); return; }
  runAction(null, () => api(`/api/pihole/groups/${gid}`, { method: 'DELETE' }), 'Gruppe gelöscht');
}

views.pihole = {
  interval: 30000,
  load: async () => { phState.data = await api('/api/pihole'); return phState.data; },
  render(d) {
    if (d.error) {
      return `${head('Pi-hole', 'Pi-hole')}<div class="notice error"><div><div class="t">Pi-hole nicht erreichbar</div><div class="d">${esc(d.error)}</div></div></div>`;
    }
    const s = d.summary;
    const paused = d.blocking && !d.blocking.enabled;
    const groups = sortedGroups(d);
    const devices = (d.devices || []).map((x) => `
      <div class="row">
        <div style="min-width:0"><div style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.name)}</div>
          <div class="small muted">${esc(x.client)} · ${x.source === 'tailscale' ? `Tailscale${x.online ? '' : ', offline'}` : 'Heimnetz'}</div></div>
        <div class="row" style="gap:6px;flex-shrink:0">
          ${groupSelect(d, x.groups, `data-change="device-group" data-client="${esc(x.client)}" data-name="${esc(x.name)}" aria-label="Gruppe für ${esc(x.name)}"`)}
          ${x.source === 'manual' ? `<button class="icon-btn sm" data-action="device-del" data-client="${esc(x.client)}" data-name="${esc(x.name)}" aria-label="${esc(x.name)} entfernen">${svg(ICON.x, 16)}</button>` : ''}
        </div>
      </div>`).join('');
    const groupRows = groups.map((g) => {
      const st = groupStats(d, g.id);
      const parts = [st.lists ? `${st.lists} Liste${st.lists > 1 ? 'n' : ''}` : 'keine Listen'];
      if (st.deny) parts.push(`${st.deny} blockiert`);
      if (st.allow) parts.push(`${st.allow} erlaubt`);
      parts.push(`${st.devices} Gerät${st.devices === 1 ? '' : 'e'}`);
      return `<div class="row">
        <div style="min-width:0"><div style="font-weight:500">${esc(groupLabel(g))}</div><div class="small muted">${esc(parts.join(' · '))}</div></div>
        <button class="btn sm" data-action="group-edit" data-gid="${g.id}">Bearbeiten</button>
      </div>`;
    }).join('');
    const gname = new Map(groups.map((g) => [g.id, groupLabel(g)]));
    const lists = (d.lists || []).map((l) => `
      <div class="row">
        <div style="min-width:0"><div style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(listName(l))}</div>
          <div class="small muted">${num(l.number)} Domains · ${esc(when(l.updated))}${l.enabled ? '' : ' · deaktiviert'}${groups.length > 1
            ? ` · ${l.groups.length ? esc(l.groups.map((id) => gname.get(id) || id).join(', ')) : 'in keiner Gruppe'}` : ''}</div></div>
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

    return `${head('Filtert Geräte im Tailnet und im Heimnetz', 'Pi-hole')}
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
              <div class="card-head"><h2>Geräte</h2><span class="small">Gruppe</span></div>
              <div class="stack divided" style="gap:10px">${devices || '<div class="empty">Noch keine Geräte.</div>'}</div>
              ${d.clients_error ? `<div class="small" style="color:var(--warn-text)">${esc(d.clients_error)}</div>` : ''}
              <button class="btn sm" data-action="device-add">Gerät hinzufügen (z. B. Fire TV)</button>
              <div class="small dim">Gefiltert werden nur Geräte, die Pi-hole als DNS nutzen: deine Tailscale-Geräte und Geräte im Heimnetz, bei denen der Pi als DNS-Server eingetragen ist. Die Gruppe bestimmt, welche Listen und eigenen Einträge gelten. Nicht eingetragene Geräte landen in „Standard“.</div>
              ${paused ? '' : '<button class="btn sm" data-action="pause">Filter 5 Minuten pausieren (alle Geräte)</button>'}
            </div>
            <div class="card">
              <div class="card-head"><h2>Gruppen</h2><span class="small">Listen und eigene Einträge</span></div>
              <div class="stack divided" style="gap:10px">${groupRows || '<div class="empty">Keine Gruppen.</div>'}</div>
              <button class="btn sm" data-action="group-new">Neue Gruppe</button>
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
              <div class="small dim">Pi-hole lädt die Listen zusätzlich jeden Sonntagmorgen automatisch neu. Die Zahl neben der Liste zeigt, wie viele Domains sich beim letzten Update verändert haben. Neue Listen gelten zuerst nur für „Standard“; für andere Gruppen unter „Gruppen“ einschalten.</div>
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
    if (phState.dirty) {
      phState.dirty = false;
      if (phState.group != null && !$('#modal').hidden) renderGroupModal();
    }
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
changes['device-group'] = (el) => {
  if (el.value === '') return;
  const label = el.options[el.selectedIndex].textContent;
  runAction(el, () => api('/api/pihole/device', { method: 'POST', body: { client: el.dataset.client, name: el.dataset.name, group: Number(el.value) } }),
    `${el.dataset.name} ist jetzt in „${label}“`);
};
actions['device-del'] = async (el) => {
  if (!(await confirmBox(`${el.dataset.name} entfernen?`, 'Das Gerät wird aus Pi-hole ausgetragen. Nutzt es den Pi weiter als DNS, gilt für es danach die Gruppe „Standard“.', 'Entfernen', 'danger'))) return;
  runAction(el, () => api(`/api/pihole/device?client=${encodeURIComponent(el.dataset.client)}`, { method: 'DELETE' }), `${el.dataset.name} entfernt`);
};
actions['device-add'] = () => {
  const d = phState.data;
  if (!d) return;
  const sugg = (d.suggestions || []).map((s) => {
    const ip = s.ips.find((x) => x.includes('.')) || s.ips[0];
    const name = s.names[0] || s.vendor || '';
    return `<div class="row">
      <div style="min-width:0"><div style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(name || ip)}</div>
        <div class="small muted">${esc([ip, s.mac, s.last ? `zuletzt ${ago(s.last)}` : ''].filter(Boolean).join(' · '))}</div></div>
      <button class="btn sm" type="button" data-action="device-pick" data-ip="${esc(ip)}" data-name="${esc(name)}">Übernehmen</button>
    </div>`;
  }).join('');
  const dns = d.lan_ip || 'IP des Pi im Heimnetz';
  phState.group = null;
  openModal('Gerät hinzufügen', `
    <form class="stack" style="gap:8px" data-form="device-add">
      <label class="small muted" for="dev-name">Name</label>
      <input class="input" id="dev-name" placeholder="z. B. Fire TV Wohnzimmer" maxlength="60" autocomplete="off">
      <label class="small muted" for="dev-client">IP-Adresse im Heimnetz</label>
      <input class="input" id="dev-client" placeholder="z. B. 192.168.178.40" autocomplete="off" autocapitalize="off" spellcheck="false" required>
      <label class="small muted" for="dev-group">Gruppe</label>
      ${groupSelect(d, [0], 'id="dev-group"', 'input')}
      <button type="submit" class="sr-submit" tabindex="-1" aria-hidden="true"></button>
    </form>
    ${sugg ? `<h3 class="sub-h">Von Pi-hole schon gesehen</h3><div class="stack divided" style="gap:8px">${sugg}</div>` : ''}
    <details class="small muted">
      <summary>So nutzt ein Fire TV den Pi-hole</summary>
      <p>Das Gerät muss den Pi als DNS-Server verwenden, sonst sieht Pi-hole seine Anfragen nicht.</p>
      <p>Am Fire TV: Einstellungen → Netzwerk → WLAN markieren, Menü-Taste → „Dieses Netzwerk vergessen“. Dann neu verbinden, Passwort eingeben und „Erweitert“ wählen: feste IP-Adresse (z. B. 192.168.178.40), Gateway = Router, Netzwerkpräfix 24, DNS 1 = <span class="mono">${esc(dns)}</span>, DNS 2 leer lassen oder ebenfalls den Pi. Diese feste IP hier eintragen.</p>
      <p>Alternativ im Router für das Gerät eine feste IP und den Pi als DNS-Server vergeben.</p>
      <p>Taucht das Gerät nicht unter „Von Pi-hole schon gesehen“ auf, nimmt Pi-hole vermutlich keine Anfragen aus dem Heimnetz an: Port 53 darf nicht nur an die Tailscale-IP gebunden sein, und in Pi-hole unter Einstellungen → DNS muss „Permit all origins“ aktiv sein.</p>
    </details>`, [
    { label: 'Abbrechen', onClick: () => closeModal() },
    { label: 'Hinzufügen', cls: 'primary', onClick: (e) => forms['device-add'](document.querySelector('[data-form="device-add"]'), e.currentTarget) },
  ]);
  $('#dev-name').focus();
};
actions['device-pick'] = (el) => {
  $('#dev-client').value = el.dataset.ip;
  if (!$('#dev-name').value && el.dataset.name) $('#dev-name').value = el.dataset.name;
  $('#dev-name').focus();
};
forms['device-add'] = async (form, btn) => {
  const client = $('#dev-client').value.trim();
  if (!client) { $('#dev-client').focus(); return; }
  const name = $('#dev-name').value.trim() || client;
  const res = await runAction(btn || null, () => api('/api/pihole/device', { method: 'POST', body: { client, name, group: Number($('#dev-group').value) } }), `${name} hinzugefügt`);
  if (res) closeModal();
};

actions['group-edit'] = (el) => openGroupModal(Number(el.dataset.gid));
actions['group-new'] = () => {
  const d = phState.data;
  if (!d) return;
  phState.group = null;
  const tpl = sortedGroups(d).map((g) => `<option value="${g.id}" ${g.id === 0 ? 'selected' : ''}>wie „${esc(groupLabel(g))}“</option>`).join('');
  openModal('Neue Gruppe', `
    <form class="stack" style="gap:8px" data-form="group-new">
      <label class="small muted" for="new-group-name">Name</label>
      <input class="input" id="new-group-name" placeholder="z. B. Fernseher, Kinder" maxlength="40" autocomplete="off" required>
      <label class="small muted" for="new-group-tpl">Listen und eigene Einträge übernehmen</label>
      <select class="input" id="new-group-tpl"><option value="">leer starten</option>${tpl}</select>
      <button type="submit" class="sr-submit" tabindex="-1" aria-hidden="true"></button>
    </form>
    <div class="small dim">Danach kannst du Listen ein- und ausschalten und eigene Domains blockieren oder erlauben.</div>`, [
    { label: 'Abbrechen', onClick: () => closeModal() },
    { label: 'Anlegen', cls: 'primary', onClick: (e) => forms['group-new'](null, e.currentTarget) },
  ]);
  $('#new-group-name').focus();
};
forms['group-new'] = async (form, btn) => {
  const name = $('#new-group-name').value.trim();
  if (!name) { $('#new-group-name').focus(); return; }
  const tpl = $('#new-group-tpl').value;
  if (btn) btn.disabled = true;
  try {
    const res = await api('/api/pihole/groups', { method: 'POST', body: { name, template: tpl === '' ? null : Number(tpl) } });
    toast(`Gruppe „${name}“ angelegt`, 'ok');
    closeModal();
    await rerender();
    openGroupModal(res.id);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
};
forms['group-rename'] = (form) => {
  const name = $('#group-name').value.trim();
  const gid = phState.group;
  const g = (phState.data.groups || []).find((x) => x.id === gid);
  if (!g || !name || name === g.name) return;
  $('#group-name').blur();
  phDo(form.querySelector('button'), () => api(`/api/pihole/groups/${gid}`, { method: 'PUT', body: { name, comment: g.comment || '' } }), 'Gruppe umbenannt');
};
actions.glist = (el) => {
  const member = el.dataset.member !== 'true';
  el.setAttribute('aria-checked', String(member));
  phDo(el, () => api(`/api/pihole/groups/${phState.group}/lists`, { method: 'POST', body: { address: el.dataset.address, member } }));
};
forms['entry-add'] = (form) => {
  const input = $('#entry-domain');
  const domain = input.value.trim();
  if (!domain) return;
  const action = $('#entry-action').value;
  input.blur();
  phDo(form.querySelector('button[type="submit"]'), () => api('/api/pihole/domains', {
    method: 'POST', body: { domain, action, wildcard: $('#entry-wild').checked, group: phState.group },
  }), action === 'deny' ? `${domain} wird blockiert` : `${domain} ist erlaubt`);
};
actions['entry-del'] = (el) => {
  const q = new URLSearchParams({ domain: el.dataset.domain, type: el.dataset.type, kind: el.dataset.kind, group: String(phState.group) });
  phDo(el, () => api(`/api/pihole/domains?${q}`, { method: 'DELETE' }), 'Eintrag entfernt');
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
  if (!(await confirmBox('Domain erlauben?', `${el.dataset.domain} wird ab sofort in allen Gruppen nicht mehr blockiert. Einzelne Gruppen lassen sich unter „Gruppen“ anpassen.`, 'Erlauben'))) return;
  runAction(el, () => api('/api/pihole/allow', { method: 'POST', body: { domain: el.dataset.domain } }), `${el.dataset.domain} erlaubt`);
};

/* =====================================================================
   System
   ===================================================================== */
views.system = {
  interval: 20000,
  load: async () => {
    const [d, git] = await Promise.all([api('/api/system'), api('/api/git').catch((err) => ({ error: err.message }))]);
    d.git = git;
    if (d.host && d.host.error) {
      try { d.pub = await api('/api/system/pubkey'); } catch { /* egal */ }
    }
    return d;
  },
  render(d) {
    const h = d.host || {};
    const nas = h.nas || {};
    const apt = d.apt;
    aptLast = apt;
    const ts = d.tailscale;
    const nasLink = (d.links || []).find((l) => /nas/i.test(l.name));
    const hostErr = h.error ? `<div class="notice error"><div style="min-width:0"><div class="t">Pi per SSH nicht erreichbar</div>
        <div class="d">${esc(h.error)}</div>
        ${/SSH-Benutzer unbekannt/.test(h.error) ? '' : `<div class="d" style="margin-top:8px">Das Panel meldet sich als <span class="mono">${esc(d.host_user || '?')}</span> an (HOST_USER in der .env im Compose-Ordner). Stimmt der Benutzername nicht, dort korrigieren und das Panel neu erstellen: <span class="mono">docker compose up -d panel</span>.</div>`}
        ${d.pub && !/SSH-Benutzer unbekannt/.test(h.error) ? `<div class="d" style="margin-top:8px">Stimmt der Name, einmal auf dem Pi ausführen, damit das Panel sich verbinden darf:</div><pre class="logbox" style="margin-top:6px">echo '${esc(d.pub.pubkey)}' >> ~/.ssh/authorized_keys</pre>` : ''}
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
                <div style="min-width:0;flex:1 1 200px"><div class="t" style="font-size:13px">${apt ? (apt.upgradable ? `${apt.upgradable} Systemupdate${apt.upgradable === 1 ? '' : 's'}` : 'System ist aktuell') : 'Updatestatus unbekannt'}</div>
                  <div class="d">${apt ? `${apt.security ? `davon ${apt.security} Sicherheitsupdates · ` : ''}Paketlisten ${esc(when(apt.lists_updated))}` : ''}</div>
                  ${apt && apt.upgradable && (apt.packages || []).length ? `<div class="d mono" style="word-break:break-word">${esc(apt.packages.slice(0, APT_PREVIEW).join(', '))}${apt.upgradable > APT_PREVIEW ? ' …' : ''}</div>
                    <button class="link-btn" data-action="apt-list">Alle ${apt.upgradable} anzeigen</button>` : ''}
                  ${apt && (apt.held || []).length ? `<div class="d">Gesperrt (apt-mark hold), wird nicht aktualisiert: <span class="mono">${esc(apt.held.join(', '))}</span></div>` : ''}</div>
                <div class="row" style="gap:6px;flex-shrink:0">
                  ${d.apt_job ? `<button class="btn sm" data-action="watch" data-job="${esc(d.apt_job.id)}">${svg(ICON.spin, 14).replace('<svg', '<svg class="spin"')} Läuft …</button>` : `
                  <button class="btn sm" data-action="apt-check" ${busyAttr()}>Suchen</button>
                  ${apt && apt.upgradable ? `<button class="btn sm warn" data-action="apt-upgrade" ${busyAttr()}>Installieren</button>` : ''}`}
                </div>
              </div>
              ${apt && apt.reboot_required ? `<div class="notice" style="padding:10px 12px">
                <div style="min-width:0"><div class="t" style="font-size:13px">Neustart nötig</div>
                  <div class="d">${apt.kernel_installed && apt.kernel_installed !== apt.kernel_running
                    ? `Kernel ${esc(apt.kernel_installed)} ist installiert, läuft aber noch ${esc(apt.kernel_running)}.`
                    : 'Einige Updates werden erst nach einem Neustart aktiv.'}</div></div>
                <button class="btn sm" data-action="power" data-power="reboot" style="flex-shrink:0" ${busyAttr()}>Neu starten</button>
              </div>` : ''}
            </div>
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
            <div class="btn-row">
              <button class="btn" data-action="power" data-power="reboot" ${busyAttr()}>Pi neu starten</button>
              <button class="btn danger" data-action="power" data-power="poweroff" ${busyAttr()}>Herunterfahren</button>
            </div>
            <button class="btn" data-action="logout">Vom Panel abmelden</button>
          </div>
          <div class="col">
            ${gitCard(d.git)}
            <div class="card">
              <div class="card-head"><h2>Terminal</h2><span class="small">Shell als ${esc(d.host_user || "")}</span></div>
              <div class="small muted">Für alles, was das Panel nicht direkt kann. Funktioniert auch am Handy, mit Zusatztasten für Esc, Tab und Strg.</div>
              <a class="btn primary" href="#/terminal">${svg(ICON.terminal, 18)} Terminal öffnen</a>
            </div>
          </div>
        </div>
      </div>`;
  },
};
/* ---------- Code-Stand (GitHub) ---------- */
const shortHash = (h) => (h ? String(h).slice(0, 7) : '–');
function commitRows(list) {
  return list.map((c) => `<div class="row small">
    <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span class="mono muted">${esc(c.hash)}</span> ${esc(c.subject)}</span>
    <span class="muted" style="flex-shrink:0">${esc(ago(c.time))}</span></div>`).join('');
}
function gitCard(g) {
  if (!g) return '';
  const title = 'Code-Stand (GitHub)';
  const headRight = g.branch ? `<span class="small mono">${esc(g.branch)}</span>` : '';
  const cmdBox = (cmds, check = true) => `<pre class="logbox" style="user-select:all">${esc(cmds.join('\n'))}</pre>
    <div class="btn-row"><button class="btn sm" data-action="copy-cmd" data-cmd="${esc(cmds.join('\n'))}">Befehle kopieren</button>
    ${check ? '<button class="btn sm" data-action="git-check">Erneut prüfen</button>' : ''}</div>`;
  if (g.error) {
    return `<div class="card"><div class="card-head"><h2>${title}</h2>${headRight}</div>
      <div class="small" style="color:var(--warn-text)">${esc(g.error)}</div>
      ${g.setup ? `<div class="small muted">In einer SSH-Sitzung auf dem Pi (einmalig):</div>${cmdBox(g.setup)}` : ''}</div>`;
  }
  let state;
  if (!g.upstream) state = '<div class="notice"><div><div class="t" style="font-size:13px">Kein Upstream-Branch</div><div class="d">Der Klon folgt keinem Branch auf GitHub.</div></div></div>';
  else if (g.behind) {
    state = `<div class="notice warn" style="flex-direction:column;align-items:stretch;gap:8px;padding:10px 12px">
      <div class="t" style="font-size:13px">${g.behind} neue${g.behind === 1 ? 'r' : ''} Commit${g.behind === 1 ? '' : 's'} auf GitHub</div>
      <div class="stack" style="gap:4px">${commitRows(g.incoming || [])}</div></div>`;
  } else {
    state = `<div class="notice" style="padding:10px 12px"><div><div class="t" style="font-size:13px">Repo ist aktuell</div>
      <div class="d">zuletzt bei GitHub nachgesehen ${esc(ago(g.fetched))}</div></div></div>`;
  }
  const todo = [];
  if (g.behind) todo.push('neuen Stand holen');
  if ((g.host_files || []).length) todo.push(`installieren: ${g.host_files.map((f) => f.name).join(', ')}`);
  if (g.config && g.config.behind) todo.push('Konfiguration übernehmen');
  if (g.needs_deploy || g.behind) todo.push('Panel neu bauen (falls sich etwas geändert hat)');
  const running = g.running
    ? `${esc(shortHash(g.running))} ${g.running_current ? '<span style="color:var(--ok)">(aktuell)</span>' : '<span style="color:var(--warn-text)">(älter)</span>'}`
    : 'unbekannt';
  const extra = [];
  if (g.fetch_error) extra.push(`<div class="small" style="color:var(--warn-text)">Abgleich mit GitHub fehlgeschlagen: ${esc(g.fetch_error)}</div>`);
  if (todo.length) extra.push(`<div class="small muted">„Alles aktualisieren“ wird: ${esc(todo.join(' · '))}</div>`);
  const buttons = g.job
    ? `<button class="btn sm" data-action="watch" data-job="${esc(g.job.id)}">${svg(ICON.spin, 14).replace('<svg', '<svg class="spin"')} ${esc(g.job.title)} …</button>`
    : `<button class="btn sm" data-action="git-check">Prüfen</button>
       <button class="btn sm ${g.needs_update ? 'warn' : ''}" data-action="git-update" ${busyAttr()}>Alles aktualisieren</button>
       <button class="btn sm" data-action="git-deploy" ${busyAttr()}>Nur Panel neu bauen</button>`;
  return `<div class="card">
    <div class="card-head"><h2>${title}</h2>${headRight}</div>
    <div class="sub-h">Panel <span class="mono muted">homeserver-panel</span></div>
    <div class="kv"><span>Klon auf dem Pi</span><span class="mono small">${esc(g.repo)}</span></div>
    <div class="kv"><span>Stand</span><span class="small" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span class="mono">${esc(g.head ? g.head.hash : '–')}</span> ${g.head ? `${esc(g.head.subject)} · ${esc(ago(g.head.time))}` : ''}</span></div>
    <div class="kv"><span>Panel läuft mit</span><span class="small"><span class="mono">${running}</span></span></div>
    ${state}
    ${extra.join('')}
    ${configSection(g.config, cmdBox)}
    <div class="btn-row">${buttons}</div>
  </div>`;
}
/* Konfig-Repo: der Compose-Ordner, wenn er selbst ein Git-Repo ist */
function configSection(c, cmdBox) {
  if (!c) return '';
  const head = `<div class="sub-h">Konfiguration ${c.name ? `<span class="mono muted">${esc(c.name)}</span>` : ''}</div>`;
  const warnText = (t) => `<div class="small" style="color:var(--warn-text)">${t}</div>`;
  if (c.error) return head + warnText(esc(c.error));
  const parts = [
    `<div class="kv"><span>Ordner auf dem Pi</span><span class="mono small">${esc(c.dir)}</span></div>`,
    `<div class="kv"><span>Stand</span><span class="small" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span class="mono">${esc(c.head ? c.head.hash : '–')}</span> ${c.head ? `${esc(c.head.subject)} · ${esc(ago(c.head.time))}` : ''}</span></div>`,
  ];
  if (c.fetch_error) {
    parts.push(warnText(`Abgleich mit GitHub fehlgeschlagen: ${esc(c.fetch_error)}`));
    if (c.fetch_auth) parts.push('<div class="small muted">Der Pi hat keinen Lesezugriff auf dieses (private) Repo. Einmal einen Deploy-Key einrichten, siehe README, Abschnitt „Eigenes Konfig-Repo“.</div>');
  } else if (!c.upstream) {
    parts.push('<div class="small muted">Der Branch folgt keinem Branch auf GitHub.</div>');
  } else if (c.behind) {
    parts.push(`<div class="notice warn" style="flex-direction:column;align-items:stretch;gap:8px;padding:10px 12px">
      <div class="t" style="font-size:13px">${c.behind} neue${c.behind === 1 ? 'r' : ''} Commit${c.behind === 1 ? '' : 's'} auf GitHub</div>
      <div class="stack" style="gap:4px">${commitRows(c.incoming || [])}</div></div>`);
  } else {
    parts.push(`<div class="notice" style="padding:10px 12px"><div><div class="t" style="font-size:13px">Konfiguration ist aktuell</div>
      <div class="d">zuletzt bei GitHub nachgesehen ${esc(ago(c.fetched))}</div></div></div>`);
  }
  if (c.ahead) parts.push(warnText(`${c.ahead} Commit${c.ahead === 1 ? '' : 's'} nur auf dem Pi (nicht auf GitHub). Das Aktualisieren spult dann nicht vor, bitte von Hand zusammenführen.`));
  if (c.panel_tracked) {
    if (c.panel_upstream) {
      parts.push(warnText('panel/ liegt noch in diesem Repo. Der Panel-Code kommt aber aus homeserver-panel, sonst stört jeder Neubau das Konfig-Repo. Im Konfig-Repo am PC: <span class="mono">git rm -r --cached panel</span>, <span class="mono">panel/</span> in die .gitignore, committen und pushen.'));
    } else {
      parts.push(warnText('panel/ ist auf GitHub schon aus diesem Repo entfernt. Einmal auf dem Pi umstellen (die Dateien in panel/ bleiben erhalten; lokale Änderungen an anderen verfolgten Dateien werden durch den GitHub-Stand ersetzt, vorher mit <span class="mono">git diff</span> ansehen):'));
      parts.push(cmdBox([`cd ${c.dir}`, 'git fetch', 'git reset -q @{u}', 'git checkout -- .', 'git status --short'], false));
    }
  } else if ((c.dirty || []).length) {
    parts.push(`<div class="small muted">Lokal geändert (nicht auf GitHub): <span class="mono">${esc(c.dirty.join(', '))}</span></div>`);
  }
  return head + parts.join('');
}
actions['git-check'] = (el) => runAction(el, () => api('/api/git?fetch=1'));
actions['copy-cmd'] = (el) => copyText(el.dataset.cmd).then((ok) => toast(ok ? 'Kopiert' : 'Kopieren nicht möglich', ok ? 'ok' : 'error'));
/* Vorgang starten; startet das Panel dabei neu, danach auf das neue Panel warten */
async function gitJob(el, path, text) {
  if (!(await confirmBox(el.textContent.trim(), text, 'Start', 'warn'))) return;
  el.disabled = true;
  try {
    const res = await api(path, { method: 'POST' });
    watchJob(res.job, (j) => {
      if (j.state !== 'ok' || !/neu gestartet/.test(j.result || '')) return;
      const m = (j.log || []).join('\n').match(/Neuer Stand: ([0-9a-f]{40})/);
      waitForRestart(m ? m[1] : null);
    });
  } catch (err) {
    jobError(err);
    el.disabled = false;
  }
}
actions['git-update'] = (el) => gitJob(el, '/api/git/update',
  'Holt den neuen Stand von GitHub, installiert geänderte Host-Dateien (Helper, Backup-Skript, Timer), übernimmt die Konfiguration (geänderte Dienste werden neu erstellt oder neu gestartet) und baut das Panel neu, falls es sich geändert hat. Startet das Panel neu, lädt die Seite danach von selbst neu.');
actions['git-deploy'] = (el) => gitJob(el, '/api/git/deploy',
  'Baut das Panel aus dem Stand des Klons neu, ohne vorher bei GitHub nachzusehen. Dauert auf dem Pi ein paar Minuten, danach lädt die Seite von selbst neu.');
/* Nach dem Neubau warten, bis das neue Panel antwortet, dann die Seite neu laden */
async function waitForRestart(target) {
  const say = (t) => { const e = $('#job-state'); if (e) e.textContent = t; };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  say('Panel startet neu …');
  const until = Date.now() + 5 * 60000;
  let sawDown = false;
  await pause(3000);
  while (Date.now() < until) {
    try {
      const r = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' });
      if (!r.ok) sawDown = true;
      else {
        const me = await r.json();
        if ((target && me.version === target) || (!target && sawDown)) {
          say('Neu gestartet, Seite wird neu geladen …');
          setTimeout(() => location.reload(), 800);
          return;
        }
      }
    } catch {
      sawDown = true;
    }
    await pause(2000);
  }
  say('Das Panel meldet sich nicht zurück. Seite neu laden oder im Terminal prüfen: docker compose ps');
}
actions['apt-check'] = (el) => runAction(el, () => api('/api/system/apt', { method: 'POST' }));
/* Systemupdates: in der Karte nur eine Vorschau, die ganze Liste im Fenster */
const APT_PREVIEW = 6;
let aptLast = null;
actions['apt-list'] = () => {
  const apt = aptLast || {};
  // Ältere Helper liefern nur Namen (höchstens 40), neuere die ganze Liste mit Versionen
  const list = (apt.updates || []).length ? apt.updates : (apt.packages || []).map((name) => ({ name }));
  list.sort((a, b) => (b.security === true) - (a.security === true) || a.name.localeCompare(b.name));
  const rows = list.map((u) => `<div class="apt-row">
      <div class="apt-name"><span class="mono">${esc(u.name)}</span>${u.security ? ' <span class="pill warn">Sicherheit</span>' : ''}</div>
      ${u.to ? `<div class="apt-ver mono">${esc(u.from || '?')} → ${esc(u.to)}</div>` : ''}</div>`).join('');
  const missing = apt.upgradable > list.length ? `<div class="small muted">… und ${apt.upgradable - list.length} weitere (der Helper auf dem Pi liefert nur die ersten ${list.length}; „Alles aktualisieren“ unter Code-Stand bringt ihn auf den neuen Stand).</div>` : '';
  const held = (apt.held || []).length ? `<div class="small muted">Gesperrt (apt-mark hold), wird nicht aktualisiert: <span class="mono">${esc(apt.held.join(', '))}</span></div>` : '';
  openModal(`${apt.upgradable || list.length} Systemupdate${(apt.upgradable || list.length) === 1 ? '' : 's'}`,
    `<div class="small muted">${apt.security ? `davon ${apt.security} Sicherheitsupdate${apt.security === 1 ? '' : 's'} · ` : ''}Paketlisten ${esc(when(apt.lists_updated))}</div>
     <div class="apt-list">${rows || '<div class="empty">Keine Pakete.</div>'}</div>${missing}${held}`);
};
actions['apt-upgrade'] = async (el) => {
  if (!(await confirmBox('Systemupdates installieren', 'Die Updates werden mit apt full-upgrade installiert (wie von Raspberry Pi empfohlen). Das kann einige Minuten dauern, die Dienste laufen dabei weiter.', 'Installieren', 'warn'))) return;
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

/* Zwischenablage: Clipboard-API (braucht HTTPS), sonst der alte Weg über ein Textfeld */
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => false);
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* nicht unterstützt */ }
  ta.remove();
  return Promise.resolve(ok);
}
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const FINE_POINTER = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/* Strg + Zeichen als Steuerzeichen (für die Strg-Taste am Handy) */
function ctrlChar(ch) {
  if (ch.length !== 1) return null;
  const c = ch.toLowerCase().charCodeAt(0);
  if (c >= 97 && c <= 122) return String.fromCharCode(c - 96);
  return { '@': '\x00', ' ': '\x00', '[': '\x1b', '\\': '\x1c', ']': '\x1d', '^': '\x1e', '_': '\x1f', '?': '\x7f' }[ch] ?? null;
}

views.terminal = {
  render() {
    // Zusatztasten nur auf Touch-Geräten (am PC funktionieren die normalen Tastenkürzel)
    const keys = [['Esc', '\x1b'], ['Tab', '\t'], ['Strg+C', '\x03'], ['Strg+D', '\x04'], ['Strg+L', '\x0c'], ['Strg+R', '\x12'],
      ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C'], ['|', '|'], ['/', '/'], ['~', '~'], ['-', '-']];
    return `<div class="page-head"><div><div class="eyebrow">Shell auf dem Server</div><h1>Terminal</h1></div>
        <div class="head-actions"><button class="btn sm" data-action="term-reconnect">Neu verbinden</button></div></div>
      <div class="term-wrap">
        <div class="term" id="term"></div>
        <div class="keys">
          <button type="button" data-mod="ctrl" aria-pressed="false" title="Nächste Taste mit Strg senden">Strg</button>
          ${keys.map(([l, seq]) => `<button type="button" data-key="${esc(seq)}">${esc(l)}</button>`).join('')}
          <button type="button" data-term="paste">Einfügen</button>
          <button type="button" data-term="copy">Kopieren</button>
        </div>
        <div class="small dim term-hint">${IS_MAC ? 'Cmd+C kopiert, Cmd+V fügt ein, Strg+C bricht ab'
          : 'Strg+C kopiert markierten Text, ohne Markierung bricht es ab · Strg+V oder Rechtsklick fügt ein · Strg+Umschalt+C/V geht auch'}</div>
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
    theme: { background: '#000000', foreground: '#E6E9EE', cursor: '#1A8CFF', selectionBackground: '#1A8CFF55' }, scrollback: 5000,
  });
  const fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(el);
  fit.fit();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/api/terminal?cols=${term.cols}&rows=${term.rows}`);
  ws.binaryType = 'arraybuffer';
  const send = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const input = (data) => send({ type: 'input', data });

  // Schutz vor Strg+W (schließt sonst den Tab statt ein Wort zu löschen)
  const beforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
  ws.onopen = () => window.addEventListener('beforeunload', beforeUnload);
  ws.onmessage = (ev) => {
    if (typeof ev.data === 'string') {
      try { const m = JSON.parse(ev.data); if (m.type === 'error') term.write(`\r\n\x1b[31m${m.message}\x1b[0m\r\n`); } catch { term.write(ev.data); }
    } else term.write(new Uint8Array(ev.data));
  };
  ws.onclose = () => {
    window.removeEventListener('beforeunload', beforeUnload);
    term.write('\r\n\x1b[33m[Verbindung beendet – „Neu verbinden“ antippen]\x1b[0m\r\n');
  };

  // Strg-Taste der Handy-Leiste: gilt für das nächste getippte Zeichen
  let ctrlArmed = false;
  const setCtrl = (on) => {
    ctrlArmed = on;
    const b = $('[data-mod="ctrl"]');
    if (b) b.setAttribute('aria-pressed', String(on));
  };
  const dataSub = term.onData((data) => {
    if (ctrlArmed) {
      setCtrl(false);
      const c = ctrlChar(data);
      if (c) data = c;
    }
    input(data);
  });

  const copySelection = () => {
    if (!term.hasSelection()) return false;
    const text = term.getSelection().replace(/\s+$/, '');
    term.clearSelection();
    copyText(text).then((ok) => { if (!ok) toast('Kopieren nicht möglich', 'error'); term.focus(); });
    return true;
  };
  const pasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) term.paste(text);
    } catch {
      toast(FINE_POINTER ? 'Kein Zugriff auf die Zwischenablage, bitte Strg+V verwenden' : 'Kein Zugriff auf die Zwischenablage', 'error');
    }
    term.focus();
  };

  // Tastenkürzel wie im VS-Code-Terminal
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown') return true;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const ctrl = e.ctrlKey && !e.altKey && !e.metaKey;
    const cmd = IS_MAC && e.metaKey && !e.ctrlKey && !e.altKey;
    // Kopieren: Strg+C mit Markierung, Strg+Umschalt+C, Strg+Einfg, auf dem Mac Cmd+C
    if ((ctrl && key === 'c' && (e.shiftKey || (!IS_MAC && term.hasSelection()))) || (ctrl && key === 'Insert') || (cmd && key === 'c')) {
      e.preventDefault();
      copySelection();
      return false;
    }
    // Einfügen: Strg+V, Strg+Umschalt+V, Umschalt+Einfg, Cmd+V. Der Browser löst dann ein
    // normales Einfügen aus, das xterm selbst verarbeitet (ohne Berechtigungsabfrage).
    if (((ctrl || cmd) && key === 'v') || (e.shiftKey && !e.ctrlKey && !e.altKey && key === 'Insert')) return false;
    // Alles markieren: Strg+Umschalt+A / Cmd+A
    if ((ctrl && e.shiftKey && key === 'a') || (cmd && key === 'a')) {
      e.preventDefault();
      term.selectAll();
      return false;
    }
    // Wort löschen wie in VS Code
    if (ctrl && !e.shiftKey && key === 'Backspace') { e.preventDefault(); input('\x17'); return false; }
    if (ctrl && !e.shiftKey && key === 'Delete') { e.preventDefault(); input('\x1bd'); return false; }
    return true;
  });

  // Rechtsklick wie in VS Code unter Windows/Linux: mit Markierung kopieren, sonst einfügen
  const onContext = (e) => {
    if (!FINE_POINTER || IS_MAC) return;
    e.preventDefault();
    if (!copySelection()) pasteClipboard();
  };
  el.addEventListener('contextmenu', onContext);

  const ro = new ResizeObserver(() => { try { fit.fit(); send({ type: 'resize', cols: term.cols, rows: term.rows }); } catch { /* ignorieren */ } });
  ro.observe(el);

  const keyHandler = (e) => {
    const b = e.target.closest('[data-key], [data-mod], [data-term]');
    if (!b || !b.closest('.keys')) return;
    e.preventDefault();
    if (b.dataset.mod === 'ctrl') setCtrl(!ctrlArmed);
    else if (b.dataset.term === 'paste') { pasteClipboard(); return; }
    else if (b.dataset.term === 'copy') {
      if (!copySelection()) {
        // Ohne Markierung (am Handy kaum möglich) den sichtbaren Bildschirm kopieren
        const buf = term.buffer.active;
        const lines = [];
        for (let i = buf.viewportY; i < buf.viewportY + term.rows; i++) {
          const line = buf.getLine(i);
          if (line) lines.push(line.translateToString(true));
        }
        copyText(lines.join('\n').replace(/\s+$/, '')).then((ok) => toast(ok ? 'Bildschirminhalt kopiert' : 'Kopieren nicht möglich', ok ? 'ok' : 'error'));
      } else toast('Markierung kopiert', 'ok');
    } else {
      setCtrl(false);
      input(b.dataset.key);
    }
    term.focus();
  };
  $('#view').addEventListener('click', keyHandler);
  term.focus();
  termCtx = {
    dispose() {
      ro.disconnect(); dataSub.dispose();
      $('#view').removeEventListener('click', keyHandler);
      el.removeEventListener('contextmenu', onContext);
      window.removeEventListener('beforeunload', beforeUnload);
      ws.onclose = null; ws.onmessage = null;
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
