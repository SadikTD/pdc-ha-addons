// Editorial Monitor dashboard. No framework: each page is a function that returns HTML from
// the add-on's JSON API, and the detail drawer opens over any page. URLs are relative so
// the page works under Home Assistant's Ingress path.
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICONS = {
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  problem: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  check: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  clear: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  wait: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  done: '<path d="M20 6 9 17l-5-5"/>',
  imageOff: '<path d="M2 2l20 20"/><path d="M10.41 10.41a2 2 0 1 1-2.83-2.83"/><path d="M13.5 13.5 6 21"/><path d="m18 12 3 3"/><path d="M3.59 3.59A1.99 1.99 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.05-.22 1.41-.59"/><path d="M21 15V5a2 2 0 0 0-2-2H9"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  pitch: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 13h4M10 17h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
};
ICONS.keyboard = '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>';
ICONS.eyeOff = '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="M2 2l20 20"/>';
ICONS.wand = '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9"/>';
ICONS.locate = '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M11 8v6M8 11h6"/>';
ICONS.up = '<path d="m18 15-6-6-6 6"/>';
ICONS.down = '<path d="m6 9 6 6 6-6"/>';
ICONS.menu = '<path d="M4 6h16M4 12h16M4 18h16"/>';
const icon = (name, label) => `<svg class="icon" viewBox="0 0 24 24"${label ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true"'}>${ICONS[name]}</svg>`;

// The first three are the phone's bottom bar; the rest sit under More there.
const PRIMARY = ['desk', 'checks', 'writers'];
const NAV = [
  ['Monitor', [['desk', 'Desk', 'inbox'], ['checks', 'All checks', 'list'], ['writers', 'Writers', 'users']]],
  ['Reference', [['rules', 'Rules', 'book'], ['messages', 'Messages', 'message'], ['activity', 'Activity', 'activity'], ['settings', 'Settings', 'settings']]],
];
const PAGES = NAV.flatMap(([, items]) => items.map(i => i[0]));
const VERDICT = { problem: 'Problem', check: 'To check', clear: 'Passed' };
const KIND = { pitch: 'Pitch', article: 'Article' };
const STATUS = { waiting_sources: 'Waiting for sources', queued: 'Queued', running: 'Checking', waiting_publish: 'Waiting to go live', done: 'Checked', error: 'Couldn\'t check', not_live: 'Never went live', skipped: 'Skipped' };

// ---------- data ----------
async function api(path, opts = {}) {
  if (window.DEMO) return window.DEMO.api(path, opts);
  const res = await fetch(path.replace(/^\//, ''), { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || `Request failed (${res.status})`), { errors: json.errors });
  return json;
}
const LIST0 = { q: '', verdict: '', kind: '', site: '', writer: '', mine: false, from: '', to: '', limit: 100 };
const ui = {
  state: null, filter: { tab: '', kind: '', site: '', q: '', mine: false, verdict: '', sort: '', limit: 100 }, list: { ...LIST0 }, rulesGuide: 'quickref', detail: null, ruleData: null,
  sel: new Set(), lsel: new Set(), order: [], wdays: 30, msgFilter: '', actFilter: '', undo: null, lbOpen: null,
};
let RULES = {};

// ---------- formatting ----------
const ago = ms => {
  if (!ms) return '';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 0) return `in ${dur(-s * 1000)}`;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};
const dur = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m` : `${s}s`; };
const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const when = ms => (ms ? new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const siteOf = id => ui.state?.sites.find(s => s.id === id) || { id, label: String(id || '').toUpperCase() };
const site = id => `<span class="site ${esc(id)}">${esc(siteOf(id).label)}</span>`;
const initials = n => String(n || '?').split(/[\s,]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
// "Mine": the editor's own writers (Settings > My writers) get a badge everywhere.
const isMine = n => Boolean(n) && (ui.state?.myWriters || []).some(x => String(n).toLowerCase().includes(String(x).toLowerCase()));
const mineTag = '<span class="tag mine">Mine</span>';
const who = n => `<span class="who${isMine(n) ? ' mine' : ''}"><span class="avatar" aria-hidden="true">${esc(initials(n))}</span>${esc(n || 'Unknown writer')}${isMine(n) ? mineTag : ''}</span>`;
const ruleTitle = id => RULES[id]?.title || id;
const sevTag = v => (v ? `<span class="tag ${v}">${VERDICT[v]}</span>` : '');
// Findings the editor hid ("Not an issue") don't count anywhere.
const vis = fs => (fs || []).filter(f => !f.hidden);
const counts = fs => { const v = vis(fs), p = v.filter(f => f.severity === 'problem').length; return { p, c: v.length - p }; };
// The same key the server uses to tell findings apart between a check and its recheck.
const normText = t => String(t ?? '').toLowerCase().replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9'"]+/g, ' ').trim();
const fKey = f => `${f.rule}|${normText(String(f.evidence || '').replace(/^"|"$/g, ''))}`;
// Clipboard: the async API needs a secure page; Home Assistant on plain http falls back to a hidden textarea.
async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const ta = Object.assign(document.createElement('textarea'), { value: text });
  ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.append(ta); ta.select();
  const ok = document.execCommand('copy'); ta.remove();
  if (!ok) throw new Error('Couldn\'t copy. Select the text and copy it by hand.');
}
const countText = fs => { const { p, c } = counts(fs); return [p && `${p} problem${p > 1 ? 's' : ''}`, c && `${c} to check`].filter(Boolean).join(', ') || 'No issues'; };
const say = t => { $('#live').textContent = t; };
const plural = (n, w, many = `${w}s`) => `${n} ${n === 1 ? w : many}`;
const openCount = s => (s?.open || []).reduce((a, r) => a + r.n, 0);

// ---------- shell ----------
function route() {
  const [page = 'desk', id] = location.hash.replace(/^#\/?/, '').split('/');
  if (page === 'check') return { page: ui.lastPage || 'desk', id: Number(id) };
  return { page: PAGES.includes(page) ? page : 'desk', id: null };
}
const isDark = () => document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
function renderShell() {
  const cur = route().page, n = openCount(ui.state);
  document.title = n ? `(${n}) Editorial Monitor` : 'Editorial Monitor';
  const s = ui.state;
  const rows = s ? statusRows(s) : [];
  const bad = rows.some(r => r[0] === 'bad');
  $('#nav').innerHTML = NAV.map(([label, items]) => `<div class="nav-group"><span class="nav-label">${label}</span>${items.map(([id, l, ic]) => `<a class="nav-item${PRIMARY.includes(id) ? ' primary' : ''}" href="#/${id}"${cur === id ? ' aria-current="page"' : ''}>${icon(ic)}<span>${l}</span>${id === 'desk' && n ? `<span class="count num" aria-label="${n} need you">${n}</span>` : ''}</a>`).join('')}</div>`).join('')
    + `<button type="button" class="nav-item nav-more" id="more"${PRIMARY.includes(cur) ? '' : ' aria-current="page"'} aria-haspopup="dialog">${icon('menu')}<span>More</span>${bad ? '<span class="dot bad" role="img" aria-label="Something needs attention"></span>' : ''}</button>`;
  $('#side-foot').innerHTML = `${rows.length ? `<div class="status-card" aria-label="System status">${rows.map(([c, t, w]) => `<div class="status-row"><span class="dot ${c}" aria-hidden="true"></span><span>${esc(t)}</span>${w ? `<span class="when">${esc(w)}</span>` : ''}</div>`).join('')}</div>` : ''}
    <div class="btn-row"><button type="button" class="btn ghost" id="theme">${icon(isDark() ? 'sun' : 'moon')}${isDark() ? 'Light theme' : 'Dark theme'}</button><button type="button" class="btn ghost" id="show-keys" aria-keyshortcuts="Shift+Slash">${icon('keyboard')}Shortcuts</button></div>`;
}
function statusRows(s) {
  const h = s.health, sites = s.sites.filter(x => x.enabled), bad = sites.filter(x => h.board[x.id]?.ok === false);
  return [
    !s.setup.board ? ['off', 'Board not connected'] : bad.length ? ['bad', `Board: ${bad.map(x => x.label).join(', ')} down`] : ['ok', 'Board', ago(h.lastTick)],
    !s.setup.ai ? ['off', 'AI not set up'] : h.ai.ok === false ? ['bad', 'AI unavailable'] : ['ok', h.ai.engine ? `AI: ${h.ai.engine.replace(/ \(.*/, '')}` : 'AI ready', h.ai.error ? 'fallback' : ''],
    !s.setup.whatsapp ? ['off', 'WhatsApp not set up'] : !s.setup.sendWhatsApp ? ['off', 'WhatsApp paused'] : h.whatsapp.ok === false ? ['bad', 'WhatsApp failing'] : ['ok', 'WhatsApp'],
  ];
}
try { const t = localStorage.getItem('em-theme'); if (t) document.documentElement.dataset.theme = t; } catch { /* private mode */ }

// Same page again (a filter, the 10-second refresh): swap only the parts marked data-part and
// update the controls in place, so the control in use keeps focus and nothing jumps.
const controlKey = el => [...el.attributes].filter(x => x.name.startsWith('data-') && x.name !== 'data-kbd-item').map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('');
function patch(main, html, page) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const parts = [...tpl.content.querySelectorAll('[data-part]')];
  if (main.dataset.page !== page || !parts.length || parts.some(p => !main.querySelector(`[data-part="${p.dataset.part}"]`))) { main.innerHTML = html; main.dataset.page = page; return; }
  for (const p of parts) main.querySelector(`[data-part="${p.dataset.part}"]`).replaceWith(p);
  main.querySelectorAll('[role="radio"],[aria-pressed]').forEach(el => {
    const twin = tpl.content.querySelector(controlKey(el) || '#none');
    if (!twin) return;
    for (const k of ['aria-checked', 'aria-pressed']) if (twin.hasAttribute(k)) el.setAttribute(k, twin.getAttribute(k));
    if (el.innerHTML !== twin.innerHTML) el.innerHTML = twin.innerHTML;
  });
  rove(main);
}

async function render() {
  const { page, id } = route();
  if (page !== ui.lastPage) ui.lastPage = page;
  renderShell();
  try {
    const html = await PAGE_RENDER[page]();
    // Re-rendering replaces the page; keep keyboard focus on the same control.
    const a = document.activeElement, sel = a && $('#main').contains(a) ? (a.id ? `#${CSS.escape(a.id)}` : [...a.attributes].filter(x => x.name.startsWith('data-')).map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('')) : '';
    if (route().page === page) patch($('#main'), html, page);
    if (sel && !$('#main').contains(document.activeElement)) { rove(); $(sel, $('#main'))?.focus(); }
    renderShell();
  } catch (e) {
    $('#main').innerHTML = `<div class="card empty-state"><h3>This page couldn't load</h3><p>${esc(e.message)}. It tries again in a few seconds.</p></div>`;
  }
  if (id) openDetail(id); else closeDetail(false);
}
window.addEventListener('hashchange', render);

// ---------- desk ----------
function issueLine(c) {
  const f = vis(c.findings).find(x => x.severity === 'problem') || vis(c.findings)[0];
  if (!f) return '';
  const text = f.evidence && f.evidence.length <= 160 ? f.evidence : f.note || f.evidence;
  return `<span class="row-issue"><b>${esc(ruleTitle(f.rule))}:</b> ${esc(text)}</span>`;
}
function thumb(c) {
  const img = c.info?.image;
  if (c.kind === 'article' && img) return `<img class="thumb" src="${esc(img.preview || img.url)}" alt="" loading="lazy">`;
  if (c.kind === 'article' && c.status === 'done') return `<span class="thumb" title="No featured image">${icon('imageOff')}</span>`;
  return `<span class="thumb">${icon('pitch')}</span>`;
}
const deskParams = () => { const f = ui.filter; return new URLSearchParams(Object.entries({ tab: f.tab, kind: f.kind, site: f.site, q: f.q, mine: f.mine ? '1' : '', verdict: f.verdict, sort: f.sort, limit: f.limit }).filter(([, v]) => v)); };
const filtered = f => Boolean(f.kind || f.site || f.q || f.mine || f.verdict);
// A Desk row: select box, the story (opens the drawer), and Done (or Back on the Done tab).
function rowHtml(c) {
  const done = ui.filter.tab === 'done', sel = ui.sel.has(c.id), { p, c: k } = counts(c.findings);
  return `<li class="row-wrap${c.mine ? ' mine' : ''}${sel ? ' selected' : ''}">
  <label class="row-check"><input type="checkbox" data-sel="${c.id}"${sel ? ' checked' : ''}><span class="sr-only">Select ${esc(c.card.title)}</span></label>
  <button class="row" type="button" data-open="${c.id}">
    <span class="row-lead"><span class="sev ${c.verdict}">${icon(c.verdict, VERDICT[c.verdict])}</span>${thumb(c)}</span>
    <span class="row-main"><span class="row-title">${!c.seen && !done ? '<span class="unseen" role="img" aria-label="Not opened yet"></span>' : ''}${esc(c.card.title)}</span>
      <span class="row-meta">${site(c.card.site)}<span>${KIND[c.kind]}</span>${who(c.card.writer)}<span class="num">${done ? `Done ${ago(c.doneAt || c.finishedAt)}` : ago(c.finishedAt)}</span></span>
      ${issueLine(c)}</span>
    <span class="row-side">${p ? `<span class="tag problem num" aria-label="${p} problems">${p}</span>` : ''}${k ? `<span class="tag check num" aria-label="${k} to check">${k}</span>` : ''}</span>
  </button>
  ${done ? `<button type="button" class="btn ghost sm row-act" data-undone="${c.id}" aria-label="Back to Needs you: ${esc(c.card.title)}">${icon('undo')}<span class="lbl">Back</span></button>`
    : `<button type="button" class="btn sm row-act" data-done="${c.id}" aria-label="Done: ${esc(c.card.title)}" title="Handled: take it off the Desk">${icon('done')}<span class="lbl">Done</span></button>`}</li>`;
}

function ring(c, minutes) {
  const total = minutes * 60000, deadline = c.card.created + total, left = deadline - Date.now();
  const r = 11, len = 2 * Math.PI * r;
  const late = left <= 0;
  return `<span class="countdown${late ? ' late' : ''}" data-deadline="${deadline}" data-total="${total}" data-alerted="${c.sourcesAlerted ? 1 : 0}">
    <svg class="ring" viewBox="0 0 28 28" aria-hidden="true"><circle class="track" cx="14" cy="14" r="${r}"/><circle class="prog" cx="14" cy="14" r="${r}" stroke-dasharray="${len.toFixed(2)}" stroke-dashoffset="${(len * Math.max(0, left) / total).toFixed(2)}"/></svg>
    <span class="timer num">${late ? (c.sourcesAlerted ? 'Alerted' : 'Due') : clock(left)}</span></span>`;
}

async function pageDesk() {
  const f = ui.filter;
  const s = ui.state = await api(`/api/state?${deskParams()}`);
  const done = s.tab === 'done';
  const sum = fn => s.open.filter(fn).reduce((a, r) => a + r.n, 0);
  const n = sum(() => true), p = sum(r => r.verdict === 'problem'), ck = n - p, mine = sum(r => r.mine), unseen = sum(r => !r.seen);
  ui.order = s.needs.map(c => c.id);
  ui.sel = new Set([...ui.sel].filter(id => ui.order.includes(id)));
  const perSite = s.sites.map(x => ({ ...x, p: sum(r => r.site === x.id && r.verdict === 'problem'), c: sum(r => r.site === x.id && r.verdict === 'check') }));
  const max = Math.max(1, ...perSite.map(x => x.p + x.c));
  const missing = [!s.setup.board && 'the board feed token', !s.setup.ai && 'an AI key', !s.setup.whatsapp && 'WhatsApp'].filter(Boolean);

  const hero = `<section class="card hero" aria-label="Summary"><div class="hero-main">
      <div><div class="hero-label">Needs you</div>
        <div class="hero-num${n ? '' : ' zero'}"><strong class="num">${n}</strong><span>${n ? `open ${n === 1 ? 'story' : 'stories'}` : 'Nothing waiting'}</span></div>
        <div class="split"><span class="key"><span class="sq problem" aria-hidden="true"></span><b class="num">${p}</b> with problems</span><span class="key"><span class="sq check" aria-hidden="true"></span><b class="num">${ck}</b> to check</span>${mine ? `<span class="key">${mineTag}<b class="num">${mine}</b></span>` : ''}${unseen ? `<span class="key"><span class="unseen" aria-hidden="true"></span><b class="num">${unseen}</b> not opened</span>` : ''}<span class="key"><span class="sq done" aria-hidden="true"></span><b class="num">${s.doneToday}</b> done today</span></div></div>
      <div class="bars" role="img" aria-label="${esc(`Open stories by site. ${perSite.map(x => `${x.label}: ${x.p} with problems, ${x.c} to check`).join('; ')}`)}">
        <div class="bars-title" aria-hidden="true">Open stories by site</div>
        ${perSite.map(x => `<div class="bar-row" aria-hidden="true"><span class="site ${x.id}">${x.label}</span><span class="bar"><i class="problem" style="width:${(x.p / max) * 100}%"></i><i class="check" style="width:${(x.c / max) * 100}%"></i></span><span class="n num">${x.p + x.c}</span></div>`).join('')}
      </div></div></section>`;
  const setup = missing.length ? `<div class="callout"><p><strong>Finish setup.</strong> Add ${missing.join(', ').replace(/, ([^,]*)$/, ' and $1')} to start monitoring.</p><a class="btn primary sm" href="#/settings">Open settings</a></div>` : '';
  const kinds = [['', 'All'], ['pitch', 'Pitches'], ['article', 'Articles']];
  const verdicts = [['', 'All issues'], ['problem', 'Problems'], ['check', 'To check']];
  const sorts = [{ value: '', label: done ? 'Recently done' : 'Most serious first' }, { value: 'new', label: 'Newest first' }, { value: 'old', label: 'Oldest first' }];
  const toolbar = `<div class="toolbar"><div class="toolbar-l"><div class="seg" role="radiogroup" aria-label="List"><button type="button" role="radio" aria-checked="${!done}" data-dtab="">Needs you <span class="num muted">${n}</span></button><button type="button" role="radio" aria-checked="${done}" data-dtab="done">Done</button></div>
      <div class="search-wrap">${icon('search')}<label class="sr-only" for="dq">Search the Desk</label><input id="dq" class="input" type="search" placeholder="Search headlines or writers" value="${esc(f.q)}"></div></div>
    <div class="toolbar-r" role="group" aria-label="Filters"><button type="button" class="pill" aria-pressed="${f.mine}" data-fmine>${mineTag}<span class="sr-only">only</span><span class="n num">${mine}</span></button>
      <div class="seg" role="radiogroup" aria-label="Severity">${verdicts.map(([k, l]) => `<button type="button" role="radio" aria-checked="${f.verdict === k}" data-fverdict="${k}">${l}</button>`).join('')}</div>
      <div class="seg" role="radiogroup" aria-label="Kind">${kinds.map(([k, l]) => `<button type="button" role="radio" aria-checked="${f.kind === k}" data-fkind="${k}">${l}</button>`).join('')}</div>
      ${s.sites.map(x => `<button type="button" class="pill" aria-pressed="${f.site === x.id}" data-fsite="${x.id}"><span class="site ${x.id}">${x.label}</span><span class="n num">${sum(r => r.site === x.id)}</span></button>`).join('')}
      ${listbox('fsort', 'Sort', sorts, f.sort, { attrs: 'data-fsort', srLabel: true })}</div></div>`;
  const selN = ui.sel.size, allSel = s.needs.length > 0 && s.needs.every(c => ui.sel.has(c.id));
  const head = `<div class="list-head"><label class="row-check"><input type="checkbox" data-sel-all${allSel ? ' checked' : ''}><span class="sr-only">Select all shown</span></label>
    <span class="list-count">${selN ? `<b class="num">${selN}</b> selected` : `${plural(s.shown, 'story', 'stories')}${s.needs.length < s.shown ? `, showing ${s.needs.length}` : ''}`}</span>
    <span class="list-actions">${selN ? `${done ? `<button type="button" class="btn sm" data-bulk-undone>${icon('undo')}Back to Needs you (${selN})</button>` : `<button type="button" class="btn primary sm" data-bulk-done>${icon('done')}Done (${selN})</button>`}<button type="button" class="btn ghost sm" data-sel-clear>Clear selection</button>`
      : (!done && s.shown ? `<button type="button" class="btn ghost sm" data-done-all>${icon('done')}Done with all${filtered(f) ? ' shown' : ''} (${s.shown})</button>` : '')}</span></div>`;
  const empty = done ? ['Nothing marked Done yet', 'Stories you mark Done move here, so you can put one back.']
    : filtered(f) ? ['Nothing for this filter', 'Clear the filters to see everything that needs you.']
    : ['You\'re all caught up', 'Pitches are checked as soon as their sources are added, and articles once they go live. Anything that needs you shows up here and on WhatsApp.'];
  const list = s.needs.length ? `<div class="card list-card">${head}<ul class="list">${s.needs.map(rowHtml).join('')}</ul>${s.needs.length < s.shown ? `<div class="load-more"><button type="button" class="btn" data-more-desk>Show ${Math.min(100, s.shown - s.needs.length)} more</button></div>` : ''}</div>`
    : `<div class="card empty-state"><span class="badge-ic">${icon('done')}</span><h3>${empty[0]}</h3><p>${empty[1]}</p>${filtered(f) ? '<button type="button" class="btn" data-clear-filters>Clear filters</button>' : ''}</div>`;
  const mini = (rows, right, emptyText) => (rows.length ? `<ul class="mini">${rows.map(k => `<li><button type="button" class="mini-row" data-open="${k.id}"><span><span class="mini-title">${esc(k.card.title)}</span><span class="mini-meta">${site(k.card.site)}${who(k.card.writer)}</span></span>${right(k)}</button></li>`).join('')}</ul>` : `<p class="empty">${emptyText}</p>`);
  const live = `<div class="live">
    <section class="card" aria-labelledby="h-src"><div class="card-head"><h2 id="h-src">Waiting for sources</h2><span class="meta-r">Alert after ${s.sourcesMinutes} min</span></div>
      ${mini(s.waitingSources, k => ring(k, s.sourcesMinutes), 'No pitch is waiting for sources.')}</section>
    <section class="card" aria-labelledby="h-run"><div class="card-head"><h2 id="h-run">Being checked</h2><span class="meta-r num">${s.running.length}</span></div>
      ${mini(s.running, k => `<span class="tag neutral">${KIND[k.kind]}</span>`, 'Nothing in the queue.')}</section>
    <section class="card" aria-labelledby="h-pub"><div class="card-head"><h2 id="h-pub">Scheduled to go live</h2><span class="meta-r num">${s.waitingPublish.length}</span></div>
      ${mini(s.waitingPublish, k => `<span class="mini-meta num">${k.nextTry > Date.now() ? `next look ${ago(k.nextTry)}` : 'looking now'}</span>`, 'No scheduled article is waiting.')}</section>
  </div>`;
  const by = (siteId, kind, verdict) => s.today.filter(r => r.site === siteId && (!kind || r.kind === kind) && (!verdict || r.verdict === verdict)).reduce((a, r) => a + r.n, 0);
  const active = s.sites.filter(x => by(x.id));
  const today = `<section class="card table-card today" aria-labelledby="h-today"><div class="card-head"><h2 id="h-today">Last 24 hours</h2></div>
    ${active.length ? `<table class="t num"><caption class="sr-only">Checks in the last 24 hours by site</caption><thead><tr><th scope="col">Site</th><th scope="col">Pitches</th><th scope="col">Articles</th><th scope="col">Problems</th><th scope="col">To check</th><th scope="col">Passed</th></tr></thead>
    <tbody>${active.map(x => `<tr><th scope="row">${site(x.id)}${x.enabled ? '' : ' <span class="muted">(off)</span>'}</th><td>${by(x.id, 'pitch')}</td><td>${by(x.id, 'article')}</td><td>${by(x.id, '', 'problem')}</td><td>${by(x.id, '', 'check')}</td><td>${by(x.id, '', 'clear')}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Nothing was checked in the last 24 hours.</p>'}</section>`;
  return `<header class="head"><div><h1>Desk</h1><p>Stories that break a rule or need a second look, most serious first. Press Done when you've handled one; it moves to the Done tab, where you can put it back.</p></div></header>
    <div data-part="top">${setup}${hero}</div><div class="desk"><section aria-label="Stories">${toolbar}<div data-part="list">${list}</div></section><div data-part="live">${live}</div></div><div data-part="today">${today}</div>
    <p class="foot">Editorial Monitor ${esc(s.version)}. Running since ${when(s.startedAt)}.</p>`;
}

// Done (off the Desk) for some checks, or for everything the Desk filter shows, with Undo.
async function markDone(ids, all) {
  const r = await api('/api/checks/done', { method: 'POST', body: all ? { all } : { ids } });
  ui.sel.clear(); ui.lsel.clear();
  const back = r.ids;
  toast(back.length === 1 ? 'Done. It\'s in the Done tab.' : `${back.length} stories done. They're in the Done tab.`, async () => {
    await api('/api/checks/undone', { method: 'POST', body: { ids: back } });
    toast(back.length === 1 ? 'Back in Needs you' : `${back.length} stories back in Needs you`);
    await render();
  });
  await render();
  return back;
}
async function markUndone(ids) {
  await api('/api/checks/undone', { method: 'POST', body: { ids } });
  ui.sel.clear(); ui.lsel.clear();
  toast(ids.length === 1 ? 'Back in Needs you' : `${ids.length} stories back in Needs you`, async () => { await api('/api/checks/done', { method: 'POST', body: { ids } }); await render(); });
  await render();
}

// ---------- toast with Undo ----------
let toastTimer;
function toast(text, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${undo ? `<button type="button" class="btn sm" id="toast-undo">${icon('undo')}Undo</button>` : ''}<button type="button" class="btn ghost icon-only sm" id="toast-x" aria-label="Dismiss">${icon('x')}</button>`;
  el.hidden = false; ui.undo = undo || null; say(text);
  clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 10000);
}
function hideToast() { $('#toast').hidden = true; ui.undo = null; }

// ---------- listbox ----------
// The house replacement for a native select: a button showing the value and a popup list with
// arrows, Home/End, typeahead, Enter or Space to pick and Escape to close.
function listbox(k, label, opts, value, { hint = '', attrs = '', srLabel = false } = {}) {
  const cur = opts.find(o => o.value === value) || opts[0];
  return `<div class="field lb" data-lb="${k}"><span class="label${srLabel ? ' sr-only' : ''}" id="l-${k}">${label}</span><div class="lb-wrap">
    <button type="button" class="input lb-btn" id="f-${k}" value="${esc(cur?.value ?? '')}" aria-haspopup="listbox" aria-expanded="false" aria-controls="lb-${k}" aria-labelledby="l-${k} f-${k}" ${attrs}><span class="lb-val">${esc(cur?.label ?? '')}</span>${icon('down')}</button>
    <ul class="lb-list" role="listbox" id="lb-${k}" tabindex="-1" aria-labelledby="l-${k}" hidden>${opts.map((o, i) => `<li role="option" id="lb-${k}-${i}" data-value="${esc(o.value)}" aria-selected="${o.value === cur?.value}"><span class="lb-name">${esc(o.label)}</span>${o.desc ? `<span class="lb-desc">${esc(o.desc)}</span>` : ''}</li>`).join('')}</ul></div>
    ${hint ? `<span class="hint">${hint}</span>` : ''}<span class="err" data-err="${k}"></span></div>`;
}
const lbList = btn => document.getElementById(btn.getAttribute('aria-controls'));
function lbActive(list, opt) {
  list.querySelectorAll('.active').forEach(x => x.classList.remove('active'));
  if (!opt) return;
  opt.classList.add('active'); list.setAttribute('aria-activedescendant', opt.id); opt.scrollIntoView({ block: 'nearest' });
}
function lbOpen(btn) {
  closeLb();
  const list = lbList(btn);
  list.hidden = false; btn.setAttribute('aria-expanded', 'true'); ui.lbOpen = btn;
  lbActive(list, list.querySelector('[aria-selected="true"]') || list.querySelector('[role="option"]'));
  list.focus();
}
function closeLb(focus) {
  const btn = ui.lbOpen; if (!btn) return;
  const list = lbList(btn); if (list) list.hidden = true;
  btn.setAttribute('aria-expanded', 'false'); ui.lbOpen = null;
  if (focus) btn.focus();
}
function lbPick(btn, opt) {
  btn.value = opt.dataset.value;
  btn.querySelector('.lb-val').textContent = opt.querySelector('.lb-name').textContent;
  lbList(btn).querySelectorAll('[role="option"]').forEach(o => o.setAttribute('aria-selected', o === opt));
  closeLb(true);
  btn.dispatchEvent(new CustomEvent('lbchange', { bubbles: true }));
}
let lbTyped = '', lbTypedAt = 0;
document.addEventListener('keydown', e => {
  const btn = e.target.closest?.('.lb-btn');
  if (btn && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); lbOpen(btn); return; }
  const list = e.target.closest?.('.lb-list');
  if (!list || !ui.lbOpen) return;
  const opts = [...list.querySelectorAll('[role="option"]')], i = opts.indexOf(list.querySelector('.active'));
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); lbActive(list, opts[Math.min(opts.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))]); }
  else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); lbActive(list, opts[e.key === 'Home' ? 0 : opts.length - 1]); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (opts[i]) lbPick(ui.lbOpen, opts[i]); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLb(true); }
  else if (e.key === 'Tab') closeLb();
  else if (e.key.length === 1) {
    lbTyped = Date.now() - lbTypedAt < 700 ? lbTyped + e.key.toLowerCase() : e.key.toLowerCase(); lbTypedAt = Date.now();
    const hit = opts.find(o => o.textContent.trim().toLowerCase().startsWith(lbTyped)) || opts.find(o => o.textContent.toLowerCase().includes(lbTyped));
    if (hit) lbActive(list, hit);
  }
}, true);
document.addEventListener('click', e => {
  const btn = e.target.closest('.lb-btn');
  if (btn) { if (ui.lbOpen === btn) closeLb(true); else lbOpen(btn); return; }
  const opt = e.target.closest('.lb-list [role="option"]');
  if (opt && ui.lbOpen) { lbPick(ui.lbOpen, opt); return; }
  if (ui.lbOpen && !e.target.closest('.lb-list')) closeLb();
});

// ---------- all checks ----------
const resultTag = c => (c.status === 'done' ? `${sevTag(c.verdict)}${c.dismissed ? ' <span class="tag neutral">Done</span>' : ''}` : `<span class="tag neutral">${STATUS[c.status] || c.status}</span>`);
const checkRowHtml = c => `<tr data-open="${c.id}" tabindex="0" class="${c.mine ? 'mine' : ''}${ui.lsel.has(c.id) ? ' selected' : ''}"><td class="cb"><label class="row-check"><input type="checkbox" data-lsel="${c.id}"${ui.lsel.has(c.id) ? ' checked' : ''}><span class="sr-only">Select ${esc(c.card.title)}</span></label></td><td>${resultTag(c)}</td>
  <td class="title-cell">${esc(c.card.title)}</td><td>${site(c.card.site)}</td><td class="hide-sm">${KIND[c.kind]}</td><td class="hide-sm">${who(c.card.writer)}</td>
  <td class="hide-sm muted">${c.status === 'done' ? esc(countText(c.findings)) : esc(c.error || '')}</td><td class="num muted">${ago(c.finishedAt || c.created)}</td></tr>`;
const dayMs = d => (d ? Date.parse(`${d}T00:00`) : '');
async function pageChecks() {
  if (!ui.state) ui.state = await api('/api/state');
  const l = ui.list;
  const p = new URLSearchParams(Object.entries({ q: l.q, verdict: l.verdict, kind: l.kind, site: l.site, writer: l.writer, mine: l.mine ? '1' : '', from: dayMs(l.from), to: l.to ? dayMs(l.to) + 86400000 : '', limit: l.limit }).filter(([, v]) => v));
  const { checks, total, writers } = await api(`/api/checks?${p}`);
  ui.order = checks.map(c => c.id);
  ui.lsel = new Set([...ui.lsel].filter(id => ui.order.includes(id)));
  const seg = (key, opts, label) => `<div class="seg" role="radiogroup" aria-label="${label}">${opts.map(([v, t]) => `<button type="button" role="radio" aria-checked="${l[key] === v}" data-l${key}="${v}">${t}</button>`).join('')}</div>`;
  const names = [...writers].sort((a, b) => isMine(b) - isMine(a));
  const any = l.q || l.verdict || l.kind || l.site || l.writer || l.mine || l.from || l.to;
  const selN = ui.lsel.size;
  const bulk = `<div class="list-head"><span class="list-count">${selN ? `<b class="num">${selN}</b> selected` : `${plural(total, 'check')}${checks.length < total ? `, showing ${checks.length}` : ''}`}</span>
    <span class="list-actions">${selN ? `<button type="button" class="btn primary sm" data-lbulk-done>${icon('done')}Done (${selN})</button><button type="button" class="btn sm" data-lbulk-undone>${icon('undo')}Back to Needs you (${selN})</button><button type="button" class="btn ghost sm" data-lsel-clear>Clear selection</button>` : ''}</span></div>`;
  return `<header class="head"><div><h1>All checks</h1><p>Every pitch and article the monitor has looked at, newest first. Select rows to mark them Done or put them back on the Desk.</p></div>
      <div class="head-actions"><div class="search-wrap">${icon('search')}<label class="sr-only" for="q">Search headlines and writers</label><input id="q" class="input" type="search" placeholder="Search headlines or writers" value="${esc(l.q)}"></div></div></header>
    <div class="toolbar"><div class="toolbar-l">${seg('verdict', [['', 'Any'], ['problem', 'Problems'], ['check', 'To check'], ['clear', 'Passed'], ['open', 'In progress']], 'Result')}${seg('kind', [['', 'Both'], ['pitch', 'Pitches'], ['article', 'Articles']], 'Kind')}
      <button type="button" class="pill" aria-pressed="${l.mine}" data-lmine>${mineTag}<span class="sr-only">only</span></button></div>
      <div class="toolbar-r" role="group" aria-label="Site">${ui.state.sites.map(s => `<button type="button" class="pill" aria-pressed="${l.site === s.id}" data-lsite-toggle="${s.id}"><span class="site ${s.id}">${s.label}</span></button>`).join('')}</div></div>
    <div class="toolbar filters2">${listbox('lwriter', 'Writer', [{ value: '', label: 'All writers' }, ...names.map(w => ({ value: w, label: isMine(w) ? `${w} (Mine)` : w }))], l.writer, { attrs: 'data-lwriter', srLabel: true })}
      <div class="date-range"><label for="lfrom">From</label><input id="lfrom" class="input" type="date" data-ldate="from" value="${esc(l.from)}"><label for="lto">to</label><input id="lto" class="input" type="date" data-ldate="to" value="${esc(l.to)}"></div>
      ${any ? '<button type="button" class="btn ghost sm" data-lclear>Clear filters</button>' : ''}</div>
    <div data-part="checks">${checks.length ? `<div class="card table-card">${bulk}<table class="t"><caption class="sr-only">Checks</caption><thead><tr><th scope="col" class="cb"><span class="sr-only">Select</span></th><th scope="col">Result</th><th scope="col">Headline</th><th scope="col">Site</th><th scope="col" class="hide-sm">Kind</th><th scope="col" class="hide-sm">Writer</th><th scope="col" class="hide-sm">Issues</th><th scope="col">When</th></tr></thead><tbody>${checks.map(checkRowHtml).join('')}</tbody></table>
      ${checks.length < total ? `<div class="load-more"><button type="button" class="btn" data-more-list>Show ${Math.min(100, total - checks.length)} more</button></div>` : ''}</div>`
      : `<div class="card empty-state"><h3>No checks match</h3><p>Clear the search or pick another filter.</p>${any ? '<button type="button" class="btn" data-lclear>Clear filters</button>' : ''}</div>`}</div>`;
}

// ---------- writers ----------
async function pageWriters() {
  await loadRules();
  if (!ui.state) ui.state = await api('/api/state');
  const { writers } = await api(`/api/writers?days=${ui.wdays}`);
  ui.writers = writers;
  const days = `<div class="seg" role="radiogroup" aria-label="Period">${[7, 30, 90].map(d => `<button type="button" role="radio" aria-checked="${ui.wdays === d}" data-wdays="${d}">${d} days</button>`).join('')}</div>`;
  return `<header class="head"><div><h1>Writers</h1><p>A note on one article is a note for all of them, so each writer's most common issues are worth passing on. Copy feedback writes the message for you, with a real example and its fix. Your writers come first.</p></div><div class="head-actions">${days}</div></header>
  <div data-part="writers">${writers.length ? `<div class="card table-card"><table class="t"><caption class="sr-only">Writers and their most common issues in the last ${ui.wdays} days</caption><thead><tr><th scope="col">Writer</th><th scope="col">Checks</th><th scope="col">Problems</th><th scope="col" class="hide-sm">Passed</th><th scope="col">Most common issues</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
  <tbody>${writers.map(w => `<tr data-writer="${esc(w.writer)}" tabindex="0" class="${w.mine ? 'mine' : ''}"><td class="title-cell">${who(w.writer)}<div class="mini-meta">${w.sites.map(site).join('')}</div></td><td class="num">${w.checks}</td><td class="num">${w.problems}</td><td class="num hide-sm">${w.clear}</td>
  <td><div class="btn-row">${w.top.map(([r, n]) => `<span class="tag neutral">${esc(ruleTitle(r))} <span class="num muted">${n}</span></span>`).join('') || '<span class="muted">None</span>'}</div></td>
  <td><div class="btn-row nowrap"><button type="button" class="btn ghost sm" data-writer="${esc(w.writer)}">${icon('list')}<span>Stories</span></button>${w.top.length ? `<button type="button" class="btn sm" data-feedback="${esc(w.writer)}">${icon('copy')}<span>Copy feedback</span></button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>`
    : `<div class="card empty-state"><h3>No checks in the last ${ui.wdays} days</h3><p>Writers appear here after their first pitch or article is checked.</p></div>`}</div>`;
}

// ---------- rules ----------
async function loadRules() { if (!ui.ruleData) { ui.ruleData = await api('/api/rules'); RULES = Object.fromEntries(ui.ruleData.rules.map(r => [r.id, r])); } return ui.ruleData; }
const shortGuide = t => t.replace(/ guide$/, '').replace('Syndication quick reference', 'Quick reference').replace('Embeds, images and WordPress', 'WordPress').replace('Content and accuracy', 'Content');
async function pageRules() {
  const d = await loadRules();
  const g = d.guides.find(x => x.key === ui.rulesGuide) || d.guides[0];
  const by = { code: ['clear', 'Code'], ai: ['accent', 'AI'], manual: ['neutral', 'Not checkable'] };
  const rules = d.rules.filter(r => r.guide === g.key);
  const total = d.rules.reduce((a, r) => ({ ...a, [r.by]: (a[r.by] || 0) + 1 }), {});
  return `<header class="head"><div><h1>Rules</h1><p>The seven guides exactly as the monitor reads them: ${total.code} rules are checked by code, ${total.ai} judged by AI, and ${total.manual || 0} can't be checked from outside. ${d.status.refreshedAt ? `Downloaded ${ago(Date.parse(d.status.refreshedAt))}.` : 'This is the copy that ships with the add-on.'}</p></div>
    <div class="head-actions"><button type="button" class="btn" id="refresh-rules">${icon('refresh')}Download again</button></div></header>
    <div class="toolbar"><div class="seg" role="radiogroup" aria-label="Guide">${d.guides.map(x => `<button type="button" role="radio" aria-checked="${x.key === g.key}" data-guide="${x.key}">${esc(shortGuide(x.title))}</button>`).join('')}</div></div>
    <div class="rules" data-part="rules"><section class="card" aria-labelledby="h-doc"><div class="card-head"><h2 id="h-doc">${esc(g.title)}</h2><a class="btn ghost sm" href="${esc(g.url)}" target="_blank" rel="noopener">${icon('external')}Google Docs</a></div><div class="doc">${esc(g.text)}</div></section>
    <section class="card" aria-labelledby="h-checks"><div class="card-head"><h2 id="h-checks">What's checked from this guide</h2><span class="meta-r num">${rules.length}</span></div>
      ${rules.map(r => `<div class="rule"><div><strong>${esc(r.title)}</strong><q>${esc(r.quote)}</q></div><span class="tag ${by[r.by][0]}">${by[r.by][1]}</span></div>`).join('') || '<p class="empty">This guide is covered through the others.</p>'}</section></div>`;
}

// ---------- messages / activity ----------
// WhatsApp's *bold* and _italic_ as they look on the phone, and links that open.
const waHtml = t => esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,:]|$)/gm, '$1<i>$2</i>').replace(/https?:\/\/[^\s<]*[^\s<.,:;!?)]/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
async function pageMessages() {
  if (!ui.state) ui.state = await api('/api/state');
  const { messages } = await api('/api/messages');
  const shown = ui.msgFilter === 'failed' ? messages.filter(m => m.status === 'failed') : messages;
  const failed = messages.filter(m => m.status === 'failed').length;
  const st = m => (m.status === 'sent' ? '<span class="tag clear">Sent</span>' : m.status === 'failed' ? '<span class="tag problem">Failed</span>' : `<span class="tag neutral">${esc(m.status)}</span>`);
  const seg = `<div class="seg" role="radiogroup" aria-label="Show"><button type="button" role="radio" aria-checked="${!ui.msgFilter}" data-msgf="">All</button><button type="button" role="radio" aria-checked="${ui.msgFilter === 'failed'}" data-msgf="failed">Failed <span class="num muted">${failed}</span></button></div>`;
  return `<header class="head"><div><h1>Messages</h1><p>Everything sent to WhatsApp, newest first, as it looks on the phone.</p></div><div class="head-actions">${seg}</div></header>
  <div data-part="msgs">${shown.length ? `<div class="msgs">${shown.map(m => `<article class="card msg"><div class="msg-head">${st(m)}<span class="num">${when(m.at)}</span><span>${esc(m.kind.replace('_', ' '))}</span>${m.site ? site(m.site) : ''}<span class="msg-actions">${m.check_id ? `<button type="button" class="btn ghost sm" data-open="${m.check_id}">${icon('external')}Open story</button>` : ''}${m.status === 'failed' ? `<button type="button" class="btn sm" data-resend="${m.id}">${icon('send')}Send again</button>` : ''}</span></div>${m.error ? `<p class="status-line bad">${esc(m.error)}</p>` : ''}<p class="wa">${waHtml(m.text)}</p></article>`).join('')}</div>`
    : `<div class="card empty-state"><h3>${ui.msgFilter ? 'No failed messages' : 'No messages yet'}</h3><p>${ui.msgFilter ? 'Every message went through.' : 'Alerts appear here as they are sent. Settings has a button to send a test message.'}</p></div>`}</div>`;
}
async function pageActivity() {
  const { events } = await api('/api/events');
  const shown = ui.actFilter === 'error' ? events.filter(e => e.level === 'error') : events;
  const errs = events.filter(e => e.level === 'error').length;
  const seg = `<div class="seg" role="radiogroup" aria-label="Show"><button type="button" role="radio" aria-checked="${!ui.actFilter}" data-actf="">All</button><button type="button" role="radio" aria-checked="${ui.actFilter === 'error'}" data-actf="error">Errors <span class="num muted">${errs}</span></button></div>`;
  return `<header class="head"><div><h1>Activity</h1><p>What the monitor did, and anything that went wrong.</p></div><div class="head-actions">${seg}</div></header>
  <div data-part="events"><div class="card table-card"><table class="t"><caption class="sr-only">Activity log</caption><thead><tr><th scope="col">When</th><th scope="col">Level</th><th scope="col">What happened</th></tr></thead><tbody>
  ${shown.map(e => `<tr><td class="num muted">${when(e.at)}</td><td>${e.level === 'error' ? '<span class="tag problem">Error</span>' : '<span class="tag neutral">Info</span>'}</td><td>${esc(e.text)}</td></tr>`).join('') || `<tr><td colspan="3" class="muted">${ui.actFilter ? 'No errors.' : 'Nothing yet.'}</td></tr>`}</tbody></table></div></div>`;
}

// ---------- settings ----------
let draft = null;
const KEY_LISTS = ['cloudflareKeys', 'geminiKeys', 'mimoKeys'];
async function pageSettings() {
  const { settings: s, sites, timezone } = await api('/api/settings');
  // Cloudflare's own model list (cached on the add-on for 6 hours), for the model pickers.
  ui.cfModels = s.cloudflareKeys.length ? await api('/api/cloudflare/models').catch(e => ({ models: [], error: e.message })) : { models: [], error: 'Add a Cloudflare key and save to choose from Cloudflare\'s models.' };
  draft = { switches: {}, sites: {}, keys: Object.fromEntries(KEY_LISTS.map(k => [k, { keep: s[k].map(x => x.i), add: [] }])), ignores: s.ignores.map(x => ({ ...x })), ignoresChanged: false };
  ui.settings = s;
  const text = (k, label, hint, type = 'text', ph = '') => `<div class="field"><label for="f-${k}">${label}</label><input class="input" id="f-${k}" data-k="${k}" type="${type}" value="${type === 'password' ? '' : esc(s[k])}" placeholder="${esc(type === 'password' ? (s[k] ? `Saved, ends ${s[k].replace('set, ends ', '')}. Type to replace.` : 'Not set') : ph)}" autocomplete="off" spellcheck="false">${hint ? `<span class="hint">${hint}</span>` : ''}<span class="err" data-err="${k}"></span></div>`;
  const num = (k, label, hint, min, max) => `<div class="field"><label for="f-${k}">${label}</label><input class="input num" id="f-${k}" data-k="${k}" data-num type="number" min="${min}" max="${max}" step="1" value="${esc(s[k])}">${hint ? `<span class="hint">${hint}</span>` : ''}<span class="err" data-err="${k}"></span></div>`;
  const sw = (k, label, hint) => `<div class="switch-row"><span class="text"><span class="label" id="l-${k}">${label}</span>${hint ? `<span class="hint">${hint}</span>` : ''}</span><button type="button" class="switch" role="switch" aria-checked="${Boolean(s[k])}" aria-labelledby="l-${k}" data-sw="${k}"></button></div>`;
  const section = (id, title, sub, body) => `<section class="card section" id="sec-${id}" aria-labelledby="h-${id}"><div class="card-head"><h2 id="h-${id}">${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div><div class="fields">${body}</div></section>`;
  const sections = [
    ['mine', 'My writers', 'Stories by these writers get a Mine badge, sort first on the Desk and say (Mine) on WhatsApp. A writer counts if their name contains one of these.',
      `<div class="field"><label for="f-myWriters">Names</label><input class="input" id="f-myWriters" data-k="myWriters" data-list value="${esc(s.myWriters.join(', '))}" autocomplete="off" spellcheck="false"><span class="hint">Separate names with commas, for example Sadik, Tawhid, Sayed.</span><span class="err" data-err="myWriters"></span></div>`],
    ['board', 'Gamurs board', 'Where the cards come from.', `<div class="grid2">${text('boardUrl', 'Board address', '', 'url', 'https://writer-board.gamurs.group')}${text('boardToken', 'Feed token', 'The PDC Monitor feed token from the board\'s Admin page.', 'password')}</div>`],
    ['ai', 'AI keys', 'Providers are tried in the order below; within each, keys are tried in order. A Cloudflare account whose free 10,000 neurons are used up rests until 00:00 UTC, a rate-limited key rests for 2 minutes and a refused key for 30, while the next one takes over.',
      `${orderList(s.aiOrder)}<hr class="divider">
       ${keyList('cloudflareKeys', 'Cloudflare Workers AI keys', s.cloudflareKeys)}
       <div class="models-head"><span class="hint">${ui.cfModels.models.length ? `${plural(ui.cfModels.models.length, 'text model')} from Cloudflare${ui.cfModels.at ? `, listed ${ago(ui.cfModels.at)}` : ''}. Costs are estimates for one article check.` : esc(ui.cfModels.error || 'Cloudflare\'s model list couldn\'t be read.')}</span>${s.cloudflareKeys.length ? `<button type="button" class="btn ghost sm" id="refresh-models">${icon('refresh')}Refresh list</button>` : ''}</div>
       ${ui.cfModels.models.length ? `${modelPicker('cloudflareModel', 'Cloudflare model', 'Full review of each pitch and article.', s.cloudflareModel)}${modelPicker('cloudflareFactModel', 'Cloudflare fact-check model', 'Checks each headline claim against its source. A stronger model is worth it here.', s.cloudflareFactModel)}`
    : `<div class="grid2">${text('cloudflareModel', 'Cloudflare model', 'Full review of each pitch and article.')}${text('cloudflareFactModel', 'Cloudflare fact-check model', 'Checks each headline claim against its source.')}</div>`}<hr class="divider">
       ${keyList('geminiKeys', 'Gemini keys', s.geminiKeys)}<hr class="divider">${keyList('mimoKeys', 'MiMo keys', s.mimoKeys)}<hr class="divider">
       <div class="grid2">${text('geminiModel', 'Gemini model', 'Full review on Gemini.')}${text('factModel', 'Gemini fact-check model', 'Headline fact check on Gemini. Its findings are always marked To check.')}${text('mimoModel', 'MiMo model', 'Full review and fact check on MiMo, with thinking off.')}</div>
       <div class="btn-row"><button type="button" class="btn" id="test-ai">${icon('refresh')}Test every key</button><span class="status-line" id="ai-status" role="status"></span></div>`],
    ['whatsapp', 'WhatsApp', 'Sent through the PDC WhatsApp Bridge.', `<div class="grid2">${text('bridgeToken', 'Bridge token', 'The bridge\'s api_token.', 'password')}${text('whatsappTo', 'Your number', 'The bridge\'s recipient, for example +8801XXXXXXXXX.', 'tel', '+8801XXXXXXXXX')}</div>${text('bridgeUrl', 'Bridge address (optional)', 'Leave empty and the PDC bridge add-on is found automatically.', 'url', 'http://...:8787')}
       ${sw('sendWhatsApp', 'Send WhatsApp messages', 'When off, checks still run and appear here, but nothing is sent.')}
       <div class="btn-row"><button type="button" class="btn" id="test-wa">${icon('send')}Send a test message</button><span class="status-line" id="wa-status" role="status"></span></div>`],
    ['alerts', 'Alerts', 'What reaches your phone.', `${sw('alertProblems', 'Problems', 'Clear rule breaks.')}${sw('alertChecks', 'Things to check', 'Likely issues that need your eye.')}${sw('alertHealth', 'Monitor health', 'When a site\'s board can\'t be read for 10 minutes.')}<div class="grid2">${num('sourcesMinutes', 'No-sources alert after (minutes)', 'Measured from when the card was made.', 1, 120)}</div>`],
    ['sites', 'Sites', 'Which sites are watched and what their primary category should be.', sites.map(x => `<div class="grid2"><div class="switch-row"><span class="text"><span class="label" id="l-site-${x.id}">${esc(x.name)}</span><span class="hint">${site(x.id)} ${plural(x.interlinks, 'interlink')} needed</span></span><button type="button" class="switch" role="switch" aria-checked="${s.sites[x.id]?.enabled !== false}" aria-labelledby="l-site-${x.id}" data-site-sw="${x.id}"></button></div>
      <div class="field"><label for="f-pc-${x.id}">Primary category</label><input class="input" id="f-pc-${x.id}" data-pc="${x.id}" value="${esc(s.sites[x.id]?.primaryCategory ?? '')}"><span class="err" data-err="sites.${x.id}"></span></div></div>`).join('<hr class="divider">')],
    ['checks', 'Checks', 'Fine-tuning for the checks.', `${sw('suggestFixes', 'Suggest a fix for each issue', 'The AI writes the corrected sentence, headline or link text. One extra AI call per check.')}${sw('checkImage', 'Look at the featured image', 'The AI checks it against the MSN and NewsBreak list and the headline.')}<div class="grid2">${num('charsPerLine', 'Characters per line', 'Used to estimate the five-line paragraph limit.', 40, 200)}${num('backfillMinutes', 'Catch up on start (minutes)', 'Cards made this long before a restart are still checked.', 0, 1440)}</div>`],
    ['digest', 'Daily digest', 'One WhatsApp summary a day: what was checked, the most common issues and who had the most problems.', `${sw('dailyDigest', 'Send a daily digest')}<div class="grid2">${num('digestHour', 'Hour to send it (0 to 23)', `Home Assistant's time zone: ${esc(timezone || 'UTC')}.`, 0, 23)}</div>
       <div class="btn-row"><button type="button" class="btn" id="test-digest">${icon('send')}Send one now</button><span class="status-line" id="digest-status" role="status"></span></div>`],
    ['ignores', 'Ignored wording', 'Wording you marked "Never flag this again" on an issue. It isn\'t flagged for that rule any more.', ignoreList(s.ignores)],
    ['rules', 'Rules', 'The guides the checks are based on.', sw('rulesAutoRefresh', 'Download the guides every day', 'Off: the monitor keeps its copy until you download them on the Rules page.')],
  ];
  return `<header class="head"><div><h1>Settings</h1><p>Changes apply as soon as they're saved. Saved keys and tokens are never shown again.</p></div></header>
  <div class="settings"><nav class="settings-index" aria-label="Settings sections">${sections.map(([id, t]) => `<a href="#/settings" data-jump="sec-${id}">${t}</a>`).join('')}</nav>
  <form class="settings-main" id="settings" novalidate>${sections.map(x => section(...x)).join('')}
    <div class="save-bar"><button type="submit" class="btn primary" id="save">${icon('done')}Save changes</button><span class="status-line" id="save-status" role="status"></span></div></form></div>`;
}
// A Cloudflare key is the account ID plus an API token; both are pasted, the token stays hidden.
const CF_KEY = /^[a-f0-9]{32}:[\w-]{20,200}$/i;
function usageMeter(u) {
  if (!u) return '';
  const pct = Math.min(100, Math.round((u.neurons / u.limit) * 100));
  return `<span class="usage" title="Estimated from the tokens Cloudflare reports. Resets at 00:00 UTC."><span class="meter${pct >= 90 ? ' full' : ''}" role="img" aria-label="${pct}% of today's free neurons used"><i style="width:${pct}%"></i></span><span class="num">${u.neurons.toLocaleString()} / ${u.limit.toLocaleString()}</span></span>`;
}
function keyList(k, label, keys) {
  const cf = k === 'cloudflareKeys';
  const name = x => (cf ? `Account ${esc(x.account)}..., token ending ${esc(x.ends)}` : `Key ending ${esc(x.ends)}`);
  const st = x => (x.until > Date.now() ? `<span class="dot bad" aria-hidden="true"></span>${esc(`${x.error}. Back ${ago(x.until)}`)}`
    : x.at ? `<span class="dot ${x.ok ? 'ok' : 'bad'}" aria-hidden="true"></span>${esc(x.ok ? `Worked ${ago(x.at)}` : `${x.error}, ${ago(x.at)}`)}` : 'Not used yet');
  return `<div class="field"><span class="label" id="l-${k}">${label}</span>${cf ? '<span class="hint">Each Cloudflare account gives 10,000 free neurons a day. Make an API token with the Workers AI permission (My Profile, API Tokens), and copy the Account ID from the account home page.</span>' : ''}<div class="keys" data-keys="${k}" role="group" aria-labelledby="l-${k}">
    ${keys.map(x => `<div class="key-row" data-key-i="${x.i}"><span class="avatar num" aria-hidden="true">${x.i + 1}</span><span class="k">${name(x)}</span>${cf ? usageMeter(x.usage) : ''}
      ${x.spend ? `<span class="usage num" title="Estimated from the tokens MiMo reports, at Xiaomi's list price. Resets at 00:00 UTC.">$${x.spend.usd.toFixed(x.spend.usd < 1 ? 3 : 2)} today, ${plural(x.spend.calls, 'call')}</span>` : ''}<span class="st">${st(x)}</span>
      <button type="button" class="btn ghost sm" data-key-remove="${k}:${x.i}" aria-label="Remove ${name(x)}">${icon('trash')}Remove</button></div>`).join('') || '<p class="hint">No keys yet.</p>'}
    <div class="keys" data-new-keys="${k}"></div>
    <div class="key-add">${cf ? `<label class="sr-only" for="add-${k}-acct">Account ID</label><input class="input" id="add-${k}-acct" placeholder="Account ID" autocomplete="off" spellcheck="false">` : ''}<label class="sr-only" for="add-${k}">New ${cf ? 'API token' : label.replace(/s$/, '')}</label><input class="input" id="add-${k}" type="password" placeholder="${cf ? 'API token' : 'Paste a key'}" autocomplete="off" spellcheck="false"><button type="button" class="btn" data-key-add="${k}">${icon('plus')}Add</button></div>
    <span class="err" data-err="${k}"></span></div></div>`;
}
// The value a key-add row holds, or '' if it's empty; a half-filled Cloudflare row is an error.
function pendingKey(k) {
  const v = $(`#add-${k}`)?.value.trim() || '', acct = $(`#add-${k}-acct`)?.value.trim();
  if (acct === undefined) return v;
  if (!v && !acct) return '';
  const key = `${acct}:${v}`;
  if (!CF_KEY.test(key)) throw Object.assign(new Error('A Cloudflare key needs the 32-character Account ID and the whole API token'), { errors: { [k]: 'Needs the 32-character Account ID and the whole API token' } });
  return key;
}
// The Cloudflare model picker: a listbox of Cloudflare's live list, and a card with the
// selected model's cost, strengths and weaknesses for this job.
const cfModel = id => ui.cfModels?.models.find(m => m.id === id);
const modelDesc = m => [m.checksPerDay != null ? `about ${m.checksPerDay} checks a day` : 'price unknown', m.vision && 'reads images', m.reasoning && 'reasoning', m.beta && 'beta'].filter(Boolean).join(', ');
function modelPicker(k, label, hint, value) {
  const opts = [...(cfModel(value) ? [] : [{ value, label: value, desc: 'Not in Cloudflare\'s list' }]), ...ui.cfModels.models.map(m => ({ value: m.id, label: m.short, desc: modelDesc(m) }))];
  return `<div class="model-pick">${listbox(k, label, opts, value, { hint, attrs: `data-k="${k}" data-model-pick="${k}"` })}<div data-model-info="${k}">${modelInfo(k, value)}</div></div>`;
}
// AI order: the three providers as a list with move up / move down.
const PNAME = { mimo: 'MiMo', gemini: 'Gemini', cloudflare: 'Cloudflare' };
const PDESC = { mimo: 'Paid, the strongest. About $0.004 an article with thinking off.', gemini: 'Free, about 500 requests a day per Google project.', cloudflare: 'Free, 10,000 neurons a day per account.' };
function orderList(v) {
  const o = String(v || 'mimo,gemini,cloudflare').split(',');
  return `<div class="field" data-order-field><span class="label" id="l-aiOrder">Order</span><input type="hidden" data-k="aiOrder" id="f-aiOrder" value="${esc(o.join(','))}">
    <ol class="order-list" aria-labelledby="l-aiOrder">${o.map((p, i) => `<li><span class="avatar num" aria-hidden="true">${i + 1}</span><span class="order-text"><b>${PNAME[p]}</b><span class="hint">${PDESC[p]}</span></span>
      <button type="button" class="btn ghost sm icon-only" data-order="${p}:-1" aria-label="Move ${PNAME[p]} up"${i === 0 ? ' disabled' : ''}>${icon('up')}</button><button type="button" class="btn ghost sm icon-only" data-order="${p}:1" aria-label="Move ${PNAME[p]} down"${i === o.length - 1 ? ' disabled' : ''}>${icon('down')}</button></li>`).join('')}</ol>
    <span class="hint">The first provider with a working key answers; if it fails or runs out, the next one takes over.</span><span class="err" data-err="aiOrder"></span></div>`;
}
function modelInfo(k, id) {
  const m = cfModel(id);
  if (!m) return '<p class="hint">Cloudflare doesn\'t list this model any more, or it was typed by hand. Try it before saving.</p>';
  const usd = n => (n === null ? '?' : `$${n < 1 ? n.toFixed(3).replace(/0+$/, '') : n.toFixed(2)}`);
  const stat = (b, t) => `<div class="model-stat"><b class="num">${b}</b><span>${t}</span></div>`;
  return `<div class="model-card">
    <div class="model-stats">${stat(m.perCheck != null ? m.perCheck.toLocaleString() : '?', 'neurons a check')}${stat(m.checksPerDay != null ? `~${m.checksPerDay}` : '?', 'checks a day per account')}${stat(m.context ? `${Math.round(m.context / 1000)}k` : '?', 'tokens of context')}${stat(`${usd(m.priceIn)} / ${usd(m.priceOut)}`, 'per M tokens in / out')}</div>
    <div class="btn-row">${[m.vision && 'Reads images', m.reasoning && 'Reasoning', m.tools && 'Structured output', m.beta && 'Beta', m.id === '@cf/qwen/qwen3.8-27b' && 'Default'].filter(Boolean).map(t => `<span class="tag neutral">${t}</span>`).join('')}<span class="tag neutral">${esc(m.author)}</span></div>
    ${m.description ? `<p class="model-desc">${esc(m.description.length > 320 ? `${m.description.slice(0, 319)}…` : m.description)}</p>` : ''}
    <div class="pros-cons"><ul class="pros" aria-label="Good for this job">${m.pros.map(x => `<li>${esc(x)}</li>`).join('') || '<li class="muted">Nothing stands out</li>'}</ul><ul class="cons" aria-label="Watch out for">${m.cons.map(x => `<li>${esc(x)}</li>`).join('') || '<li class="muted">Nothing known</li>'}</ul></div>
    <div class="btn-row"><button type="button" class="btn sm" data-model-try="${k}">${icon('send')}Try it</button><span class="status-line" id="try-${k}" role="status">Sends one tiny request with your first Cloudflare key, to catch paid-only models.</span></div></div>`;
}
function ignoreList(list) {
  return `<div class="keys" data-ignores>${list.map((x, n) => `<div class="key-row" data-ignore-n="${n}"><span class="k">"${esc(x.text)}"</span><span class="tag neutral">${esc(ruleTitle(x.rule))}</span>
    <span class="st">${esc(when(x.at))}</span><button type="button" class="btn ghost sm" data-ignore-remove="${n}" aria-label="Flag &quot;${esc(x.text)}&quot; again">${icon('trash')}Remove</button></div>`).join('') || '<p class="hint">Nothing yet. Use Not an issue on an issue to add wording here.</p>'}</div>`;
}

// ---------- detail drawer ----------
async function openDetail(id) {
  const panel = $('#panel'), scrim = $('#scrim');
  if (!panel.hidden && ui.detail?.id === id) return;
  if (panel.hidden) ui.returnFocus = document.activeElement;
  panel.hidden = false; scrim.hidden = false;
  panel.innerHTML = `<div class="drawer-head"><div class="drawer-top"><span class="crumbs">Loading</span><button type="button" class="btn ghost icon-only" data-close aria-label="Close">${icon('x')}</button></div><h2 id="panel-title">Loading the check</h2></div>`;
  requestAnimationFrame(() => { panel.classList.add('open'); scrim.classList.add('open'); });
  try {
    await loadRules();
    if (!ui.state) ui.state = await api('/api/state');
    const c = ui.detail = await api(`/api/check/${id}`);
    // Opened counts as seen: the dot on the Desk goes away.
    if (!c.seen) {
      api(`/api/check/${id}/seen`, { method: 'POST' }).catch(() => {});
      const r = ui.state?.needs?.find(x => x.id === id); if (r) r.seen = true;
      document.querySelector(`[data-open="${id}"] .unseen`)?.remove();
    }
    panel.innerHTML = detailHtml(c);
    $('[data-close]', panel).focus();
  } catch (e) { panel.innerHTML = `<div class="drawer-head"><div class="drawer-top"><span></span><button type="button" class="btn ghost icon-only" data-close aria-label="Close">${icon('x')}</button></div><h2 id="panel-title">This check couldn't load</h2><p class="muted">${esc(e.message)}</p></div>`; }
}
function closeDetail(updateHash = true) {
  const panel = $('#panel'), scrim = $('#scrim');
  if (panel.hidden) return;
  panel.classList.remove('open'); scrim.classList.remove('open');
  setTimeout(() => { panel.hidden = true; scrim.hidden = true; }, 260);
  ui.detail = null;
  if (updateHash && location.hash.startsWith('#/check/')) history.replaceState(null, '', `#/${ui.lastPage || 'desk'}`);
  ui.returnFocus?.focus?.();
}
function findingHtml(f, i, c, located) {
  const r = RULES[f.rule] || {};
  const guide = ui.ruleData?.guides.find(g => g.key === r.guide);
  const isNew = c.diff?.added.includes(fKey(f));
  const prefill = String(f.evidence || '').replace(/^"|"$/g, '');
  return `<article class="finding" id="f-${i}"><span class="sev ${f.severity}">${icon(f.severity, VERDICT[f.severity])}</span><div>
    <h3>${esc(ruleTitle(f.rule))}${isNew ? ' <span class="tag accent">New</span>' : ''}</h3>
    ${f.evidence ? `<p class="found">${esc(f.evidence)}</p>` : ''}${f.note ? `<p class="note">${esc(f.note)}</p>` : ''}
    ${f.fix ? `<div class="fix"><div class="fix-head">${icon('wand')}<span>Suggested fix</span><button type="button" class="btn ghost sm" data-copy-fix="${i}">${icon('copy')}<span>Copy</span></button></div><p>${esc(f.fix)}</p></div>` : ''}
    ${r.quote ? `<p class="guide-line"><q>${esc(r.quote)}</q>${guide ? ` <a href="${esc(guide.url)}" target="_blank" rel="noopener">${esc(guide.title)}</a>` : ''}</p>` : ''}
    <div class="by"><span class="tag ${f.by === 'ai' ? 'accent' : 'neutral'}">${f.by === 'ai' ? 'AI, double-checked' : 'Code'}</span>
      ${located ? `<button type="button" class="btn ghost sm" data-locate="${i}">${icon('locate')}Show in article</button>` : ''}
      <button type="button" class="btn ghost sm" data-not-issue="${i}" aria-expanded="false" aria-controls="ni-${i}">${icon('eyeOff')}Not an issue</button></div>
    <div class="not-issue" id="ni-${i}" hidden>
      <button type="button" class="btn sm" data-fhide="${i}">Hide on this check only</button>
      <div class="field"><label for="ni-text-${i}">Or never flag this wording again for "${esc(ruleTitle(f.rule))}"</label>
        <div class="key-add"><input class="input" id="ni-text-${i}" value="${esc(prefill)}" maxlength="300" spellcheck="false"><button type="button" class="btn sm" data-fforever="${i}">Never flag this</button></div>
        <span class="hint">Trim it to just the part that's fine, like AR-15. Remove it later in Settings, Ignored wording.</span></div></div></div></article>`;
}
// The article text with each finding's words marked, so it can be read in context.
function needles(f) {
  const ev = String(f.evidence || '').replace(/^"|"$/g, '').replace(/^…|…$/g, '').trim();
  if (!ev || /^(No |Block \d|\d+ (words|interlinks?)\.)/.test(ev)) return [];
  return [ev, ...ev.split(/, | \| /).map(x => x.replace(/^…|…$/g, '').trim())].filter(x => x.length >= 3);
}
function markArticle(blocks, findings) {
  const located = new Set(), byBlock = blocks.map(() => []);
  findings.forEach((f, i) => {
    if (f.hidden) return;
    for (const n of needles(f)) {
      const low = n.toLowerCase();
      const b = blocks.findIndex(x => x.text && x.text.toLowerCase().includes(low));
      if (b < 0) continue;
      const a = blocks[b].text.toLowerCase().indexOf(low);
      byBlock[b].push({ a, z: a + n.length, i, sev: f.severity }); located.add(i);
      break;
    }
  });
  const html = blocks.map((b, n) => {
    if (b.type === 'embed') return `<p class="art-embed">${icon('external')}${esc(b.provider || 'Embed')}: ${esc(b.url || '')}</p>`;
    const tag = b.type === 'h2' || b.type === 'h3' ? b.type : 'p';
    let out = '', at = 0;
    for (const m of byBlock[n].sort((x, y) => x.a - y.a)) {
      if (m.a < at) continue;
      out += `${esc(b.text.slice(at, m.a))}<mark class="hl ${m.sev}" id="hl-${m.i}">${esc(b.text.slice(m.a, m.z))}</mark>`;
      at = m.z;
    }
    return `<${tag}>${out}${esc(b.text.slice(at))}</${tag}>`;
  }).join('');
  return { html, located };
}
function detailHtml(c) {
  const i = c.info || {};
  const shown = c.findings.map((f, n) => ({ f, n })).filter(x => !x.f.hidden), hidden = c.findings.map((f, n) => ({ f, n })).filter(x => x.f.hidden);
  const text = c.kind === 'article' && Array.isArray(i.body) && i.body.length ? markArticle(i.body, c.findings) : null;
  const problems = shown.filter(x => x.f.severity === 'problem'), checks = shown.filter(x => x.f.severity !== 'problem');
  const actions = `<div class="btn-row">
    ${c.status === 'done' && c.verdict !== 'clear' ? (c.dismissed ? `<button type="button" class="btn" data-undismiss="${c.id}" aria-keyshortcuts="U">${icon('undo')}Back to Needs you</button>` : `<button type="button" class="btn primary" data-dismiss="${c.id}" aria-keyshortcuts="F" title="Handled: take it off the Desk and open the next one">${icon('done')}Done</button>`) : ''}
    <a class="btn" href="${esc(c.card.url)}" target="_blank" rel="noopener">${icon('external')}Card</a>
    ${i.link ? `<a class="btn" href="${esc(i.link)}" target="_blank" rel="noopener">${icon('external')}Article</a>` : ''}
    ${c.card.editUrl ? `<a class="btn" href="${esc(c.card.editUrl)}" target="_blank" rel="noopener">${icon('external')}Edit</a>` : ''}
    <button type="button" class="btn ghost" data-recheck="${c.id}" aria-keyshortcuts="R">${icon('refresh')}Recheck</button>
    ${vis(c.findings).length ? `<button type="button" class="btn ghost" data-copy aria-keyshortcuts="C">${icon('copy')}<span>Copy issues</span></button><button type="button" class="btn ghost" data-msg-writer>${icon('message')}<span>Message for writer</span></button>` : ''}</div>`;
  const diff = c.diff && c.status === 'done' && (c.diff.fixed.length || c.diff.added.length) ? `<span class="tag clear">${c.diff.fixed.length} fixed</span><span class="tag neutral">${c.diff.added.length} new</span><span>since the last check</span>` : '';
  const status = c.status === 'done' ? `${sevTag(c.dismissed ? 'clear' : c.verdict)}<span>${esc(countText(c.findings))}, checked ${ago(c.finishedAt)}</span>${c.dismissed ? '<span class="tag neutral">Marked as fine</span>' : ''}${diff}`
    : `<span class="tag neutral">${STATUS[c.status] || c.status}</span>${c.error ? `<span>${esc(c.error)}</span>` : ''}`;
  const group = (title, list, sev) => (list.length ? `<section aria-label="${title}"><div class="group-title"><span class="sev ${sev}" aria-hidden="true">${icon(sev)}</span>${title} <span class="muted num">${list.length}</span></div><div class="findings">${list.map(x => findingHtml(x.f, x.n, c, text?.located.has(x.n))).join('')}</div></section>` : '');
  const fixedGroup = c.diff?.fixed.length && c.status === 'done' ? `<section aria-label="Fixed since the last check"><div class="group-title"><span class="sev clear" aria-hidden="true">${icon('done')}</span>Fixed since the last check <span class="muted num">${c.diff.fixed.length}</span></div><div class="findings">${c.diff.fixed.map(f => `<div class="finding small"><span class="sev clear">${icon('done', 'Fixed')}</span><div><h3>${esc(ruleTitle(f.rule))}</h3>${f.evidence ? `<p class="found struck">${esc(f.evidence)}</p>` : ''}</div></div>`).join('')}</div></section>` : '';
  const hiddenGroup = hidden.length ? `<details class="hidden-group"><summary>${icon('eyeOff')}Hidden <span class="muted num">${hidden.length}</span></summary><div class="findings">${hidden.map(({ f, n }) => `<div class="finding small"><span class="sev ${f.severity}">${icon(f.severity, VERDICT[f.severity])}</span><div><h3>${esc(ruleTitle(f.rule))}</h3>${f.evidence ? `<p class="found">${esc(f.evidence)}</p>` : ''}<div class="by"><span class="tag neutral">${f.hidden === 'ignored' ? 'Ignored wording' : 'Hidden on this check'}</span><button type="button" class="btn ghost sm" data-funhide="${n}">${icon('undo')}Show again</button></div></div></div>`).join('')}</div></details>` : '';
  const articleText = text ? `<details class="card art-text" id="art-text"><summary><span>${icon('book')}Article text</span><span class="meta-r">${text.located.size ? `${plural(text.located.size, 'issue')} marked` : 'Nothing marked'}</span></summary><div class="art-body">${text.html}</div></details>` : '';
  const checkedBy = `${esc(i.engine ? `Code and ${i.engine}${i.factEngine ? `, headline fact check by ${i.factEngine}` : ''}` : 'Code')}${i.aiNote ? `. ${esc(i.aiNote)}` : ''}`;
  const article = c.kind === 'article' && c.status === 'done' ? `<section class="card" aria-labelledby="h-art"><div class="card-head"><h2 id="h-art">Published article</h2>${i.published ? `<span class="meta-r">${when(Date.parse(i.published))}</span>` : ''}</div>
    <div class="article-card"><div>${i.image ? `<img src="${esc(i.image.preview || i.image.url)}" alt="${esc(i.image.title || 'Featured image')}" loading="lazy"><div class="img-caption"><strong>${esc(i.image.title || '(no title)')}</strong><span>${esc(String(i.image.caption || '').replace(/<[^>]+>/g, '').trim() || '(no credit)')}</span><span class="num">${i.image.width || '?'} x ${i.image.height || '?'}</span></div>` : `<div class="no-image">${icon('imageOff')}<span>No featured image</span></div>`}</div>
    <dl class="facts"><dt>SEO title</dt><dd>${esc(i.seoTitle || '')}</dd><dt>Tags</dt><dd>${esc((i.tags || []).map(t => t.name).join(', ') || 'None')}</dd><dt>Categories</dt><dd>${esc((i.categories || []).join(', '))}</dd>
      <dt>Words</dt><dd class="num">${i.stats?.words ?? ''}</dd><dt>Interlinks</dt><dd class="num">${i.stats?.interlinks ?? ''}</dd><dt>Embeds</dt><dd class="num">${i.stats?.embeds ?? ''}</dd><dt>Checked by</dt><dd>${checkedBy}</dd></dl></div></section>` : '';
  const pitch = c.kind === 'pitch' ? `<section class="card" aria-labelledby="h-pitch"><div class="card-head"><h2 id="h-pitch">The pitch</h2><span class="meta-r">${when(c.card.created)}</span></div><div class="card-body"><dl class="facts">
    <dt>Description</dt><dd>${esc(c.card.description ?? 'Not sent by the board yet')}</dd>
    <dt>Sources</dt><dd><ul class="source-list">${(i.sources || c.card.sources.map(u => ({ url: u }))).map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a>${s.author || s.postedAt ? `<span class="mini-meta">${s.author ? esc(s.author) : ''}${s.postedAt ? ` posted ${when(Date.parse(s.postedAt))}` : ''}</span>` : ''}${s.text ? `<span class="source-text">${esc(s.text)}</span>` : ''}</li>`).join('') || '<li class="muted">None yet</li>'}</ul></dd>
    <dt>Checked by</dt><dd>${checkedBy}</dd></dl></div></section>` : '';
  const pending = c.kind === 'article' && c.status !== 'done' ? `<section class="card"><div class="card-body"><dl class="facts"><dt>Edit link</dt><dd>${esc(c.card.editUrl || 'None')}</dd><dt>Publish link</dt><dd>${esc(c.card.publishUrl || 'None')}</dd></dl></div></section>` : '';
  const msgs = (c.messages || []).map(m => `<article class="card msg"><div class="msg-head">${m.status === 'sent' ? '<span class="tag clear">Sent</span>' : `<span class="tag ${m.status === 'failed' ? 'problem' : 'neutral'}">${esc(m.status)}</span>`}<span class="num">${when(m.at)}</span></div><p class="wa">${esc(m.text)}</p></article>`).join('');
  const pos = navPos(c.id);
  const nav = `<div class="drawer-nav">${pos.i >= 0 ? `<span class="pos num">${pos.i + 1} of ${pos.n}</span><button type="button" class="btn ghost icon-only" data-step="-1" aria-label="Previous story" aria-keyshortcuts="K"${pos.prev ? '' : ' disabled'}>${icon('up')}</button><button type="button" class="btn ghost icon-only" data-step="1" aria-label="Next story" aria-keyshortcuts="J"${pos.next ? '' : ' disabled'}>${icon('down')}</button>` : ''}<button type="button" class="btn ghost icon-only" data-close aria-label="Close">${icon('x')}</button></div>`;
  return `<div class="drawer-head"><div class="drawer-top"><div class="crumbs">${site(c.card.site)}<span class="sep" aria-hidden="true">/</span><span>${KIND[c.kind]}</span><span class="sep" aria-hidden="true">/</span>${who(c.card.writer)}${c.card.list ? `<span class="sep" aria-hidden="true">/</span><span>${esc(c.card.list)}</span>` : ''}</div>${nav}</div>
    <h2 id="panel-title">${esc(i.title || c.card.title)}</h2><div class="drawer-status">${status}</div>${actions}</div>
    <div class="drawer-body">${group('Problems', problems, 'problem')}${group('To check', checks, 'check')}
      ${!shown.length && c.status === 'done' ? `<div class="card empty-state"><span class="badge-ic">${icon('done')}</span><h3>No issues found</h3><p>${hidden.length ? 'Everything left was marked Not an issue.' : 'Every rule the monitor can check passed.'}</p></div>` : ''}
      ${fixedGroup}${hiddenGroup}${c.status === 'done' ? checksRunHtml(c) : ''}${articleText}${article}${pitch}${pending}${msgs ? `<section aria-labelledby="h-m"><div class="group-title" id="h-m">WhatsApp</div><div class="msgs">${msgs}</div></section>` : ''}</div>`;
}
// Where this check sits in the list it was opened from, for Previous / Next and "3 of 24".
function navPos(id) { const o = ui.order || [], i = o.indexOf(id); return { i, n: o.length, prev: o[i - 1], next: o[i + 1] }; }
// Every rule for this kind of check and what happened to it: flagged, passed, not checked
// (and why), or not checkable from outside.
function checksRun(c) {
  const i = c.info || {};
  const imageUnseen = i.sawImage === false || (i.sawImage === undefined && (!i.image || /image wasn/.test(i.aiNote || '')));
  return Object.entries(RULES).map(([id, r]) => ({ id, ...r })).filter(r => r.stage === c.kind || r.stage === 'both').map(r => {
    const fs = c.findings.filter(f => f.rule === r.id), v = fs.filter(f => !f.hidden);
    if (v.length) return { r, st: v.some(f => f.severity === 'problem') ? 'problem' : 'check', at: c.findings.indexOf(v[0]) };
    if (fs.length) return { r, st: 'hidden', why: 'Marked Not an issue' };
    if (r.by === 'manual') return { r, st: 'manual', why: 'Needs WordPress or the board itself' };
    if (r.id === 'headline.source-only') return i.factEngine ? { r, st: 'pass' } : { r, st: 'skip', why: 'The source couldn\'t be read in full, so the headline wasn\'t fact-checked' };
    if (r.by === 'ai' && !i.engine) return { r, st: 'skip', why: 'The AI didn\'t run on this check' };
    if (r.by === 'ai' && c.kind === 'article' && r.id.startsWith('image.') && imageUnseen) return { r, st: 'skip', why: 'The featured image wasn\'t looked at' };
    return { r, st: 'pass' };
  });
}
function checksRunHtml(c) {
  const all = checksRun(c), of = st => all.filter(x => st.includes(x.st));
  const flagged = of(['problem', 'check']), passed = of(['pass']), skipped = of(['skip', 'hidden']), manual = of(['manual']);
  const by = r => `<span class="tag neutral">${r.by === 'ai' ? 'AI' : r.by === 'code' ? 'Code' : 'Manual'}</span>`;
  const item = x => `<li class="run-item"><span class="sev ${x.st === 'pass' ? 'clear' : x.st === 'problem' || x.st === 'check' ? x.st : 'wait'}">${icon(x.st === 'pass' ? 'done' : x.st === 'problem' ? 'problem' : x.st === 'check' ? 'check' : 'wait', x.st === 'pass' ? 'Passed' : x.st === 'problem' ? 'Problem' : x.st === 'check' ? 'To check' : 'Not checked')}</span>
    <span class="run-text">${x.at !== undefined ? `<a href="#f-${x.at}" data-goto="f-${x.at}">${esc(x.r.title)}</a>` : esc(x.r.title)}${x.why ? `<span class="why">${esc(x.why)}</span>` : ''}</span>${by(x.r)}</li>`;
  const group = (title, list, open, cols) => (list.length ? `<details class="run-group"${open ? ' open' : ''}><summary>${icon('down')}${title} <span class="muted num">${list.length}</span></summary><ul class="run-list${cols ? ' cols' : ''}">${list.map(item).join('')}</ul></details>` : '');
  return `<section class="card checks-run" aria-labelledby="h-runs"><div class="card-head"><h2 id="h-runs">Checks run</h2><span class="meta-r num">${passed.length} passed, ${flagged.length} flagged${skipped.length ? `, ${skipped.length} not checked` : ''}</span></div>
    ${group('Flagged', flagged, true)}${group('Passed', passed, true, true)}${group('Not checked', skipped, true)}${group('Can\'t be checked automatically', manual, false, true)}</section>`;
}
// A message for the writer about this one story: each issue with what was found and the fix.
function writerMsg(c) {
  const first = String(c.card.writer || '').split(/[\s,]+/)[0] || 'there';
  const items = vis(c.findings).map((f, n) => [`${n + 1}. ${ruleTitle(f.rule)}`, f.evidence && `   Found: ${f.evidence}`, f.fix && `   Fix: ${f.fix}`, RULES[f.rule]?.quote && `   Guide: "${RULES[f.rule].quote}"`].filter(Boolean).join('\n'));
  return [`Hi ${first}, a few notes on "${c.info?.title || c.card.title}"${c.info?.link ? ` (${c.info.link})` : ''}:`, '', items.join('\n\n'), '', 'Could you fix these? Thanks!'].join('\n');
}
const issuesText = c => [`${siteOf(c.card.site).label} ${KIND[c.kind]}: "${c.card.title}"`, ...vis(c.findings).map((f, n) => `${n + 1}. ${VERDICT[f.severity]}: ${ruleTitle(f.rule)}${f.evidence ? `\n   Found: ${f.evidence}` : ''}${f.note ? `\n   ${f.note}` : ''}${f.fix ? `\n   Fix: ${f.fix}` : ''}${RULES[f.rule]?.quote ? `\n   Guide: "${RULES[f.rule].quote}"` : ''}`)].join('\n');
// A message for a writer: their most common issues, each with the guide line, a real example and its fix.
function feedbackText(w) {
  const first = String(w.writer || '').split(/[\s,]+/)[0] || 'there';
  const items = w.top.slice(0, 4).map(([r, n], i) => {
    const ex = w.examples?.[r] || {};
    return [`${i + 1}. ${ruleTitle(r)} (${plural(n, 'time')})`, RULES[r]?.quote && `   Guide: "${RULES[r].quote}"`, ex.evidence && `   Example: ${ex.evidence}`, ex.fix && `   Better: ${ex.fix}`].filter(Boolean).join('\n');
  });
  return [`Hi ${first}, a few things from your last 30 days of stories (${plural(w.checks, 'check')}) to keep an eye on:`, '', items.join('\n\n'), '', 'Thanks!'].join('\n');
}

// ---------- events ----------
document.addEventListener('click', async e => {
  if (e.target.closest('.row-check') || e.target.closest('.lb-wrap')) return; // select boxes and listboxes have their own handlers
  const t = e.target.closest('#toast-undo,#toast-x,#more,[data-more-link],[data-done],[data-undone],[data-bulk-done],[data-bulk-undone],[data-sel-clear],[data-done-all],[data-dtab],[data-fmine],[data-more-desk],[data-clear-filters],[data-lmine],[data-lclear],[data-more-list],[data-lbulk-done],[data-lbulk-undone],[data-lsel-clear],[data-wdays],[data-msgf],[data-actf],[data-step],[data-msg-writer],[data-goto],[data-order],[data-open],[data-close],[data-fkind],[data-fverdict],[data-fsite],[data-lverdict],[data-lkind],[data-lsite-toggle],[data-guide],[data-recheck],[data-dismiss],[data-undismiss],[data-copy],[data-copy-fix],[data-not-issue],[data-fhide],[data-fforever],[data-funhide],[data-locate],[data-feedback],[data-ignore-remove],[data-model-try],#refresh-models,[data-sw],[data-site-sw],[data-resend],[data-writer],[data-key-add],[data-key-remove],[data-jump],#refresh-rules,#test-ai,#test-wa,#test-digest,#show-keys,#scrim,#theme');
  if (!t) return;
  const d = t.dataset;
  if (t.id === 'theme') {
    document.documentElement.dataset.theme = isDark() ? 'light' : 'dark';
    try { localStorage.setItem('em-theme', document.documentElement.dataset.theme); } catch { /* private mode */ }
    return renderShell();
  }
  if (t.id === 'scrim' || 'close' in d) return closeDetail();
  if (t.id === 'toast-x') return hideToast();
  if (t.id === 'toast-undo') { const u = ui.undo; hideToast(); if (u) await u(); return; }
  if (t.id === 'more') return showMore();
  if ('moreLink' in d) { $('#more-sheet')?.close(); return; }
  if (d.step) { const pos = navPos(ui.detail?.id), go = Number(d.step) > 0 ? pos.next : pos.prev; if (go) location.hash = `#/check/${go}`; return; }
  if (d.goto) { e.preventDefault(); document.getElementById(d.goto)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); return; }
  if (d.order) {
    const [prov, dir] = d.order.split(':'), input = $('#f-aiOrder'), o = input.value.split(','), i = o.indexOf(prov), j = i + Number(dir);
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    t.closest('[data-order-field]').outerHTML = orderList(o.join(','));
    ($(`[data-order="${d.order}"]:not([disabled])`) || $(`[data-order^="${prov}:"]:not([disabled])`))?.focus();
    say(`${PNAME[prov]} is now number ${j + 1}. Press Save changes to keep it.`);
    return;
  }
  if ('dtab' in d) { ui.filter.tab = d.dtab; ui.filter.limit = 100; ui.sel.clear(); return render(); }
  if ('fmine' in d) { ui.filter.mine = !ui.filter.mine; ui.filter.limit = 100; ui.sel.clear(); return render(); }
  if ('clearFilters' in d) { Object.assign(ui.filter, { kind: '', site: '', q: '', mine: false, verdict: '', limit: 100 }); ui.sel.clear(); const q = $('#dq'); if (q) q.value = ''; return render(); }
  if ('moreDesk' in d) { ui.filter.limit += 100; return render(); }
  if ('selClear' in d) { ui.sel.clear(); return render(); }
  if ('lmine' in d) { ui.list.mine = !ui.list.mine; ui.list.limit = 100; return render(); }
  if ('lclear' in d) { ui.list = { ...LIST0 }; ui.lsel.clear(); location.hash = '#/checks'; return render(); }
  if ('moreList' in d) { ui.list.limit += 100; return render(); }
  if ('lselClear' in d) { ui.lsel.clear(); return render(); }
  if (d.wdays) { ui.wdays = Number(d.wdays); return render(); }
  if ('msgf' in d) { ui.msgFilter = d.msgf; return render(); }
  if ('actf' in d) { ui.actFilter = d.actf; return render(); }
  if (t.id === 'show-keys') return showKeys();
  if (d.notIssue) { const p = $(`#ni-${d.notIssue}`), open = p.hidden; p.hidden = !open; t.setAttribute('aria-expanded', open); if (open) $(`#ni-text-${d.notIssue}`)?.focus(); return; }
  if (d.locate) {
    const box = $('#art-text'), m = $(`#hl-${d.locate}`);
    if (!box || !m) return;
    box.open = true;
    m.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    m.classList.remove('flash'); void m.offsetWidth; m.classList.add('flash');
    return;
  }
  if (d.ignoreRemove) {
    const n = Number(d.ignoreRemove), row = t.closest('.key-row'), x = draft.ignores[n];
    x.removed = !x.removed; draft.ignoresChanged = true;
    row.classList.toggle('removed', x.removed);
    t.innerHTML = x.removed ? `${icon('undo')}Undo` : `${icon('trash')}Remove`;
    say(x.removed ? 'It will be flagged again once you save' : 'Kept');
    return;
  }
  if (d.open) { location.hash = `#/check/${d.open}`; return; }
  if (d.jump) { e.preventDefault(); document.getElementById(d.jump)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return; }
  if (t.matches('[role="radio"]')) t.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]').forEach(r => r.setAttribute('aria-checked', r === t));
  if ('fverdict' in d) { ui.filter.verdict = d.fverdict; ui.filter.limit = 100; ui.sel.clear(); return render(); }
  if ('fkind' in d) { ui.filter.kind = d.fkind; ui.filter.limit = 100; ui.sel.clear(); return render(); }
  if ('fsite' in d) { ui.filter.site = ui.filter.site === d.fsite ? '' : d.fsite; ui.filter.limit = 100; ui.sel.clear(); return render(); }
  if ('lverdict' in d) { ui.list.verdict = d.lverdict; ui.list.limit = 100; return render(); }
  if ('lkind' in d) { ui.list.kind = d.lkind; ui.list.limit = 100; return render(); }
  if (d.lsiteToggle) { ui.list.site = ui.list.site === d.lsiteToggle ? '' : d.lsiteToggle; ui.list.limit = 100; return render(); }
  if (d.writer) { ui.list = { ...LIST0, writer: d.writer }; ui.lsel.clear(); location.hash = '#/checks'; return; }
  if (d.guide) { ui.rulesGuide = d.guide; return render(); }
  if (d.sw) { const on = t.getAttribute('aria-checked') !== 'true'; t.setAttribute('aria-checked', on); draft.switches[d.sw] = on; return; }
  if (d.siteSw) { const on = t.getAttribute('aria-checked') !== 'true'; t.setAttribute('aria-checked', on); draft.sites[d.siteSw] = { ...(draft.sites[d.siteSw] || {}), enabled: on }; return; }
  if (d.keyRemove) {
    const [k, i] = d.keyRemove.split(':'), row = t.closest('.key-row'), keep = draft.keys[k].keep, n = Number(i);
    const removing = keep.includes(n);
    draft.keys[k].keep = removing ? keep.filter(x => x !== n) : [...keep, n].sort((a, b) => a - b);
    row.classList.toggle('removed', removing);
    t.innerHTML = removing ? `${icon('undo')}Undo` : `${icon('trash')}Remove`;
    say(removing ? 'The key will be removed when you save' : 'Key kept');
    return;
  }
  if (d.keyAdd) {
    const k = d.keyAdd, input = $(`#add-${k}`), err = $(`[data-err="${k}"]`);
    let v;
    try { v = pendingKey(k); } catch (x) { err.textContent = x.errors[k]; say(x.message); return; }
    if (!v) { ($(`#add-${k}-acct`) || input).focus(); return; }
    err.textContent = '';
    draft.keys[k].add.push(v); input.value = ''; if ($(`#add-${k}-acct`)) $(`#add-${k}-acct`).value = '';
    $(`[data-new-keys="${k}"]`).insertAdjacentHTML('beforeend', `<div class="key-row"><span class="avatar" aria-hidden="true">${icon('plus')}</span><span class="k">New key ending ${esc(v.slice(-4))}</span><span class="st">Saved when you press Save</span></div>`);
    say('Key added. Press Save changes to keep it.'); return;
  }
  const busy = async (fn, done) => { t.setAttribute('aria-busy', 'true'); t.disabled = true; try { await fn(); if (done) say(done); } catch (err) { say(err.message); alertIn(t, err.message); } finally { t.removeAttribute('aria-busy'); t.disabled = false; } };
  if (d.recheck) return busy(async () => { await api(`/api/check/${d.recheck}/recheck`, { method: 'POST' }); ui.detail = null; await openDetail(Number(d.recheck)); }, 'Recheck started');
  // Done in the drawer: off the Desk, then straight on to the next story (or close at the end).
  if (d.dismiss) return busy(async () => { const id = Number(d.dismiss), { next, prev } = navPos(id); await markDone([id]); const go = next || prev; if (go) location.hash = `#/check/${go}`; else closeDetail(); });
  if (d.undismiss) return busy(async () => { const id = Number(d.undismiss); await markUndone([id]); ui.detail = null; await openDetail(id); });
  if (d.done) return busy(() => markDone([Number(d.done)]));
  if (d.undone) return busy(() => markUndone([Number(d.undone)]));
  if ('bulkDone' in d) return busy(() => markDone([...ui.sel]));
  if ('bulkUndone' in d) return busy(() => markUndone([...ui.sel]));
  if ('doneAll' in d) return busy(() => markDone(null, { kind: ui.filter.kind, site: ui.filter.site, q: ui.filter.q, mine: ui.filter.mine ? '1' : '', verdict: ui.filter.verdict }));
  if ('lbulkDone' in d) return busy(() => markDone([...ui.lsel]));
  if ('lbulkUndone' in d) return busy(() => markUndone([...ui.lsel]));
  if ('msgWriter' in d) return busy(async () => { await copyText(writerMsg(ui.detail)); t.querySelector('span').textContent = 'Copied'; }, 'Message for the writer copied');
  if ('copy' in d) return busy(async () => { await copyText(issuesText(ui.detail)); t.querySelector('span').textContent = 'Copied'; }, 'Issues copied');
  if (d.copyFix) return busy(async () => { await copyText(ui.detail.findings[Number(d.copyFix)].fix); t.querySelector('span').textContent = 'Copied'; }, 'Fix copied');
  if (d.feedback) return busy(async () => { await copyText(feedbackText(ui.writers.find(w => w.writer === d.feedback))); t.querySelector('span').textContent = 'Copied'; }, 'Feedback copied');
  const refreshDetail = async id => { ui.detail = null; await openDetail(id); render(); };
  if (d.fhide) return busy(() => api(`/api/check/${ui.detail.id}/finding/${d.fhide}/hide`, { method: 'POST', body: {} }).then(() => refreshDetail(ui.detail.id)), 'Hidden on this check');
  if (d.funhide) return busy(() => api(`/api/check/${ui.detail.id}/finding/${d.funhide}/unhide`, { method: 'POST' }).then(() => refreshDetail(ui.detail.id)), 'Shown again');
  if (d.fforever) {
    const text = $(`#ni-text-${d.fforever}`).value.trim();
    if (!text) { $(`#ni-text-${d.fforever}`).focus(); return; }
    return busy(() => api(`/api/check/${ui.detail.id}/finding/${d.fforever}/hide`, { method: 'POST', body: { forever: true, text } }).then(() => refreshDetail(ui.detail.id)), `"${text}" won't be flagged again`);
  }
  if (d.modelTry) return busy(async () => {
    const st = $(`#try-${d.modelTry}`), model = $(`#f-${d.modelTry}`).value;
    st.className = 'status-line'; st.textContent = `Trying ${model}...`;
    const r = await api('/api/cloudflare/try', { method: 'POST', body: { model } });
    st.className = `status-line ${r.ok ? 'good' : 'bad'}`; st.textContent = r.ok ? 'Works. Press Save changes to use it.' : r.error;
  });
  if (t.id === 'refresh-models') return busy(async () => { await api('/api/cloudflare/models?refresh=1'); await render(); }, 'Model list refreshed');
  if (t.id === 'test-digest') return busy(async () => { const st = $('#digest-status'); st.className = 'status-line'; st.textContent = 'Sending...'; await api('/api/test/digest', { method: 'POST' }); st.className = 'status-line good'; st.textContent = 'Sent. Check your WhatsApp (or Messages if sending is off).'; });
  if (d.resend) return busy(async () => { await api(`/api/messages/${d.resend}/resend`, { method: 'POST' }); render(); }, 'Sent again');
  if (t.id === 'refresh-rules') return busy(async () => { const r = await api('/api/rules/refresh', { method: 'POST' }); ui.ruleData = null; await render(); say(r.changed.length ? `Updated: ${r.changed.join(', ')}` : r.failed.length ? `Couldn't download: ${r.failed.join('; ')}` : 'The guides haven\'t changed'); });
  if (t.id === 'test-ai') return busy(async () => {
    const st = $('#ai-status'); st.className = 'status-line'; st.textContent = 'Testing each key...';
    const r = await api('/api/test/ai', { method: 'POST' });
    st.className = `status-line ${r.results.every(x => x.ok) ? 'good' : 'bad'}`;
    st.textContent = r.results.map(x => `${x.key}: ${x.ok ? 'working' : x.error}`).join('. ');
  });
  if (t.id === 'test-wa') return busy(async () => { const st = $('#wa-status'); st.className = 'status-line'; st.textContent = 'Sending...'; await api('/api/test/whatsapp', { method: 'POST' }); st.className = 'status-line good'; st.textContent = 'Sent. Check your WhatsApp.'; });
});
function alertIn(t, msg) { const s = t.parentElement?.querySelector('.status-line'); if (s) { s.textContent = msg; s.className = 'status-line bad'; } }
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#panel').hidden) closeDetail();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-open],tr[data-writer]')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Escape' && !$('#toast').hidden && $('#panel').hidden) hideToast();
  if (e.key === 'Enter' && e.target.matches('[id^="add-"]')) { e.preventDefault(); $(`[data-key-add="${e.target.id.slice(4).replace(/-acct$/, '')}"]`)?.click(); }
  if (e.key === 'Enter' && e.target.matches('[id^="ni-text-"]')) { e.preventDefault(); $(`[data-fforever="${e.target.id.slice(8)}"]`)?.click(); }
  if (e.key === 'Tab' && !$('#panel').hidden) { // keep focus inside the open drawer
    const f = [...$('#panel').querySelectorAll('a[href],button:not([disabled]),input')]; if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});
let qTimer;
document.addEventListener('lbchange', e => {
  const k = e.target.dataset?.modelPick;
  if (k) $(`[data-model-info="${k}"]`).innerHTML = modelInfo(k, e.target.value);
  if ('fsort' in e.target.dataset) { ui.filter.sort = e.target.value; ui.filter.limit = 100; render(); }
  if ('lwriter' in e.target.dataset) { ui.list.writer = e.target.value; ui.list.limit = 100; render(); }
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset || {};
  if (d.sel) { const id = Number(d.sel); if (t.checked) ui.sel.add(id); else ui.sel.delete(id); return render(); }
  if ('selAll' in d) { if (t.checked) ui.order.forEach(id => ui.sel.add(id)); else ui.sel.clear(); return render(); }
  if (d.lsel) { const id = Number(d.lsel); if (t.checked) ui.lsel.add(id); else ui.lsel.delete(id); return render(); }
  if (d.ldate) { ui.list[d.ldate] = t.value; ui.list.limit = 100; return render(); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q' || e.target.id === 'dq') {
    const id = e.target.id;
    clearTimeout(qTimer);
    qTimer = setTimeout(async () => {
      if (id === 'q') { ui.list.q = e.target.value; ui.list.limit = 100; } else { ui.filter.q = e.target.value; ui.filter.limit = 100; ui.sel.clear(); }
      await render(); const q = $(`#${id}`); q.focus(); q.setSelectionRange(q.value.length, q.value.length);
    }, 300);
  }
});
// A picture that fails to load becomes a quiet placeholder instead of broken-image text.
document.addEventListener('error', e => {
  const img = e.target;
  if (img.tagName !== 'IMG' || img.dataset.failed) return;
  img.dataset.failed = '1';
  img.outerHTML = img.classList.contains('thumb') ? `<span class="thumb" title="The image couldn't load">${icon('imageOff')}</span>` : `<div class="no-image">${icon('imageOff')}<span>The image couldn't load</span></div>`;
}, true);
// The phone's More sheet: the pages that don't fit the bottom bar, the system status, theme and shortcuts.
function showMore() {
  let dlg = $('#more-sheet');
  if (!dlg) {
    dlg = Object.assign(document.createElement('dialog'), { id: 'more-sheet', className: 'sheet' });
    dlg.setAttribute('aria-labelledby', 'more-title');
    dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close-more]')) dlg.close(); });
    document.body.append(dlg);
  }
  const cur = route().page, s = ui.state, rows = s ? statusRows(s) : [];
  dlg.innerHTML = `<div class="card-head"><h2 id="more-title">More</h2><button type="button" class="btn ghost icon-only" aria-label="Close" data-close-more>${icon('x')}</button></div>
    <div class="sheet-body"><nav class="sheet-links" aria-label="More pages">${NAV.flatMap(([, items]) => items).filter(([id]) => !PRIMARY.includes(id)).map(([id, l, ic]) => `<a class="nav-item" href="#/${id}" data-more-link${cur === id ? ' aria-current="page"' : ''}>${icon(ic)}<span>${l}</span></a>`).join('')}</nav>
    ${rows.length ? `<div class="status-card" aria-label="System status">${rows.map(([c, t, w]) => `<div class="status-row"><span class="dot ${c}" aria-hidden="true"></span><span>${esc(t)}</span>${w ? `<span class="when">${esc(w)}</span>` : ''}</div>`).join('')}</div>` : ''}
    <div class="btn-row"><button type="button" class="btn" id="theme" data-close-more>${icon(isDark() ? 'sun' : 'moon')}${isDark() ? 'Light theme' : 'Dark theme'}</button><button type="button" class="btn" id="show-keys" data-close-more>${icon('keyboard')}Shortcuts</button></div></div>`;
  dlg.showModal();
}
document.addEventListener('submit', async e => {
  if (e.target.id !== 'settings') return;
  e.preventDefault();
  const form = e.target, out = { ...draft.switches };
  form.querySelectorAll('[data-k]').forEach(i => { if (i.type === 'password' && !i.value) return; out[i.dataset.k] = 'num' in i.dataset ? Number(i.value) : 'list' in i.dataset ? i.value.split(',').map(x => x.trim()).filter(Boolean) : i.value; });
  const btn0 = $('#save-status');
  try {
    for (const k of KEY_LISTS) {
      const pending = pendingKey(k); // a pasted key counts even if Add wasn't pressed
      const kk = { keep: draft.keys[k].keep, add: [...draft.keys[k].add, ...(pending ? [pending] : [])] };
      if (kk.add.length || kk.keep.length !== ui.settings[k].length) out[k] = kk;
    }
  } catch (err) {
    btn0.textContent = err.message; btn0.className = 'status-line bad';
    for (const [k, m] of Object.entries(err.errors || {})) { const x = form.querySelector(`[data-err="${k}"]`); if (x) x.textContent = m; }
    return;
  }
  if (draft.ignoresChanged) out.ignores = draft.ignores.filter(x => !x.removed).map(({ rule, text, at }) => ({ rule, text, at }));
  const sites = {}; form.querySelectorAll('[data-pc]').forEach(i => { sites[i.dataset.pc] = { primaryCategory: i.value, ...(draft.sites[i.dataset.pc] || {}) }; });
  out.sites = sites;
  const btn = $('#save'), st = $('#save-status');
  form.querySelectorAll('.err').forEach(x => { x.textContent = ''; }); form.querySelectorAll('[aria-invalid]').forEach(x => x.removeAttribute('aria-invalid'));
  btn.setAttribute('aria-busy', 'true'); btn.disabled = true; st.className = 'status-line'; st.textContent = 'Saving...';
  try { await api('/api/settings', { method: 'POST', body: out }); ui.state = null; await render(); const s2 = $('#save-status'); s2.className = 'status-line good'; s2.textContent = 'Saved.'; say('Settings saved'); }
  catch (err) {
    st.textContent = err.message; st.className = 'status-line bad';
    for (const [k, m] of Object.entries(err.errors || {})) { const x = form.querySelector(`[data-err="${k}"]`); if (x) x.textContent = m; form.querySelector(`[data-k="${k}"]`)?.setAttribute('aria-invalid', 'true'); }
  } finally { btn.removeAttribute('aria-busy'); btn.disabled = false; }
});

// Radio groups (segmented controls): one tab stop, arrows move and select, like native radios.
function rove(root = document) {
  root.querySelectorAll('[role="radiogroup"]').forEach(g => {
    const items = [...g.querySelectorAll('[role="radio"]')];
    const on = items.find(b => b.getAttribute('aria-checked') === 'true') || items[0];
    items.forEach(b => b.setAttribute('tabindex', b === on ? '0' : '-1'));
  });
}
document.addEventListener('keydown', e => {
  const b = e.target.closest?.('[role="radio"]');
  if (!b || !['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  const items = [...b.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]')], i = items.indexOf(b);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  e.preventDefault();
  items[next].focus();
  items[next].click();
});
new MutationObserver(() => rove()).observe(document.body, { childList: true, subtree: true });

// Keyboard shortcuts. j/k move through the list (or to the next check when the drawer is open).
const KEYS = [['j / k', 'Next / previous row, or next / previous story in the drawer'], ['Enter', 'Open the selected row'], ['f', 'Done, and open the next story'], ['u', 'Back to Needs you'],
  ['r', 'Recheck'], ['c', 'Copy issues'], ['a', 'Open the article'], ['/', 'Search'], ['g then d / a / w / s', 'Go to Desk, All checks, Writers, Settings'], ['Esc', 'Close the drawer'], ['?', 'This list']];
function showKeys() {
  let dlg = $('#keys');
  if (!dlg) {
    dlg = Object.assign(document.createElement('dialog'), { id: 'keys', className: 'keys-dialog' });
    dlg.setAttribute('aria-labelledby', 'keys-title');
    dlg.innerHTML = `<div class="card-head"><h2 id="keys-title">Keyboard shortcuts</h2><button type="button" class="btn ghost icon-only" aria-label="Close" data-close-keys>${icon('x')}</button></div>
      <dl class="keys-list">${KEYS.map(([k, t]) => `<dt>${k.split(' ').map((x, _, all) => (/^(\/|then|or)$/.test(x) && all.length > 1 ?`<span class="muted">${x}</span>` : `<kbd>${esc(x)}</kbd>`)).join(' ')}</dt><dd>${esc(t)}</dd>`).join('')}</dl>`;
    dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close-keys]')) dlg.close(); });
    document.body.append(dlg);
  }
  dlg.showModal();
}
function stepRow(dir) {
  const rows = [...$('#main').querySelectorAll('[data-open]')];
  const ids = [...new Set(rows.map(r => Number(r.dataset.open)))];
  if (!ids.length && $('#panel').hidden) return;
  if (!$('#panel').hidden && ui.detail) {
    const order = ui.order?.length ? ui.order : ids, next = order[order.indexOf(ui.detail.id) + dir];
    if (next) location.hash = `#/check/${next}`; else say(dir > 0 ? 'Last one in the list' : 'First one in the list');
    return;
  }
  const at = rows.indexOf(document.activeElement.closest?.('[data-open]'));
  (rows[at < 0 ? (dir > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, at + dir))])?.focus();
}
let gPending = 0;
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, textarea, select, [contenteditable], dialog[open], [role="listbox"]')) return;
  const k = e.key, panel = $('#panel'), open = !panel.hidden;
  if (Date.now() - gPending < 1200 && 'daws'.includes(k)) { gPending = 0; location.hash = `#/${{ d: 'desk', a: 'checks', w: 'writers', s: 'settings' }[k]}`; return; }
  if (k === 'g') { gPending = Date.now(); return; }
  if (k === '?' || (k === '/' && e.shiftKey)) { e.preventDefault(); showKeys(); return; }
  if (k === 'j' || k === 'k') { e.preventDefault(); stepRow(k === 'j' ? 1 : -1); return; }
  if (k === '/' && ($('#q') || $('#dq'))) { e.preventDefault(); ($('#q') || $('#dq')).focus(); return; }
  if (!open) return;
  const click = sel => { const b = $(sel, panel); if (b) { e.preventDefault(); b.click(); } };
  if (k === 'f') click('[data-dismiss]');
  else if (k === 'u') click('[data-undismiss]');
  else if (k === 'r') click('[data-recheck]');
  else if (k === 'c') click('[data-copy]');
  else if (k === 'a' && ui.detail?.info?.link) window.open(ui.detail.info.link, '_blank', 'noopener');
});

const PAGE_RENDER = { desk: pageDesk, checks: pageChecks, writers: pageWriters, rules: pageRules, messages: pageMessages, activity: pageActivity, settings: pageSettings };
// Live: the desk refreshes every 10 s, the countdown rings every second.
setInterval(() => { if (route().page === 'desk' && !document.hidden && !ui.lbOpen && document.activeElement?.id !== 'dq') render(); }, 10000);
setInterval(() => {
  document.querySelectorAll('.countdown[data-deadline]').forEach(el => {
    const left = Number(el.dataset.deadline) - Date.now(), total = Number(el.dataset.total);
    const prog = el.querySelector('.prog'), len = Number(prog.getAttribute('stroke-dasharray'));
    prog.setAttribute('stroke-dashoffset', (len * Math.max(0, left) / total).toFixed(2));
    if (left > 0) el.querySelector('.timer').textContent = clock(left);
    else if (!el.classList.contains('late')) { el.classList.add('late'); el.querySelector('.timer').textContent = el.dataset.alerted === '1' ? 'Alerted' : 'Due'; }
  });
}, 1000);
loadRules().catch(() => {}).finally(render);
