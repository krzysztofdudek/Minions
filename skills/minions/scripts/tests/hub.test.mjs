import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, makeRepo, SCRIPT, PATIENCE } from './helpers.mjs';

function raw(url, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, method, path: p, headers: { host: u.host, ...headers } }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

function startHub(e) {
  const child = spawn(process.execPath, [SCRIPT, 'hub', '--port', '0'], { cwd: e.base, env: e.env() });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n/m);
      if (m) resolve({ child, url: m[1] });
    });
    child.on('close', (code) => reject(new Error(`hub ended with ${code}: ${out}`)));
  });
}

async function stopHub(e, child) {
  if (child.exitCode != null || child.signalCode != null) return;
  const closed = new Promise((r) => child.once('close', r));
  const r = e.run(['hub', '--stop'], { cwd: e.base });
  const late = setTimeout(() => child.kill('SIGKILL'), PATIENCE);
  await closed;
  clearTimeout(late);
  assert.equal(r.code, 0, r.all);
}

function board(e, name, goal) {
  const dir = path.join(e.base, 'boards', name);
  makeRepo(dir);
  e.ok(['init', goal, '--words', 'go'], { cwd: dir });
  return dir;
}

const state = async (url, q = '') => JSON.parse((await raw(url, { path: `/state${q}` })).body);

async function until(fn, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 200));
  }
}

test('hub find: patterns live in the user\'s own settings, find boards by folder pattern, and are added, listed and removed', withEnv({ git: false }, async (e) => {
  board(e, 'alpha', 'alpha goal');
  board(e, 'beta', 'beta goal');
  fs.mkdirSync(path.join(e.base, 'boards', 'plain'), { recursive: true });
  assert.match(e.ok(['hub', 'find', 'list'], { cwd: e.base }), /no patterns/);
  const pattern = path.join(e.base, 'boards', '*');
  assert.match(e.ok(['hub', 'find', 'add', pattern], { cwd: e.base }), /finds 2 boards now/);
  assert.match(e.ok(['hub', 'find', 'add', pattern], { cwd: e.base }), /already there/);
  const settings = JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'settings.json'), 'utf8'));
  assert.deepEqual(settings.hub.find, [pattern]);
  assert.match(e.ok(['hub', 'find', 'list'], { cwd: e.base }), /· 2 boards/);
  const deep = path.join(e.base, '**');
  e.ok(['hub', 'find', 'add', deep], { cwd: e.base });
  assert.deepEqual(e.json(['hub', 'find', 'list'], { cwd: e.base }).patterns.map((p) => p.boards), [2, 2]);
  assert.equal(e.run(['hub', 'find', 'remove', '/no/such/*'], { cwd: e.base }).code, 1);
  assert.match(e.ok(['hub', 'find', 'remove', pattern], { cwd: e.base }), /removed/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'settings.json'), 'utf8')).hub.find, [deep]);
}));

test('hub: one page lists every board with its goal, columns, lead and waiting; both queues over all boards; a record made later appears; an unreadable one is listed with its reason', withEnv({ git: false }, async (e) => {
  const alpha = board(e, 'alpha', 'alpha goal');
  e.ok(['series', 'pay', '--title', 'Pay', '--words', 'w'], { cwd: alpha });
  e.ok(['add', 'first idea', '--plain', 'the owner reads this', '--tag', 'pay', '--ref', 'jira:AB-1', '--by', 'w9'], { cwd: alpha });
  e.ok(['add', 'second idea', '--plain', 'and this', '--by', 'w9'], { cwd: alpha });
  e.ok(['add', 'third idea', '--plain', 'a third', '--by', 'w9'], { cwd: alpha });
  e.ok(['ask', 'Which colour?', '--default', 'gold', '--words', 'w'], { cwd: alpha });
  const shot = path.join(e.base, 'shot.png');
  fs.writeFileSync(shot, 'png');
  const beta = board(e, 'beta', 'beta goal');
  e.ok(['series', 'pay', '--title', 'Pay', '--words', 'w'], { cwd: beta });
  e.ok(['add', 'beta card', '--plain', 'beta plain', '--c', '[owner] looks right', '--tag', 'pay', '--words', 'w'], { cwd: beta });
  e.ok(['done', '1', '--note', 'made', '--by', 'w1'], { cwd: beta });
  e.ok(['exhibit', '1', shot, '--caption', 'the screen'], { cwd: beta });
  const broken = path.join(e.base, 'boards', 'broken', '.minions', 'events');
  fs.mkdirSync(broken, { recursive: true });
  fs.mkdirSync(path.join(broken, 'x.jsonl'));
  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  const { child, url } = await startHub(e);
  try {
    assert.equal(e.ok(['hub', '--status'], { cwd: e.base }).split('\n')[0], url);
    assert.match(e.ok(['hub'], { cwd: e.base }), /the hub runs already/);
    const page = await raw(url);
    assert.equal(page.status, 200);
    assert.equal(page.headers['x-frame-options'], 'DENY');
    assert.match(page.body, /Yours to do/);
    const d = await state(url);
    const names = d.boards.map((b) => b.name).sort();
    assert.deepEqual(names, ['alpha', 'beta', 'broken']);
    const a = d.boards.find((b) => b.name === 'alpha');
    assert.equal(a.goal, 'alpha goal');
    assert.equal(a.columns.ideas, 3);
    assert.equal(a.waiting, 2);
    assert.equal(a.lead.line, 'nobody');
    const bad = d.boards.find((b) => b.name === 'broken');
    assert.ok(bad.error, 'an unreadable record carries its reason');
    const q = d.queues.himself.find((i) => i.kind === 'question');
    assert.equal(q.boardName, 'alpha');
    assert.equal(q.plain, 'Which colour?');
    assert.equal(q.default, 'gold');
    assert.equal(q.open, `#/b/${a.key}/turn/Q1`);
    const tick = d.queues.himself.find((i) => i.kind === 'tick');
    assert.equal(tick.boardName, 'beta');
    assert.equal(tick.plain, 'beta plain');
    assert.deepEqual(tick.series, ['pay']);
    assert.equal(tick.exhibits[0].caption, 'the screen');
    const ex = await raw(url, { path: tick.exhibits[0].url });
    assert.equal(ex.status, 200);
    assert.equal(ex.body, 'png');
    const ideas = d.queues.ready.find((i) => i.kind === 'ideas');
    assert.equal(ideas.holds, 3);
    assert.deepEqual(ideas.refs, ['jira:AB-1']);
    assert.deepEqual(ideas.cards.map((c) => c.plain), ['the owner reads this', 'and this', 'a third']);
    assert.ok(d.queues.himself.every((x, i, all) => i === 0 || all[i - 1].holds >= x.holds));
    const gamma = board(e, 'gamma', 'gamma goal');
    e.ok(['add', 'late idea', '--plain', 'late', '--by', 'w9'], { cwd: gamma });
    const later = await until(async () => (await state(url, '?scan')).boards.find((b) => b.name === 'gamma'));
    assert.equal(later.columns.ideas, 1);
  } finally {
    await stopHub(e, child);
  }
  assert.equal(e.ok(['hub', '--status'], { cwd: e.base }).trim(), 'not running');
}));

test('hub: a board\'s own page opens inside the hub, its acts reach only that board, and the guards hold; serve on a held board says where to look', withEnv({ git: false }, async (e) => {
  const alpha = board(e, 'alpha', 'alpha goal');
  e.ok(['ask', 'Which colour?', '--words', 'w'], { cwd: alpha });
  const beta = board(e, 'beta', 'beta goal');
  e.ok(['ask', 'Which size?', '--words', 'w'], { cwd: beta });
  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  const { child, url } = await startHub(e);
  try {
    const port = new URL(url).port;
    const d = await state(url);
    const a = d.boards.find((b) => b.name === 'alpha').key;
    const b = d.boards.find((x) => x.name === 'beta').key;
    const bare = await raw(url, { path: `/b/${a}` });
    assert.equal(bare.status, 301);
    assert.equal(bare.headers.location, `/b/${a}/`);
    const page = await raw(url, { path: `/b/${a}/` });
    assert.equal(page.status, 200);
    assert.equal(page.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(page.headers['content-security-policy'], "frame-ancestors 'self'");
    assert.match(page.body, /new EventSource\('events'\)/);
    const token = page.body.match(/<meta name="minions-token" content="([a-z0-9]+)">/)[1];
    const st = JSON.parse((await raw(url, { path: `/b/${a}/state` })).body);
    assert.equal(st.board.goal, 'alpha goal');
    assert.equal(JSON.parse((await raw(url, { path: `/b/${b}/state` })).body).board.goal, 'beta goal');
    const json = { 'content-type': 'application/json' };
    const body = JSON.stringify({ do: 'answer', q: 'Q1', text: 'silver' });
    assert.equal((await raw(url, { method: 'POST', path: `/b/${a}/act`, headers: { ...json, 'x-minions-token': 'guessed' }, body })).status, 403);
    assert.equal((await raw(url, { method: 'POST', path: `/b/${a}/act`, headers: { ...json, 'x-minions-token': token, origin: 'http://pages.example' }, body })).status, 403);
    assert.equal((await raw(url, { path: `/b/${a}/state`, headers: { host: `pages.example:${port}` } })).status, 403);
    assert.equal((await raw(url, { path: '/state', headers: { host: `pages.example:${port}` } })).status, 403);
    const own = await raw(url, { method: 'POST', path: `/b/${a}/act`, headers: { ...json, 'x-minions-token': token, origin: `http://127.0.0.1:${port}` }, body });
    assert.equal(own.status, 200, own.body);
    assert.match(e.ok(['show', 'Q1'], { cwd: alpha }), /silver/);
    assert.doesNotMatch(e.ok(['show', 'Q1'], { cwd: beta }), /silver/);
    assert.equal((await raw(url, { path: '/b/nothing-000000/state' })).status, 404);
    const served = e.run(['serve'], { cwd: alpha });
    assert.equal(served.code, 0, served.all);
    assert.match(served.out, new RegExp(`the hub holds this board: ${url.replace(/[.]/g, '\\.')}b/${a}/`));
    assert.ok(!fs.existsSync(path.join(alpha, '.minions', 'local', 'server.json')));
  } finally {
    await stopHub(e, child);
  }
}));
