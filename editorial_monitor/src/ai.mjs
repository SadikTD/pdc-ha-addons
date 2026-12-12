// The AI reviewer. Providers are tried in the order set in Settings (default: MiMo, then Gemini,
// then Cloudflare Workers AI). Each provider can have several keys, so when one account's daily
// allowance runs out the next takes over. The model gets the guides word for
// word and may only report rules from the catalog, each with evidence quoted from the
// material. A finding whose evidence isn't in the material is dropped, so the model can't
// invent problems.
import { aiRules, RULES } from './catalog.mjs';
import { GUIDES } from './rules.mjs';
import { norm, clip } from './text.mjs';

export const DEFAULT_MODELS = {
  cloudflare: '@cf/qwen/qwen3.8-27b', cloudflareFact: '@cf/qwen/qwen3.8-27b',
  gemini: 'gemini-3.5-flash-lite', mimo: 'mimo-v2.6-flash',
};
export const PROVIDERS = ['cloudflare', 'gemini', 'mimo'];
export const PROVIDER_NAME = { cloudflare: 'Cloudflare', gemini: 'Gemini', mimo: 'MiMo' };
// Which provider goes first: MiMo V2.6 Flash is the strongest of the three for about $20-40 a
// month at 150 articles a day; Gemini's free tier and Cloudflare's free neurons catch the rest.
export const DEFAULT_ORDER = 'mimo,gemini,cloudflare';
export const orderOf = settings => { const o = String(settings.aiOrder || '').split(','); return o.length === 3 && PROVIDERS.every(p => o.includes(p)) ? o : DEFAULT_ORDER.split(','); };

// All keys of a provider, in order: settings.<provider>Keys (lists) plus the older single
// geminiKey / mimoKey. A Cloudflare key is "<account id>:<API token>".
export const keysOf = (settings, provider) => [...new Set([...(settings[`${provider}Keys`] || []), settings[`${provider}Key`]].map(k => String(k || '').trim()).filter(Boolean))];
export const hasAI = settings => PROVIDERS.some(p => keysOf(settings, p).length > 0);

// A key that hit its rate limit (429) rests for 2 minutes; one that was refused (400/401/403,
// a wrong or disabled key) for 30. A Cloudflare account whose free daily allowance is used up
// (error 3036) rests until it resets at 00:00 UTC. The next key is used meanwhile.
const resting = new Map(); // key -> { until, reason }
export const keyStatus = new Map(); // key -> { ok, at, error, until }
const REST = { 429: 2 * 60000, 400: 30 * 60000, 401: 30 * 60000, 403: 30 * 60000 };
export const nextUtcMidnight = ms => { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); };

// Neurons per million tokens [input, output] from Cloudflare's pricing page (2026-12-08), to
// estimate how much of each account's 10,000 a day is used. Unknown models aren't estimated.
const NEURONS = {
  '@cf/qwen/qwen3.8-27b': [40909, 290909], '@cf/google/gemma-4-26b-a4b-it': [9091, 27273], '@cf/meta/llama-4-scout-17b-16e-instruct': [24545, 77273],
  '@cf/mistralai/mistral-small-3.1-24b-instruct': [31876, 50488], '@cf/openai/gpt-oss-120b': [31818, 68182],
  '@cf/qwen/qwen3-30b-a3b-fp8': [4625, 30475], '@cf/meta/llama-3.3-70b-instruct-fp8-fast': [26668, 204805], '@cf/meta/llama-3.1-8b-instruct-fp8-fast': [4119, 34868],
};
export const FREE_NEURONS = 10000;
export const neuronsFor = (model, u) => { const r = NEURONS[model]; return r && u ? Math.round(((u.prompt_tokens || 0) * r[0] + (u.completion_tokens || 0) * r[1]) / 1e6) : null; };

// ---------- Cloudflare's model list, for the model picker in Settings ----------
// Cloudflare bills $0.011 per 1,000 neurons, so a price in dollars per million tokens converts
// straight to neurons (llama-4-scout: $0.27 -> 24,545, the same as the pricing page).
const NEURONS_PER_USD = 1000 / 0.011;
// One check: the full review of an article with all seven guides is about 20,000 tokens in and
// 1,500 out (2026-12-08 estimate); fact check, double check and fixes are smaller.
export const CHECK_TOKENS = { in: 20000, out: 1500 };
const yes = v => v === true || v === 'true' || v === 1;
// One model from /ai/models/search, in either Cloudflare's own shape (properties:
// [{ property_id, value }], prices per M tokens) or the OpenRouter shape (pricing per token).
export function normalizeModel(m) {
  const props = Object.fromEntries((Array.isArray(m.properties) ? m.properties : []).map(p => [p.property_id, p.value]));
  const id = String(m.name?.startsWith('@') ? m.name : m.id || m.name || '');
  if (!/^@(cf|hf)\//.test(id)) return null;
  const priceOf = re => { const p = (Array.isArray(props.price) ? props.price : []).find(x => re.test(x.unit || '')); return p ? Number(p.price) : null; };
  let priceIn = priceOf(/input/i), priceOut = priceOf(/output/i);
  if (priceIn === null && m.pricing) { priceIn = Number(m.pricing.prompt) * 1e6 || null; priceOut = Number(m.pricing.completion) * 1e6 || null; }
  const text = `${id} ${m.description || ''} ${(m.tags || []).join(' ')}`;
  const modalities = [...(m.architecture?.input_modalities || [])];
  const model = {
    id, short: id.replace(/^@\w+\/[^/]+\//, ''), author: id.split('/')[1] || '', description: String(m.description || '').trim(),
    context: Number(props.context_window || props.max_input_tokens || m.context_length) || null,
    priceIn, priceOut,
    vision: yes(props.vision) || modalities.includes('image') || /\bvision\b|\bimages?\b|multimodal|\bvl\b/i.test(text),
    tools: yes(props.function_calling) || (m.supported_parameters || []).includes('tools'),
    reasoning: yes(props.reasoning) || /reasoning|thinking|\br1\b|qwq|gpt-oss/i.test(text),
    beta: yes(props.beta), deprecation: props.planned_deprecation_date || null,
    small: /(^|[-_])(0\.5|1|1\.5|2|3|7|8)b([-_]|$)/i.test(id.split('/').pop()),
  };
  if (priceIn !== null && priceOut !== null) {
    model.perCheck = Math.round((CHECK_TOKENS.in * priceIn + CHECK_TOKENS.out * priceOut) / 1e6 * NEURONS_PER_USD);
    model.checksPerDay = model.perCheck ? Math.floor(FREE_NEURONS / model.perCheck) : null;
    NEURONS[id] = [priceIn * NEURONS_PER_USD, priceOut * NEURONS_PER_USD]; // live prices for the usage estimate too
  }
  return { ...model, ...prosCons(model) };
}
function prosCons(m) {
  const pros = [], cons = [];
  if (m.checksPerDay >= 20) pros.push(`About ${m.checksPerDay} checks a day per free account`);
  else if (m.checksPerDay !== undefined && m.checksPerDay < 8) cons.push(`Only about ${m.checksPerDay} checks a day per free account`);
  else if (m.checksPerDay) pros.push(`About ${m.checksPerDay} checks a day per free account`);
  if (m.priceIn === null) cons.push('No price listed, so usage can\'t be estimated');
  if (m.context >= 100000) pros.push(`Large context (${Math.round(m.context / 1000)}k tokens)`);
  else if (m.context && m.context < 32000) cons.push(`Small context (${Math.round(m.context / 1000)}k tokens): the guides plus an article may not fit`);
  if (m.vision) pros.push('Can look at the featured image'); else cons.push('Can\'t see the featured image');
  if (m.tools) pros.push('Supports structured output');
  if (m.reasoning) { pros.push('Thinks before answering, usually better judgment'); cons.push('Slower, and thinking uses extra neurons'); }
  if (m.small) cons.push('Small model: expect more false alarms');
  if (m.beta) cons.push('Beta: may change or be removed');
  if (m.deprecation) cons.push(`Being retired on ${String(m.deprecation).slice(0, 10)}`);
  return { pros, cons };
}
export async function listCloudflareModels(key, fetcher = fetch) {
  const [account, token] = key.split(':');
  const all = [];
  for (let page = 1; page <= 5; page++) {
    const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/models/search?task=${encodeURIComponent('Text Generation')}&per_page=100&page=${page}`;
    const res = await fetcher(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'Cloudflare refused the token (it needs the Workers AI permission)' : `Cloudflare answered ${res.status}`);
    const j = await res.json();
    const items = Array.isArray(j.result) ? j.result : Array.isArray(j.data) ? j.data : [];
    all.push(...items);
    if (items.length < 100) break;
  }
  const models = all.filter(m => !m.task?.name || m.task.name === 'Text Generation').map(normalizeModel).filter(Boolean);
  return [...new Map(models.map(m => [m.id, m])).values()].sort((a, b) => (b.checksPerDay ?? -1) - (a.checksPerDay ?? -1));
}
// Key -> { day (UTC), neurons (Cloudflare), usd (MiMo), calls }. Kept in memory, so it starts at 0 after a restart.
const usage = new Map();
const utcDay = ms => new Date(ms).toISOString().slice(0, 10);
export const usageOf = (key, now = Date.now()) => { const u = usage.get(key); return u && u.day === utcDay(now) ? u : { day: utcDay(now), neurons: 0, usd: 0, calls: 0 }; };
function addUsage(key, now, { neurons = 0, usd = 0 } = {}) {
  const cur = usageOf(key, now);
  usage.set(key, { day: cur.day, neurons: cur.neurons + (neurons || 0), usd: cur.usd + (usd || 0), calls: cur.calls + 1 });
}
// MiMo list prices in USD per million tokens [input, output, cached input] (Xiaomi, 2026-12-08).
const MIMO_PRICE = { 'mimo-v2.6-flash': [0.14, 0.28, 0.0028], 'mimo-v2.6-pro': [0.43, 0.87, 0.0086] };
export function mimoCost(model, u) {
  const p = MIMO_PRICE[model] || MIMO_PRICE['mimo-v2.6-flash'];
  if (!u) return 0;
  const cached = u.prompt_tokens_details?.cached_tokens || u.prompt_cache_hit_tokens || 0;
  return (((u.prompt_tokens || 0) - cached) * p[0] + cached * p[2] + (u.completion_tokens || 0) * p[1]) / 1e6;
}

function attemptsFor(settings, { prompt, image }) {
  const cfModel = settings.cloudflareModel || DEFAULT_MODELS.cloudflare, gModel = settings.geminiModel || DEFAULT_MODELS.gemini, mModel = settings.mimoModel || DEFAULT_MODELS.mimo;
  const by = {
    cloudflare: keysOf(settings, 'cloudflare').map((key, i) => {
      const [account, token] = key.split(':');
      return {
        provider: 'cloudflare', name: 'Cloudflare', label: `Cloudflare key ${i + 1}`, key, model: cfModel, timeout: 120000,
        url: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/v1/chat/completions`, headers: { Authorization: `Bearer ${token}` },
        // The OpenAI-compatible endpoint. max_completion_tokens is always set: some models stop at 256 by default.
        body: { model: cfModel, messages: [{ role: 'user', content: image ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } }] : prompt }],
          temperature: 0.1, max_completion_tokens: 6000, response_format: { type: 'json_object' },
          // Reasoning models default to their highest effort (Qwen3.8: xhigh); low saves neurons.
          // ponytail: only models known to take it; add others when Cloudflare documents it.
          ...(/qwen3\.8|gpt-oss/.test(cfModel) ? { reasoning_effort: 'low' } : {}) },
        extract: j => j.choices?.[0]?.message?.content, sawImage: Boolean(image),
      };
    }),
    gemini: keysOf(settings, 'gemini').map((key, i) => ({
      provider: 'gemini', name: 'Gemini', label: `Gemini key ${i + 1}`, key, model: gModel, timeout: 60000,
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(gModel)}:generateContent`, headers: { 'x-goog-api-key': key },
      body: { contents: [{ parts: [{ text: prompt }, ...(image ? [{ inline_data: { mime_type: image.mime, data: image.base64 } }] : [])] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 6000, responseMimeType: 'application/json' } },
      extract: j => j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join(''), sawImage: Boolean(image),
    })),
    // Thinking off (MiMo's default is on): cheaper, faster, and V2.6 Flash still reads images.
    mimo: keysOf(settings, 'mimo').map((key, i) => ({
      provider: 'mimo', name: 'MiMo', label: `MiMo key ${i + 1}`, key, model: mModel, timeout: 150000,
      url: 'https://api.xiaomimimo.com/v1/chat/completions', headers: { 'api-key': key },
      body: { model: mModel, messages: [{ role: 'user', content: image ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } }] : prompt }],
        temperature: 0.1, max_completion_tokens: 6000, response_format: { type: 'json_object' }, thinking: { type: 'disabled' } },
      extract: j => j.choices?.[0]?.message?.content, sawImage: Boolean(image),
    })),
  };
  return orderOf(settings).flatMap(p => by[p]);
}

// Cloudflare's own error code from the body: 3036 = the free daily allowance is used up,
// 3040 = out of capacity for a moment, 5035 = the model needs the paid plan, 5007/3042 = no such model.
const cfCode = text => Number((/"code"\s*:\s*(\d{4})/.exec(text) || [])[1]) || null;
function failureOf(a, status, text, now) {
  const code = a.provider === 'cloudflare' ? cfCode(text) : null;
  let why = status === 429 ? 'rate limited' : [400, 401, 403].includes(status) ? 'key refused' : `HTTP ${status}`;
  let until = REST[status] ? now + REST[status] : null;
  if (code === 3036 || (a.provider === 'cloudflare' && status === 429 && /neuron|daily/i.test(text))) { why = 'daily free allowance used up'; until = nextUtcMidnight(now); }
  else if (code === 3040) { why = 'Cloudflare busy'; until = now + 60000; }
  else if (code === 5035) why = 'this model needs the paid plan';
  else if (code === 5007 || code === 3042) why = 'model not found';
  else if (/JSON Mode couldn.t be met/i.test(text)) { why = 'couldn\'t answer in JSON'; until = null; }
  return { why, until, code };
}

export async function callModel(settings, { prompt, image }, fetcher = fetch, clock = Date.now, retryDelay = 2000) {
  const attempts = attemptsFor(settings, { prompt, image });
  const failures = [];
  // Resting keys go last rather than being skipped, so a single key is still tried.
  const order = [...attempts.filter(a => !(resting.get(a.key)?.until > clock())), ...attempts.filter(a => resting.get(a.key)?.until > clock())];
  for (const a of order) {
    try {
      const send = () => fetcher(a.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(a.timeout),
        headers: { 'Content-Type': 'application/json', ...a.headers }, body: JSON.stringify(a.body) });
      let res = await send();
      // 500/503 is the provider being busy for a moment (seen on Gemini 2026-11-23): retry twice.
      for (let n = 1; n <= 2 && (res.status === 500 || res.status === 503); n++) { await new Promise(r => setTimeout(r, retryDelay * n)); res = await send(); }
      if (!res.ok) {
        const { why, until, code } = failureOf(a, res.status, await res.text().catch(() => ''), clock());
        if (until) resting.set(a.key, { until, reason: why });
        keyStatus.set(a.key, { ok: false, at: clock(), error: `${why} (HTTP ${res.status}${code ? `, code ${code}` : ''})`, until });
        failures.push(`${a.label}: ${why}`);
        continue;
      }
      const j = await res.json();
      if (a.provider === 'cloudflare') addUsage(a.key, clock(), { neurons: neuronsFor(a.model, j.usage) });
      if (a.provider === 'mimo') addUsage(a.key, clock(), { usd: mimoCost(a.model, j.usage) });
      const parsed = parseJson(a.extract(j));
      if (parsed) {
        resting.delete(a.key);
        keyStatus.set(a.key, { ok: true, at: clock(), error: null });
        return { engine: `${a.name} (${a.model.replace(/^@\w+\/[^/]+\//, '')})`, provider: a.provider, key: a.label, sawImage: a.sawImage, result: parsed, failures };
      }
      failures.push(`${a.label}: unreadable answer`);
    } catch (e) {
      keyStatus.set(a.key, { ok: false, at: clock(), error: e?.name === 'TimeoutError' ? 'timed out' : 'network error' });
      failures.push(`${a.label}: ${e?.name === 'TimeoutError' ? 'timed out' : 'network error'}`);
    }
  }
  const err = new Error(`AI unavailable (${failures.join('; ') || 'no AI keys set'})`);
  err.failures = failures;
  throw err;
}
// Code fences and a reasoning model's preamble are cut away: the answer is the outermost {...}.
export function parseJson(t) {
  const s = String(t || '').replace(/^```(json)?\s*|\s*```$/g, '');
  try { return JSON.parse(s); } catch { /* look for the object inside */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

const guideBlock = (rules, keys) => keys.map(k => `=== ${GUIDES.find(g => g.key === k).title} ===\n${rules.text[k]}`).join('\n\n');
// headline.source-only has its own fact-check step (factCheck below), so the big review leaves it out.
const ruleList = stage => aiRules(stage).filter(r => r.id !== 'headline.source-only').map(r => `- ${r.id}: ${r.title} (guide line: "${r.quote}")`).join('\n');
const HEADLINE_RULES = 'sentence case, under 150 characters, no hyphens or dashes except in ages and numbers ("2-year-old") or names like AR-15, single quotes for quotes, no colon joining two headlines, no bad or drug words, "SA" for sexual assault, hedge anything unproven';

// Headline against source, claim by claim, as its own small task. It leans towards
// "supported": a phrase the source puts in quote marks while reporting what a person said or
// posted is that person's words, even without "she said" next to it. Reading it as the
// outlet's own words was a wrong call on a real pitch (Melania Trump's "visual portraits",
// which she did post), 2026-11-23. Findings are only ever "check", never "problem".
export const DEFAULT_FACT_MODEL = 'gemini-3.6-flash';
export function factPrompt(title, sources) {
  return `Fact-check a news headline against its source. Split the headline into its separate claims (who did what, numbers, quotes, who said something, cause and effect). For each claim, find the sentence in the source that supports it.
Rules:
- Words the source puts in quotation marks while reporting what someone said, posted or announced count as that person's words, even if "she said" isn't right next to them. Only mark a quote unsupported if the source says a different person said it, or the words aren't in the source at all.
- A claim is supported if the source says the same thing in other words. Don't mark something unsupported because of wording, emphasis or small details the headline leaves out.
- Mark unsupported only what the source plainly contradicts or doesn't contain: a different number ("more than 12,000" vs "12,000"), a different person, an event the source doesn't describe, or something the source only alleges stated as proven fact.
- If you aren't sure, mark it supported.
- If any claim is unsupported, also write the whole headline again so it only says what the source shows (${HEADLINE_RULES}).

Headline: ${title}

${sources.map(s => `Source (${s.author || s.url}):\n${s.text}`).join('\n\n')}

Answer with JSON only: {"claims":[{"claim":"<words copied from the headline>","supported":true|false,"source":"<the supporting sentence copied from the source, or empty>","why":"<one short sentence>"}],"fixedHeadline":"<the rewritten headline, or empty if every claim is supported>"}`;
}
const words = t => norm(t).split(' ').filter(w => w.length > 2);
export async function factCheck(settings, title, sources, fetcher = fetch) {
  // Only against real article text: a Reddit title, a hashtag-only caption or a paywall stub
  // doesn't hold the story, and claims "missing" from it were false alarms in the live test
  // (2026-11-23). Videos' spoken words aren't readable at all.
  const usable = sources.filter(s => String(s.text || '').trim().length >= 600);
  if (!usable.length) return { findings: [], note: 'The source text couldn\'t be read in full (a video, a blocked site or a paywall), so the headline wasn\'t fact-checked' };
  // A stronger model than the full review on every provider: Flash-Lite flagged claims against
  // sources it couldn't fully see (2026-11-23).
  const r = await callModel({ ...settings, cloudflareModel: settings.cloudflareFactModel || DEFAULT_MODELS.cloudflareFact, geminiModel: settings.factModel || DEFAULT_FACT_MODEL },
    { prompt: factPrompt(title, usable) }, fetcher);
  const head = new Set(words(title));
  const fixed = String(r.result?.fixedHeadline || '').trim();
  const findings = (Array.isArray(r.result?.claims) ? r.result.claims : [])
    .filter(c => c && c.supported === false && words(c.claim).filter(w => head.has(w)).length >= Math.min(3, words(c.claim).length))
    .map(c => ({ rule: 'headline.source-only', severity: 'check', evidence: clip(c.claim, 300), note: clip(c.why || 'The source doesn\'t show this.', 300), by: 'ai',
      ...(fixed && norm(fixed) !== norm(title) ? { fix: clip(fixed, 300) } : {}) }));
  return { findings: findings.slice(0, 4), engine: r.engine };
}
const SHAPE = `Answer with JSON only: {"findings":[{"rule":"<rule id from the list>","severity":"problem"|"check","evidence":"<exact words copied from the material>","note":"<one short sentence: what is wrong and what the guide wants>","fix":"<the evidence rewritten so it follows the guide, written out in full and ready to paste, or empty if the fix isn't a rewrite>"}]}
"problem" = clearly breaks the rule. "check" = likely breaks it, an editor should look. Report nothing you are unsure is a real issue; an empty list is a good answer.
Evidence must be copied exactly from the material (the pitch, the article, the source text or an embed), except for image rules, where you describe what you see.
The fix is the corrected text itself, not an instruction: never "Rewrite this to..." or "Consider...". Keep the facts of the original and add none.`;

export function pitchPrompt(rules, p) {
  // The fixed part (instructions, guides, rule list) comes first and the site and pitch after, so
  // providers can bill the repeated start as cached input (1/50th of the price on MiMo).
  return `You are a senior editor checking a writer's pitch for a syndicated news site. Judge it ONLY against the guides below. Do not apply any rule that isn't in them, and do not report duplicates (another tool does that).

${guideBlock(rules, ['quickref', 'stories', 'headlines', 'value'])}

Rules you may report (use these ids only):
${ruleList('pitch')}

Already checked elsewhere, don't repeat: sentence case, length, dashes, quote marks, colons, bad words, missing sources, missing description, post date, freshness, and whether each headline claim is in the source (a separate fact check does that).

=== The pitch ===
Site: ${p.site}
Headline: ${p.title}
Description: ${p.description || '(none)'}
Sources:
${p.sourceInfo.map(s => `- ${s.url} (${s.provider}${s.author ? `, by ${s.author}` : ''}${s.postedAt ? `, posted ${s.postedAt}` : ''})${s.text ? `\n  Source text: ${s.text}` : ''}`).join('\n') || '(none)'}
Pitched at: ${p.created}

${SHAPE}`;
}

export function articlePrompt(rules, a) {
  const body = a.blocks.map((b, i) => `[${i + 1} ${b.type}${b.provider ? ` ${b.provider}` : ''}] ${b.type === 'embed' ? b.url || '' : b.htmlish}`).join('\n');
  return `You are a senior editor checking a published article on a syndicated news site. Judge it ONLY against the guides below. Do not apply any rule that isn't in them.

${guideBlock(rules, GUIDES.map(g => g.key))}

Rules you may report (use these ids only):
${ruleList('article')}

For format.h2-comment, the fix says the same point the way you'd text a friend about it: keep every specific (who, what, the key detail) and only change the tone, with natural words like "the", "even", "still". Never make it vaguer or swap details for general words. Example: "Police release statement on missing hiker found alive" becomes "Police finally explained how the missing hiker was found alive", not "Police finally spoke".

Already checked by code, don't repeat: article shape, word count, sentence counts, paragraph length, And/But/However openers, H2 case and period, dates, units, digits, @handles, curse words, interlink count and anchor length, repeated links, embed presence, image size, credit format, SEO title format, tags present, categories.

=== The article ===
Site: ${a.site}
Headline: ${a.title}
SEO title: ${a.seoTitle || '(empty)'}
Featured image title: ${a.image?.title || '(none)'}
Featured image credit: ${a.image?.caption || '(none)'}${a.imageAttached ? '\n(The featured image is attached: check it against the image rules.)' : ''}
Tags: ${a.tags.join(', ') || '(none)'}
Categories: ${a.categories.join(', ') || '(none)'}
Pitch sources: ${a.cardSources.join(' ') || '(none)'}

Body, block by block (links shown as [link text](url)):
${body}

=== Where each interlink goes ===
${(a.targets || []).map(t => `- ${t.url}: "${t.title}" ${t.summary}`).join('\n') || '(not known)'}

=== Source and embed text ===
${a.sources.map(s => `- ${s.url}${s.author ? ` (by ${s.author})` : ''}: ${s.text || '(not readable)'}`).join('\n') || '(none)'}

${SHAPE}`;
}

// A fix is only worth showing if it's real text that differs from what was found.
const cleanFix = (fix, evidence) => { const t = clip(String(fix || '').trim().replace(/^["“]|["”]$/g, ''), 1200); return t && norm(t) !== norm(evidence) && !/^(rewrite|consider|change|replace|remove|add|make sure)\b/i.test(t) ? t : ''; };

// Keeps findings that use a known rule for this stage and quote real material.
export function vetFindings(result, stage, material) {
  const allowed = new Set(aiRules(stage).map(r => r.id));
  const hay = norm(material);
  const list = Array.isArray(result?.findings) ? result.findings : [];
  return list.filter(x => x && allowed.has(x.rule)).map(x => {
    const evidence = clip(String(x.evidence || ''), 400), fix = cleanFix(x.fix, evidence);
    return { rule: x.rule, severity: x.severity === 'problem' ? 'problem' : 'check', evidence, note: clip(String(x.note || ''), 300), by: 'ai', ...(fix ? { fix } : {}) };
  }).filter(x => x.note && (x.rule.startsWith('image.') ? true : x.evidence && hay.includes(norm(x.evidence).slice(0, 120))))
    .filter((x, i, all) => all.findIndex(y => y.rule === x.rule && norm(y.evidence) === norm(x.evidence)) === i).slice(0, 15);
}

// Second opinion: each proposed finding goes back with the exact guide line, and only the
// ones that plainly break that line as written survive. Measured on 2026-11-23: the first
// pass called a diver's Instagram a "celebrity" embed and a metal-detecting story a crime.
export function verifyPrompt(findings, material) {
  return `You are double-checking another editor's notes on an article. Be strict: a note stays only if the quoted words clearly break the guide line exactly as it is written. Do not stretch a rule to cover something it doesn't say (for example, a rule about celebrities doesn't cover ordinary people, and a rule about crime stories doesn't cover non-crime stories). When unsure, drop it.

${findings.map((f, i) => `Note ${i}: rule "${RULES[f.rule]?.title}". Guide line: "${RULES[f.rule]?.quote}"
Quoted from the article: "${f.evidence}"
The editor said: ${f.note}`).join('\n\n')}

=== The article and sources, for context ===
${clip(material, 16000)}

Answer with JSON only: {"notes":[{"i":<note number>,"keep":true|false,"severity":"problem"|"check","why":"<one short sentence>"}]}
"problem" only when the guide line is broken beyond doubt; otherwise "check".`;
}
export function applyVerdicts(findings, result) {
  const notes = Array.isArray(result?.notes) ? result.notes : [];
  return findings.flatMap((f, i) => {
    const n = notes.find(x => Number(x?.i) === i);
    if (!n || n.keep !== true) return [];
    return [{ ...f, severity: n.severity === 'problem' ? 'problem' : 'check' }];
  });
}

// Suggested fixes for the code's findings, in one call per check. Only rules whose evidence is
// text that can be rewritten; "No tags" or "1280 x 720" have nothing to rewrite.
export const FIXABLE = new Set(['headline.case', 'headline.length', 'headline.dashes', 'headline.quotes', 'headline.colon', 'headline.bad-words', 'headline.sa',
  'format.openers', 'format.however', 'format.h2', 'format.five-lines', 'format.dates', 'format.source-link-text', 'value.apparently',
  'links.anchor-length', 'links.click-here', 'seo.title', 'seo.format', 'seo.case', 'seo.question', 'image.credit']);
const WHAT = {
  headline: 'Rewrite the whole headline', 'format.openers': 'Rewrite the sentence', 'format.however': 'Rewrite the sentence so the paragraph doesn\'t start with "However"',
  'format.h2': 'Rewrite the H2', 'format.five-lines': 'Split the paragraph into two paragraphs, separated by a blank line, without changing the words',
  'format.dates': 'Rewrite the words without the date', 'format.source-link-text': 'Give only the source\'s name, which is all that should be linked',
  'value.apparently': 'Rewrite the sentence without "apparently"', 'links.anchor-length': 'Give new link text of 3 to 7 words from the same sentence that describes what happens in the linked story',
  'links.click-here': 'Give new link text of 3 to 5 words that describes the linked story', seo: 'Write the SEO title: a short sentence-case sentence someone would type into Google, no site name, pipe or colon',
  'image.credit': 'Rewrite the credit so it starts with "Image by"',
};
const whatFor = rule => WHAT[rule] || WHAT[rule.split('.')[0]] || 'Rewrite it';
export const needsFix = f => FIXABLE.has(f.rule) && !f.fix && f.evidence && !/^No /.test(f.evidence);
export function fixPrompt(findings, ctx) {
  return `You are a copy editor on a syndicated news site (${ctx.site}). For each issue below, write the corrected text itself, ready to paste. Never write an instruction ("Rewrite...", "Consider..."). Keep every fact and name of the original and add nothing new.
Every headline must follow all of these at once: ${HEADLINE_RULES}.

Headline: ${ctx.title}${ctx.targets?.length ? `\nInterlinked stories:\n${ctx.targets.map(t => `- ${t.url}: "${t.title}"`).join('\n')}` : ''}

${findings.map((f, i) => `Issue ${i}: ${RULES[f.rule]?.title}. Guide line: "${RULES[f.rule]?.quote}"
Found: ${f.evidence}${f.note ? `\nWhy: ${f.note}` : ''}
Task: ${whatFor(f.rule)}.`).join('\n\n')}

Answer with JSON only: {"fixes":[{"i":<issue number>,"fix":"<the corrected text>"}]}`;
}
export function applyFixes(findings, targets, result) {
  const fixes = Array.isArray(result?.fixes) ? result.fixes : [];
  return findings.map(f => {
    const i = targets.indexOf(f);
    const fix = i < 0 ? '' : cleanFix(fixes.find(x => Number(x?.i) === i)?.fix, f.evidence.replace(/^"|"$/g, ''));
    return fix ? { ...f, fix } : f;
  });
}

export const ruleOf = id => RULES[id];
