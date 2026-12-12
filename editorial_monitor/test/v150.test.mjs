import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editorRulings, articleChecks } from '../src/checks.mjs';
import { SITES } from '../src/sites.mjs';

const q = { rule: 'value.quotes', severity: 'problem', evidence: 'x' };
const a = n => ({ rule: 'links.anchor-length', severity: 'problem', evidence: `"${Array(n).fill('word').join(' ')}"` });
const rules = (fs, src) => editorRulings(fs, src).map(f => f.rule);

test('1.5.0: quotes only flagged when every source was read in full', () => {
  assert.deepEqual(rules([q], []), []);
  assert.deepEqual(rules([q], [{ provider: 'tiktok', text: 'caption' }]), []);
  assert.deepEqual(rules([q], [{ provider: 'web', text: 'body' }, { provider: 'tiktok', text: 'caption' }]), []);
  assert.deepEqual(rules([q], [{ provider: 'web', text: '' }]), []);
  assert.deepEqual(rules([q], [{ provider: 'web', text: 'body' }, { provider: 'x', text: 'post' }]), ['value.quotes']);
});

test('1.5.0: comments rule gone, anchors only past 7 words', () => {
  assert.deepEqual(rules([{ rule: 'value.comments', evidence: 'y' }, a(1), a(7), a(8)]), ['links.anchor-length']);
});

test('1.5.2: an embed added just to have an embed needs no text link; the pitched post does', () => {
  const tt = 'https://www.tiktok.com/@a/video/7400000000000000000', xp = 'https://x.com/a/status/1800000000000000000';
  const site = SITES.find(s => s.id === 'wgtc');
  const embed = u => `<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">${u}</div></figure>`;
  const r = (html, cardSources) => articleChecks({ title: 'A', content: html, image: null, tags: [], categories: [] }, { site, cardSources }).findings.map(f => f.rule);
  assert.ok(!r(`<p>One. Two.</p>${embed(xp)}`, ['https://news.example.com/a']).includes('source.social-link'));
  assert.ok(r(`<p>One. Two.</p>${embed(tt)}`, [tt]).includes('source.social-link'));
  const flag = { rule: 'source.social-link', severity: 'problem', evidence: xp };
  assert.equal(editorRulings([flag], [], ['https://news.example.com/a']).length, 0);
  assert.equal(editorRulings([flag], [], [xp]).length, 1);
  assert.equal(editorRulings([flag]).length, 1, 'card unknown: keep');
});
