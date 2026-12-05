// Runs Slack/Discord web in a real Chromium per account, catches the desktop
// notifications they try to show, and forwards them to WhatsApp through the
// PDC WhatsApp Bridge. Read-only: this code never clicks, types or sends
// anything in Slack/Discord. The only input those pages get is the user's own,
// through the login view.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

export const SERVICES = {
  slack: { label: 'Slack', home: 'https://app.slack.com/client', loggedIn: (u) => /^https:\/\/app\.slack\.com\/client\/[A-Z0-9]+/.test(u) },
  discord: { label: 'Discord', home: 'https://discord.com/channels/@me', loggedIn: (u) => /^https:\/\/(\w+\.)?discord\.com\/channels\//.test(u) },
};

export const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'account';

// One coloured dot per account, so a lone message from another account stands
// out in a flood (WhatsApp has no colours). Chosen in Settings; until then,
// by the account's place in the list.
export const BADGES = { '🟢': 'Green', '🔵': 'Blue', '🟠': 'Orange', '🟣': 'Purple', '🔴': 'Red', '🟡': 'Yellow', '🟤': 'Brown', '⚫': 'Black', '⚪': 'White' };
export const badgeFor = (account, index, chosen = {}) => (BADGES[chosen[account.name]] ? chosen[account.name] : Object.keys(BADGES)[index % 8]);

// WhatsApp layout:
//   🟢 *Towhid Rafid*
//   hey
//   _Slack · Sadik GAMURS_
// The account name is left out when it just repeats the service ("Discord").
// Discord server messages, "Raunak (#announcements, Community)", put the
// channel and server in the last line instead.
export function formatMessage(account, n) {
  const label = SERVICES[account.service].label;
  // Discord wraps names in invisible direction marks (U+2066-2069).
  let sender = n.title.replace(/[⁦-⁩]/g, '').replace(/^New message (from|in) /, '').trim() || label;
  const where = [label];
  if (account.name.toLowerCase() !== label.toLowerCase()) where.push(account.name);
  const m = account.service === 'discord' && /^(.+?) \((#.+), (.+)\)$/.exec(sender);
  if (m) { sender = m[1]; where.push(m[2], m[3]); }
  const badge = account.badge ? `${account.badge} ` : '';
  return [`${badge}*${sender}*`, n.body.trim(), `_${where.join(' · ')}_`].filter(Boolean).join('\n').slice(0, 4000);
}

// The ignore phrase a notification contains, if any. Case and spacing don't
// matter: "@channel  pending REVIEW" matches "@channel Pending Review".
const squash = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
export function ignoredBy(n, phrases) {
  const text = squash(`${n.title}\n${n.body}`);
  return phrases.find((p) => squash(p) && text.includes(squash(p))) || null;
}

// Slack/Discord give each notification a tag; the same message can fire twice
// (page + service worker), and the bridge's ledger drops repeats of a key.
export function keyFor(account, n, now = Date.now()) {
  const basis = n.tag ? `tag:${n.tag}` : `t:${n.title}\n${n.body}\n${now}`;
  return `nr:${slugify(account.name)}:${createHash('sha256').update(basis).digest('hex').slice(0, 24)}`;
}

// Runs in every frame before the page's own code.
const HOOK = () => {
  const send = (via, title, o = {}) => {
    try { window.__relay({ via, title: String(title ?? ''), body: String(o?.body ?? ''), tag: String(o?.tag ?? '') }); } catch {}
  };
  class RelayNotification extends EventTarget {
    constructor(title, o = {}) { super(); this.title = title; Object.assign(this, o); send('page', title, o); }
    close() {}
    static get permission() { return 'granted'; }
    static requestPermission(cb) { cb?.('granted'); return Promise.resolve('granted'); }
  }
  for (const k of ['onclick', 'onclose', 'onerror', 'onshow']) RelayNotification.prototype[k] = null;
  window.Notification = RelayNotification;
  if (window.ServiceWorkerRegistration) {
    ServiceWorkerRegistration.prototype.showNotification = function (t, o) { send('sw', t, o); return Promise.resolve(); };
  }
  // Discord web keeps desktop notifications off in a new browser ("desktopType":
  // "NEVER") until enabled. This browser-only setting is the same as its
  // "Enable Desktop Notifications" switch; nothing on the account changes.
  if (location.hostname.endsWith('discord.com')) {
    try {
      const s = JSON.parse(localStorage.getItem('notifications') || 'null');
      if (s?._state && s._state.desktopType !== 'ALL') { s._state.desktopType = 'ALL'; localStorage.setItem('notifications', JSON.stringify(s)); }
    } catch {}
  }
  // Look like a background tab, so the apps notify instead of marking messages read.
  Object.defineProperty(Document.prototype, 'hidden', { get: () => true });
  Object.defineProperty(Document.prototype, 'visibilityState', { get: () => 'hidden' });
  Document.prototype.hasFocus = () => false;
  window.addEventListener('focus', (e) => e.stopImmediatePropagation(), true);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One account = one Xvfb display + one Chromium with its own profile.
// `onNotify(account, n)` gets each caught notification; `onLogin(account, ok)`
// fires when the account goes from signed in to signed out or back.
export function createAccount({ index, account, dataDir, onNotify, onLogin, log }) {
  const display = `:${10 + index}`;
  const cdpPort = 9300 + index;
  const profile = join(dataDir, 'profiles', `${account.service}-${slugify(account.name)}`);
  const svc = SERVICES[account.service];
  const state = { name: account.name, service: account.service, status: 'starting', loggedIn: null, lastNotify: null, restarts: 0, error: null };
  let xvfb, chrome, browser, page, stopped = false, checkTimer;

  // Asks Chromium to quit so it writes cookies and storage (the sign-ins) to
  // disk, and only force-kills it if it hasn't quit after 8 s.
  async function kill() {
    clearInterval(checkTimer);
    const proc = chrome;
    if (proc && proc.exitCode === null && proc.signalCode === null) {
      const exited = new Promise((r) => proc.once('exit', r));
      try { await (await browser.newBrowserCDPSession()).send('Browser.close'); } catch { try { proc.kill('SIGTERM'); } catch {} }
      await Promise.race([exited, sleep(8000)]);
    }
    for (const p of [chrome, xvfb]) { try { p?.kill('SIGKILL'); } catch {} }
    browser = page = chrome = xvfb = null;
  }

  async function start() {
    mkdirSync(profile, { recursive: true });
    // A container restart leaves Chromium's lock behind with the old hostname,
    // and Chromium then refuses the profile as "in use by another computer".
    for (const f of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) rmSync(join(profile, f), { force: true });
    xvfb = spawn('Xvfb', [display, '-screen', '0', '1280x800x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
    await sleep(500);
    chrome = spawn('chromium', [
      `--user-data-dir=${profile}`, `--remote-debugging-port=${cdpPort}`, '--remote-debugging-address=127.0.0.1',
      // ponytail: no sandbox, Chromium's sandbox can't start inside the add-on container; pages are only Slack/Discord/sign-in.
      '--no-sandbox', '--disable-dev-shm-usage', '--password-store=basic', '--no-first-run', '--no-default-browser-check',
      '--hide-crash-restore-bubble', '--mute-audio', '--disable-features=Translate,MediaRouter', '--window-position=0,0', '--window-size=1280,800',
      'about:blank',
    ], { stdio: 'ignore', env: { ...process.env, DISPLAY: display } });
    chrome.on('exit', (code) => { if (!stopped) restart(`Chromium exited (${code})`); });
    for (let i = 0; !browser; i++) {
      try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`); }
      catch (e) { if (i > 60) throw e; await sleep(500); }
    }
    const ctx = browser.contexts()[0];
    await ctx.grantPermissions(['notifications'], { origin: new URL(svc.home).origin });
    await ctx.exposeBinding('__relay', (_src, n) => {
      if (!n || typeof n.title !== 'string') return;
      state.lastNotify = Date.now();
      onNotify(account, { title: n.title.slice(0, 300), body: String(n.body).slice(0, 3000), tag: String(n.tag).slice(0, 200) });
    });
    await ctx.addInitScript(HOOK);
    page = ctx.pages()[0] || await ctx.newPage();
    await page.goto(svc.home, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    state.status = 'running'; state.error = null;
    log(`${account.name}: running on ${display}`);
    checkTimer = setInterval(checkLogin, 30000);
    setTimeout(checkLogin, 15000);
  }

  // Signed out only after two checks in a row, so a page reload isn't an alert.
  let misses = 0;
  function checkLogin() {
    if (!page) return;
    const ok = svc.loggedIn(page.url());
    misses = ok ? 0 : misses + 1;
    if (!ok && state.loggedIn && misses < 2) return;
    if (ok !== state.loggedIn) {
      const was = state.loggedIn;
      state.loggedIn = ok;
      log(`${account.name}: ${ok ? 'signed in' : 'not signed in'}`);
      if (was !== null) onLogin(account, ok);
      // Discord writes its notification setting only after the first sign-in;
      // one reload lets the hook above switch it on.
      if (ok && was === false && account.service === 'discord') page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    }
  }

  async function restart(why) {
    if (stopped || state.status === 'restarting') return;
    state.status = 'restarting'; state.error = why; state.restarts++;
    log(`${account.name}: ${why}, restarting`);
    await kill();
    await sleep(Math.min(60000, 5000 * state.restarts));
    run();
  }

  function run() {
    start().catch((e) => restart(`start failed: ${e.message}`));
  }

  return {
    state, display,
    start: run,
    stop() { stopped = true; return kill(); },
    // Sends the page back to the account's home, e.g. after a sign-in landed elsewhere.
    async home() { await page?.goto(svc.home, { waitUntil: 'domcontentloaded' }).catch(() => {}); setTimeout(checkLogin, 5000); },
  };
}

// Memory of all Chromium processes, in MB. Uses PSS so pages shared between
// Chromium's processes are counted once, not once per process.
export function chromiumMemoryMb() {
  let kb = 0;
  let pids = [];
  try { pids = readdirSync('/proc').filter((d) => /^\d+$/.test(d)); } catch {} // not Linux (local dev)
  for (const pid of pids) {
    try {
      if (!readFileSync(`/proc/${pid}/comm`, 'utf8').startsWith('chrom')) continue;
      kb += Number(/^Pss:\s*(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))?.[1] || 0);
    } catch {}
  }
  return Math.round(kb / 1024);
}

// Posts messages to the PDC WhatsApp Bridge (POST /send). Messages wait in a
// queue while the bridge or WhatsApp is down and are retried for a day; the
// bridge's ledger makes a retry of an already-sent key a no-op. `recipient`
// is a number, a group id (…@g.us), or a function returning one.
// With `stateFile`, recent messages and unsent ones survive restarts/updates.
export function createForwarder({ url, token, recipient, fetchFn = fetch, log = () => {}, retryMs = 20000, stateFile = null }) {
  let saved = {};
  if (stateFile) { try { saved = JSON.parse(readFileSync(stateFile, 'utf8')); } catch {} }
  const queue = Array.isArray(saved.queue) ? saved.queue : [];
  const recent = Array.isArray(saved.recent) ? saved.recent : [];
  const status = { lastError: null, lastSent: saved.lastSent || null };
  let busy = false;
  const save = () => {
    if (!stateFile) return;
    try {
      writeFileSync(`${stateFile}.tmp`, JSON.stringify({ queue, recent, lastSent: status.lastSent }));
      renameSync(`${stateFile}.tmp`, stateFile);
    } catch (e) { log(`couldn't save messages: ${e.message}`); }
  };
  const note = (item, result) => { recent.unshift({ at: Date.now(), text: item.text, result }); recent.length = Math.min(recent.length, 50); save(); };

  async function flush() {
    if (busy) return;
    busy = true;
    try {
      while (queue.length) {
        const item = queue[0];
        if (Date.now() - item.at > 24 * 3600e3) { queue.shift(); note(item, 'expired'); continue; }
        let code = 0;
        try {
          const res = await fetchFn(`${url()}/send`, {
            method: 'POST', signal: AbortSignal.timeout(30000),
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ to: typeof recipient === 'function' ? recipient() : recipient, text: item.text, idempotencyKey: item.key }),
          });
          code = res.status;
        } catch (e) { status.lastError = `bridge unreachable: ${e.message}`; }
        if (code === 200 || code === 409) { queue.shift(); status.lastSent = Date.now(); status.lastError = null; note(item, 'sent'); continue; }
        if ([400, 401, 403, 404, 413].includes(code)) {
          queue.shift(); note(item, `rejected (${code})`);
          status.lastError = { 401: 'bridge token is wrong', 403: 'the chosen chat is not allowed: pick it again in Settings' }[code] || `bridge rejected the message (${code})`;
          log(`send ${item.key} rejected: ${code}`);
          continue;
        }
        if (code) status.lastError = `bridge unavailable (${code}), will retry`;
        break; // 5xx or unreachable: try again later, keep order
      }
    } finally { busy = false; }
  }
  const timer = setInterval(() => { if (queue.length) flush(); }, retryMs);
  timer.unref?.();
  if (queue.length) setTimeout(flush, 0); // left over from before a restart

  return {
    status, recent, queue,
    send(text, key) {
      if (queue.some((q) => q.key === key)) return Promise.resolve();
      queue.push({ text, key, at: Date.now() });
      save();
      return flush();
    },
    // Shows a caught-but-filtered message in "Recent messages" without sending it.
    skip(text, why) { note({ text }, why); },
    stop: () => clearInterval(timer),
  };
}
