// 1.1.0: Cloudflare Workers AI first, the editor's rulings of 2026-12-08, suggested fixes,
// "Never flag this again" and the recheck diff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headlineChecks, pitchChecks, articleChecks, applyIgnores, verdictOf } from '../src/checks.mjs';
import { callModel, parseJson, applyFixes, needsFix, nextUtcMidnight, usageOf, keyStatus } from '../src/ai.mjs';
import { validateSettings } from '../src/store.mjs';
import { SITES } from '../src/sites.mjs';

const ACCT = 'a'.repeat(32), TOKEN = 't'.repeat(40);
const ok = text => new Response(JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 20000, completion_tokens: 1000 } }), { status: 200 });

test("editor's rulings (2026-12-08): AR-15 is fine, post date is To check, any \"Image by\" credit is fine", () => {
  const dash = t => headlineChecks(t).filter(f => f.rule === 'headline.dashes');
  assert.deepEqual(dash('Charlotte woman walks her 2 dogs with an AR-15 on her shoulder'), []);
  assert.deepEqual(dash('A COVID-19 nurse and his X-ray'), []);
  assert.equal(dash('He moved to escape his mother-in-law')[0].severity, 'check', 'other hyphenated words still get a look');
  const p = pitchChecks({ title: 'A man says his neighbor stole his packages', description: 'He says so.', sources: ['https://x.com/a/status/2129662105297052010'], created: '2026-12-08T12:00:00Z' });
  assert.equal(p.find(f => f.rule === 'pitch.post-date').severity, 'check');
  const site = SITES.find(s => s.id === 'wgtc');
  const credit = caption => articleChecks({ title: 'A man says his neighbor stole his packages', content: '<p>x. y.</p>', tags: [], categories: ['News'], seoTitle: 'x',
    image: { title: 'A man holding a box at his door', caption, width: 1280, height: 720, file: 'Gamurs-Imager-1.jpg' } }, { site }).findings.filter(f => f.rule === 'image.credit');
  assert.deepEqual(credit('Image by An Date on Pexels.'), []);
  assert.equal(credit('Photo: Pexels')[0].severity, 'problem');
});

test('Cloudflare first; an account out of free neurons rests until 00:00 UTC and the next one answers', async () => {
  const seen = [];
  const now = Date.parse('2026-12-08T15:00:00Z');
  const fetcher = async (url, init) => {
    seen.push(String(url).includes('cloudflare') ? `${String(url).split('/accounts/')[1].slice(0, 1)}` : 'gemini');
    const body = JSON.parse(init.body);
    if (String(url).includes(`/accounts/${'b'.repeat(32)}/`)) return new Response(JSON.stringify({ errors: [{ code: 3036, message: 'Account limited' }] }), { status: 429 });
    assert.equal(body.max_completion_tokens, 6000, 'always asks for room to answer');
    assert.equal(body.reasoning_effort, 'low', 'Qwen3.8 thinks at low effort, not its xhigh default');
    assert.equal(init.headers.Authorization, `Bearer ${TOKEN}`);
    return ok('Here you go: {"findings":[]}');
  };
  const s = { aiOrder: 'cloudflare,gemini,mimo', cloudflareKeys: [`${'b'.repeat(32)}:${TOKEN}`, `${ACCT}:${TOKEN}`], geminiKeys: ['gem-x'] };
  const r = await callModel(s, { prompt: 'x' }, fetcher, () => now);
  assert.equal(r.key, 'Cloudflare key 2');
  assert.deepEqual(r.result, { findings: [] }, 'a reasoning preamble is cut away');
  assert.deepEqual(seen, ['b', 'a']);
  assert.equal(keyStatus.get(s.cloudflareKeys[0]).until, nextUtcMidnight(now));
  assert.equal(nextUtcMidnight(now), Date.parse('2026-12-09T00:00:00Z'));
  assert.equal(usageOf(s.cloudflareKeys[1], now).neurons, 1109, 'Qwen3.8 27B: 20,000 in x 40,909 + 1,000 out x 290,909 per million');
  seen.length = 0;
  await callModel(s, { prompt: 'x' }, fetcher, () => now + 3600000);
  assert.deepEqual(seen, ['a'], 'the used-up account is skipped until midnight');
});

test('when every Cloudflare key fails, Gemini answers', async () => {
  const fetcher = async url => (String(url).includes('cloudflare') ? new Response('{"errors":[{"code":5035}]}', { status: 403 })
    : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"findings":[]}' }] } }] }), { status: 200 }));
  const r = await callModel({ aiOrder: 'cloudflare,gemini,mimo', cloudflareKeys: [`${'c'.repeat(32)}:${TOKEN}`], geminiKeys: ['gem-y'] }, { prompt: 'x' }, fetcher, () => 1);
  assert.equal(r.provider, 'gemini');
  assert.match(r.failures[0], /paid plan/);
});

test('parseJson reads fenced, bare and wrapped answers', () => {
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJson('Sure. {"a":{"b":2}} Done.'), { a: { b: 2 } });
  assert.equal(parseJson('no json'), null);
});

test('suggested fixes: only rewritable code findings get one, and instructions are thrown away', () => {
  const fs = [
    { rule: 'format.however', severity: 'problem', evidence: 'However, she claims she remains responsible.', by: 'code' },
    { rule: 'tags.present', severity: 'problem', evidence: 'No tags.', by: 'code' },
    { rule: 'links.anchor-length', severity: 'problem', evidence: '"her boyfriend"', by: 'code' },
  ];
  const todo = fs.filter(needsFix);
  assert.deepEqual(todo.map(f => f.rule), ['format.however', 'links.anchor-length']);
  const out = applyFixes(fs, todo, { fixes: [{ i: 0, fix: 'She claims, however, that she remains responsible.' }, { i: 1, fix: 'Rewrite the anchor to be longer' }] });
  assert.equal(out[0].fix, 'She claims, however, that she remains responsible.');
  assert.equal(out[2].fix, undefined, 'an instruction is not a fix');
});

test('"Never flag this again" drops the wording, or just that part of a list', () => {
  const ign = [{ rule: 'headline.dashes', text: 'AR-15' }];
  assert.deepEqual(applyIgnores([{ rule: 'headline.dashes', severity: 'check', evidence: 'AR-15' }], ign), []);
  assert.equal(applyIgnores([{ rule: 'headline.dashes', severity: 'check', evidence: 'AR-15, self-driving' }], ign)[0].evidence, 'self-driving');
  assert.equal(applyIgnores([{ rule: 'links.anchor-length', evidence: '"her boyfriend"' }], [{ rule: 'links.anchor-length', text: 'her boyfriend' }]).length, 0);
  assert.equal(applyIgnores([{ rule: 'format.dates', evidence: 'AR-15' }], ign).length, 1, 'only for its own rule');
  assert.equal(verdictOf([{ severity: 'problem', hidden: 'once' }, { severity: 'check' }]), 'check', 'hidden findings don\'t count');
});

test('settings: Cloudflare keys need the account ID and token; ignores and digest hour are checked', () => {
  assert.deepEqual(validateSettings({ cloudflareKeys: { keep: [], add: [`${ACCT}:${TOKEN}`] } }).errors, {});
  assert.ok(validateSettings({ cloudflareKeys: { keep: [], add: [TOKEN] } }).errors.cloudflareKeys);
  assert.ok(validateSettings({ ignores: [{ rule: 'not.a.rule', text: 'x' }] }).errors.ignores);
  assert.deepEqual(validateSettings({ ignores: [{ rule: 'headline.dashes', text: ' AR-15 ' }] }).clean.ignores.map(x => x.text), ['AR-15']);
  assert.ok(validateSettings({ digestHour: 24 }).errors.digestHour);
});

test('1.1.1: saved 1.1.0 default models become Qwen3.8 27B once; a later pick is kept', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createSettings } = await import('../src/store.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'em-'));
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ cloudflareModel: '@cf/google/gemma-4-26b-a4b-it', cloudflareFactModel: '@cf/openai/gpt-oss-120b' }));
  const s = createSettings(dir);
  assert.equal(s.get().cloudflareModel, '@cf/qwen/qwen3.8-27b');
  assert.equal(s.get().cloudflareFactModel, '@cf/qwen/qwen3.8-27b');
  s.save({ cloudflareModel: '@cf/google/gemma-4-26b-a4b-it' });
  assert.equal(createSettings(dir).get().cloudflareModel, '@cf/google/gemma-4-26b-a4b-it');
});

test('Cloudflare model list: prices become neurons a check, and pros and cons follow', async () => {
  const { normalizeModel, listCloudflareModels } = await import('../src/ai.mjs');
  const scout = normalizeModel({ name: '@cf/meta/llama-4-scout-17b-16e-instruct', description: 'Natively multimodal model with vision.', task: { name: 'Text Generation' },
    properties: [{ property_id: 'context_window', value: '131000' }, { property_id: 'price', value: [{ unit: 'per M input tokens', price: 0.27, currency: 'USD' }, { unit: 'per M output tokens', price: 0.85, currency: 'USD' }] }] });
  assert.equal(scout.perCheck, 607, '20,000 in x 24,545 + 1,500 out x 77,273 per million');
  assert.equal(scout.checksPerDay, 16);
  assert.ok(scout.vision && scout.pros.some(p => /featured image/.test(p)) && scout.pros.some(p => /131k/.test(p)));
  const tiny = normalizeModel({ id: '@cf/meta/llama-3.2-1b-instruct', context_length: 8000, pricing: { prompt: '0.000000027', completion: '0.0000002' } });
  assert.ok(tiny.small && tiny.cons.some(c => /Small context/.test(c)) && tiny.cons.some(c => /image/.test(c)), 'the OpenRouter shape is read too');
  assert.equal(normalizeModel({ name: 'not-a-model' }), null);
  const pages = [];
  const fetcher = async url => { pages.push(String(url)); return new Response(JSON.stringify({ success: true, result: [{ name: '@cf/x/a', properties: [] }, { name: '@cf/x/b', task: { name: 'Image-to-Text' } }] }), { status: 200 }); };
  const list = await listCloudflareModels(`${'a'.repeat(32)}:${'t'.repeat(40)}`, fetcher);
  assert.deepEqual(list.map(m => m.id), ['@cf/x/a'], 'only text models');
  assert.match(pages[0], /task=Text%20Generation/);
});

test('1.2.0: MiMo goes first by default, with thinking off and the featured image; the order is a setting', async () => {
  const seen = [];
  const fetcher = async (url, init) => {
    seen.push(String(url).includes('xiaomimimo') ? 'mimo' : String(url).includes('googleapis') ? 'gemini' : 'cloudflare');
    const body = JSON.parse(init.body);
    if (seen.at(-1) === 'mimo') {
      assert.deepEqual(body.thinking, { type: 'disabled' });
      assert.equal(body.messages[0].content[1].type, 'image_url', 'V2.6 Flash reads the featured image');
    }
    return ok('{"findings":[]}');
  };
  const keys = { cloudflareKeys: [`${'d'.repeat(32)}:${TOKEN}`], geminiKeys: ['gem-z'], mimoKeys: ['mimo-z'] };
  const r = await callModel(keys, { prompt: 'x', image: { mime: 'image/jpeg', base64: 'AA==' } }, fetcher, () => 1);
  assert.equal(r.provider, 'mimo');
  assert.equal(r.sawImage, true);
  await callModel({ ...keys, aiOrder: 'gemini,cloudflare,mimo' }, { prompt: 'x' }, async (url, init) => { seen.push(String(url)); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"findings":[]}' }] } }] }), { status: 200 }); }, () => 1);
  assert.match(seen.at(-1), /googleapis/);
  assert.ok(validateSettings({ aiOrder: 'mimo,mimo,gemini' }).errors.aiOrder);
  assert.deepEqual(validateSettings({ aiOrder: 'gemini,mimo,cloudflare' }).errors, {});
});

test('prompts start with the same fixed text on every site, so it can be billed as cached input', async () => {
  const { pitchPrompt } = await import('../src/ai.mjs');
  const rules = { text: Object.fromEntries(['quickref', 'stories', 'headlines', 'value'].map(k => [k, `${k} guide`])) };
  const p = site => pitchPrompt(rules, { site, title: 'A title', description: 'x', sourceInfo: [], created: 'now' });
  const a = p('We Got This Covered'), b = p('Operation Sports');
  assert.ok(a.indexOf('We Got This Covered') > a.indexOf('=== The pitch ==='), 'the site comes after the fixed part');
  assert.equal(a.slice(0, a.indexOf('=== The pitch ===')), b.slice(0, b.indexOf('=== The pitch ===')));
});
