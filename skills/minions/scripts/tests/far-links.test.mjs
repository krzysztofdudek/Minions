import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { withEnv, makeRepo } from './helpers.mjs';
import { makeHub, boardKey } from '../lib/hub.mjs';
import { makeServer } from '../lib/server.mjs';

function get(server, p) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p, headers: { host: `127.0.0.1:${port}` } }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });
}

const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', r));
const close = (server) => new Promise((r) => {
  server.closeAllConnections?.();
  server.close(r);
});

function board(e, name) {
  const dir = path.join(e.base, 'boards', name);
  makeRepo(dir);
  e.ok(['init', `${name} goal`, '--words', 'go'], { cwd: dir });
  return dir;
}

test('--related and --from link a card of another board the hub knows; both pages show it through the hub and plain text without', withEnv({ git: false }, async (e) => {
  const work = board(e, 'work');
  const meetings = board(e, '2026.12.01 - Meetings app');
  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  e.ok(['add', 'the task', '--words', 'w'], { cwd: work });
  e.ok(['add', 'an issue', '--words', 'w'], { cwd: meetings });
  e.ok(['add', 'another issue', '--words', 'w'], { cwd: meetings });

  e.ok(['edit', '1', '--related', '2026.12.01 - Meetings app#1'], { cwd: work });
  e.ok(['add', 'follows the issue', '--from', `${boardKey(meetings)}#2`, '--words', 'w'], { cwd: work });
  assert.match(e.ok(['show', '1'], { cwd: work }), /^related on another board: 2026\.12\.01 - Meetings app#1$/m);
  assert.match(e.ok(['show', '2'], { cwd: work }), /^came from another board: 2026\.12\.01 - Meetings app#2$/m);
  const events = path.join(work, '.minions', 'events');
  assert.doesNotMatch(fs.readdirSync(events).map((f) => fs.readFileSync(path.join(events, f), 'utf8')).join(''), /an issue"|another issue/);

  const unknown = e.run(['edit', '1', '--related', 'nowhere#1'], { cwd: work });
  assert.equal(unknown.code, 1);
  assert.match(unknown.err, /the hub knows no board nowhere/);
  const missing = e.run(['edit', '1', '--related', '2026.12.01 - Meetings app#9'], { cwd: work });
  assert.equal(missing.code, 1);
  assert.match(missing.err, /has no card 9/);

  const saved = process.env.MINIONS_HOME;
  process.env.MINIONS_HOME = path.join(e.base, 'home');
  const hub = makeHub({ env: process.env, syncEvery: 0 });
  const alone = makeServer(work);
  try {
    await listen(hub.server);
    await listen(alone.server);
    const near = (await get(hub.server, `/b/${boardKey(work)}/state?card=1`)).card.far;
    assert.deepEqual(near, [{ rel: 'related', name: '2026.12.01 - Meetings app', no: 1, url: `../${boardKey(meetings)}/#/wall?open=card:1`, title: 'an issue', column: 'ready' }]);
    const back = (await get(hub.server, `/b/${boardKey(meetings)}/state?card=1`)).card.far;
    assert.deepEqual(back, [{ rel: 'related', name: 'work', no: 1, url: `../${boardKey(work)}/#/wall?open=card:1`, title: 'the task', column: 'ready' }]);
    const led = (await get(hub.server, `/b/${boardKey(meetings)}/state?card=2`)).card.far;
    assert.deepEqual(led.map((x) => [x.rel, x.name, x.no]), [['to', 'work', 2]]);
    assert.deepEqual((await get(alone.server, '/state?card=1')).card.far, [{ rel: 'related', name: '2026.12.01 - Meetings app', no: 1 }]);
    e.ok(['hub', 'find', 'remove', path.join(e.base, 'boards', '*')], { cwd: e.base });
    e.ok(['hub', 'find', 'add', work], { cwd: e.base });
    assert.deepEqual((await get(alone.server, '/state?card=1')).card.far, [{ rel: 'related', name: '2026.12.01 - Meetings app', no: 1 }]);
  } finally {
    await close(hub.server);
    await close(alone.server);
    alone.changes.close();
    if (saved === undefined) delete process.env.MINIONS_HOME;
    else process.env.MINIONS_HOME = saved;
  }
}));

test('edit --unrelated and --unfrom take a link to a card of another board back, with the hub or without it', withEnv({ git: false }, (e) => {
  const work = board(e, 'work');
  const meetings = board(e, '2026.12.01 - Meetings app');
  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  e.ok(['add', 'the task', '--words', 'w'], { cwd: work });
  e.ok(['add', 'an issue', '--words', 'w'], { cwd: meetings });
  e.ok(['add', 'another issue', '--words', 'w'], { cwd: meetings });
  const links = () => e.ok(['show', '1'], { cwd: work });

  e.ok(['edit', '1', '--related', '2026.12.01 - Meetings app#1', '--from', `${boardKey(meetings)}#2`], { cwd: work });
  const wrong = e.run(['edit', '1', '--unfrom', '2026.12.01 - Meetings app#1'], { cwd: work });
  assert.equal(wrong.code, 1);
  assert.match(wrong.err, /card 1 holds no such link to 2026\.12\.01 - Meetings app#1/);

  e.ok(['edit', '1', '--unfrom', `${boardKey(meetings)}#2`], { cwd: work });
  assert.doesNotMatch(links(), /came from another board/);
  assert.match(links(), /^related on another board: 2026\.12\.01 - Meetings app#1$/m);

  e.ok(['hub', 'find', 'remove', path.join(e.base, 'boards', '*')], { cwd: e.base });
  e.ok(['edit', '1', '--unrelated', '2026.12.01 - Meetings app#1'], { cwd: work });
  assert.doesNotMatch(links(), /related on another board/);

  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  e.ok(['add', 'a second task', '--words', 'w'], { cwd: work });
  e.ok(['edit', '1', '--related', 'work#2'], { cwd: work });
  e.ok(['edit', '1', '--unrelated', 'work#2'], { cwd: work });
  assert.doesNotMatch(links(), /^related/m);
}));
