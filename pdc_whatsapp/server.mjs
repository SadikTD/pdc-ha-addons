// Entry point: Baileys session + HTTP endpoint. Pure request logic lives in bridge.mjs,
// the Home Assistant sidebar dashboard in ui.mjs.
import http from 'node:http';
import { rm, mkdir, readFile } from 'node:fs/promises';
import makeWASocket, { DisconnectReason, Browsers, fetchLatestBaileysVersion, fetchLatestWaWebVersion } from 'baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { DATA, loadOptions, createLedger, createHandler, createEventLog, createUpstreamWatchdog, createOutboxPoller, createDelivery, remoteApi, alertTarget, log } from './bridge.mjs';
import { useAtomicAuthState } from './auth-state.mjs';
import { createUiHandler } from './ui.mjs';
import { createLocalMonitor } from './local-monitor.mjs';
import { useListMemory } from './board-feed.mjs';

const AUTH_DIR = `${DATA}/auth`;
const PORT = Number(process.env.PORT || 8787);
const UI_PORT = Number(process.env.UI_PORT || 8099);

// ---------------------------------------------------------------------------
// Supervisor / Home Assistant API. Needs homeassistant_api (notifications) and
// hassio_api (saving this add-on's own options from the Settings page).
// ---------------------------------------------------------------------------
async function supervisor(method, path, body) {
  if (!process.env.SUPERVISOR_TOKEN) return { status: null, body: null };
  try {
    const res = await fetch(`http://supervisor${path}`, {
      method, signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch (e) { log(`Supervisor ${method} ${path} failed:`, e?.message || e); return { status: null, body: null }; }
}

// Settings sidebar bell, so a broken link is noticed without reading the add-on log.
async function haNotify(options, message, id = 'pdc_whatsapp_bridge') {
  if (!process.env.SUPERVISOR_TOKEN || (message && !options.notifications)) return;
  const service = message ? 'create' : 'dismiss';
  const body = { notification_id: id, ...(message ? { title: 'PDC WhatsApp Bridge', message } : {}) };
  const { status } = await supervisor('POST', `/core/api/services/persistent_notification/${service}`, body);
  if (status !== 200) log('Could not update Home Assistant notification');
}

// ---------------------------------------------------------------------------
// Baileys connection: linked by QR code (or a phone code on request) from the
// dashboard, with automatic reconnects once linked.
// ---------------------------------------------------------------------------
// Why a linked device drops, in plain words. Measured 2026-09-30..10-02: 5-8
// drops a day, all back within 2-15 s. 408s line up with the Pi's internet
// pausing (Trello/Worker calls failed at the same moments, daily ~04:02 BDT);
// 428/503 come from WhatsApp's servers and happen to every linked device.
const DROP_REASONS = {
  408: "The Pi's internet paused for a moment.",
  428: "WhatsApp's server closed the connection (routine for linked devices).",
  503: "WhatsApp's server had a brief error.",
  500: "WhatsApp's server had a brief error.",
  440: 'Another session replaced this one for a moment.',
};
const dropReason = code => DROP_REASONS[code] || `Connection closed (code ${code ?? 'none'}).`;
export function startWhatsApp(options, events) {
  // Baileys warns about app-state sync (chat mutes, pins) it can't decrypt on a fresh link.
  // Sending doesn't use that data, so only real errors are logged.
  const logger = pino({ level: 'error' });
  const notify = message => haNotify(options, message);
  let sock = null, auth = null, connected = false, accountOk = false, paired = false;
  let retry = 0, reconnectTimer = null, offlineSince = Date.now(), notified = false, stopping = false;
  let pairingCode = null, pairingAt = null, linkMode = null, qrSvg = null, user = null, connectedSince = null, reconnects = 0, lastDisconnect = null;
  let groupCache = null, drop = null;

  const schedule = delay => {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => connect().catch(e => {
      log('Connect failed:', e?.message || e);
      events.add('error', `Connect failed: ${e?.message || e}`);
      if (/Unreadable session file/.test(e?.message)) {
        notify('The saved WhatsApp session is damaged. Stop the add-on, then start it again to get a new pairing code if this keeps happening.');
      }
      schedule(30000);
    }), delay);
  };

  // Warn in Home Assistant if WhatsApp has been unreachable for a while.
  setInterval(() => {
    if (!connected && !notified && offlineSince && Date.now() - offlineSince > options.offlineMinutes * 60000) {
      notified = true;
      notify(paired
        ? `WhatsApp has been disconnected for over ${options.offlineMinutes} minutes. Pitch alerts are queued and will send once it reconnects. Check the add-on log.`
        : 'WhatsApp is not linked. Open PDC Monitor in the sidebar, go to Settings and scan the QR code with the sender phone.');
    }
  }, 60000).unref();

  async function connect() {
    if (stopping) return;
    await mkdir(AUTH_DIR, { recursive: true });
    auth ||= await useAtomicAuthState(AUTH_DIR);
    const { state, saveCreds } = auth;
    // `account` is set once WhatsApp accepts the link (QR or code). Unlinked, the
    // bridge only connects while someone is linking from the dashboard: on
    // 2026-11-01 it requested a new code every time one expired (~20 an hour)
    // and WhatsApp stopped accepting codes for the number.
    paired = Boolean(state.creds.account);
    if (!paired && !linkMode) { log('WhatsApp is not linked. Open PDC Monitor > Settings to link it.'); return; }
    // WhatsApp closes the socket with 405 when the announced web version is
    // too old. Baileys' GitHub copy lagged web.whatsapp.com on 2026-12-01, so
    // ask WhatsApp itself first.
    const web = await fetchLatestWaWebVersion().catch(() => ({}));
    const { version } = web.isLatest ? web : await fetchLatestBaileysVersion().catch(() => ({}));
    const current = sock = makeWASocket({
      auth: state, logger, browser: Browsers.macOS('Chrome'), // WhatsApp rejects phone-number pairing for unknown client names
      markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
      ...(version ? { version } : {}),
    });
    current.ev.on('creds.update', saveCreds);
    let pairingRequested = false;

    current.ev.on('connection.update', async ({ connection, lastDisconnect: last, qr }) => {
      if (current !== sock) return; // events from a replaced socket
      if (qr && !state.creds.account && linkMode === 'qr') {
        qrSvg = await QRCode.toString(qr, { type: 'svg', margin: 2 }).catch(() => null);
      }
      if (qr && !state.creds.account && linkMode === 'code' && !pairingRequested) {
        pairingRequested = true;
        try {
          const code = await current.requestPairingCode(options.sender);
          pairingCode = `${code.slice(0, 4)}-${code.slice(4)}`; pairingAt = Date.now();
          events.add('pairing', `Pairing code ${pairingCode} issued for +${options.sender}`);
          log('==============================================================');
          log(`PAIRING CODE for +${options.sender}:  ${pairingCode}`);
          log('On that phone: WhatsApp > Settings > Linked devices > Link a device');
          log('> "Link with phone number instead", then enter the code above.');
          log('==============================================================');
        } catch (e) { log('Could not request pairing code:', e?.message || e); events.add('error', `Could not request pairing code: ${e?.message || e}`); }
      }
      if (connection === 'open') {
        connected = true; paired = true; retry = 0; offlineSince = 0; pairingCode = null; qrSvg = null; linkMode = null; connectedSince = Date.now();
        const number = current.user?.id?.split(':')[0]?.split('@')[0];
        user = { number: number ? `+${number}` : null, name: current.user?.name || current.user?.verifiedName || null };
        accountOk = number === options.sender;
        log(accountOk ? `Connected as +${options.sender}` : `WRONG ACCOUNT linked (${current.user?.id}); sends are blocked`);
        clearTimeout(drop?.timer);
        if (accountOk && drop && !drop.reported) events.add('reconnected', `Back after ${Math.max(1, Math.round((Date.now() - drop.at) / 1000))} s. ${dropReason(drop.code)}`);
        else events.add(accountOk ? 'connected' : 'wrong_account', accountOk ? `Connected as +${options.sender}` : `Linked account ${user.number} is not +${options.sender}; sends are blocked`);
        drop = null;
        if (accountOk) { if (notified) notify(null); notified = false; }
        else notify(`The linked WhatsApp account is not +${options.sender}, so alerts are blocked. Unlink this device on that phone and pair the correct number.`);
      }
      if (connection === 'close') {
        if (connected || !offlineSince) offlineSince = Date.now();
        const wasConnected = connected;
        connected = false; connectedSince = null;
        if (stopping) return;
        const code = last?.error?.output?.statusCode;
        lastDisconnect = { at: Date.now(), code: code ?? null };
        if (wasConnected) reconnects++;
        if (!state.creds.account && code !== DisconnectReason.restartRequired) {
          // Not linked yet and the QR/code ran out (or was refused): stop here
          // instead of asking WhatsApp for another one.
          const why = code === DisconnectReason.timedOut ? 'The QR code / pairing code expired' : `Linking stopped (code ${code ?? 'none'})`;
          log(`${why}. Open PDC Monitor > Settings to try again.`);
          events.add('pairing', `${why}; start again from Settings`);
          current.ev.removeAllListeners('creds.update');
          await rm(AUTH_DIR, { recursive: true, force: true });
          auth = null; linkMode = null; qrSvg = null; pairingCode = null;
          return;
        }
        if (code === DisconnectReason.loggedOut) {
          log('WhatsApp unlinked this device. Open PDC Monitor > Settings to link it again.');
          events.add('logged_out', 'WhatsApp unlinked this device; link it again from Settings');
          current.ev.removeAllListeners('creds.update');
          await auth.flush().catch(() => {});
          await rm(AUTH_DIR, { recursive: true, force: true });
          auth = null; paired = false; retry = 0; user = null; accountOk = false;
          notified = true;
          notify('This bridge was unlinked from WhatsApp, so WhatsApp messages are paused. Open PDC Monitor in the sidebar, go to Settings and scan the QR code with the sender phone.');
          return;
        } else if (code === DisconnectReason.forbidden) {
          notified = true;
          events.add('forbidden', 'WhatsApp refused the connection (403); the sender number may be restricted');
          notify('WhatsApp refused the connection (403). The sender number may be restricted. Check WhatsApp on that phone.');
        } else if (code !== DisconnectReason.restartRequired && !drop) {
          // Short drops are normal (see dropReason); only one that lasts a
          // minute is logged as a disconnect, the rest as a single "reconnected".
          const d = drop = { at: Date.now(), code, reported: false };
          d.timer = setTimeout(() => { d.reported = true; events.add('disconnected', `Offline for over a minute. ${dropReason(code)}`); }, 60000);
          d.timer.unref?.();
        }
        const delay = code === DisconnectReason.restartRequired ? 500 : Math.min(60000, 2000 * 2 ** retry++);
        log(`Connection closed (${code ?? 'no code'}); reconnecting in ${Math.round(delay / 1000)}s`);
        schedule(delay);
      }
    });
  }

  // A connection can die without notice: Baileys only notices after ~35 s of
  // silence, and a message sent into it hangs and may or may not arrive (three
  // pitch alerts on 2026-10-01 ended up "not delivered" that way). So each send
  // first pings WhatsApp; if that fails, nothing was sent, the message stays
  // queued (error.notSent) and the connection is rebuilt right away.
  async function alive() {
    const current = sock;
    if (!current || !connected) throw Object.assign(new Error('WhatsApp is not connected'), { notSent: true });
    try {
      await current.query({ tag: 'iq', attrs: { id: current.generateMessageTag(), to: '@s.whatsapp.net', type: 'get', xmlns: 'w:p' }, content: [{ tag: 'ping', attrs: {} }] }, 5000);
    } catch {
      if (current === sock) current.end(Object.assign(new Error('Connection was lost'), { output: { statusCode: DisconnectReason.connectionLost } }));
      throw Object.assign(new Error('WhatsApp connection was dead; reconnecting'), { notSent: true });
    }
  }

  schedule(0);
  return {
    status: () => ({
      connected, paired, accountOk, pairingCode, pairingAt, linking: linkMode, qr: qrSvg, user, connectedSince, reconnects, lastDisconnect,
      offlineSince: connected ? null : offlineSince || null, sender: `+${options.sender}`,
    }),
    async send(jid, text) {
      await alive();
      let timer;
      try {
        const msg = await Promise.race([
          sock.sendMessage(jid, { text }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('send timeout')), 20000); }),
        ]);
        if (!msg?.key?.id) throw new Error('no message id returned');
        return msg.key.id;
      } finally { clearTimeout(timer); }
    },
    async sendImage(jid, jpeg, caption) {
      await alive();
      let timer;
      try {
        const msg = await Promise.race([
          sock.sendMessage(jid, { image: jpeg, mimetype: 'image/jpeg', ...(caption ? { caption } : {}) }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('send timeout')), 60000); }),
        ]);
        if (!msg?.key?.id) throw new Error('no message id returned');
        return msg.key.id;
      } finally { clearTimeout(timer); }
    },
    // Groups this account is a member of (cached; WhatsApp rate-limits this query).
    async groups() {
      if (groupCache && Date.now() - groupCache.at < 5 * 60000) return groupCache.list;
      if (!connected) throw new Error('not connected');
      const all = await sock.groupFetchAllParticipating();
      const list = Object.values(all).map(g => ({ id: g.id, name: g.subject || g.id, size: g.participants?.length || 0 }));
      groupCache = { at: Date.now(), list };
      return list;
    },
    // Dashboard "Link": a fresh QR code, or one phone pairing code ('code').
    // Only ever started by a click, never automatically.
    async link(mode = 'qr') {
      if (paired) throw new Error('Already linked');
      log(`Linking started from the dashboard (${mode === 'code' ? 'phone code' : 'QR code'})`);
      clearTimeout(reconnectTimer);
      const current = sock; sock = null;
      current?.ev.removeAllListeners('creds.update'); current?.end(undefined);
      await rm(AUTH_DIR, { recursive: true, force: true });
      auth = null; linkMode = mode === 'code' ? 'code' : 'qr'; qrSvg = null; pairingCode = null; retry = 0;
      schedule(0);
    },
    // Dashboard "Relink": unlink this device and show a fresh QR code.
    async relink() {
      log('Relink requested from the dashboard');
      events.add('relink', 'Unlinked from the dashboard; scan the new QR code in Settings');
      clearTimeout(reconnectTimer);
      const current = sock; sock = null; // ignore events from the old socket
      current?.ev.removeAllListeners('creds.update');
      try { await current?.logout(); } catch { current?.end(undefined); }
      await auth?.flush().catch(() => {});
      await rm(AUTH_DIR, { recursive: true, force: true });
      auth = null; paired = false; connected = false; accountOk = false; user = null; pairingCode = null; groupCache = null;
      connectedSince = null; offlineSince = Date.now(); retry = 0; notified = false; qrSvg = null; linkMode = 'qr';
      schedule(500);
    },
    // Home Assistant stops/updates the add-on with SIGTERM: finish session writes first.
    async stop() {
      stopping = true; clearTimeout(reconnectTimer);
      await auth?.flush().catch(() => {});
      sock?.end(undefined);
    },
  };
}

process.on('unhandledRejection', e => log('Unhandled rejection:', e?.stack || e));

const options = loadOptions();
await mkdir(DATA, { recursive: true });
const version = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8')).version;
const events = createEventLog();
events.add('started', `Add-on ${version} started`);
const ledger = createLedger();
const wa = startWhatsApp(options, events);
const target = alertTarget(options, wa, events); // the chosen group, or the recipient number
// Sends each PDC message to Slack and/or WhatsApp, as picked in Settings.
// Duplicate alerts on Slack are laid out from the pitch (monitor on the Pi only).
const deliver = createDelivery({ options, ledger, wa, events, target, rich: async key => (monitor.active() ? monitor.slackPayload(key) : null) });
// Alerts the recipient directly if the Worker can't be reached for a while.
const upstream = createUpstreamWatchdog({
  minutes: options.upstreamMinutes, events,
  notify: message => haNotify(options, message, 'pdc_whatsapp_upstream'),
  // Not sent (or not confirmed): retried next minute.
  send: async text => (await deliver(`watchdog:${Date.now()}`, text)).status === 'sent',
});
setInterval(() => upstream.tick().catch(e => log('Watchdog failed:', e?.message || e)), 60000).unref();
// The pitch monitor scans WGTC (Trello), AotF (Google Sheet) and OS (Asana)
// once a minute in this add-on (Trello moved here from the Worker). Its alerts are sent straight after each
// run; until the move they are collected from the Worker over outbound HTTPS.
let outbox = null, shutdown = null;
// Sent straight from here, not through the monitor's outbox: the monitor is
// what's broken when these go out.
// One Home Assistant notification per site (WGTC keeps its original id).
async function monitorAlert(text, recovered, site) {
  const id = !site || site.id === 'wgtc' ? 'pdc_monitor_scans' : `pdc_monitor_scans_${site.id}`;
  await haNotify(options, recovered ? null : text.replace(/\*/g, ''), id);
  return (await deliver(`monitor-watch:${site?.id || 'wgtc'}:${Date.now()}`, text)).status === 'sent'; // else retried next minute
}
useListMemory(`${DATA}/board-lists.json`); // board lists seen, for Settings
const monitor = createLocalMonitor({
  options, events, onAlert: monitorAlert,
  onRun: () => outbox?.poll().catch(e => log('Outbox poll failed:', e?.message || e)),
  // Exit non-zero so the Supervisor watchdog starts the add-on fresh.
  onStuck: () => shutdown?.('monitor stuck', 1),
});
const alertApi = (path, init) => (monitor.active() ? monitor.api : remoteApi(options))(path, init);
outbox = createOutboxPoller({ options, ledger, wa, events, upstream, api: alertApi, deliver });
setInterval(() => outbox.poll().catch(e => log('Outbox poll failed:', e?.message || e)), 15000);
monitor.start();
const server = http.createServer(createHandler({ options, ledger, wa, events }));
server.requestTimeout = 60000;
server.listen(PORT, () => log(`Bridge listening on :${PORT}`));

// Sidebar dashboard (Ingress). Only the Supervisor's ingress proxy may connect.
const ui = http.createServer(createUiHandler({
  options, ledger, wa, events, version, supervisor, target, deliver, localMonitor: () => (monitor.active() ? monitor.api : null),
  monitorHealth: () => (monitor.active() ? monitor.health() : null),
  tryPitch: (site, title) => monitor.tryPitch(site, title),
  boardLists: () => monitor.boardLists(),
  restart: () => setTimeout(() => supervisor('POST', '/addons/self/restart'), 1500),
}));
ui.listen(UI_PORT, () => log(`Dashboard listening on :${UI_PORT}`));

shutdown = async (reason, code = 0) => {
  log(`${reason}; saving session and shutting down`);
  server.close(); ui.close(); monitor.stop();
  events.flush();
  const force = setTimeout(() => process.exit(code), 8000);
  await wa.stop();
  clearTimeout(force);
  process.exit(code);
};
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => shutdown(`${signal} received`));
