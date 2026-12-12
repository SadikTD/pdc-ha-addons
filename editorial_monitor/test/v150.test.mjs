import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editorRulings } from '../src/checks.mjs';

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
