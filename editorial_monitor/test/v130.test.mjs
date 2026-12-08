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
