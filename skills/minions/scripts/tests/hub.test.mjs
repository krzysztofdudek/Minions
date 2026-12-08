import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, makeRepo, SCRIPT, PATIENCE, stopByCommand, track } from './helpers.mjs';
import { pagePiece, hubPage } from '../lib/hub.mjs';
import { PAGE_FILE } from '../lib/server.mjs';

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
  const child = track(spawn(process.execPath, [SCRIPT, 'hub', '--port', '0'], { cwd: e.base, env: e.env() }));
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
  await stopByCommand(e, child, ['hub', '--stop'], { cwd: e.base });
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

test('hub: one page lists every board with its goal, columns, lead and waiting; the one list holds only what waits on the owner himself, over all boards, in the shape its page shows; a record made later appears; an unreadable one is listed with its reason', withEnv({ git: false }, async (e) => {
  const alpha = board(e, 'alpha', 'alpha goal');
  e.ok(['tag', 'pay', '--title', 'Pay', '--words', 'w'], { cwd: alpha });
  e.ok(['add', 'first idea', '--plain', 'the owner reads this', '--tag', 'pay', '--ref', 'jira:AB-1', '--by', 'w9'], { cwd: alpha });
  e.ok(['add', 'second idea', '--plain', 'and this', '--by', 'w9'], { cwd: alpha });
  e.ok(['add', 'third idea', '--plain', 'a third', '--by', 'w9'], { cwd: alpha });
  e.ok(['ask', 'Which colour?', '--default', 'gold', '--words', 'w'], { cwd: alpha });
  const shot = path.join(e.base, 'shot.png');
  fs.writeFileSync(shot, 'png');
  const beta = board(e, 'beta', 'beta goal');
  e.ok(['tag', 'pay', '--title', 'Pay', '--words', 'w'], { cwd: beta });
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
    assert.doesNotMatch(page.body, /Yours to do|Yours to make ready|__BOARD_(CODE|STYLE)__/);
    const d = await state(url);
    const names = d.boards.map((b) => b.name).sort();
    assert.deepEqual(names, ['alpha', 'beta', 'broken']);
    const a = d.boards.find((b) => b.name === 'alpha');
    assert.equal(a.goal, 'alpha goal');
    assert.equal(a.columns.ideas, 3);
    assert.equal(a.waiting, 4);
    assert.equal(a.lead.line, 'nobody');
    const bad = d.boards.find((b) => b.name === 'broken');
    assert.ok(bad.error, 'an unreadable record carries its reason');
    assert.equal(d.queues, undefined);
    const q = d.items.find((i) => i.kind === 'question');
    assert.equal(q.boardName, 'alpha');
    assert.equal(q.title, 'Which colour?');
    assert.equal(q.default, 'gold');
    assert.equal(q.open, `#/b/${a.key}/turn/Q1`);
    const b = d.boards.find((x) => x.name === 'beta');
    assert.equal(b.waiting, 0, 'a tick waits for whoever leads the board to write it up first');
    assert.deepEqual(d.items.map((i) => [i.boardName, i.kind]).sort(), [['alpha', 'idea'], ['alpha', 'idea'], ['alpha', 'idea'], ['alpha', 'question']], 'ideas with a plain line are the owner\'s to accept or put away');
    assert.equal(a.stands.counts.owner, 4);
    assert.equal(b.stands.counts.owner, 0);
    assert.equal(b.stands.line, 'nothing on the owner: the engine is off; 1 thing waits for whoever leads the board');
    const ex = await raw(url, { path: `/b/${b.key}/exhibit/1/shot.png` });
    assert.equal(ex.status, 200);
    assert.equal(ex.body, 'png');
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

test('hub: the first screen is the board page\'s own For you: the state carries the five parts, the owner\'s tasks and what a stopped board needs, and an answer picked there is recorded on its board with the act', withEnv({ git: false }, async (e) => {
  const alpha = board(e, 'alpha', 'alpha goal');
  e.ok(['add', 'a colour logo', '--kind', 'idea', '--plain', 'the logo in colour', '--by', 'w9'], { cwd: alpha });
  e.ok(['add', 'sign the contract', '--for', 'owner', '--plain', 'only you can sign', '--words', 'mine'], { cwd: alpha });
  e.ok(['add', 'a requirement', '--kind', 'requirement', '--plain', 'what you get', '--words', 'need it'], { cwd: alpha });
  e.ok(['ask', 'Colour logo?', '--context', 'Offices print in grey.', '--option', 'yes => as the brand book', '--option', 'no => it prints cleanly', '--recommend', '1', '--because', 'the brand', '--nothing-waits', '--act', '1 accept 1', '--words', 'ask'], { cwd: alpha });
  const beta = board(e, 'beta', 'beta goal');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on'], { cwd: beta });
  e.ok(['add', '--tag', 'feature:work', 'some work', '--c', 'works', '--area', 'a', '--words', 'w'], { cwd: beta });
  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  const { child, url } = await startHub(e);
  try {
    const d = await state(url);
    assert.deepEqual(d.items.map((i) => [i.boardName, i.kind, i.label]).sort(), [['alpha', 'idea', '1'], ['alpha', 'question', 'Q1'], ['alpha', 'task', '2']]);
    const q = d.items.find((i) => i.kind === 'question');
    assert.deepEqual([q.parts.context, q.parts.options.map((o) => o.choice), q.parts.recommend, q.parts.because, q.parts.waits.kind], ['Offices print in grey.', ['yes', 'no'], 1, 'the brand', 'nothing']);
    assert.match(q.parts.options[0].act.text, /accepts card 1/);
    assert.equal(d.items.find((i) => i.kind === 'task').plain, 'only you can sign');
    const b = d.boards.find((x) => x.name === 'beta');
    assert.equal(b.turn.engine.on, false);
    assert.deepEqual(b.turn.ready.map((c) => [c.no, c.title, c.blocked, c.unshaped]), [[1, 'some work', false, false]]);

    const page = (await raw(url)).body;
    const script = page.match(/<script>\n([\s\S]*)<\/script>/)[1];
    new Function(script);
    const source = fs.readFileSync(PAGE_FILE, 'utf8').replace(/\r\n/g, '\n');
    for (const name of ['stageHtml', 'optionsHtml', 'sayHtml', 'waitRow', 'turnOrder', 'stopItems', 'putOffHtml', 'todayHtml']) assert.ok(script.includes(pagePiece(source, name)), `${name} is the board page's own`);
    const stops = new Function(`${['ms', 'sessionLeads', 'stopItems'].map((n) => pagePiece(source, n)).join('\n')}\nreturn stopItems;`)();
    assert.deepEqual(stops({ st: { board: b.turn }, lead: { who: b.turn.lead }, ready: b.turn.ready, doing: [{ cards: b.turn.doing }] }).map((x) => [x.id, x.held]), [['stop-engine', [1]]]);

    const token = page.match(/<meta name="minions-token" content="([a-z0-9]+)">/)[1];
    const answer = await raw(url, { method: 'POST', path: `/b/${q.board}/act`, headers: { 'content-type': 'application/json', 'x-minions-token': token, origin: `http://127.0.0.1:${new URL(url).port}` }, body: JSON.stringify({ do: 'answer', q: 'Q1', text: 'yes', words: 'yes', pick: 1 }) });
    assert.equal(answer.status, 200, answer.body);
    assert.match(e.ok(['show', 'Q1'], { cwd: alpha }), /answered by owner/);
    assert.match(e.ok(['show', '1'], { cwd: alpha }), /^ready · /m);
    assert.deepEqual((await state(url, '?scan')).items.map((i) => i.kind), ['task']);
  } finally {
    await stopHub(e, child);
  }
}));

test('every function the assembled hub page calls is defined in it', () => {
  const script = hubPage('t').match(/<script>\n([\s\S]*)<\/script>/)[1];
  const bare = script.replace(/\/\/.*$/gm, '').replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''");
  const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'await', 'async', 'new', 'else', 'do', 'void', 'delete', 'in', 'of', 'case', 'throw']);
  const BROWSER = new Set(['EventSource']);
  const NAME = '[A-Za-z_$][\\w$]*';
  const called = new Set([...bare.matchAll(new RegExp(`(?<![\\w$.])(${NAME})\\s*\\(`, 'g'))].map((m) => m[1]));
  const declared = new Set([
    ...bare.matchAll(new RegExp(`\\b(?:function|const|let|var|class)\\s+(${NAME})`, 'g')),
    ...bare.matchAll(new RegExp(`,\\s*(${NAME})\\s*=(?!=)`, 'g')),
  ].map((m) => m[1]));
  const params = new Set();
  for (const m of bare.matchAll(new RegExp(`\\(([^()]*)\\)\\s*=>|(${NAME})\\s*=>|function\\s*[\\w$]*\\(([^()]*)\\)`, 'g'))) {
    for (const p of (m[1] ?? m[3] ?? m[2] ?? '').split(/[,\s=]+/)) if (new RegExp(`^${NAME}$`).test(p)) params.add(p);
  }
  const missing = [...called].filter((n) => !KEYWORDS.has(n) && !BROWSER.has(n) && !declared.has(n) && !params.has(n) && !(n in globalThis));
  assert.deepEqual(missing, []);
});

test('hub: the board name in a put-off item ends in an ellipsis inside its frame, not cut by the frame\'s border', () => {
  const source = fs.readFileSync(path.join(path.dirname(PAGE_FILE), 'hub.html'), 'utf8');
  assert.match(pagePiece(source, 'putOffItem'), /<a class="chip bd"[^>]*><span class="ct">' \+ esc\(it\.boardName\) \+ '<\/span><\/a>/);
  assert.match(source, /^\.chip \.ct \{[^}]*min-width: 0;[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap;/m, 'a flex box ignores text-overflow on its own text, so the name sits in a span of its own');
});

test('hub: an act that asks before it can be undone is written with the act the board page undoes by asking, so its line there has Undo', async () => {
  const source = fs.readFileSync(path.join(path.dirname(PAGE_FILE), 'hub.html'), 'utf8');
  const board = fs.readFileSync(PAGE_FILE, 'utf8').replace(/\r\n/g, '\n');
  const sent = [];
  const pieces = [pagePiece(board, 'askedAgain'), pagePiece(source, 'doneAdd'), pagePiece(source, 'doAct')].join('\n');
  const doAct = new Function('document', 'fetch', 'now', 'post', 'refused', 'actWhat', 'toast', 'endUndo', 'loadState', `${pieces}\nreturn doAct;`)(
    { querySelector: () => ({ content: 'tok' }) }, (url, init) => { sent.push(JSON.parse(init.body)); return Promise.resolve(); }, () => Date.parse('2026-12-06T10:00:00Z'),
    async () => ({ ok: true }), () => {}, () => 'do that', () => {}, () => {}, async () => {});
  const ask = () => {};
  await doAct({ board: 'a', do: 'engine', on: true }, { ask, text: 'Resumed the engine.' });
  await doAct({ board: 'a', do: 'park', tag: 'x' }, { ask, text: 'Put away the tag x.' });
  await doAct({ board: 'a', do: 'answer', q: 'Q1', text: 'yes', undoAs: { do: 'engine', on: false } }, { ask, text: 'Answered Q1.' });
  await doAct({ board: 'a', do: 'drop', cards: [3] }, { undo: { do: 'unpark', cards: [3] }, text: 'Dropped 3.' });
  await doAct({ board: 'a', do: 'park', cards: [3, 4] }, { ask, text: 'Put away two.' });
  const by = (t) => sent.find((x) => x.add.text === t).add;
  assert.deepEqual(by('Resumed the engine.').asked, { do: 'engine', on: true });
  assert.deepEqual(by('Put away the tag x.').asked, { do: 'park', tag: 'x' });
  assert.deepEqual(by('Answered Q1.').asked.undoAs, { do: 'engine', on: false });
  assert.equal(by('Dropped 3.').asked, null, 'a plain undo is written as its plain undo');
  assert.deepEqual(by('Put away two.').asked, { do: 'park', cards: [3, 4] });
  for (const x of sent) assert.ok(!('board' in (x.add.asked || {})), 'the act written to the board does not carry the hub\'s board key');
});

test('hub: an act made on the hub is written to the Done here today list of its own board', () => {
  const source = fs.readFileSync(path.join(path.dirname(PAGE_FILE), 'hub.html'), 'utf8');
  const sent = [];
  const make = new Function('document', 'fetch', 'now', `${pagePiece(source, 'doneAdd')}\nreturn doneAdd;`);
  const doneAdd = make({ querySelector: () => ({ content: 'tok' }) }, (url, init) => { sent.push({ url, init }); return Promise.resolve(); }, () => Date.parse('2026-12-06T10:00:00Z'));
  assert.equal(doneAdd('Answered Q3.', { do: 'unpark', cards: [4] }, 'Undone.', null, null, null), null, 'an act with no board is written nowhere');
  assert.equal(sent.length, 0);
  const id = doneAdd('Answered Q3.', { do: 'unpark', cards: [4] }, 'Undone.', null, null, 'a b');
  assert.equal(typeof id, 'string');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, '/b/a%20b/done');
  assert.equal(sent[0].init.method, 'POST');
  assert.equal(sent[0].init.headers['x-minions-token'], 'tok');
  const { add } = JSON.parse(sent[0].init.body);
  assert.deepEqual({ id: add.id, text: add.text, undo: add.undo, undone: add.undone }, { id, text: 'Answered Q3.', undo: { do: 'unpark', cards: [4] }, undone: 'Undone.' });
  const page = hubPage('t');
  assert.match(pagePiece(page, 'sendPending'), /doneAdd\('Recorded ' \+ p\.what \+ '\.', null, null, null, null, p\.body\.board\)/, 'an answer sent from a held note reaches its board');
  assert.match(pagePiece(source, 'doAct'), /doneAdd\(said, opts\.undo, opts\.undone, opts\.expect, asked, body\.board\)/);
});
