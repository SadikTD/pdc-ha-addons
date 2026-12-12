// Editorial Monitor: Home Assistant add-on entry point. Serves the sidebar dashboard
// (Ingress) and its JSON API, and runs the monitor every 30 seconds.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, logEvent, createSettings, validateSettings, SECRET, isMine } from './src/store.mjs';
import { createRules, GUIDES, docUrl } from './src/rules.mjs';
import { createMonitor } from './src/monitor.mjs';
import { createBridge } from './src/alerts.mjs';
import { RULES } from './src/catalog.mjs';
import { SITES } from './src/sites.mjs';
import { callModel, keysOf, keyStatus, hasAI, PROVIDERS, PROVIDER_NAME, listCloudflareModels, CHECK_TOKENS } from './src/ai.mjs';
import { verdictOf, scoreOf, applyIgnores, findingKey, visible } from './src/checks.mjs';

const DATA = process.env.DATA_DIR || '/data';
const PORT = Number(process.env.PORT || 8099);
const ALLOW_ALL = process.env.ALLOW_ALL === '1'; // local preview only
const ALLOWED = new Set(['172.30.32.2', '127.0.0.1', '::1']);
const WWW = fileURLToPath(new URL('./www/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
// JSON.parse(null) is null, not an error: a check that hasn't run yet has no findings.
const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };

await mkdir(DATA, { recursive: true });
const db = openDb(DATA);
const settings = createSettings(DATA);
const rules = createRules(DATA);
const supervisor = process.env.SUPERVISOR_TOKEN ? async path => {
  const res = await fetch(`http://supervisor${path}`, { headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}` }, signal: AbortSignal.timeout(10000) });
  return res.ok ? (await res.json()).data : null;
} : null;
const bridge = createBridge({ settings, supervisor });
// Home Assistant's time zone, for the daily digest's hour.
let timezone = process.env.TZ || 'UTC';
if (supervisor) supervisor('/info').then(i => { if (i?.timezone) timezone = i.timezone; }).catch(() => {});
const monitor = createMonitor({ db, settings, rules, bridge, timezone: () => timezone });

const q = (sql, ...a) => db.prepare(sql).all(...a);
const one = (sql, ...a) => db.prepare(sql).get(...a);

const checkRow = r => r && ({
  id: r.id, kind: r.kind, status: r.status, verdict: r.verdict, dismissed: Boolean(r.dismissed), doneAt: r.done_at || null, seen: Boolean(r.seen),
  mine: isMine(r.writer, settings.get().myWriters), error: r.error,
  created: r.created, finishedAt: r.finished_at, nextTry: r.next_try, sourcesAlerted: r.sources_alerted,
  findings: parse(r.findings, []), info: parse(r.info, {}), diff: diffOf(parse(r.prev_findings, null), parse(r.findings, [])),
  card: { key: r.card_key, site: r.site, title: r.title, writer: r.writer, list: r.col_label, url: r.url, created: r.c_created, editUrl: r.edit_url, publishUrl: r.publish_url,
    description: r.description, sources: parse(r.sources, []) },
});
// After a recheck: which of the last result's findings are gone, and which are new.
function diffOf(prev, now) {
  if (!prev) return null;
  // A finding hidden since ("Not an issue") wasn't fixed, so hidden ones still count as present.
  const before = new Set(prev.map(findingKey)), after = new Set(now.map(findingKey));
  return { fixed: visible(prev).filter(f => !after.has(findingKey(f))).map(f => ({ rule: f.rule, evidence: f.evidence })), added: visible(now).map(findingKey).filter(k => !before.has(k)) };
}
const JOIN = `SELECT k.*, c.site, c.title, c.writer, c.col_label, c.url, c.created AS c_created, c.edit_url, c.publish_url, c.description, c.sources FROM checks k JOIN cards c ON c.key = k.card_key`;
const COUNT = 'SELECT COUNT(*) AS n FROM checks k JOIN cards c ON c.key = k.card_key';
// Lists don't need the article text: only what a row shows.
const listRow = r => { const c = checkRow(r); c.info = { image: c.info.image, title: c.info.title, link: c.info.link }; return c; };
// SQL for "the writer is one of mine", with its arguments.
function mineSql() {
  const n = settings.get().myWriters;
  return n.length ? { sql: `(${n.map(() => 'lower(COALESCE(c.writer, \'\')) LIKE ?').join(' OR ')})`, args: n.map(x => `%${x.toLowerCase()}%`) } : { sql: '0', args: [] };
}
// The Desk: open stories stay until they're marked Done (no age limit), or the Done tab.
function deskWhere(p, tab) {
  const where = [tab === 'done' ? `k.status = 'done' AND k.dismissed = 1` : `k.status = 'done' AND k.verdict IN ('problem', 'check') AND k.dismissed = 0`], args = [];
  if (p.kind) { where.push('k.kind = ?'); args.push(p.kind); }
  if (p.site) { where.push('c.site = ?'); args.push(p.site); }
  if (p.verdict === 'problem' || p.verdict === 'check') { where.push('k.verdict = ?'); args.push(p.verdict); }
  if (p.q) { where.push('(c.title LIKE ? OR c.writer LIKE ?)'); args.push(`%${p.q}%`, `%${p.q}%`); }
  if (p.mine === '1' || p.mine === true) { const m = mineSql(); where.push(m.sql); args.push(...m.args); }
  return { sql: where.join(' AND '), args };
}

function state(url) {
  const now = Date.now(), dayAgo = now - 86400000, sp = url.searchParams;
  const p = Object.fromEntries(['kind', 'site', 'q', 'mine', 'verdict'].map(k => [k, sp.get(k) || '']));
  const tab = sp.get('tab') === 'done' ? 'done' : 'needs';
  const limit = Math.min(2000, Math.max(1, Number(sp.get('limit')) || 100));
  const w = deskWhere(p, tab), m = mineSql();
  // Default: most serious first (checks.mjs scoreOf); Done tab: last done first. Or by when it was checked.
  const sort = { new: 'k.finished_at DESC', old: 'k.finished_at ASC' }[sp.get('sort')];
  const order = sort || (tab === 'done' ? 'COALESCE(k.done_at, k.finished_at) DESC' : `k.score DESC, ${m.sql} DESC, k.finished_at DESC`);
  const needs = q(`${JOIN} WHERE ${w.sql} ORDER BY ${order} LIMIT ${limit}`, ...w.args, ...(sort || tab === 'done' ? [] : m.args)).map(listRow);
  const shown = one(`${COUNT} WHERE ${w.sql}`, ...w.args).n;
  // Unfiltered numbers for the summary, the filters and the menu badge.
  const open = q(`SELECT c.site, k.kind, k.verdict, ${m.sql} AS mine, k.seen, COUNT(*) AS n FROM checks k JOIN cards c ON c.key = k.card_key
    WHERE k.status = 'done' AND k.verdict IN ('problem', 'check') AND k.dismissed = 0 GROUP BY 1, 2, 3, 4, 5`, ...m.args);
  const doneToday = one(`${COUNT} WHERE k.dismissed = 1 AND k.done_at > ?`, dayAgo).n;
  const waitingSources = q(`${JOIN} WHERE k.status = 'waiting_sources' ORDER BY c.created`).map(listRow);
  const waitingPublish = q(`${JOIN} WHERE k.status = 'waiting_publish' ORDER BY k.next_try LIMIT 40`).map(listRow);
  const running = q(`${JOIN} WHERE k.status IN ('running', 'queued') ORDER BY k.created`).map(listRow);
  const today = q(`SELECT c.site, k.kind, k.verdict, COUNT(*) AS n FROM checks k JOIN cards c ON c.key = k.card_key WHERE k.status = 'done' AND k.finished_at > ? GROUP BY 1, 2, 3`, dayAgo);
  const s = settings.get();
  return {
    version: VERSION, now, startedAt: monitor.startedAt, health: monitor.health, sourcesMinutes: s.sourcesMinutes,
    setup: { board: Boolean(s.boardUrl && s.boardToken), ai: hasAI(s), whatsapp: Boolean(s.bridgeToken && s.whatsappTo), sendWhatsApp: s.sendWhatsApp },
    sites: SITES.map(x => ({ id: x.id, label: x.label, name: x.name, enabled: s.sites[x.id]?.enabled !== false })),
    myWriters: s.myWriters, tab, needs, shown, limit, open, doneToday, waitingSources, waitingPublish, running, today,
  };
}

function list(url) {
  const where = [`k.status NOT IN ('waiting_sources')`], args = [];
  const p = url.searchParams;
  if (p.get('site')) { where.push('c.site = ?'); args.push(p.get('site')); }
  if (p.get('kind')) { where.push('k.kind = ?'); args.push(p.get('kind')); }
  if (p.get('verdict')) { if (p.get('verdict') === 'open') where.push(`k.status NOT IN ('done', 'skipped', 'not_live', 'error')`); else { where.push('k.verdict = ?'); args.push(p.get('verdict')); } }
  if (p.get('writer')) { where.push('c.writer = ?'); args.push(p.get('writer')); }
  if (p.get('rule')) { where.push(`k.findings LIKE ?`); args.push(`%"rule":"${p.get('rule').replace(/[%_"]/g, '')}"%`); }
  if (p.get('q')) { where.push('(c.title LIKE ? OR c.writer LIKE ?)'); args.push(`%${p.get('q')}%`, `%${p.get('q')}%`); }
  if (p.get('mine') === '1') { const m = mineSql(); where.push(m.sql); args.push(...m.args); }
  if (Number(p.get('from'))) { where.push('COALESCE(k.finished_at, k.created) >= ?'); args.push(Number(p.get('from'))); }
  if (Number(p.get('to'))) { where.push('COALESCE(k.finished_at, k.created) < ?'); args.push(Number(p.get('to'))); }
  const limit = Math.min(2000, Number(p.get('limit')) || 100);
  const total = one(`${COUNT} WHERE ${where.join(' AND ')}`, ...args).n;
  return { total, checks: q(`${JOIN} WHERE ${where.join(' AND ')} ORDER BY COALESCE(k.finished_at, k.created) DESC LIMIT ${limit}`, ...args).map(listRow) };
}
// Every writer with a check, for the writer filter on All checks.
const writerNames = () => q(`SELECT DISTINCT c.writer FROM checks k JOIN cards c ON c.key = k.card_key WHERE c.writer IS NOT NULL AND c.writer != '' ORDER BY c.writer COLLATE NOCASE`).map(r => r.writer);

function writers(days) {
  const rows = q(`${JOIN} WHERE k.status = 'done' AND k.finished_at > ? ORDER BY k.finished_at DESC`, Date.now() - days * 86400000);
  const by = {};
  for (const r of rows) {
    const w = by[r.writer || 'Unknown'] ||= { writer: r.writer || 'Unknown', checks: 0, problems: 0, clear: 0, rules: {}, examples: {}, sites: new Set() };
    w.checks++; w.sites.add(r.site);
    if (r.verdict === 'problem') w.problems++;
    if (r.verdict === 'clear') w.clear++;
    for (const f of visible(parse(r.findings, []))) {
      w.rules[f.rule] = (w.rules[f.rule] || 0) + 1;
      // The newest example of each issue (rows are newest first), or the newest one with a fix.
      if (!w.examples[f.rule] || (!w.examples[f.rule].fix && f.fix)) w.examples[f.rule] = { evidence: f.evidence, fix: f.fix || '' };
    }
  }
  const mine = settings.get().myWriters;
  return Object.values(by).map(w => ({ ...w, mine: isMine(w.writer, mine), sites: [...w.sites], top: Object.entries(w.rules).sort((a, b) => b[1] - a[1]).slice(0, 5) }))
    .sort((a, b) => b.mine - a.mine || b.problems - a.problems || b.checks - a.checks);
}

// Cloudflare's text models for the picker, read with the first Cloudflare key and kept for 6 hours.
let cfModels = null;
async function cloudflareModels(refresh) {
  const key = keysOf(settings.get(), 'cloudflare')[0];
  if (!key) return { models: [], error: 'Add a Cloudflare key to see its models.' };
  if (!refresh && cfModels?.key === key && Date.now() - cfModels.at < 6 * 3600000) return cfModels.out;
  try {
    const out = { models: await listCloudflareModels(key), at: Date.now(), perCheckTokens: CHECK_TOKENS };
    cfModels = { key, at: Date.now(), out };
    return out;
  } catch (e) { return { models: cfModels?.out.models || [], error: e.message }; }
}

async function body(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 64 * 1024) throw Object.assign(new Error('Request too large'), { status: 413 }); chunks.push(c); }
  try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

// Saves a check's findings after some were hidden or shown again, with the verdict that follows.
function saveFindings(id, findings) { db.prepare('UPDATE checks SET findings = ?, verdict = ?, score = ? WHERE id = ?').run(JSON.stringify(findings), verdictOf(findings), scoreOf(findings), id); }
// A new "Never flag this again" entry also clears it from the checks still open on the Desk.
function reapplyIgnore(ignore) {
  for (const r of q(`SELECT id, findings FROM checks WHERE status = 'done' AND findings LIKE ? AND finished_at > ?`, `%"rule":"${ignore.rule}"%`, Date.now() - 14 * 86400000)) {
    const fs = parse(r.findings, []);
    const out = fs.map(f => { if (f.hidden || f.rule !== ignore.rule) return f; const kept = applyIgnores([f], [ignore]); return kept.length ? kept[0] : { ...f, hidden: 'ignored' }; });
    if (JSON.stringify(out) !== r.findings) saveFindings(r.id, out);
  }
}

async function api(req, url) {
  const fm = url.pathname.match(/^\/api\/check\/(\d+)\/finding\/(\d+)\/(hide|unhide)$/);
  if (fm && req.method === 'POST') {
    const row = one('SELECT id, findings FROM checks WHERE id = ?', Number(fm[1]));
    const fs = parse(row?.findings, []), f = fs[Number(fm[2])];
    if (!f) throw Object.assign(new Error('Not found'), { status: 404 });
    if (fm[3] === 'unhide') { delete f.hidden; saveFindings(row.id, fs); return { ok: true }; }
    const b = await body(req);
    const text = String(b.text || '').trim();
    if (b.forever && text) {
      if (text.length > 300) throw Object.assign(new Error('Keep it under 300 characters'), { status: 400 });
      const ignore = { rule: f.rule, text, at: Date.now() };
      settings.save({ ignores: [...settings.get().ignores.filter(x => !(x.rule === ignore.rule && x.text.toLowerCase() === text.toLowerCase())), ignore] });
      logEvent(db, 'info', `Won't flag "${text}" for ${RULES[f.rule]?.title || f.rule} again`);
      reapplyIgnore(ignore);
      return { ok: true };
    }
    f.hidden = 'once'; saveFindings(row.id, fs);
    return { ok: true };
  }
  const m = url.pathname.match(/^\/api\/check\/(\d+)(?:\/(\w+))?$/);
  if (req.method === 'GET' && url.pathname === '/api/state') return state(url);
  if (req.method === 'GET' && url.pathname === '/api/checks') return { ...list(url), writers: writerNames() };
  if (req.method === 'GET' && url.pathname === '/api/writers') return { writers: writers([7, 30, 90].includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 30) };
  // Done (off the Desk) or back, for a list of checks or for everything the Desk filter shows.
  // Answers with the ids it changed, so the dashboard can undo it.
  if (req.method === 'POST' && (url.pathname === '/api/checks/done' || url.pathname === '/api/checks/undone')) {
    const b = await body(req), done = url.pathname.endsWith('/done');
    let ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger) : [];
    if (b.all && typeof b.all === 'object') { const w = deskWhere(b.all, 'needs'); ids = q(`SELECT k.id FROM checks k JOIN cards c ON c.key = k.card_key WHERE ${w.sql}`, ...w.args).map(r => r.id); }
    ids = ids.slice(0, 5000);
    const st = db.prepare('UPDATE checks SET dismissed = ?, done_at = ? WHERE id = ?'), at = Date.now();
    for (const id of ids) st.run(done ? 1 : 0, done ? at : null, id);
    return { ok: true, ids };
  }
  if (m && req.method === 'GET' && !m[2]) { const r = checkRow(one(`${JOIN} WHERE k.id = ?`, Number(m[1]))); if (!r) throw Object.assign(new Error('Not found'), { status: 404 }); r.messages = q('SELECT id, at, kind, text, status, error FROM messages WHERE card_key = ? ORDER BY at DESC', r.card.key); return r; }
  if (m && req.method === 'POST') {
    const id = Number(m[1]);
    if (m[2] === 'recheck') return { ok: monitor.recheck(id) };
    if (m[2] === 'dismiss' || m[2] === 'undismiss') { db.prepare('UPDATE checks SET dismissed = ?, done_at = ? WHERE id = ?').run(m[2] === 'dismiss' ? 1 : 0, m[2] === 'dismiss' ? Date.now() : null, id); return { ok: true }; }
    if (m[2] === 'seen') { db.prepare('UPDATE checks SET seen = 1 WHERE id = ?').run(id); return { ok: true }; }
  }
  if (req.method === 'GET' && url.pathname === '/api/messages') return { messages: q(`SELECT m.*, c.title, c.site, (SELECT k.id FROM checks k WHERE k.card_key = m.card_key ORDER BY k.kind = m.kind DESC LIMIT 1) AS check_id
    FROM messages m LEFT JOIN cards c ON c.key = m.card_key ORDER BY m.at DESC LIMIT 300`) };
  if (req.method === 'POST' && url.pathname.startsWith('/api/messages/') && url.pathname.endsWith('/resend')) {
    const msg = one('SELECT * FROM messages WHERE id = ?', Number(url.pathname.split('/')[3]));
    if (!msg) throw Object.assign(new Error('Not found'), { status: 404 });
    db.prepare(`UPDATE messages SET status = 'retry' WHERE id = ?`).run(msg.id);
    await monitor.notify(msg.kind, msg.card_key, msg.text, msg.idem);
    return one('SELECT id, status, error FROM messages WHERE id = ?', msg.id);
  }
  if (req.method === 'GET' && url.pathname === '/api/events') return { events: q('SELECT * FROM events ORDER BY id DESC LIMIT 300') };
  if (req.method === 'GET' && url.pathname === '/api/rules') {
    return { status: rules.status(), guides: GUIDES.map(g => ({ ...g, url: docUrl(g.key), text: rules.text[g.key] })), rules: Object.entries(RULES).map(([id, r]) => ({ id, ...r })) };
  }
  if (req.method === 'POST' && url.pathname === '/api/rules/refresh') return rules.refresh();
  if (req.method === 'GET' && url.pathname === '/api/settings') return { settings: settings.public(keyStatus), sites: SITES, timezone };
  if (req.method === 'POST' && url.pathname === '/api/settings') {
    const { clean, errors } = validateSettings(await body(req));
    if (Object.keys(errors).length) throw Object.assign(new Error('Some settings are not valid'), { status: 400, errors });
    for (const k of SECRET) if (clean[k] === undefined) delete clean[k];
    settings.save(clean);
    if ('bridgeUrl' in clean) bridge.reset();
    logEvent(db, 'info', `Settings changed: ${Object.keys(clean).join(', ')}`);
    setTimeout(monitor.tick, 100);
    return { settings: settings.public(keyStatus) };
  }
  if (req.method === 'POST' && url.pathname === '/api/test/whatsapp') {
    await bridge.send('*Editorial Monitor*\nTest message: WhatsApp alerts are working.', `test:${Date.now()}`);
    return { ok: true };
  }
  if (req.method === 'POST' && url.pathname === '/api/test/digest') { await monitor.sendDigest(); return { ok: true }; }
  if (req.method === 'GET' && url.pathname === '/api/cloudflare/models') return cloudflareModels(url.searchParams.get('refresh') === '1');
  if (req.method === 'POST' && url.pathname === '/api/cloudflare/try') {
    // One tiny request with the first Cloudflare key, so a paid-only or missing model shows up before it's saved.
    const model = String((await body(req)).model || '');
    const key = keysOf(settings.get(), 'cloudflare')[0];
    if (!/^@(cf|hf)\/[\w.\/-]{3,100}$/.test(model)) throw Object.assign(new Error('Not a Cloudflare model name'), { status: 400 });
    if (!key) throw Object.assign(new Error('Add a Cloudflare key first'), { status: 400 });
    try { const r = await callModel({ cloudflareKeys: [key], cloudflareModel: model }, { prompt: 'Answer with JSON only: {"ok":true}' }); return { ok: true, engine: r.engine }; }
    catch (e) { return { ok: false, error: (e.failures || [e.message]).join('; ').replace(/^\w+ key \d+: /, '') }; }
  }
  if (req.method === 'POST' && url.pathname === '/api/test/ai') {
    // Each key on its own, so a bad one shows up even when another works.
    const s = settings.get(), results = [], only = Object.fromEntries(PROVIDERS.map(p => [`${p}Keys`, []]));
    for (const p of PROVIDERS) for (const [i, key] of keysOf(s, p).entries()) {
      const label = `${PROVIDER_NAME[p]} key ${i + 1}`;
      try { const r = await callModel({ ...s, ...only, [`${p}Keys`]: [key], geminiKey: '', mimoKey: '' }, { prompt: 'Answer with JSON only: {"ok":true}' }); results.push({ key: label, ok: true, engine: r.engine }); }
      catch (e) { results.push({ key: label, ok: false, error: (e.failures || [e.message]).join('; ').replace(/^\w+ key \d+: /, '') }); }
    }
    if (!results.length) throw Object.assign(new Error('Add a Cloudflare, Gemini or MiMo key first'), { status: 400 });
    return { ok: results.some(r => r.ok), results };
  }
  throw Object.assign(new Error('Not found'), { status: 404 });
}

const server = createServer(async (req, res) => {
  const remote = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (!ALLOW_ALL && !ALLOWED.has(remote)) { res.writeHead(403).end('Forbidden'); return; }
  const url = new URL(req.url, 'http://local');
  try {
    if (url.pathname.startsWith('/api/')) {
      const out = await api(req, url);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(out));
      return;
    }
    const path = normalize(join(WWW, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!path.startsWith(WWW)) { res.writeHead(403).end(); return; }
    const data = await readFile(path).catch(() => null);
    if (!data) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(data);
  } catch (e) {
    res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.message, errors: e.errors }));
  }
});
server.listen(PORT, () => logEvent(db, 'info', `Editorial Monitor ${VERSION} started`));

const loop = () => monitor.tick().catch(e => logEvent(db, 'error', `Tick failed: ${e.message}`)).finally(() => setTimeout(loop, 30000));
setTimeout(loop, 2000);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(); db.close(); process.exit(0); });
