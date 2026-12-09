import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { articleChecks, pitchChecks, headlineQuotes, scoreOf } from '../src/checks.mjs';
import { openDb } from '../src/store.mjs';
import { SITES } from '../src/sites.mjs';

const wgtc = SITES.find(s => s.id === 'wgtc');
const post = (title, content) => ({ title, content, image: null, tags: [], categories: [] });
const rules = (p, o = {}) => articleChecks(p, { site: wgtc, ...o }).findings.map(f => f.rule);
const tt = 'https://www.tiktok.com/@ann/video/7709562051269610766';

test('1.4.0: a story about a social post links to it in the text; the embed alone does not count', () => {
  const embed = `<figure class="wp-block-embed is-provider-tiktok"><div class="wp-block-embed__wrapper">${tt}</div></figure>`;
  assert.ok(rules(post('A', `<p>One. Two.</p>${embed}`), { cardSources: [tt] }).includes('source.social-link'));
  assert.ok(!rules(post('A', `<p>Ann posted <a href="${tt}">on TikTok</a>. Two.</p>${embed}`), { cardSources: [tt] }).includes('source.social-link'));
  assert.ok(!rules(post('A', '<p>One. Two.</p>'), { cardSources: ['https://news.example.com/a'] }).includes('source.social-link'), 'not a social story');
});

test('1.4.0: a quote in the headline is in the article word for word', () => {
  assert.deepEqual(headlineQuotes('Mom calls neighbor ‘pure evil’ after Trump’s visit'), ['pure evil']);
  assert.deepEqual(headlineQuotes('Fans say ‘It’s over’ for the show'), ['It’s over']);
  assert.deepEqual(headlineQuotes('Trump’s dog isn’t happy'), []);
  const t = 'Mom calls neighbor ‘pure evil’ over packages';
  assert.ok(rules(post(t, '<p>She called him evil. Two.</p>')).includes('headline.body-quote'));
  assert.ok(!rules(post(t, '<p>She called him “pure evil.” Two.</p>')).includes('headline.body-quote'));
});

test('1.4.0: no description flag on pitches; old ones are stripped on start, everything else stays', () => {
  assert.ok(!pitchChecks({ title: 'A man says his neighbor stole his packages', description: '', sources: [tt], created: '2026-11-18T12:00:00Z' }).some(f => f.rule === 'pitch.description'));
  const dir = mkdtempSync(join(tmpdir(), 'em-')), db = openDb(dir);
  const ins = db.prepare('INSERT INTO checks (card_key, kind, status, verdict, findings, created, dismissed) VALUES (?, ?, ?, ?, ?, 0, ?)');
  const desc = { rule: 'pitch.description', severity: 'check', evidence: 'x' }, other = { rule: 'headline.case', severity: 'problem', evidence: 'y' };
  ins.run('a', 'pitch', 'done', 'check', JSON.stringify([desc]), 0);
  ins.run('b', 'pitch', 'done', 'problem', JSON.stringify([desc, other]), 0);
  ins.run('c', 'pitch', 'done', 'check', JSON.stringify([desc]), 1);
  db.close();
  const r = Object.fromEntries(openDb(dir).prepare('SELECT card_key, verdict, findings, dismissed, score FROM checks').all().map(x => [x.card_key, x]));
  assert.equal(r.a.verdict, 'clear', 'only the description flag: off the Desk');
  assert.deepEqual(JSON.parse(r.b.findings), [other]);
  assert.equal(r.b.verdict, 'problem');
  assert.equal(r.b.score, 10);
  assert.equal(r.c.dismissed, 1, 'Done stays Done');
});

test('1.4.0: score puts major problems above minor ones and hidden findings count for nothing', () => {
  assert.ok(scoreOf([{ rule: 'image.present', severity: 'problem' }]) > scoreOf([{ rule: 'format.numbers', severity: 'problem' }, { rule: 'format.dates', severity: 'check' }]));
  assert.equal(scoreOf([{ rule: 'image.present', severity: 'problem', hidden: 'once' }]), 0);
});
