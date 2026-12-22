import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, makeRepo, parts, boardOf, until, oneLocalDay, readingOf } from './helpers.mjs';
import { makeServer, listenFree, Changes } from '../lib/server.mjs';

// the page names the board's command with the PATH this test's own processes get, which starts with the board's shim: page and board must name it alike
async function serve(e, fn) {
  const shell = process.env.PATH;
  process.env.PATH = e.env().PATH;
  try {
    await servePage(e, fn);
  } finally {
    process.env.PATH = shell;
  }
}

async function servePage(e, fn) {
  const { server, token } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  const get = async (p) => {
    const r = await fetch(new URL(p, base));
    return { status: r.status, text: await r.text() };
  };
  const json = (p) => boardOf(async () => JSON.parse((await get(p)).text));
  // a moment that no page holds yet is answered from the board held, marked as being rebuilt: this asks until it is answered from its own state
  const moment = (p) => until(`the moment ${p} is answered from its own state`, async () => {
    const r = await fetch(new URL(p, base));
    return r.headers.get('x-minions-rebuilding') ? null : JSON.parse(await r.text());
  });
  const act = async (body) => (await fetch(new URL('act', base), {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-minions-token': token }, body: JSON.stringify(body),
  })).json();
  try {
    await fn({ get, json, moment, act });
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

const strip = readingOf;

function worktreeOf(out) {
  return out.match(/^B\d+ open: .* · (.+)$/m)[1];
}

test('page data: since the start of today or the page\'s moment, today, the debt limits, the health details, a brief without its code; board --json stays equal to /state', oneLocalDay(withEnv({}, async (e) => {
  e.ok(['init', 'show it', '--words', 'go']);
  commitFile(e.dir, 'tests/a.test.js', 'test(1)\ntest(2)\ntest(3)\n', 'tests');
  e.ok(['add', 'loosen', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'later', '--c', '[see] ok', '--area', 'api', '--words', 'w']);
  e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ meanwhile: 'gold' })]);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'tests/a.test.js', 'test(1)\n', '1: fewer tests');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['dispatch', '2']);
  e.ok(['review', '--debt']);
  await serve(e, async ({ get, json, moment }) => {
    const state = await json('state');
    assert.deepEqual(strip(state), strip(e.json(['board'])));
    assert.equal(state.since.cards, 1);
    assert.equal(state.since.batches, 1);
    assert.equal(state.since.words, 4);
    assert.ok(state.since.at);
    assert.equal(state.board.since, state.since.at);
    const later = new Date(Date.now() + 60000).toISOString();
    assert.equal((await moment(`state?since=${encodeURIComponent(later)}`)).since.words, 0, 'a page that gives a later moment counts from it');
    assert.equal((await get('state?since=yesterday')).status, 400);
    assert.equal(state.today.landed, 1);
    assert.deepEqual(state.health.debt.limit, { cards: null, lines: null });
    assert.equal(state.health.protection.value, 1);
    const prot = await json('state?health=protection');
    assert.equal(prot.items[0].label, 'B1');
    assert.equal(prot.items[0].fine, false);
    assert.deepEqual(prot.items[0].files[0].lines, ['test(2)', 'test(3)']);
    assert.equal(prot.items[0].files[0].path, 'tests/a.test.js');
    const defaults = await json('state?health=defaults');
    assert.equal(defaults.items[0].label, 'Q1');
    assert.equal(defaults.items[0].default, 'gold');
    const debt = await json('state?health=debt');
    assert.equal(debt.indicator.value, 1);
    assert.deepEqual(debt.items.map((x) => x.label), ['B1']);
    assert.equal((await get('state?health=nothing')).status, 404);
    const b = await get('brief/B2');
    assert.equal(b.status, 200);
    assert.match(b.text, /# Worker brief · batch B2/);
    const v = await get('brief/V1');
    assert.match(v.text, /<the code from your prompt>/);
    assert.equal((await get('brief/B9')).status, 404);
  });
})));

test('page: telling the board where a repository is checked out reaches an open page, which then drops the card from what waits', withEnv({}, (e) => {
  e.ok(['init', 'two repositories', '--words', 'go']);
  e.ok(['set', 'product', 'none']);
  const changes = new Changes(e.dir);
  const sent = [];
  changes.broadcast = (text) => sent.push(text);
  try {
    changes.check();
    assert.deepEqual(sent, []);
    e.ok(['repo', 'add', 'other', e.dir]);
    changes.check();
    assert.equal(sent.length, 1);
    assert.match(sent[0], /^event: change\n/);
  } finally {
    changes.close();
  }
}));

test('page data: a card names the repository it belongs to in the board, in its card and in show --json; a card of this record names none', withEnv({}, async (e) => {
  const other = makeRepo(path.join(e.base, 'other'));
  e.ok(['init', 'two repositories', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'product', 'none']);
  e.ok(['repo', 'add', 'other', other]);
  e.ok(['add', 'theirs', '--c', '[see] looks right', '--area', 'b', '--repo', 'other', '--words', 'w']);
  e.ok(['add', 'mine', '--c', '[see] looks right', '--area', 'a', '--words', 'w']);
  assert.equal(e.json(['show', '1']).repo, 'other');
  assert.equal(e.json(['show', '2']).repo, null);
  const ready = e.json(['board']).columns.ready;
  assert.equal(ready.find((c) => c.no === 1).repo, 'other');
  assert.equal(ready.find((c) => c.no === 2).repo, null);
  await serve(e, async ({ json }) => {
    assert.equal((await json('state?card=1')).card.repo, 'other');
    assert.equal((await json('state?card=2')).card.repo, null);
  });
}));

test('page: the state carries the number the event stream greets with', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--words', 'w']);
  const { server } = makeServer(e.dir);
  try {
    const port = await listenFree(server, '127.0.0.1', 0);
    const base = `http://127.0.0.1:${port}`;
    const state = await boardOf(async () => (await fetch(`${base}/state`)).json());
    const stream = await fetch(`${base}/events`);
    const first = await stream.body.getReader().read();
    const hello = new TextDecoder().decode(first.value);
    assert.equal(JSON.parse(hello.match(/data: (.*)/)[1]).n, state.n);
  } finally {
    server.closeAllConnections?.();
    server.close();
    server.changes?.close();
  }
}));

test('page: the state sent to the page carries what a pull request to merge needs to be named and opened', () => {
  const views = fs.readFileSync(new URL('../lib/views.mjs', import.meta.url), 'utf8');
  assert.match(views, /kind === 'merge' \? \{ url, base, look, lookParts: seen \} : \{\}/);
  assert.match(views, /const outputKey = \(role\) => `runner\.\$\{role === 'visit' \? 'worker' : role\}\.output`;/, 'a visit\'s last line is read as its worker runner\'s output');
});
