import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { SERVICES, badgeFor, formatMessage, keyFor, createForwarder, ignoredBy } from './relay.mjs';

const work = { name: 'GAMURS', service: 'slack' };

test('message layout: sender, text, where it came from', () => {
  assert.equal(formatMessage(work, { title: 'New message from Towhid Rafid', body: 'hey' }), '*Towhid Rafid*\nhey\n_Slack · GAMURS_');
  // account named like its service: no "Discord · Discord"
  assert.equal(formatMessage({ name: 'Discord', service: 'discord' }, { title: 'Towhid Rafid', body: 'sup' }), '*Towhid Rafid*\nsup\n_Discord_');
  assert.equal(formatMessage(work, { title: 'New message in #general', body: '' }), '*#general*\n_Slack · GAMURS_');
  // real Discord server title from the Pi's log, with its invisible marks
  assert.equal(formatMessage({ name: 'Discord', service: 'discord' }, { title: '⁨Raunak⁩ (⁨#announcements⁩, ⁨Community | Hub⁩)', body: 'new event' }),
    '*Raunak*\nnew event\n_Discord · #announcements · Community | Hub_');
  assert.equal(formatMessage({ ...work, badge: '🟣' }, { title: 'Sayed', body: 'yo' }), '🟣 *Sayed*\nyo\n_Slack · GAMURS_');
  // chosen colour wins; unknown or unset falls back to list order
  assert.equal(badgeFor(work, 1, { GAMURS: '🔴' }), '🔴');
  assert.equal(badgeFor(work, 1, { GAMURS: 'x' }), '🔵');
  assert.equal(badgeFor(work, 9), '🔵');
});

test('same tag gives the same key, valid for the bridge', () => {
  const a = keyFor(work, { tag: 'tag_1796063445.477569', title: 'x', body: 'y' });
  assert.equal(a, keyFor(work, { tag: 'tag_1796063445.477569', title: 'other', body: '' }));
  assert.match(a, /^[\w:.-]{1,120}$/);
  // untagged repeats of the same text at different times are different messages
  assert.notEqual(keyFor(work, { title: 'ok', body: '' }, 1), keyFor(work, { title: 'ok', body: '' }, 2));
});

test('signed-in detection', () => {
  assert.ok(SERVICES.slack.loggedIn('https://app.slack.com/client/T033VCGFU/D08SRT5P292?selected_team_id=T033VCGFU'));
  assert.ok(!SERVICES.slack.loggedIn('https://app.slack.com/workspace-signin?redir=%2Fgantry'));
  assert.ok(!SERVICES.slack.loggedIn('https://app.slack.com/client'));
  assert.ok(SERVICES.discord.loggedIn('https://discord.com/channels/@me'));
  assert.ok(!SERVICES.discord.loggedIn('https://discord.com/login?redirect_to=%2Fchannels%2F%40me'));
});

test('forwarder: sends, retries while the bridge is down, keeps order, drops rejects', async () => {
  let up = false; const got = [];
  const srv = createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      if (req.headers.authorization !== 'Bearer tok') { res.writeHead(401); return res.end(); }
      if (!up) { res.writeHead(503); return res.end(); }
      const j = JSON.parse(b);
      if (j.to !== '+8801000000000') { res.writeHead(403); return res.end(); }
      got.push(j.text); res.writeHead(200); res.end('{}');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = () => `http://127.0.0.1:${srv.address().port}`;
  const f = createForwarder({ url, token: 'tok', recipient: '+8801000000000', retryMs: 50 });
  await f.send('one', 'k1'); await f.send('two', 'k2');
  assert.equal(f.queue.length, 2); assert.match(f.status.lastError, /503/);
  up = true;
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(got, ['one', 'two']); assert.equal(f.queue.length, 0); assert.equal(f.status.lastError, null);
  const bad = createForwarder({ url, token: 'tok', recipient: '+1999', retryMs: 50 });
  await bad.send('x', 'k3');
  assert.equal(bad.queue.length, 0); assert.match(bad.status.lastError, /Settings/);
  f.stop(); bad.stop(); srv.close();
});

test('ignore phrases: case and spacing insensitive, title or body', () => {
  const n = { title: 'New message in #pfsn-nfl-operations', body: 'Lance: @channel  pending REVIEW - NFL\n\nHeadline: ...' };
  assert.equal(ignoredBy(n, ['@channel Pending Review']), '@channel Pending Review');
  assert.equal(ignoredBy(n, ['nfl-operations']), 'nfl-operations');
  assert.equal(ignoredBy(n, ['Pending approval', '  ']), null);
  assert.equal(ignoredBy({ title: 'Towhid Rafid', body: 'hey' }, []), null);
});

test('forwarder keeps recent and unsent messages across a restart', async () => {
  const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const stateFile = join(mkdtempSync(join(tmpdir(), 'nr-')), 'messages.json');
  let up = false; const got = [];
  const fetchFn = async (_u, o) => { if (!up) return { status: 503 }; got.push(JSON.parse(o.body).text); return { status: 200 }; };
  const a = createForwarder({ url: () => 'x', token: 't', recipient: '+1', fetchFn, stateFile, retryMs: 1e6 });
  a.skip('filtered', 'ignored: "x"'); await a.send('waiting', 'k1'); a.stop();
  up = true;
  const b = createForwarder({ url: () => 'x', token: 't', recipient: '+1', fetchFn, stateFile, retryMs: 1e6 });
  assert.equal(b.recent[0].text, 'filtered');
  await new Promise((r) => setTimeout(r, 20)); // leftover queue is sent on start
  assert.deepEqual(got, ['waiting']); assert.equal(b.queue.length, 0); assert.equal(b.recent[0].result, 'sent'); assert.ok(b.status.lastSent);
  b.stop();
  const c = createForwarder({ url: () => 'x', token: 't', recipient: '+1', fetchFn, stateFile, retryMs: 1e6 });
  assert.deepEqual(c.recent.map((r) => r.text), ['waiting', 'filtered']); assert.ok(c.status.lastSent); c.stop();
});
