// SQLite in /data: the cards seen on the board, one pitch check and one article check per
// card, the WhatsApp messages sent and an event log. Settings live in settings.json.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_MODELS, DEFAULT_ORDER, orderOf, usageOf, FREE_NEURONS } from './ai.mjs';
import { RULES } from './catalog.mjs';
import { SITES } from './sites.mjs';
import { scoreOf, verdictOf, editorRulings } from './checks.mjs';

export function openDb(dataDir) {
  const db = new DatabaseSync(join(dataDir, 'editorial.db'));
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS cards (key TEXT PRIMARY KEY, site TEXT NOT NULL, card_id TEXT NOT NULL, title TEXT, writer TEXT, col TEXT, col_label TEXT,
      stage TEXT, created INTEGER, url TEXT, description TEXT, sources TEXT, edit_url TEXT, publish_url TEXT, first_seen INTEGER, last_seen INTEGER);
    CREATE TABLE IF NOT EXISTS checks (id INTEGER PRIMARY KEY AUTOINCREMENT, card_key TEXT NOT NULL, kind TEXT NOT NULL,
      status TEXT NOT NULL, verdict TEXT, findings TEXT, info TEXT, error TEXT, input_hash TEXT, created INTEGER NOT NULL,
      started_at INTEGER, finished_at INTEGER, next_try INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
      rechecks INTEGER NOT NULL DEFAULT 0, dismissed INTEGER NOT NULL DEFAULT 0, alerted_key TEXT, sources_alerted INTEGER,
      UNIQUE (card_key, kind));
    CREATE INDEX IF NOT EXISTS checks_status ON checks (status, next_try);
    CREATE INDEX IF NOT EXISTS checks_finished ON checks (finished_at);
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, card_key TEXT,
      text TEXT NOT NULL, status TEXT NOT NULL, error TEXT, idem TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, level TEXT NOT NULL, text TEXT NOT NULL);`);
  // 1.1.0: the findings of the check before a recheck, to show what was fixed.
  const cols = db.prepare('PRAGMA table_info(checks)').all().map(c => c.name);
  if (!cols.includes('prev_findings')) db.exec('ALTER TABLE checks ADD COLUMN prev_findings TEXT');
  // 1.3.0: opened on the dashboard (seen), and when it was marked Done (done_at).
  if (!cols.includes('seen')) db.exec('ALTER TABLE checks ADD COLUMN seen INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('done_at')) db.exec('ALTER TABLE checks ADD COLUMN done_at INTEGER');
  // 1.4.0: the Desk sorts by score, worked out from the findings again on every start, so a
  // weight change reaches old checks too.
  if (!cols.includes('score')) db.exec('ALTER TABLE checks ADD COLUMN score INTEGER NOT NULL DEFAULT 0');
  // 1.4.0: "Description on the card" isn't flagged any more (the editor's ruling, 2026-12-09).
  // 1.5.0: the rulings of 2026-12-12 (editorRulings). Only those findings go; everything else
  // on a check, and its Done state, stays as it was.
  const parse = s => { try { return JSON.parse(s); } catch { return null; } };
  const drop = (fs, cardSources) => (Array.isArray(fs) ? editorRulings(fs, [], cardSources) : fs);
  const upd = db.prepare('UPDATE checks SET findings = ?, prev_findings = ?, verdict = ?, score = ? WHERE id = ?');
  db.exec('BEGIN');
  for (const r of db.prepare('SELECT k.id, k.findings, k.prev_findings, k.verdict, k.score, c.sources FROM checks k LEFT JOIN cards c ON c.key = k.card_key WHERE k.findings IS NOT NULL').all()) {
    const fs = parse(r.findings), cs = r.sources == null ? undefined : parse(r.sources) || [];
    if (!Array.isArray(fs)) continue;
    const kept = drop(fs, cs), changed = kept.length !== fs.length, score = scoreOf(kept);
    if (!changed && score === r.score) continue;
    const prev = changed && r.prev_findings ? JSON.stringify(drop(parse(r.prev_findings), cs)) : r.prev_findings;
    upd.run(JSON.stringify(kept), prev, changed && r.verdict ? verdictOf(kept) : r.verdict, score, r.id);
  }
  db.exec('COMMIT');
  return db;
}

export function logEvent(db, level, text) {
  db.prepare('INSERT INTO events (at, level, text) VALUES (?, ?, ?)').run(Date.now(), level, String(text).slice(0, 1000));
  db.prepare('DELETE FROM events WHERE id < (SELECT MAX(id) - 3000 FROM events)').run();
  console.log(new Date().toISOString(), level, text);
}

// "Mine": a writer whose name contains one of these (Settings > My writers), highlighted everywhere.
export const isMine = (writer, names = []) => Boolean(writer) && names.some(n => n && String(writer).toLowerCase().includes(String(n).toLowerCase()));

export const DEFAULT_SETTINGS = {
  boardUrl: '', boardToken: '', myWriters: ['Sadik', 'Tawhid', 'Sayed'],
  aiOrder: DEFAULT_ORDER,
  cloudflareKeys: [], cloudflareModel: DEFAULT_MODELS.cloudflare, cloudflareFactModel: DEFAULT_MODELS.cloudflareFact,
  geminiKeys: [], geminiModel: DEFAULT_MODELS.gemini, factModel: 'gemini-3.6-flash', mimoKeys: [], mimoModel: DEFAULT_MODELS.mimo,
  bridgeUrl: '', bridgeToken: '', whatsappTo: '',
  sendWhatsApp: true, alertProblems: true, alertChecks: true, alertHealth: true,
  sourcesMinutes: 3, charsPerLine: 100, backfillMinutes: 30, checkImage: true, rulesAutoRefresh: false, suggestFixes: true,
  dailyDigest: false, digestHour: 21,
  // Wording the editor marked "Never flag this again": [{ rule, text, at }].
  ignores: [],
  sites: Object.fromEntries(SITES.map(s => [s.id, { enabled: true, primaryCategory: s.primaryCategory }])),
};
export const SECRET = ['boardToken', 'bridgeToken'];
export const KEY_LISTS = ['cloudflareKeys', 'geminiKeys', 'mimoKeys'];

export function createSettings(dataDir) {
  const file = join(dataDir, 'settings.json');
  let saved = {};
  try { saved = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first start */ }
  // 1.1.1: the 1.1.0 defaults (Gemma 4, gpt-oss-120b) become Qwen3.8 27B, once. A model the
  // editor picks later is kept, because saving writes modelsV2.
  if (!saved.modelsV2) {
    if (saved.cloudflareModel === '@cf/google/gemma-4-26b-a4b-it') saved.cloudflareModel = DEFAULT_MODELS.cloudflare;
    if (saved.cloudflareFactModel === '@cf/openai/gpt-oss-120b') saved.cloudflareFactModel = DEFAULT_MODELS.cloudflareFact;
    saved.modelsV2 = true;
  }
  // Older settings had one key per provider; it becomes the first of the list.
  const lists = s => Object.fromEntries(['cloudflare', 'gemini', 'mimo'].map(p => [`${p}Keys`, [...new Set([...(s[`${p}Keys`] || []), s[`${p}Key`]].filter(Boolean))]]));
  const merge = s => ({ ...DEFAULT_SETTINGS, ...s, ...lists(s), geminiKey: undefined, mimoKey: undefined, ignores: (s.ignores || []).filter(x => RULES[x?.rule]), sites: Object.fromEntries(SITES.map(x => [x.id, { ...DEFAULT_SETTINGS.sites[x.id], ...(s.sites?.[x.id] || {}) }])) });
  let current = merge(saved);
  return {
    get: () => current,
    save(changes) {
      for (const k of KEY_LISTS) if (changes[k] && !Array.isArray(changes[k])) changes = { ...changes, [k]: [...new Set([...changes[k].keep.map(i => current[k][i]).filter(Boolean), ...changes[k].add])].slice(0, 10) };
      const sites = Object.fromEntries(Object.entries(current.sites).map(([id, s]) => [id, { ...s, ...(changes.sites?.[id] || {}) }]));
      current = merge({ ...current, ...changes, sites });
      writeFileSync(`${file}.tmp`, JSON.stringify(current, null, 2));
      renameSync(`${file}.tmp`, file);
      return current;
    },
    // For the dashboard: secrets only say whether they're set.
    public: (status = new Map()) => Object.fromEntries(Object.entries(current).filter(([, v]) => v !== undefined).map(([k, v]) => [k,
      SECRET.includes(k) ? (v ? `set, ends ${String(v).slice(-4)}` : '')
        : KEY_LISTS.includes(k) ? v.map((key, i) => ({ i, ends: key.slice(-4), ...(k === 'cloudflareKeys' ? { account: key.split(':')[0].slice(0, 6), usage: { ...usageOf(key), limit: FREE_NEURONS } } : {}), ...(k === 'mimoKeys' ? { spend: usageOf(key) } : {}), ...(status.get(key) || {}) })) : v])),
  };
}

const VALID = {
  boardUrl: v => v === '' || /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?\/?$/.test(v), bridgeUrl: v => v === '' || /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?\/?$/.test(v),
  whatsappTo: v => v === '' || /^\+[1-9]\d{7,14}$/.test(v), geminiModel: v => /^[\w.-]{3,60}$/.test(v), mimoModel: v => /^[\w.-]{3,60}$/.test(v), factModel: v => /^[\w.-]{3,60}$/.test(v),
  cloudflareModel: v => /^@(cf|hf)\/[\w.\/-]{3,100}$/.test(v), cloudflareFactModel: v => /^@(cf|hf)\/[\w.\/-]{3,100}$/.test(v),
  digestHour: v => Number.isInteger(v) && v >= 0 && v <= 23,
  aiOrder: v => orderOf({ aiOrder: v }).join(',') === v,
  sourcesMinutes: v => Number.isInteger(v) && v >= 1 && v <= 120, charsPerLine: v => Number.isInteger(v) && v >= 40 && v <= 200,
  backfillMinutes: v => Number.isInteger(v) && v >= 0 && v <= 1440,
};
export function validateSettings(changes) {
  const clean = {}, errors = {};
  for (const [k, v0] of Object.entries(changes || {})) {
    const v = typeof v0 === 'string' ? v0.trim() : v0;
    if (KEY_LISTS.includes(k)) {
      // { keep: [indexes of saved keys], add: [new keys] }; resolved against the saved list on save.
      const keep = Array.isArray(v?.keep) ? v.keep.filter(Number.isInteger) : null, add = Array.isArray(v?.add) ? v.add.map(x => String(x).trim()).filter(Boolean) : [];
      if (!keep || add.length > 10 || add.some(x => x.length > 400 || /\s/.test(x))) errors[k] = 'Paste each whole key, with no spaces';
      // A Cloudflare key is the 32-character account ID and an API token.
      else if (k === 'cloudflareKeys' && add.some(x => !/^[a-f0-9]{32}:[\w-]{20,200}$/i.test(x))) errors[k] = 'Needs the 32-character Account ID and the whole API token';
      else clean[k] = { keep, add };
    } else if (SECRET.includes(k)) { if (typeof v === 'string' && v.length <= 400 && !/\s/.test(v)) clean[k] = v; else errors[k] = 'Paste the whole key, with no spaces'; }
    else if (VALID[k]) { if (VALID[k](v)) clean[k] = typeof v === 'string' ? v.replace(/\/$/, '') : v; else errors[k] = 'Not a valid value'; }
    else if (typeof DEFAULT_SETTINGS[k] === 'boolean') { if (typeof v === 'boolean') clean[k] = v; else errors[k] = 'Must be on or off'; }
    else if (k === 'sites' && v && typeof v === 'object') {
      clean.sites = {};
      for (const s of SITES) if (v[s.id]) {
        const x = v[s.id], out = {};
        if ('enabled' in x) out.enabled = Boolean(x.enabled);
        if ('primaryCategory' in x) { if (/^[\w &'-]{0,40}$/.test(String(x.primaryCategory))) out.primaryCategory = String(x.primaryCategory).trim(); else errors[`sites.${s.id}`] = 'Category names only'; }
        clean.sites[s.id] = out;
      }
    } else if (k === 'myWriters') {
      const list = Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean) : null;
      if (!list || list.length > 20 || list.some(x => !/^[\p{L}\p{M} .'-]{2,40}$/u.test(x))) errors[k] = 'Names only, 2 to 40 letters each, up to 20 names';
      else clean[k] = list.filter((x, i) => list.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i);
    } else if (k === 'ignores') {
      const list = Array.isArray(v) ? v : null;
      if (!list || list.length > 500 || list.some(x => !RULES[x?.rule] || typeof x.text !== 'string' || !x.text.trim() || x.text.length > 300)) errors[k] = 'Not a valid list';
      else clean[k] = list.map(x => ({ rule: x.rule, text: x.text.trim(), at: Number(x.at) || Date.now() }));
    } else errors[k] = 'Unknown setting';
  }
  return { clean, errors };
}
