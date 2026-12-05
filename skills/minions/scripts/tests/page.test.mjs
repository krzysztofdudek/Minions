import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, makeRepo } from './helpers.mjs';
import { makeServer, listenFree, act, Changes, PAGE_FILE, FONTS_DIR } from '../lib/server.mjs';

async function serve(e, fn) {
  const { server, token } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  const get = async (p) => {
    const r = await fetch(new URL(p, base));
    return { status: r.status, text: await r.text() };
  };
  const json = async (p) => JSON.parse((await get(p)).text);
  const act = async (body) => (await fetch(new URL('act', base), {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-minions-token': token }, body: JSON.stringify(body),
  })).json();
  try {
    await fn({ get, json, act });
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

function strip(state) {
  const s = JSON.parse(JSON.stringify(state));
  delete s.at;
  for (const b of s.columns.doing) delete b.secs;
  for (const a of s.agents) delete a.secs;
  return s;
}

function worktreeOf(out) {
  return out.match(/^B\d+ open: .* · (.+)$/m)[1];
}

test('page: one file holds the six screens, the token meta and the event stream, and asks no other host; its fonts are served with their licences', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(html, /<meta name="minions-token" content="__MINIONS_TOKEN__">/);
  for (const screen of ['Your turn', 'Board', 'Live', 'Series', 'Rules', 'Health']) assert.ok(html.includes(`'${screen}'`), `no screen ${screen}`);
  assert.match(html, /EventSource\('events'\)/);
  const outside = html.match(/\b(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"')]*/gi) ?? [];
  assert.deepEqual(outside.filter((u) => !/^\/\/www\.w3\.org\/2000\/svg$/.test(u.replace(/^https?:/, ''))), []);
  assert.doesNotMatch(html, /<(?:script|link|img|iframe)[^>]+(?:src|href)="(?:https?:)?\/\//i);
  for (const m of html.matchAll(/url\('fonts\/([^']+)'\)/g)) assert.ok(fs.existsSync(path.join(FONTS_DIR, m[1])), `missing font ${m[1]}`);
  assert.ok(/url\('fonts\/inter/.test(html) && /url\('fonts\/jetbrains/.test(html), 'the page loads both fonts');
});

function pageCode(html, name) {
  const lines = html.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`function ${name}(`) || l.startsWith(`const ${name} = `));
  assert.ok(at >= 0, `the page has no ${name}`);
  if (!lines[at].endsWith('{')) return lines[at];
  return lines.slice(at, lines.findIndex((l, i) => i > at && l === '}') + 1).join('\n');
}

function pageHelpers(names) {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const body = names.map((n) => pageCode(html, n)).join('\n');
  return new Function(`${body}\nreturn { ${names.join(', ')} };`)();
}

test('page: pull requests to merge count among the things that wait on the owner: Your turn lists and counts them, the rail names them unless the engine already does', () => {
  const h = pageHelpers(['esc', 'plural', 'cardsTag', 'mergesOf', 'thingsOnYou', 'mergesBlock', 'mergesRail', 'lookHtml']);
  const merges = { count: 2, areas: ['ui'], batches: [
    { batch: 'B12', url: 'https://forge.example/pull/12', base: 'main', area: 'ui', repo: null, on: null, cards: [118, 174] },
    { batch: 'B13', url: 'https://forge.example/pull/13', base: 'b12', area: 'ui', repo: null, on: 'B12', cards: [179] },
  ] };
  const L = { queue: [{}], st: { merges } };
  assert.equal(h.thingsOnYou(L), 3);
  assert.equal(h.thingsOnYou({ queue: [], st: {} }), 0);
  assert.equal(h.mergesBlock({ st: {} }), '');
  assert.equal(h.mergesRail({ st: {} }, null), '');
  const block = h.mergesBlock(L);
  assert.match(block, /Pull requests to merge · 2/);
  assert.match(block, /<b>B12<\/b> cards 118 174/);
  assert.match(block, /<b>B13<\/b> card 179<span class="oc">area ui · stands on B12 · <a href="https:\/\/forge\.example\/pull\/13"/);
  assert.match(h.mergesRail(L, null), /2 pull requests to merge/);
  assert.equal(h.mergesRail(L, { text: '2 pull requests to merge, holding 1 area' }), '');
  assert.match(h.mergesRail(L, { text: '1 question holds the work' }), /2 pull requests to merge/);
  const can = { count: 2, areas: ['ui'], batches: [
    { ...merges.batches[0], can: true, look: { line: 'said by w12 just now: gates green · no remark · can be merged' } },
    { ...merges.batches[1], can: false, look: { line: 'said by w13 just now: gates red · no remark · cannot be merged yet' } },
  ] };
  const one = { queue: [{ kind: 'merge', label: 'B12' }], st: { merges: can } };
  assert.equal(h.thingsOnYou(one), 2, 'a pull request that can be merged is counted once, as its item in the queue');
  const left = h.mergesBlock(one);
  assert.match(left, /Pull requests to merge · 1/);
  assert.doesNotMatch(left, /<b>B12<\/b>/);
  assert.match(left, /<b>B13<\/b> card 179<span class="oc">area ui · stands on B12 · in care: said by w13 just now: gates red/);
});

test('page: a pull request to merge shows the age of its look as a live time that the page ticks, not the age the server computed when it loaded', () => {
  const h = pageHelpers(['esc', 'pad', 'ms', 'now', 'clock', 'MONTHS', 'dayLabel', 'sameDay', 'exact', 'ago', 'tm', 'plural', 'cardsTag', 'mergesOf', 'mergesBlock', 'lookHtml']);
  const at = new Date(Date.now() - 30 * 60000).toISOString();
  const parts = { who: 'said by w13', at, rest: 'gates red · no remark · cannot be merged yet' };
  const html = h.lookHtml(parts, 'said by w13 just now: gates red · no remark · cannot be merged yet');
  assert.match(html, new RegExp(`^said by w13 <time datetime="${at}" title="[^"]+" data-ago="\\d+">30 min ago</time>: gates red · no remark · cannot be merged yet$`));
  assert.equal(h.lookHtml(null, 'said by w13 just now'), 'said by w13 just now', 'a state without the parts shows its line');
  const block = h.mergesBlock({ queue: [], st: { merges: { count: 1, areas: [], batches: [{ batch: 'B13', url: 'u', base: 'main', area: null, on: null, cards: [179], can: false, look: { line: 'said by w13 just now: …', parts } }] } } });
  assert.match(block, /in care: said by w13 <time [^>]*data-ago="\d+">30 min ago<\/time>: gates red/);
  const html2 = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(pageCode(html2, 'stMerge'), /lookHtml\(it\.lookParts, it\.look\)/, 'the item to merge renders its look through the live time as well');
  assert.doesNotMatch(pageCode(html2, 'stMerge'), /esc\(it\.look\)/);
});

test('page data: since the last seen, today, the debt limits, the health details, a brief without its code; board --json stays equal to /state', withEnv({}, async (e) => {
  e.ok(['init', 'show it', '--words', 'go']);
  commitFile(e.dir, 'tests/a.test.js', 'test(1)\ntest(2)\ntest(3)\n', 'tests');
  e.ok(['add', 'loosen', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'later', '--c', '[see] ok', '--area', 'api', '--words', 'w']);
  e.ok(['ask', 'which colour?', '--default', 'gold']);
  assert.equal((await act(e.dir, { do: 'seen' })).ok, true);
  const wt = worktreeOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'tests/a.test.js', 'test(1)\n', '1: fewer tests');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['dispatch', '2']);
  e.ok(['review', '--debt']);
  await serve(e, async ({ get, json }) => {
    const state = await json('state');
    assert.deepEqual(strip(state), strip(e.json(['board'])));
    assert.equal(state.since.cards, 1);
    assert.equal(state.since.batches, 1);
    assert.equal(state.since.words, 0);
    assert.ok(state.since.at);
    assert.equal(state.board.seen, state.since.at);
    assert.equal(state.today.landed, 1);
    assert.deepEqual(state.health.debt.limit, { cards: 15, lines: 2000 });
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
}));

test('page acts: replace and end a rule, close and reopen a series, edit a card, add with criteria picked by who proves them; each is the owner\'s with his words', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'act', '--words', 'go']);
  e.ok(['add', 'one', '--c', '[see] ok', '--tag', 'rel', '--words', 'w']);
  e.ok(['done', '1', '--note', 'made']);
  e.ok(['see', '1', '--note', 'looked', '--by', 'r1']);
  e.ok(['series', 'rel', '--title', 'Release', '--words', 'track it']);
  e.ok(['decide', 'keep it small', '--scope', 'worker', '--words', 'small']);
  await serve(e, async ({ json, act }) => {
    const last = () => e.events().at(-1);
    let r = await act({ do: 'decide', text: 'keep it tiny', scope: 'worker', replaces: 'D1', words: 'tiny, I said' });
    assert.equal(r.ok, true, r.said);
    assert.equal(last().words, 'tiny, I said');
    let rules = (await json('state')).rules;
    assert.deepEqual(rules.map((d) => d.text), ['keep it tiny']);
    r = await act({ do: 'end', rule: 'D2' });
    assert.equal(r.ok, true, r.said);
    assert.equal(last().by, 'owner');
    assert.equal(last().words, 'End');
    rules = (await json('state')).rules;
    assert.ok(!rules.some((d) => d.text === 'keep it tiny'));
    assert.ok(rules.some((d) => d.text === 'Ended D2: keep it tiny' && d.scope.includes('once')));
    r = await act({ do: 'series', tag: 'rel', state: 'closed', words: 'ship it' });
    assert.equal(r.ok, true, r.said);
    assert.equal(last().words, 'ship it');
    assert.equal((await json('state?series=rel')).series.state, 'closed');
    r = await act({ do: 'series', tag: 'rel', state: 'open' });
    assert.equal(r.ok, true, r.said);
    assert.equal(last().words, 'Reopen series');
    assert.equal((await json('state?series=rel')).series.state, 'open');
    r = await act({ do: 'add', title: 'two', why: 'because', c: [{ text: 'it runs', by: 'test' }, { text: 'it reads well', by: 'see' }, { text: 'I like it', by: 'owner' }], class: 'critical', area: 'ui', tags: ['rel'], words: 'because' });
    assert.equal(r.ok, true, r.said);
    const added = last();
    assert.equal(added.words, 'because');
    assert.deepEqual(added.criteria.map((c) => c.by), ['run', 'see', 'owner']);
    r = await act({ do: 'edit', card: 2, title: 'two, sharper', c: [{ text: 'it runs', by: 'test' }, { text: 'it reads well', by: 'see' }, { text: 'I like it', by: 'owner' }, { text: 'it is fast', by: 'test' }], area: 'ui/x', tags: [], words: 'sharper' });
    assert.equal(r.ok, true, r.said);
    assert.equal(last().do, 'card.edit');
    assert.equal(last().words, 'sharper');
    const card = (await json('state?card=2')).card;
    assert.equal(card.title, 'two, sharper');
    assert.equal(card.area, 'ui/x');
    assert.deepEqual(card.tags, []);
    assert.equal(card.criteria.length, 4);
    assert.equal((await act({ do: 'series', tag: 'rel', state: 'gone' })).ok, false);
    assert.equal((await act({ do: 'end', rule: 'D99' })).ok, false);
  });
}));

test('page: an idea offers to be taken into consideration in the Ideas column and in its inspector, with the key C', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(html, /data-act="consider" data-arg="' \+ c\.no \+ '" title="Take into consideration \(C\)"/);
  assert.match(html, /acts\.splice\(1, 0, \['consider', 'Take into consideration', 'C', 'eye'\]\)/);
  assert.match(html, /^  consider: \(a\) => doAct\(\{ do: 'consider', cards: \[cno\(a\)\] \}\),$/m);
  assert.match(html, /if \(lk === 'c' && c\.col === 'ideas'\) \{ ACT\.consider\(String\(c\.no\)\); return true; \}/);
  assert.match(html, /row\('Take an idea into consideration', \['C'\]\)/);
  assert.match(html, /^  eye: '<path /m);
});

test('page: telling the board where a repository is checked out reaches an open page, which then drops the card from what waits', withEnv({}, (e) => {
  e.ok(['init', 'two repositories', '--words', 'go']);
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
