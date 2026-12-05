// Notify Relay: sidebar page (Ingress), login view (noVNC over a WebSocket to
// x11vnc on the account's display), and the account browsers.
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, writeFileSync, renameSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { SERVICES, BADGES, badgeFor, createAccount, createForwarder, formatMessage, keyFor, ignoredBy, chromiumMemoryMb } from './relay.mjs';

const DATA = process.env.DATA_DIR || '/data';
const PORT = Number(process.env.PORT || 8099);
const WWW = fileURLToPath(new URL('./www/', import.meta.url));
const NOVNC = '/usr/share/novnc/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
// Only the Supervisor's ingress proxy may reach the page: the login view controls signed-in browsers.
const ALLOWED = new Set(['172.30.32.2', '127.0.0.1', '::1']);
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);

const options = JSON.parse(readFileSync(join(DATA, 'options.json'), 'utf8'));
const accounts = (options.accounts || []).filter((a) => SERVICES[a.service] && a.name);
// Add-on hostnames are "<repo>-<slug>", so the bridge sits next to us as "<repo>-pdc-whatsapp".
const bridgeUrl = () => (options.bridge_url || `http://${hostname().replace(/notify-relay$/, 'pdc-whatsapp')}:8787`).replace(/\/$/, '');

// Chosen in Settings. target: '' (the recipient number) or a group id.
// ignore: phrases whose messages are not sent.
// badges: account name -> colour dot.
const SETTINGS = join(DATA, 'settings.json');
let settings = { target: '', ignore: [], badges: {} };
try { settings = { ...settings, ...JSON.parse(readFileSync(SETTINGS, 'utf8')) }; } catch {}
function saveSettings(change) {
  settings = { ...settings, ...change };
  writeFileSync(`${SETTINGS}.tmp`, JSON.stringify(settings));
  renameSync(`${SETTINGS}.tmp`, SETTINGS);
}
const target = () => settings.target || options.recipient || '';
const GROUP = /^[\d-]{5,40}@g\.us$/;

const forwarder = createForwarder({ url: bridgeUrl, token: options.bridge_token || '', recipient: target, log, stateFile: join(DATA, 'messages.json') });

// The chats the bridge allows: its recipient number and the groups its account is in.
async function chats() {
  const res = await fetch(`${bridgeUrl()}/chats`, { headers: { Authorization: `Bearer ${options.bridge_token || ''}` }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(res.status === 401 ? 'bridge token is wrong' : res.status === 503 ? 'WhatsApp is not connected right now' : `bridge answered ${res.status}`);
  return res.json();
}

function readBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}

const runners = accounts.map((account, index) => createAccount({
  index, account, dataDir: DATA, log,
  onNotify: (account, n) => {
    const acct = { ...account, badge: badgeFor(account, index, settings.badges) };
    const phrase = ignoredBy(n, settings.ignore);
    log(`${acct.name}: notification "${n.title.slice(0, 60)}"${phrase ? ' (ignored)' : ''}`);
    if (phrase) forwarder.skip(formatMessage(acct, n), `ignored: "${phrase}"`);
    else forwarder.send(formatMessage(acct, n), keyFor(acct, n));
  },
  onLogin: (acct, ok) => {
    if (ok) return;
    const text = `*Notify Relay*\n${SERVICES[acct.service].label} · ${acct.name} is signed out, so its messages aren't being forwarded. Open Notify Relay in Home Assistant and sign in again.`;
    forwarder.send(text, `nr:signout:${index}:${Date.now()}`);
  },
}));

// x11vnc runs only while a login view is open.
const viewers = new Map(); // index -> { proc, timer }
const portOpen = (port) => new Promise((ok) => { const c = connect(port, '127.0.0.1', () => { c.destroy(); ok(true); }); c.on('error', () => ok(false)); });
async function openViewer(i) {
  const v = viewers.get(i);
  if (v) { clearTimeout(v.timer); v.timer = setTimeout(() => closeViewer(i), 30 * 60e3); return; }
  const proc = spawn('x11vnc', ['-display', runners[i].display, '-rfbport', String(5900 + i), '-localhost', '-nopw', '-forever', '-shared', '-quiet', '-noxdamage'], { stdio: 'ignore' });
  proc.on('exit', () => viewers.delete(i));
  viewers.set(i, { proc, timer: setTimeout(() => closeViewer(i), 30 * 60e3) });
  for (let n = 0; n < 40 && !(await portOpen(5900 + i)); n++) await new Promise((r) => setTimeout(r, 150));
}
function closeViewer(i) {
  const v = viewers.get(i);
  if (!v) return;
  clearTimeout(v.timer); v.proc.kill(); viewers.delete(i);
  if (!runners[i].state.loggedIn) runners[i].home(); // e.g. sign-in ended on a "launch the app" page
}

const state = () => ({
  configured: Boolean(options.bridge_token && options.recipient),
  accounts: runners.map((r, i) => ({ index: i, ...r.state, viewing: viewers.has(i) })),
  memoryMb: chromiumMemoryMb(),
  bridge: { url: bridgeUrl(), ...forwarder.status, queued: forwarder.queue.length },
  recent: forwarder.recent.slice(0, 20),
});

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};
const allowed = (req) => ALLOWED.has(String(req.socket.remoteAddress).replace(/^::ffff:/, ''));
const accountIndex = (s) => { const i = Number(s); return Number.isInteger(i) && runners[i] ? i : -1; };

async function serveFile(res, root, rel) {
  const file = normalize(join(root, rel));
  if (!file.startsWith(normalize(root)) || !existsSync(file)) return send(res, 404, { error: 'not found' });
  send(res, 200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
}

const server = createServer(async (req, res) => {
  if (!allowed(req)) return send(res, 403, { error: 'forbidden' });
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && pathname === '/api/health') return send(res, 200, { ok: true });
    if (req.method === 'GET' && pathname === '/api/state') return send(res, 200, state());
    let m;
    if (req.method === 'POST' && (m = /^\/api\/view\/(\d+)\/(open|close)$/.exec(pathname))) {
      const i = accountIndex(m[1]);
      if (i < 0) return send(res, 404, { error: 'no such account' });
      if (m[2] === 'open') await openViewer(i); else closeViewer(i);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/settings') return send(res, 200, { target: settings.target, recipient: options.recipient || '', ignore: settings.ignore,
      badges: accounts.map((a, i) => ({ name: a.name, service: a.service, badge: badgeFor(a, i, settings.badges) })), colours: BADGES });
    if (req.method === 'POST' && pathname === '/api/ignore') {
      let body;
      try { body = await readBody(req, 32 * 1024); } catch { return send(res, 400, { error: 'bad request' }); }
      if (!Array.isArray(body.ignore) || body.ignore.some((p) => typeof p !== 'string')) return send(res, 400, { error: 'bad request' });
      const ignore = [...new Set(body.ignore.map((p) => p.trim()).filter(Boolean))];
      if (ignore.length > 100 || ignore.some((p) => p.length > 200)) return send(res, 400, { error: 'up to 100 phrases, each up to 200 characters' });
      saveSettings({ ignore });
      log(`ignore list: ${ignore.length} phrase(s)`);
      return send(res, 200, { ok: true, ignore });
    }
    if (req.method === 'POST' && pathname === '/api/badges') {
      let body;
      try { body = await readBody(req); } catch { return send(res, 400, { error: 'bad request' }); }
      const b = body.badges;
      if (!b || typeof b !== 'object' || Object.entries(b).some(([k, v]) => !accounts.some((a) => a.name === k) || !BADGES[v])) return send(res, 400, { error: 'bad request' });
      saveSettings({ badges: { ...b } });
      log('account colours saved');
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/chats') {
      try { return send(res, 200, await chats()); } catch (e) { return send(res, 502, { error: e.message }); }
    }
    if (req.method === 'POST' && pathname === '/api/settings') {
      let body;
      try { body = await readBody(req); } catch { return send(res, 400, { error: 'bad request' }); }
      const t = typeof body.target === 'string' ? body.target : null;
      if (t === null || (t !== '' && !GROUP.test(t))) return send(res, 400, { error: 'pick your number or one of the groups' });
      if (t) {
        let list;
        try { list = await chats(); } catch (e) { return send(res, 502, { error: `can't check the group: ${e.message}` }); }
        if (!list.groups.some((g) => g.id === t)) return send(res, 400, { error: 'the WhatsApp account is not in that group' });
      }
      saveSettings({ target: t });
      log(`messages now go to ${t || 'the recipient number'}`);
      return send(res, 200, { ok: true, target: t });
    }
    if (req.method === 'POST' && pathname === '/api/test') {
      await forwarder.send('*Notify Relay*\nTest message: forwarding to WhatsApp works.', `nr:test:${Date.now()}`);
      return send(res, 200, { ok: true, ...forwarder.status });
    }
    if (req.method === 'GET' && pathname.startsWith('/novnc/')) return serveFile(res, NOVNC, decodeURIComponent(pathname.slice(7)));
    if (req.method === 'GET') return serveFile(res, WWW, pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1)));
    send(res, 404, { error: 'not found' });
  } catch (e) { log(`request failed: ${e.message}`); send(res, 500, { error: 'internal error' }); }
});

// WebSocket <-> x11vnc TCP, for noVNC in the login view.
const wss = new WebSocketServer({ noServer: true, handleProtocols: (p) => (p.has('binary') ? 'binary' : false) });
server.on('upgrade', (req, socket, head) => {
  const m = /^\/vnc\/(\d+)$/.exec(new URL(req.url, 'http://x').pathname);
  const i = m ? accountIndex(m[1]) : -1;
  if (!allowed(req) || i < 0 || !viewers.has(i)) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    const vnc = connect(5900 + i, '127.0.0.1');
    vnc.on('data', (d) => ws.readyState === ws.OPEN && ws.send(d));
    ws.on('message', (d) => vnc.write(d));
    const end = () => { vnc.destroy(); ws.close(); };
    vnc.on('error', end); vnc.on('close', end); ws.on('close', end);
  });
});

server.listen(PORT, () => log(`Notify Relay on :${PORT}, ${runners.length} account(s), bridge ${bridgeUrl()}`));
if (!options.bridge_token || !options.recipient) log('bridge_token and recipient are not set: messages will be caught but not sent');
runners.forEach((r) => r.start());
// Let every Chromium quit cleanly (saves the sign-ins) before the add-on stops.
for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, async () => { log('stopping browsers'); await Promise.all(runners.map((r) => r.stop())); process.exit(0); });
