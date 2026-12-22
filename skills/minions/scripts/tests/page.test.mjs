import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, makeRepo, parts, boardOf, until, oneLocalDay, readingOf } from './helpers.mjs';
import { makeServer, listenFree, Changes, PAGE_FILE, FONTS_DIR } from '../lib/server.mjs';
import { HUB_PAGE } from '../lib/hub.mjs';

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

test('page: one file holds the wall alone, the token meta and the event stream, and asks no other host; its fonts are served with their licences', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(html, /<meta name="minions-token" content="__MINIONS_TOKEN__">/);
  assert.doesNotMatch(html, /const SCREENS = |id="rail"|id="tabbar"|id="hdr"/, 'no menu of screens, no rail and no tab bar: the wall is the page');
  for (const name of ['vPlan', 'vTurn', 'vRules', 'vReq', 'vHealth', 'renderRail', 'renderTabbar', 'renderHeader']) assert.doesNotMatch(html, new RegExp(`function ${name}\\(`), `${name} is gone with its screen`);
  assert.match(html, /EventSource\('events'\)/);
  const outside = html.match(/\b(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"')]*/gi) ?? [];
  assert.deepEqual(outside.filter((u) => !/^\/\/www\.w3\.org\/2000\/svg$/.test(u.replace(/^https?:/, ''))), []);
  assert.doesNotMatch(html, /<(?:script|link|img|iframe)[^>]+(?:src|href)="(?:https?:)?\/\//i);
  for (const m of html.matchAll(/url\('fonts\/([^']+)'\)/g)) assert.ok(fs.existsSync(path.join(FONTS_DIR, m[1])), `missing font ${m[1]}`);
  assert.ok(/url\('fonts\/inter/.test(html) && /url\('fonts\/jetbrains/.test(html), 'the page loads both fonts');
});

function pageCode(html, name) {
  const lines = html.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`function ${name}(`) || l.startsWith(`async function ${name}(`) || l.startsWith(`const ${name} = `));
  assert.ok(at >= 0, `the page has no ${name}`);
  if (!lines[at].endsWith('{')) return lines[at];
  return lines.slice(at, lines.findIndex((l, i) => i > at && l === '}') + 1).join('\n');
}

function pageHelpers(names) {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const body = names.map((n) => pageCode(html, n)).join('\n');
  return new Function(`${body}\nreturn { ${names.join(', ')} };`)();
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
    assert.equal(state.since.words, 3);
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

test('page: refusals and answers after an act are one plain sentence for the owner, with no command line', () => {
  const h = pageHelpers(['plain', 'whyNot']);
  const cases = [
    ['card 12 is in the open batch B3', 'card 12 is in the open batch B3'],
    ['the probe passes already: it shows nothing (R7); nothing of the edit is recorded', 'the probe passes already: it shows nothing'],
    ['the board files no probe: a probe is registered from the command line', 'the board files no probe: a probe is registered from the command line'],
    ['card 4 has this title already: "Login". Add to it, or file a second card with --again', 'card 4 has this title already'],
    ['there is no tag ux2, and a new tag is the owner\'s; run node "/x/minions.mjs" tag ux2 --title "…"', 'there is no tag ux2, and a new tag is the owner\'s'],
    ['internal error: Cannot read properties of undefined', 'the board server hit an error it did not expect'],
    ['the server cannot be reached: Failed to fetch', 'the page cannot reach the board server; check that it still runs'],
  ];
  for (const [said, want] of cases) assert.equal(h.whyNot(said), want);
  for (const [said] of cases) assert.doesNotMatch(h.whyNot(said), /minions |--|`|\{"/);
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const sw = pageCode(html, 'switchEngine');
  assert.match(sw, /'Could not ' \+ \(on \? 'resume' : 'pause'\) \+ ' the engine: ' \+ whyNot\(r\.said\) \+ '\.'/, 'a refused switch says so in one plain sentence');
  assert.doesNotMatch(sw, /r\.try/, 'the command a refusal suggests never reaches the owner');
});

const READ_ACTS = ['wlperiod', 'wlsheet', 'wlclose', 'wlfold', 'wlorigin', 'wlscroll', 'hfold'];

test('page: the page records one act, the engine\'s switch, which only the board sheet offers, asks first and is not offered while a session leads; no key sends anything', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const acts = [...pageCode(html, 'ACT').matchAll(/^  ([a-z]+): /gm)].map((m) => m[1]);
  assert.deepEqual(acts.filter((a) => !READ_ACTS.includes(a)), ['engine'], 'every act but the engine\'s switch only opens, folds or moves');
  assert.deepEqual([...html.matchAll(/data-act="engine"/g)].length, 1);
  assert.match(pageCode(html, 'engineHtml'), /const sw = engineOffered\(L\) \? '<button type="button" class="wl-act" data-act="engine" data-k="wl-engine">'/, 'the switch stands in the board sheet, offered only when no session leads');
  assert.match(pageCode(html, 'engineOffered'), /return !sessionLeads\(L\);/);
  const toggle = pageCode(html, 'toggleEngine');
  assert.match(toggle, /if \(!engineOffered\(L\)\) return;/);
  assert.match(toggle, /confirmAct\(\{ title: 'Pause the engine\?'/);
  assert.match(toggle, /confirmAct\(\{ title: 'Resume the engine\?'/);
  assert.deepEqual([...html.matchAll(/\bpost\(/g)].length, 2, 'the page posts from one place, the switch: its definition and its one call');
  assert.match(pageCode(html, 'switchEngine'), /await post\(\{ do: 'engine', on \}\)/);
  const at = html.indexOf("document.addEventListener('keydown'");
  const handler = html.slice(at, html.indexOf('\n});\n', at));
  assert.doesNotMatch(handler, /toggleEngine|post\(|switchEngine/, 'no key switches the engine or sends anything');
});

test('page: pausing the engine says how many agents finish', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const yes = (n) => new Function('n', `
    const S = { M: { st: { board: { engine: { on: true }, wip: 2 } }, running: Array(n).fill({}), ready: [] } };
    let said; const engineOffered = () => true; const confirmAct = (o) => { said = o.yes; };
    ${['plural', 'toggleEngine'].map((x) => pageCode(html, x)).join('\n')}
    toggleEngine(); return said;`)(n);
  assert.equal(yes(1), 'Pause · 1 agent finishes, nothing new starts');
  assert.equal(yes(2), 'Pause · 2 agents finish, nothing new starts');
  assert.equal(yes(0), 'Pause · nothing new starts');
});

test('page: the first greeting of the event stream fetches the state again only when the record has moved on', async () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const h = new Function(`
    let loading = null;
    const S = { data: null };
    let asked = 0;
    const loadState = () => { asked += 1; };
    ${pageCode(html, 'catchUp')}
    return { S, catchUp, asked: () => asked, set: (p) => { loading = p; } };`)();
  const greet = (n) => ({ data: JSON.stringify({ n }) });
  let done;
  h.set(new Promise((r) => { done = r; }));
  h.catchUp(greet(5));
  h.S.data = { n: 5 };
  h.set(null);
  done();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.asked(), 0, 'the first load in flight is enough');
  h.catchUp(greet(5));
  assert.equal(h.asked(), 0);
  h.catchUp(greet(6));
  assert.equal(h.asked(), 1, 'a record that moved on after the state was read is read again');
  h.S.data = null;
  h.catchUp(greet(6));
  assert.equal(h.asked(), 2, 'with no state at all it is read');
  assert.match(html, /const was = S\.connected, first = !S\.everConnected;[^\n]*if \(first\) catchUp\(e\); else loadState\('event'\);/);
});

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

test('page: on a touch screen every size under 12 px reads one floor of 12 px', () => {
  for (const file of ['index.html', 'hub.html']) {
    const text = fs.readFileSync(path.join(path.dirname(PAGE_FILE), file), 'utf8');
    const small = [...text.matchAll(/\bfont(?:-size)?:\s*(?:(?:italic|normal|bold|\d00)\s+){0,2}(\d+(?:\.\d+)?)px/g)].filter((m) => Number(m[1]) < 12).map((m) => m[0]);
    assert.deepEqual(small, [], file);
    assert.match(text, /@media \(pointer: coarse\) \{[\s\S]*?--t-min: 12px;/, file);
  }
});

test('page: a state that differs from the last only in its stamp and the seconds a piece has run redraws nothing, but still refreshes the open details', async () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const h = new Function(`
    let loading = null, loadAgain = false;
    const calls = []; let next = null;
    const S = { ready: true, connected: true, loadErr: null, data: null };
    const now = () => 1; const getJson = async () => next; const buildModel = (st) => st; const route = () => {}; const stateUrl = () => 'state';
    const applyUpdate = () => calls.push('redraw'); const refreshDetails = () => calls.push('details'); const renderKeep = () => {};
    ${['same', 'timeless', 'setRebuilding', 'loadState'].map((n) => pageCode(html, n)).join('\n')}
    return { S, calls, load: async (st, reason) => { next = st; await loadState(reason); } };`)();
  const state = (at, secs, line) => ({ n: 4, at, columns: { doing: [{ batch: 'B1', secs, line }] }, agents: [{ label: 'A1', secs }], waiting: [] });
  await h.load(state('2026-12-06T10:00:00Z', 5, 'a'), 'first');
  h.calls.length = 0;
  await h.load(state('2026-12-06T10:00:09Z', 14, 'a'), 'event');
  assert.deepEqual(h.calls, ['details'], 'only the stamp and the seconds moved: nothing is redrawn');
  await h.load(state('2026-12-06T10:00:12Z', 17, 'b'), 'event');
  assert.deepEqual(h.calls, ['details', 'redraw', 'details'], 'the last line of the agent changed: the wall is redrawn');
  await h.load(state('2026-12-06T10:00:13Z', 18, 'b'), 'act');
  assert.deepEqual(h.calls.slice(3), ['redraw', 'details'], 'a change the owner made is always redrawn');
});

test('page: with the engine on and no tag listed, one line says the engine takes nothing and names the command; the line goes once a tag is listed or the engine is off', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const { engineNoneHtml } = pageHelpers(['esc', 'engineNoneHtml']);
  assert.equal(engineNoneHtml({ engine: { on: true }, engineTags: [] }), '<p class="muted" data-k="engine-none">The engine takes nothing until a tag is listed: <code>minions set engine.tags &quot;&lt;tag&gt;&quot; --words &quot;&lt;the owner&#39;s exact words&gt;&quot;</code></p>');
  assert.equal(engineNoneHtml({ engine: { on: false }, engineTags: [] }), '');
  assert.equal(engineNoneHtml({ engine: { on: true }, engineTags: ['release:0.4.0'] }), '');
  assert.match(pageCode(html, 'engineHtml'), /engineNoneHtml\(b\)/);
});

test('no label, message or address of the board page or the hub page says series; the board page reads the old address only to open the wall', () => {
  const left = (src) => src.split('\n').filter((l) => /series/i.test(l)).map((l) => l.trim());
  assert.deepEqual(left(fs.readFileSync(HUB_PAGE, 'utf8')), []);
  assert.deepEqual(left(fs.readFileSync(PAGE_FILE, 'utf8')), ["if (s === 'series' || s === 'plan') {"]);
});
