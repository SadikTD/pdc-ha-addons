// 1.3.0: the editor's own writers ("Mine") and the MiMo spend estimate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMine, validateSettings, DEFAULT_SETTINGS } from '../src/store.mjs';
import { mimoCost } from '../src/ai.mjs';
import { checkMessage } from '../src/alerts.mjs';

test('Mine: a writer counts when their name contains one of the names, any case', () => {
  const names = DEFAULT_SETTINGS.myWriters;
  assert.equal(isMine('Sadik Hossain', names), true);
  assert.equal(isMine('md. tawhid', names), true);
  assert.equal(isMine('Erwin Cruz', names), false);
  assert.equal(isMine('', names), false);
  assert.equal(isMine('Sayed', []), false);
});

test('My writers setting: names only, deduped, at most 20', () => {
  assert.deepEqual(validateSettings({ myWriters: ['Sadik', 'sadik', ' Tawhid '] }).clean.myWriters, ['Sadik', 'Tawhid']);
  assert.ok(validateSettings({ myWriters: ['<script>'] }).errors.myWriters);
  assert.ok(validateSettings({ myWriters: Array.from({ length: 21 }, (_, i) => `Name${'x'.repeat(i)}`) }).errors.myWriters);
});

test('MiMo cost: cached input is billed at the cached price', () => {
  const plain = mimoCost('mimo-v2.6-flash', { prompt_tokens: 1e6, completion_tokens: 1e6 });
  assert.ok(Math.abs(plain - 0.42) < 1e-9);
  const cached = mimoCost('mimo-v2.6-flash', { prompt_tokens: 1e6, completion_tokens: 0, prompt_tokens_details: { cached_tokens: 1e6 } });
  assert.ok(Math.abs(cached - 0.0028) < 1e-9);
});

test('WhatsApp says (Mine) after the writer for my writers only', () => {
  const card = { site: 'wgtc', title: 'T', writer: 'Sadik Hossain', url: 'https://x' };
  const c = { kind: 'article', verdict: 'problem', findings: [{ rule: 'headline.case', severity: 'problem', evidence: 'x' }] };
  assert.match(checkMessage(card, c, c.findings, { mine: true }), /Sadik Hossain \(Mine\)/);
  assert.doesNotMatch(checkMessage(card, c, c.findings, { mine: false }), /\(Mine\)/);
});

// 1.3.2 (same file): false flags found by running every check on the sample articles.
import { articleChecks, headlineChecks } from '../src/checks.mjs';
import { findDates, smallDigits, drugWords, quoteMask } from '../src/text.mjs';
import { SITES } from '../src/sites.mjs';

test('And/But openers inside a quote that started an earlier sentence are the speaker\'s, not the writer\'s', () => {
  const wgtc = SITES.find(s => s.id === 'wgtc');
  const para = t => ({ title: 'A', content: t, image: null, tags: [], categories: [] });
  const quoted = articleChecks(para('<p>Trump stood by him. “So, he called him a racist. But we had to be strong,” Trump said. He moved on.</p><p>Next one here. Then more.</p>'), { site: wgtc }).findings;
  assert.ok(!quoted.some(f => f.rule === 'format.openers'));
  const own = articleChecks(para('<p>Trump stood by him. But he moved on.</p><p>Next one here. Then more.</p>'), { site: wgtc }).findings;
  assert.equal(own.find(f => f.rule === 'format.openers')?.evidence, 'But he moved on.');
});

test('quote masking keeps positions, handles It’s inside single quotes and unclosed quotes', () => {
  const t = 'She said ‘It’s greed’ and left.';
  assert.equal(quoteMask(t).length, t.length);
  assert.match(quoteMask(t), /^She said\s+and left\.$/);
  assert.match(quoteMask('He said “it runs on'), /^He said\s+$/);
});

test('24/7, 50/50, 9/11 and "1 million" aren\'t flagged; crack down and weed out aren\'t drugs; "Images by" credit is fine', () => {
  assert.deepEqual(findDates('open 24/7, a 50/50 call, since 9/11, on 11/22'), ['11/22']);
  assert.deepEqual(smallDigits('over 1 million views'), []);
  assert.deepEqual(drugWords('Police crack down as gardeners weed out pests'), []);
  assert.deepEqual(drugWords('He was found with crack and weed'), ['weed', 'crack']);
  assert.ok(!headlineChecks('Police crack down on parking').some(f => f.rule === 'headline.bad-words'));
  const wgtc = SITES.find(s => s.id === 'wgtc');
  const post = { title: 'A', content: '<p>x</p>', image: { width: 1280, height: 720, file: 'Gamurs-Imager-1.jpg', title: 'A man walks a dog', caption: 'Images by Taiwo Ajayi on Pexels.' }, tags: [], categories: [] };
  assert.ok(!articleChecks(post, { site: wgtc }).findings.some(f => f.rule === 'image.credit'));
});
