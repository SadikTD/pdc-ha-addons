// Ingress serves this page under /api/hassio_ingress/<token>/, so every URL is relative.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ago = (t) => {
  if (!t) return 'never';
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleString();
};
const SERVICE = { slack: 'Slack', discord: 'Discord' };
let viewing = null;
let current = { accounts: [] };

const post = (path) => fetch(path, { method: 'POST' }).then((r) => r.json());

function status(a) {
  if (a.status === 'restarting') return ['bad', `Restarting: ${a.error || ''}`];
  if (a.status === 'starting' || a.loggedIn === null) return ['warn', 'Starting'];
  return a.loggedIn ? ['ok', 'Signed in, listening'] : ['bad', 'Needs sign-in'];
}

function render(s) {
  current = s;
  $('setup').hidden = s.configured;
  const b = s.bridge;
  const [bridgeCls, bridgeText] = !s.configured ? ['warn', 'not set up'] : b.lastError ? ['bad', b.lastError] : b.lastSent ? ['ok', 'OK'] : ['muted', 'nothing sent yet'];
  $('summary').innerHTML = `<span>Browser memory <b>${s.memoryMb} MB</b></span>`
    + `<span>WhatsApp bridge <b class="${bridgeCls}">${esc(bridgeText)}</b></span>`
    + `<span>Last forwarded <b>${ago(b.lastSent)}</b></span>`
    + (b.queued ? `<span>Waiting to send <b>${b.queued}</b></span>` : '');
  $('accounts').innerHTML = s.accounts.length ? s.accounts.map((a) => {
    const [cls, text] = status(a);
    return `<article class="card"><h3>${esc(a.name)} <span class="muted">${SERVICE[a.service]}</span></h3>`
      + `<span class="chip ${cls}">${esc(text)}</span><span class="muted">Last notification ${ago(a.lastNotify)}</span>`
      + `<div><button type="button" class="${a.loggedIn ? 'ghost' : ''}" data-view="${a.index}">${a.loggedIn ? 'Open view' : 'Sign in'}</button></div></article>`;
  }).join('') : '<p class="muted">No accounts yet. Add them in the Configuration tab, e.g. name "Work", service "slack".</p>';
  $('recent').innerHTML = s.recent.map((r) => `<li><time>${ago(r.at)}</time>${r.result === 'sent' ? '' : `<span class="${r.result.startsWith('ignored') ? 'muted' : 'bad'}">${esc(r.result)}</span> `}${esc(r.text)}</li>`).join('')
    || '<li class="muted">Nothing forwarded yet.</li>';
}

async function refresh() {
  try { render(await fetch('api/state').then((r) => r.json())); } catch {}
}

async function openView(i) {
  const a = current.accounts[i];
  await post(`api/view/${i}/open`);
  viewing = i;
  const base = location.pathname.replace(/^\//, '').replace(/[^/]*$/, '');
  $('screen').src = `novnc/vnc.html?autoconnect=1&reconnect=1&resize=scale&path=${encodeURIComponent(`${base}vnc/${i}`)}`;
  $('viewer-title').textContent = `${a.name} (${SERVICE[a.service]})`;
  $('viewer').hidden = false;
  $('viewer').scrollIntoView({ behavior: 'smooth' });
}

async function closeView() {
  if (viewing === null) return;
  $('screen').src = 'about:blank';
  $('viewer').hidden = true;
  await post(`api/view/${viewing}/close`);
  viewing = null;
  refresh();
}

$('accounts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]');
  if (b) openView(Number(b.dataset.view));
});
$('done').addEventListener('click', closeView);
$('test').addEventListener('click', async () => {
  $('test').disabled = true;
  const r = await post('api/test').catch(() => ({ lastError: 'no response' }));
  $('test').textContent = r.lastError ? 'Failed, see status' : 'Sent';
  setTimeout(() => { $('test').textContent = 'Send test message'; $('test').disabled = false; }, 3000);
  refresh();
});
refresh();
setInterval(refresh, 5000);

// Pages
function showTab() {
  const tab = location.hash === '#settings' ? 'settings' : 'overview';
  $('page-overview').hidden = tab !== 'overview';
  $('page-settings').hidden = tab !== 'settings';
  document.querySelectorAll('[data-tab]').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (tab === 'settings') loadSettings();
}
window.addEventListener('hashchange', showTab);

// Settings: pick the recipient number or a group the bridge's WhatsApp account is in.
const say = (text, cls = 'muted') => { $('settings-msg').textContent = text; $('settings-msg').className = cls; };

async function loadSettings() {
  say('Loading chats...');
  const saved = await fetch('api/settings').then((r) => r.json());
  const res = await fetch('api/chats');
  const list = await res.json().catch(() => ({}));
  const opts = [`<option value="">My number (${esc(saved.recipient || 'not set')})</option>`];
  const groups = res.ok ? list.groups : [];
  for (const g of groups) opts.push(`<option value="${esc(g.id)}">${esc(g.name)} (group, ${g.size} members)</option>`);
  if (saved.target && !groups.some((g) => g.id === saved.target)) opts.push(`<option value="${esc(saved.target)}">Saved group (${esc(saved.target)})</option>`);
  $('target').innerHTML = opts.join('');
  $('target').value = saved.target;
  if (res.ok) say(`${groups.length} group${groups.length === 1 ? '' : 's'} found.`);
  else say(`Couldn't load groups: ${list.error || res.status}`, 'bad');
}

$('refresh').addEventListener('click', loadSettings);
$('save').addEventListener('click', async () => {
  $('save').disabled = true;
  say('Saving...');
  const res = await fetch('api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: $('target').value }) });
  const r = await res.json().catch(() => ({}));
  $('save').disabled = false;
  if (res.ok) say(`Saved. Messages now go to ${$('target').selectedOptions[0].textContent}.`, 'ok');
  else say(r.error || 'Saving failed', 'bad');
});
showTab();

// Ignore list: one phrase per line.
async function loadIgnore() {
  const saved = await fetch('api/settings').then((r) => r.json());
  $('ignore').value = (saved.ignore || []).join('\n');
}
$('save-ignore').addEventListener('click', async () => {
  $('save-ignore').disabled = true;
  const ignore = $('ignore').value.split('\n');
  const res = await fetch('api/ignore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ignore }) });
  const r = await res.json().catch(() => ({}));
  $('save-ignore').disabled = false;
  $('ignore-msg').className = res.ok ? 'ok' : 'bad';
  $('ignore-msg').textContent = res.ok ? `Saved ${r.ignore.length} phrase${r.ignore.length === 1 ? '' : 's'}.` : r.error || 'Saving failed';
  if (res.ok) $('ignore').value = r.ignore.join('\n');
});
loadIgnore();

// Account colours: one dot per account, shown at the start of its messages.
async function loadBadges() {
  const saved = await fetch('api/settings').then((r) => r.json());
  const opts = Object.entries(saved.colours || {}).map(([dot, name]) => `<option value="${dot}">${dot} ${name}</option>`).join('');
  $('badges').innerHTML = saved.badges.length ? saved.badges.map((a, i) => `<label for="badge-${i}">${esc(a.name)} <span class="muted">${SERVICE[a.service]}</span></label>`
    + `<select id="badge-${i}" data-name="${esc(a.name)}">${opts}</select>`).join('') : '<p class="muted">No accounts yet.</p>';
  saved.badges.forEach((a, i) => { $(`badge-${i}`).value = a.badge; });
}
$('save-badges').addEventListener('click', async () => {
  $('save-badges').disabled = true;
  const badges = Object.fromEntries([...$('badges').querySelectorAll('select')].map((s) => [s.dataset.name, s.value]));
  const res = await fetch('api/badges', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ badges }) });
  $('save-badges').disabled = false;
  $('badges-msg').className = res.ok ? 'ok' : 'bad';
  $('badges-msg').textContent = res.ok ? 'Saved. New messages use these colours.' : 'Saving failed';
});
loadBadges();
