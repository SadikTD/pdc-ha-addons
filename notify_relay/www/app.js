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
  $('recent').innerHTML = s.recent.map((r) => `<li><time>${ago(r.at)}</time>${r.result === 'sent' ? '' : `<span class="bad">${esc(r.result)}</span> `}${esc(r.text)}</li>`).join('')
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
