import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, makeRepo, parts } from './helpers.mjs';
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

test('page: one file holds the four screens, the token meta and the event stream, and asks no other host; its fonts are served with their licences', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(html, /<meta name="minions-token" content="__MINIONS_TOKEN__">/);
  const screens = html.slice(html.indexOf('const SCREENS = ['), html.indexOf('];', html.indexOf('const SCREENS = [')));
  assert.deepEqual([...screens.matchAll(/label: '([^']+)'/g)].map((m) => m[1]), ['Work', 'For you', 'Rules', 'Health']);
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

test('page: For you counts only its own items; a pull request still in care is no decision of his', () => {
  const h = pageHelpers(['esc', 'plural', 'cardsTag', 'mergesOf', 'thingsOnYou']);
  const merges = { count: 2, areas: ['ui'], batches: [
    { batch: 'B12', url: 'https://forge.example/pull/12', base: 'main', area: 'ui', repo: null, on: null, cards: [118, 174] },
    { batch: 'B13', url: 'https://forge.example/pull/13', base: 'b12', area: 'ui', repo: null, on: 'B12', cards: [179] },
  ] };
  const L = { queue: [{}], st: { merges } };
  assert.equal(h.thingsOnYou(L), 1, 'a pull request in care is no decision of his');
  assert.equal(h.thingsOnYou({ queue: [], st: {} }), 0);
  const can = { count: 2, areas: ['ui'], batches: [
    { ...merges.batches[0], can: true, look: { line: 'said by w12 just now: gates green · no remark · can be merged' } },
    { ...merges.batches[1], can: false, look: { line: 'said by w13 just now: gates red · no remark · cannot be merged yet' } },
  ] };
  const one = { queue: [{ kind: 'merge', label: 'B12' }], st: { merges: can } };
  assert.equal(h.thingsOnYou(one), 1, 'a pull request that can be merged is counted once, as its item');
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.doesNotMatch(html, /function mergesBlock|function mergesRail|#\/board\/around/, 'the screen around the board is gone with Board');
});

test('page: a pull request to merge shows the age of its look as a live time that the page ticks, not the age the server computed when it loaded', () => {
  const h = pageHelpers(['esc', 'pad', 'ms', 'now', 'clock', 'MONTHS', 'dayLabel', 'sameDay', 'exact', 'ago', 'tm', 'plural', 'lookHtml']);
  const at = new Date(Date.now() - 30 * 60000).toISOString();
  const parts = { who: 'said by w13', at, rest: 'gates red · no remark · cannot be merged yet' };
  const html = h.lookHtml(parts, 'said by w13 just now: gates red · no remark · cannot be merged yet');
  assert.match(html, new RegExp(`^said by w13 <time datetime="${at}" title="[^"]+" data-ago="\\d+">30 min ago</time>: gates red · no remark · cannot be merged yet$`));
  assert.equal(h.lookHtml(null, 'said by w13 just now'), 'said by w13 just now', 'a state without the parts shows its line');
  const html2 = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(pageCode(html2, 'whyHtml'), /lookHtml\(w\.lookParts, w\.look\)/, 'the item to merge renders its look through the live time as well');
  assert.doesNotMatch(pageCode(html2, 'whyHtml'), /esc\(w\.look\)/);
});

test('page data: since the last seen, today, the debt limits, the health details, a brief without its code; board --json stays equal to /state', withEnv({}, async (e) => {
  e.ok(['init', 'show it', '--words', 'go']);
  commitFile(e.dir, 'tests/a.test.js', 'test(1)\ntest(2)\ntest(3)\n', 'tests');
  e.ok(['add', 'loosen', '--c', '[see] ok', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'later', '--c', '[see] ok', '--area', 'api', '--words', 'w']);
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' })]);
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

test('page acts: replace and end a rule, close and reopen a tag, edit a card, add with criteria picked by who proves them; each is the owner\'s with his words', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'act', '--words', 'go']);
  e.ok(['add', 'one', '--c', '[see] ok', '--tag', 'rel', '--words', 'w']);
  e.ok(['done', '1', '--note', 'made']);
  e.ok(['see', '1', '--note', 'looked', '--by', 'r1']);
  e.ok(['tag', 'rel', '--title', 'Release', '--words', 'track it']);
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
    assert.ok(!rules.some((d) => d.text === 'Ended D2: keep it tiny'));
    assert.ok((await json('state')).recordedOnce.some((d) => d.text === 'Ended D2: keep it tiny' && d.scope.includes('once')));
    r = await act({ do: 'tag', tag: 'rel', state: 'closed', words: 'ship it' });
    assert.equal(r.ok, true, r.said);
    assert.equal(last().words, 'ship it');
    assert.equal((await json('state?tag=rel')).tag.state, 'closed');
    r = await act({ do: 'tag', tag: 'rel', state: 'open' });
    assert.equal(r.ok, true, r.said);
    assert.equal(last().words, 'Reopen tag');
    assert.equal((await json('state?tag=rel')).tag.state, 'open');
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
    assert.equal((await act({ do: 'tag', tag: 'rel', state: 'gone' })).ok, false);
    assert.equal((await act({ do: 'end', rule: 'D99' })).ok, false);
  });
}));

test('page acts: replacing a rule keeps what ends it, a date, a tag or a card', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'ends', '--words', 'go']);
  e.ok(['add', 'one', '--c', '[see] ok', '--tag', 'rel', '--words', 'w']);
  e.ok(['tag', 'rel', '--title', 'Release', '--words', 'track it']);
  await serve(e, async ({ act }) => {
    for (const until of ['2999-01-01', 'tag:rel', '1']) {
      e.ok(['decide', `until ${until}`, '--scope', 'lead', '--until', until, '--words', 'w']);
      const old = e.events().at(-1);
      const r = await act({ do: 'decide', text: `still until ${until}`, scope: 'lead', replaces: `D${old.no}` });
      assert.equal(r.ok, true, r.said);
      assert.ok(old.until, until);
      assert.equal(e.events().at(-1).until, old.until, 'the new rule ends when the replaced one would have');
    }
  });
}));

test('page: Work offers no act on an idea: nothing takes it into consideration from a sheet, a row or a key', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.doesNotMatch(html, /Take into consideration/);
  assert.doesNotMatch(pageCode(html, 'ACT'), /^  consider: /m);
  assert.doesNotMatch(pageCode(html, 'SCREEN_KEYS'), /ACT\.consider/);
  assert.doesNotMatch(html, /row\('Take an idea into consideration'/);
});

const RECORD_ACTS = ['undodone', 'accept', 'consider', 'owndone', 'park', 'unpark', 'dropcard', 'totop', 'moveup', 'movedown', 'keep', 'answer', 'tickyes', 'sendback', 'ideasaccept', 'ideasconsider', 'ideaspark', 'ideasdrop', 'parktag', 'reopentag', 'endrule', 'seenwords', 'protok', 'engine'];

test('page: who is at work, the owner\'s tasks and every list carry no act that changes the record; a tap on them only opens', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const acts = (code) => [...code.matchAll(/data-act="([a-z-]+)"/g)].map((m) => m[1]).filter((a) => RECORD_ACTS.includes(a));
  for (const name of ['waitRow', 'decidedHtml', 'vHealth', 'engineFacts', 'nowTile', 'nowBody', 'nowLine']) assert.deepEqual(acts(pageCode(html, name)), [], `${name} carries an act`);
  assert.deepEqual(acts(pageCode(html, 'nowHtml')), ['engine'], 'the line of who is at work carries the engine\'s switch and nothing else');
  const rules = pageCode(html, 'ruleRow');
  assert.deepEqual(acts(rules), [], 'a rule in the list carries an act');
  assert.match(rules, /data-act="rrule" data-arg="' \+ esc\(r\.label\) \+ '"/, 'a tap on a rule chooses it, and its details open beside the tree');
  assert.doesNotMatch(html, /function hovActs|function colHtml|function cardBtn|function vLive|function endDrag/);
  const tile = pageCode(html, 'nowTile');
  assert.match(tile, /const href = no != null \? '#\/' \+ planPath\(treePlace\(no\), no\) : '#\/' \+ agentPath\(t\.label\);/, 'a tile chooses its card in the tree, or opens the agent with no card');
  assert.match(tile, /^  return '<a class="agt/m, 'a tile is a link, not a button that acts');
});

test('page: on a laptop single keys and Enter only move and open; nothing that changes the record runs on a key', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const keys = pageCode(html, 'SCREEN_KEYS');
  for (const a of RECORD_ACTS) assert.doesNotMatch(keys, new RegExp(`ACT\\.${a}\\(`), `a key runs ${a}`);
  assert.doesNotMatch(keys, /moveReady|toggleEngine|ACT\.ideas/);
  const primary = pageCode(html, 'primary');
  assert.match(primary, /if \(s === 'turn'\) \{ if \(!queue\(\)\.length\) go\('work\?now'\); \}/, 'Enter on For you only opens who is at work when nothing waits');
  for (const a of RECORD_ACTS) assert.doesNotMatch(primary, new RegExp(`ACT\\.${a}\\(`), `Enter runs ${a}`);
  assert.doesNotMatch(primary, /toggleEngine/, 'Enter switches the engine on no screen');
  const at = html.indexOf("document.addEventListener('keydown'");
  const handler = html.slice(at, html.indexOf('\n});\n', at));
  assert.doesNotMatch(handler, /toggleEngine/, 'Shift P switches the engine no more');
  assert.doesNotMatch(handler, /k === 'u' \|\| k === 'U'/, 'U undoes nothing');
  assert.match(handler, /if \(\(e\.metaKey \|\| e\.ctrlKey\) && e\.key === 'Enter'\) \{\n    return;\n  \}/, 'the chord sends nothing outside a dialog: For you has no field');
});

test('page: the engine switch is on the line of who is at work alone, asks first and is not offered while a session leads', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const header = pageCode(html, 'renderHeader');
  assert.doesNotMatch(header, /toggleEngine|Pause|Resume|data-act="engine"/);
  const toggle = pageCode(html, 'toggleEngine');
  assert.match(toggle, /if \(!engineOffered\(L\)\) return;/);
  assert.match(toggle, /confirmAct\(\{ title: 'Pause the engine\?'/);
  assert.match(toggle, /confirmAct\(\{ title: 'Resume the engine\?'/);
  assert.match(toggle, /yes: 'Pause · ' \+ \(run \? plural\(run, 'agent'\)/, 'its button names how many agents finish');
  assert.match(pageCode(html, 'engineOffered'), /return !sessionLeads\(L\);/);
  assert.match(pageCode(html, 'nowHtml'), /const sw = engineOffered\(L\) \? '<button type="button" class="btn sm" data-act="engine" data-k="now-engine" aria-haspopup="dialog"/);
  assert.doesNotMatch(pageCode(html, 'renderRail'), /data-act="engine"|<button/, 'the rail carries no button');
  assert.doesNotMatch(pageCode(html, 'palItems'), /toggleEngine|Pause the engine/, 'the palette runs no act');
  assert.doesNotMatch(html, /function openMore|data-dlg="eng"/, 'More is gone from the phone');
});

test('page: weighty acts ask first and name what they touch in numbers on their button', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const acts = pageCode(html, 'ACT');
  const body = (name) => { const at = acts.indexOf(`\n  ${name}: `); assert.ok(at >= 0, `no act ${name}`); const next = acts.slice(at + 1).search(/\n  [a-z'-]+: /); return acts.slice(at, next < 0 ? undefined : at + 1 + next); };
  assert.match(pageCode(html, 'askParkTag'), /confirmAct\([^]*yes: \(parked \? 'Bring back ' : 'Put away '\) \+ plural\(open, 'card'\)/);
  assert.match(pageCode(html, 'askReopenTag'), /confirmAct\([^]*yes: 'Reopen it · ' \+ plural\(info\.total, 'card'\)/);
  assert.match(pageCode(html, 'openCloseTag'), /'Close it · ' \+ info\.done \+ ' of ' \+ plural\(info\.total, 'card'\) \+ ' done/);
  assert.match(body('seenwords'), /confirmAct\([^]*yes: 'Mark ' \+ \[nw \? plural\(nw, 'act'\)/);
  assert.match(body('protok'), /confirmAct\([^]*yes: 'It is fine · ' \+ stays/);
  assert.doesNotMatch(acts, /\n  (endrule|replacerule|newrule|overturn): /, 'Rules records nothing: ending, replacing, recording and overturning a rule go to an agent');
  assert.doesNotMatch(html, /function openOverturnDialog\(|function openRuleDialog\(/);
  assert.doesNotMatch(html, /function openStop|Stop the worker|do: 'stop'/, 'the page stops no agent: Stop went with Live');
  const confirm = pageCode(html, 'confirmAct');
  assert.match(confirm, /\{ focus: '\[data-k="confirm-no"\]' \}/, 'Cancel takes the focus, so Enter does not confirm');
  assert.doesNotMatch(html, /#app\[data-mode="phone"\] \.tools \.bl \{ display: none; \}/, 'the tag buttons keep their words on a phone');
});

test('page: the Undo of a weighty act asks the same counted question again; it never sends the reverse act on one tap', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(pageCode(html, 'doAct'), /const undo = opts\.ask \? opts\.ask : ub \?/);
  assert.match(pageCode(html, 'askParkTag'), /doAct\(\{ do: parked \? 'unpark' : 'park', tag \}, \{ ask: \(\) => askParkTag\(tag\),/);
  assert.match(pageCode(html, 'askReopenTag'), /\{ ask: \(\) => askCloseTag\(tag\),/);
  assert.match(html, /\{ ask: \(\) => askReopenTag\(tag\), text: 'Closed the tag '/);
  const engine = pageCode(html, 'toggleEngine');
  assert.equal((engine.match(/\{ ask: toggleEngine,/g) || []).length, 2);
  for (const code of [pageCode(html, 'askParkTag'), pageCode(html, 'askReopenTag'), engine]) assert.doesNotMatch(code, /undo: \{ do: '(park|unpark|tag|engine)'(?:, tag)?/, 'a weighty act keeps a one-tap undo');
});

test('page: undo stays until the next act or until dismissed; a held decision goes after a spell of quiet and is dropped, not sent, when the page is hidden; the acts of the Board\'s sheet are gone', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(pageCode(html, 'armQuiet'), /setTimeout\(\(\) => \{ if \(document\.visibilityState !== 'visible'\) return; if \(handBusy\(\)\) armQuiet\(\); else flushPending\(\); \}, QUIET_MS\)/, 'a held decision is sent only after QUIET_MS of quiet on a page that is shown');
  assert.match(pageCode(html, 'toast'), /if \(undo\) \{ UNDO = \{ text, fn: undo, held: opts\.held \|\| null \}; showUndo\(\); return; \}/, 'an undo has no timer');
  assert.match(pageCode(html, 'holdAct'), /^  endUndo\(\);$/m, 'the next act ends the undo and sends what was held');
  assert.match(pageCode(html, 'doAct'), /^  endUndo\(\);$/m);
  assert.match(pageCode(html, 'dismissToast'), /if \(u && u\.held\) sendPending\(u\.held\);/, 'dismissing sends what was held');
  const drop = pageCode(html, 'dropPending');
  assert.match(drop, /gone\.forEach\(\(p\) => \{ unhold\(p\); if \(p\.restore\) p\.restore\(\); \}\);/);
  assert.doesNotMatch(drop, /post\(|sendPending/);
  assert.match(html, /window\.addEventListener\('pagehide', dropPending\);/);
  assert.match(html, /if \(document\.visibilityState === 'hidden'\) \{ dropPending\(\); return; \}/);
  const acts = pageCode(html, 'ACT');
  for (const a of ['owndone', 'accept', 'park', 'unpark', 'dropcard', 'totop', 'moveup', 'movedown', 'edit']) assert.doesNotMatch(acts, new RegExp(`^  ${a}: `, 'm'), `the act ${a} of the Board's sheet is gone`);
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
  assert.match(pageCode(html, 'refusedText'), /return 'Could not ' \+ what \+ ': ' \+ whyNot\(r\.said\) \+ '\.';/);
  assert.doesNotMatch(pageCode(html, 'refused'), /r\.try/, 'the command a refusal suggests never reaches the owner');
  const act = pageCode(html, 'doAct');
  assert.match(act, /refused\(r, opts\.what \|\| actWhat\(body\)\)/);
  assert.doesNotMatch(act, /r\.said/, 'what the page says after an act is its own sentence, not the tool\'s line');
  assert.doesNotMatch(pageCode(html, 'sendPending'), /r\.said/);
  assert.doesNotMatch(pageCode(html, 'stageHtml'), /minions |In a terminal/, 'an item of For you shows no command line');
});

test('page: For you is one list, the first item open and the others folded to their question and what waits on them; the bare address opens Work', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(pageCode(html, 'route'), /const scr = ALL_SCREENS\.some\(\(s\) => s\.id === p\[0\]\) \? p\[0\] : 'work';/, 'the page opens on Work');
  const turn = pageCode(html, 'vTurn');
  assert.match(turn, /q\.map\(\(w\) => \(w === it \? '<li class="fi open" data-k="fi-open" data-id="' \+ esc\(w\.id\) \+ '">' \+ stageHtml\(w\) \+ '<\/li>' : waitRow\(w\)\)\)/);
  assert.doesNotMatch(turn, /standsHtml|doneBlock|ownBlock|outsideBlock|owedBlock|mergesBlock|laterBlock|ctxHtml|sinceLine/, 'nothing but the list is on the screen');
  assert.match(turn, /<h2>Nothing needs you\.<\/h2><a class="lnk" href="#\/work\?now" data-k="empty-live">' \+ \(n \? plural\(n, 'agent'\) \+ \(n === 1 \? ' is' : ' are'\) \+ ' at work'/, 'the empty state says how many agents work, as a link to Work with who is at work open');
  assert.match(pageCode(html, 'renderHeader'), /hdr\('For you', total \? plural\(total, 'decision'\) \+ ' wait' \+ \(total === 1 \? 's' : ''\) : 'Nothing needs you', 'Read here\. Answer to an agent in the chat, by the name on each one\.', ''\);/, 'the header says how many decisions wait and where to answer, and nothing more');
  assert.doesNotMatch(html, /function aroundHtml|function doneBlock/, 'the screen around the board went with Board, and what was done here today with it');
  const o = pageHelpers(['turnOrder']).turnOrder;
  const w = (id, held, since, more) => ({ id, held: Array(held).fill(1), since, ...more });
  const list = [w('old', 0, 1), w('young', 0, 5), w('assumed', 0, 9, { assumed: true }), w('holds', 2, 7), w('stop', 0, 8, { stop: 'engine' }), w('holds1', 1, NaN)];
  assert.deepEqual(list.sort(o).map((x) => x.id), ['stop', 'holds', 'holds1', 'assumed', 'old', 'young'], 'what stopped all work, then what holds most, then what runs on an assumed answer, then the oldest');
  const h = new Function(`const S = {};
    const doneSend = () => {};
    let t = Date.parse('2026-12-05T10:00:00Z'); const now = () => t;
    ${['sameDay', 'DONE_MAX', 'doneAll', 'doneAdd', 'doneMark'].map((n) => pageCode(html, n)).join('\n')}
    return { doneAll, doneAdd, doneMark, later: () => { t += 86400000; } };`)();
  const id = h.doneAdd('Put away card 3.', { do: 'unpark', cards: [3] }, 'Undone: card 3 is back.');
  h.doneAdd('Recorded your answer to Q1.');
  assert.deepEqual(h.doneAll().map((e) => [e.text, !!e.undo]), [['Put away card 3.', true], ['Recorded your answer to Q1.', false]]);
  h.doneMark(id, 'undone');
  assert.equal(h.doneAll()[0].state, 'undone');
  h.later();
  assert.deepEqual(h.doneAll(), [], 'yesterday is not today');
  const act = pageCode(html, 'doAct');
  assert.match(act, /const id = opts\.quiet \? null : doneAdd\(said, ub, opts\.undone, expect, asked\);/, 'every act of the page joins the list, with its undo');
});

test('page: who is at work shows a tile per agent with its kind, since when, its card and its last line; no tokens, model or label on a tile; the page opens on Work', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const tile = pageCode(html, 'nowTile');
  assert.doesNotMatch(tile, /tokens|\.model|agentTags|slot/, 'a tile shows no tokens, model or label');
  assert.match(tile, /ROLE_WORD\[t\.role\]/, 'a tile names the kind of agent');
  assert.match(tile, /<time data-since="' \+ t\.start \+ '"/, 'the time since it started ticks');
  assert.match(tile, /'<span class="tchip">no card<\/span>'/, 'an agent with no card says so');
  assert.match(html, /screen: 'work', turnId: null/);
  assert.doesNotMatch(html, /liveTech|function inspector\(|function inspBody\(/, 'the Live screen and the Board\'s sheet are gone');
});

test('page: an Undo in what was done today opens the weighty act\'s own question again; any Undo first checks that the board is still as the act left it', async () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const make = (board) => new Function('board', `
    const S = { M: board }; const COLNAME = { ready: 'Ready', done: 'Done', parked: 'Put away', dropped: 'Dropped' };
    const calls = []; let cols = {};
    const getJson = async (u) => ({ card: { column: cols[decodeURIComponent(u.split('=')[1])] } });
    const cardName = (n) => 'card ' + n;
    const doneMark = (id, st) => calls.push(['mark', id, st]); const toast = (t) => calls.push(['toast', t]); const render = () => {};
    const toggleEngine = () => calls.push(['ask', 'engine']); const askParkTag = (t) => calls.push(['ask', 'park ' + t]);
    const askCloseTag = (t) => calls.push(['ask', 'close ' + t]); const askReopenTag = (t) => calls.push(['ask', 'reopen ' + t]);
    const doAct = (b) => { calls.push(['act', b.do]); return Promise.resolve({ ok: true }); };
    ${['tagNow', 'undoAsk', 'undoMoved', 'runUndo'].map((n) => pageCode(html, n)).join('\n')}
    return { runUndo, calls, setCols: (c) => { cols = c; } };`)(board);
  const board = { st: { board: { engine: { on: true } } }, tags: [{ tag: 'later', state: 'open', total: 3, done: 0 }] };
  let h = make(board);
  await h.runUndo({ id: 'a', asked: { do: 'unpark', tag: 'later' } });
  assert.deepEqual(h.calls, [['ask', 'park later']], 'the Undo of bringing a tag back opens its counted question; nothing is sent');
  h = make(board);
  await h.runUndo({ id: 'b', asked: { do: 'engine', on: true } });
  assert.deepEqual(h.calls, [['ask', 'engine']], 'the Undo of resuming the engine opens its question');
  h = make(board);
  await h.runUndo({ id: 'c', asked: { do: 'engine', on: false } });
  assert.deepEqual(h.calls, [['mark', 'c', 'gone'], ['toast', 'Not undone: the engine is on again already.']], 'the engine moved on since: nothing to undo');
  h = make(board);
  h.setCols({ 7: 'done' });
  await h.runUndo({ id: 'd', undo: { do: 'drop', cards: [7] }, expect: { card: 7, cols: ['ideas', 'considering', 'ready'] } });
  assert.deepEqual(h.calls, [['mark', 'd', 'gone'], ['toast', 'Not undone: card 7 has moved on since (done).']], 'a card that landed is never dropped by the Undo of its filing');
  h = make(board);
  h.setCols({ 7: 'parked' });
  await h.runUndo({ id: 'e', undo: { do: 'unpark', cards: [7] }, expect: { card: 7, cols: ['parked'] } });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(h.calls, [['act', 'unpark'], ['mark', 'e', 'undone'], ['toast', 'Undone.']], 'a light Undo on a card still where the act left it runs at once, unasked');
  assert.match(pageCode(html, 'doAct'), /const asked = opts\.ask && askedAgain\(body\) \? body : null;/, 'a weighty act keeps what was done, not a reverse act');
});

function planTagHarness(html, S, calls) {
  const names = ['plural', 'pad', 'clock', 'now', 'sameDay', 'DONE_MAX', 'esc', 'doneAdd', 'doneAll', 'tagInfo', 'askParkTag'];
  const stubs = `const M = () => S.MS; const ic = () => ''; const doneSend = () => {};
    const confirmAct = (o) => { calls.push(['confirm', o.yes, o.title]); S.last = o; };
    const doAct = (b, o) => { calls.push(['act', b.do, b.tag, o.text]); doneAdd(o.text, { do: b.do === 'park' ? 'unpark' : 'park', tag: b.tag }); };`;
  return new Function('S', 'calls', `${stubs}\n${names.map((n) => pageCode(html, n)).join('\n')}\nreturn { ${names.join(', ')} };`)(S, calls);
}

test('Plan puts nothing aside: no row or detail of the tree carries an act on a tag, and a tag put away stands under Put away', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  for (const name of ['treeHtml', 'treeBranch', 'treeBody', 'treeCardRow', 'treeDoneRow', 'treeBranchDetails', 'treeCardDetails', 'treeAgentDetails', 'treeRo']) {
    assert.deepEqual([...pageCode(html, name).matchAll(/data-act="([a-z-]+)"/g)].map((m) => m[1]).filter((a) => RECORD_ACTS.includes(a) || /tag$/.test(a)), [], `${name} carries an act`);
  }
  assert.doesNotMatch(html, /function planRegister/);
  assert.match(pageCode(html, 'treeHtml'), /if \(treeKids\(TREE_AWAY\)\.length \|\| X\.awayCards\.length\) parts\.push\(treeBranch\(TREE_AWAY, 0, true\)\);/);
  assert.match(html, /^const TREE_NAME = \{ '~notag': 'No tag', '~away': 'Put away', '~finished': 'Finished' \};$/m);
});

test('Plan Done today reads tag later', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const S = { MS: { tags: [{ tag: 'later', title: 'Later work', declared: true, state: 'open', done: 0, total: 3 }] }, tagData: {}, done: [] };
  const calls = [];
  const h = planTagHarness(html, S, calls);
  h.askParkTag('later');
  S.last.run();
  const line = h.doneAll()[0];
  assert.match(line.text, /Put away the tag later: 3 cards left the board\./, 'the line of the put-away tag reads tag later');
  assert.ok(line.undo, 'the line keeps its Undo');
});

test('page: a card that loads while a finger holds redraws still shows once the finger lifts, also when a board change waits with it', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const h = new Function(`
    const calls = []; let busy = false;
    const HAND = { update: 'event', body: true, timer: null };
    const setTimeout = (f) => { f(); return 1; }; const clearTimeout = () => {};
    const handBusy = () => busy; const applyUpdate = (u) => calls.push('update ' + u); const renderBodyKeep = () => calls.push('body');
    ${pageCode(html, 'afterHand')}
    afterHand();
    return calls;`)();
  assert.deepEqual(h, ['update event', 'body'], 'the held change does not swallow the redraw of the open sheet');
  assert.match(pageCode(html, 'loadCard'), /rec\.changed = rec\.changed \|\| changed; if \(rec\.again\) \{ rec\.again = false; loadCard\(no, true\); \} else if \(rec\.changed\) \{ rec\.changed = false; renderBodyKeep\(\); \}/, 'a change found by a fetch that is fetched again still redraws');
});

test('page: a card filed while the Work list is held is chosen at the first press: the held list gives way before the card is looked up, and a card the held list shows keeps it held', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const h = new Function(`
    const S = { ready: true, booted: true, screen: 'work', sel: null, branchSel: null, agentSel: null, hover: { work: false }, held: { work: 1, queue: 0 }, stale: false, treeOpen: new Set(), focus: null, focusGone: null, planChanged: false, keep: [], now: false, tapGroup: null, planGroup: null, fromTree: false, rbranch: null, MS: { rows: {} }, M: { rows: { 7: {} } } };
    const ALL_SCREENS = [{ id: 'work' }, { id: 'turn' }, { id: 'rules' }, { id: 'health' }];
    const location = { hash: '' };
    const history = { replaceState: (a, b, url) => { location.hash = url; } };
    const compact = () => false;
    const loaded = [];
    const loadCard = (no) => loaded.push(no);
    const loadNow = () => false;
    const loadHealth = () => {};
    const treeOf = (L) => ({ P: { rows: L.rows }, tags: {} });
    const treePlace = () => 'work';
    const treeReveal = () => {};
    const herePath = () => (S.sel != null ? 'work/-/' + S.sel : 'work');
    const rulesHere = () => 'rules';
    const render = () => {};
    const leftScreen = () => {};
    const $ = () => null;
    ${['CARD_LABEL', 'cno', 'PLAN_CHANGES', 'WORK_QUERY', 'M', 'hashParts', 'oldAddress', 'holding', 'route'].map((n) => pageCode(html, n)).join('\n')}
    return { S, route, loaded, location };`)();
  const { S, route, loaded, location } = h;
  S.MS = { rows: {} }; S.M = { rows: { 7: {} } }; S.held.work = 1;
  location.hash = '#/work/-/7?now';
  route();
  assert.equal(S.sel, 7, 'the first press opens the card that came in meanwhile');
  assert.deepEqual(loaded, [7]);
  assert.equal(S.MS, S.M, 'the list shows the newest state from then on');
  assert.equal(S.held.work, 0, 'the update that waited is taken');
  assert.equal(location.hash, '#/work/-/7', 'the address keeps the card');
  const held = { rows: { 7: {} } };
  S.MS = held; S.M = { rows: { 7: {}, 8: {} } }; S.held.work = 1; S.sel = null;
  location.hash = '#/work/-/7?now';
  route();
  assert.equal(S.MS, held, 'a card the held list shows does not release it');
  assert.equal(S.held.work, 1);
  assert.equal(S.sel, 7);
});

test('page: a held decision is sent once the page has been shown and untouched for a while, and not while it is used or hidden', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const h = new Function(`
    let t = 0; let timers = []; let held = false; const sent = []; let quietTimer = null;
    const setTimeout = (f, ms) => { const x = { f, at: t + ms }; timers.push(x); return x; };
    const clearTimeout = (x) => { timers = timers.filter((y) => y !== x); };
    const document = { visibilityState: 'visible' };
    const PENDING = [];
    const handBusy = () => held;
    const flushPending = () => { sent.push(...PENDING.splice(0).map((p) => p.what)); };
    ${['QUIET_MS', 'armQuiet', 'stirred'].map((n) => pageCode(html, n)).join('\n')}
    const pass = (ms) => { const end = t + ms; for (;;) { timers.sort((a, b) => a.at - b.at); const x = timers[0]; if (!x || x.at > end) break; timers.shift(); t = x.at; x.f(); } t = end; };
    return { QUIET_MS, sent, pass, armQuiet, stirred, hold: (what) => { PENDING.push({ what }); armQuiet(); }, finger: (v) => { held = v; }, show: (v) => { document.visibilityState = v; } };`)();
  assert.ok(h.QUIET_MS >= 15000 && h.QUIET_MS <= 60000, 'long enough to undo, short enough to go before the owner is back');
  h.hold('a');
  h.pass(h.QUIET_MS - 1);
  assert.deepEqual(h.sent, [], 'the Undo has its while');
  h.stirred();
  h.pass(h.QUIET_MS - 1);
  assert.deepEqual(h.sent, [], 'a touch starts the quiet again');
  h.pass(1);
  assert.deepEqual(h.sent, ['a']);

  h.hold('b');
  h.finger(true);
  h.pass(h.QUIET_MS * 3);
  assert.deepEqual(h.sent, ['a'], 'nothing goes under a finger that is down');
  h.finger(false);
  h.pass(h.QUIET_MS);
  assert.deepEqual(h.sent, ['a', 'b']);

  h.hold('c');
  h.show('hidden');
  h.pass(h.QUIET_MS * 3);
  assert.deepEqual(h.sent, ['a', 'b'], 'a hidden page sends nothing');

  assert.match(pageCode(html, 'holdAct'), /^  armQuiet\(\);$/m);
  const wired = /^\[([^\]]*)\]\.forEach\(\(e\) => window\.addEventListener\(e, stirred,/m.exec(html)?.[1] ?? '';
  for (const e of ['pointerdown', 'pointermove', 'keydown', 'input', 'wheel', 'touchmove']) assert.ok(wired.includes(`'${e}'`), `${e} does not start the quiet again`);
  assert.doesNotMatch(html, /at your next act or when you close this note/, 'the note says that it also goes by itself');
});

test('page: the owner\'s own task has a plain state everywhere', () => {
  const h = pageHelpers(['COLNAME']);
  assert.equal(h.COLNAME.owner, 'Your task');
  assert.equal(stateHarness({}).stateLine({ no: 5, column: 'owner', accepted: 'owner' }).text, 'Your task');
  assert.doesNotMatch(fs.readFileSync(PAGE_FILE, 'utf8'), /function noCriterion|A card needs one before an agent takes it/, 'the Board\'s sheet and its offer to edit a card without a criterion are gone');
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
  assert.match(html, /const was = S\.connected, first = !S\.everConnected;[^\n]*if \(first\) catchUp\(e\); else \{ loadState\('event'\);/);
});

test('page: the state carries the number the event stream greets with', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--words', 'w']);
  const { server } = makeServer(e.dir);
  try {
    const port = await listenFree(server, '127.0.0.1', 0);
    const base = `http://127.0.0.1:${port}`;
    const state = await (await fetch(`${base}/state`)).json();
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

test('page: a held act can hide several cards at once', () => {
  const h = pageHelpers(['cardsOfHeld']);
  assert.deepEqual(h.cardsOfHeld({ hideCard: null }), []);
  assert.deepEqual(h.cardsOfHeld({ hideCard: 3 }), [3]);
  assert.deepEqual(h.cardsOfHeld({ hideCard: [3, 4] }), [3, 4]);
});

test('page: the details of a card in work open its agent\'s thread and what it was told, on every screen size', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const { agentLinks } = new Function(`${pageCode(html, 'agentLinks')}\nreturn { agentLinks };`)();
  const links = agentLinks({ label: 'A1', on: 'B3' });
  assert.match(links, /href="log\/A1\?as=text" target="_blank" rel="noopener" data-k="t-thread">Open its thread</);
  assert.match(links, /href="brief\/B3" target="_blank" rel="noopener" data-k="t-brief">What it was told</);
  assert.doesNotMatch(agentLinks({ label: 'A2', on: null }), /t-brief/, 'an agent on nothing has no brief to show');
  assert.match(pageCode(html, 'treeNow'), /agentLinks\(a\)/);
  assert.match(pageCode(html, 'treeAgentDetails'), /agentLinks\(a\)/);
});

test('page: the details of the owner\'s own task do not say it is in Ready', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const { treeCardWords } = new Function('model', `const viaWord = () => ''; const tc = () => ''; const M = () => model;\n${pageCode(html, 'esc')}\n${pageCode(html, 'treeCardWords')}\nreturn { treeCardWords };`)({ st: { board: { engineTags: [] } } });
  const card = { class: 'standard', kind: 'task', why: 'w', accepted: 'owner' };
  assert.match(treeCardWords({ ...card, column: 'ready' }), /In Ready by: you/);
  for (const column of ['doing', 'checking', 'done', 'parked']) {
    const words = treeCardWords({ ...card, column });
    assert.match(words, /Let into Ready by: you/, column);
    assert.doesNotMatch(words, /In Ready by/, column);
  }
  assert.doesNotMatch(treeCardWords({ ...card, column: 'owner', for: 'owner' }), /Ready by/);
  assert.doesNotMatch(treeCardWords({ ...card, column: 'done', for: 'owner' }), /Ready by/);
  assert.match(pageCode(html, 'treeCardDetails'), /treeWhere\(c\) \+ treeCardWords\(c\)/, 'the details of every card carry them');
});

test('page: a Ready card outside the engine tags says so on its card page, with the list', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const { treeCardWords } = new Function('model', `const viaWord = () => ''; const tc = () => ''; const M = () => model;\n${pageCode(html, 'esc')}\n${pageCode(html, 'treeCardWords')}\nreturn { treeCardWords };`)({ st: { board: { engineTags: ['release:0.4.0', 'area:engine'] } } });
  const outside = treeCardWords({ column: 'ready', accepted: 'owner', outside: true, holder: { text: 'the engine\'s tags (release:0.4.0 area:engine), which leave it out' } });
  assert.match(outside, /data-k="card-holder">Waits outside the engine\S* tags: release:0\.4\.0 area:engine</);
  assert.doesNotMatch(outside, /Held by/);
  assert.match(treeCardWords({ column: 'ready', accepted: 'owner', holder: { text: 'x' } }), /Held by: x/);
});

test('page: the Undo in the note after several ideas are put away or dropped checks the cards before it asks', async () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  for (const [act, col] of [['park', 'parked'], ['drop', 'dropped']]) {
    const h = new Function(`
      const S = { M: {} }; const COLNAME = { ready: 'Ready', parked: 'Put away', dropped: 'Dropped' };
      const calls = []; let cols = {}; let note = null; let UNDO = null;
      const getJson = async (u) => ({ card: { column: cols[decodeURIComponent(u.split('=')[1])] } });
      const cardName = (n) => 'card ' + n;
      const endUndo = () => {}; const post = async () => ({ ok: true, said: '' }); const loadState = async () => {};
      const doneAdd = () => 'a'; const doneMark = (id, st) => calls.push(['mark', id, st]); const render = () => {};
      const toast = (t, undo) => { if (undo) note = undo; else calls.push(['toast', t]); };
      const askBringBack = (cards) => calls.push(['ask', cards.join(' ')]);
      ${['askedAgain', 'undoAsk', 'undoMoved', 'runUndo', 'doAct'].map((n) => pageCode(html, n)).join('\n')}
      return { doAct, calls, undo: () => note(), setCols: (c) => { cols = c; } };`)();
    await h.doAct({ do: act, cards: [1, 2] }, { ask: () => h.calls.push(['unchecked']), text: 'done' });
    h.setCols({ 1: col, 2: col });
    await h.undo();
    assert.deepEqual(h.calls, [['ask', '1 2']], `${act}: the cards are where the act left them, so the question opens`);
    h.calls.length = 0;
    h.setCols({ 1: col, 2: 'ready' });
    await h.undo();
    assert.deepEqual(h.calls, [['mark', 'a', 'gone'], ['toast', 'Not undone: card 2 has moved on since (ready).']], `${act}: a card moved since, so nothing is asked`);
  }
});

test('page: what was done here today is kept by the board, so another browser lists it and sees it undone', withEnv({ git: false }, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const { server, token } = makeServer(e.dir);
  try {
    const port = await listenFree(server, '127.0.0.1', 0);
    const base = `http://127.0.0.1:${port}/`;
    const list = async () => (await (await fetch(new URL('done', base))).json()).list;
    const send = async (body, headers = { 'content-type': 'application/json', 'x-minions-token': token }) => (await fetch(new URL('done', base), { method: 'POST', headers, body: JSON.stringify(body) })).status;
    const entry = { id: 'a1', at: Date.now(), text: 'Put away card 3.', undo: { do: 'unpark', cards: [3] } };
    assert.equal(await send({ add: entry }, { 'content-type': 'application/json' }), 403, 'only the board page writes');
    assert.deepEqual(await list(), []);
    assert.equal(await send({ add: entry }), 200);
    assert.equal(await send({ add: entry }), 200, 'a repeat adds nothing');
    assert.deepEqual((await list()).map((x) => [x.text, x.undo, x.state]), [['Put away card 3.', { do: 'unpark', cards: [3] }, '']]);
    assert.equal(await send({ add: { ...entry, id: 'a0', at: Date.now() - 3 * 86400000 } }), 200);
    assert.equal((await list()).length, 1, 'an old entry is not served');
    assert.equal(await send({ mark: { id: 'a1', state: 'undone' } }), 200);
    assert.equal((await list())[0].state, 'undone');
    assert.equal(await send({ mark: { id: 'nope', state: 'undone' } }), 422);
    assert.equal(await send({ other: 1 }), 422);
  } finally {
    server.closeAllConnections?.();
    server.close();
    server.changes?.close();
  }
}));

test('page: the list of what was done today follows the board', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.doesNotMatch(pageCode(html, 'doneAll'), /localStorage/);
  assert.match(html, /source\.addEventListener\('done', loadDone\);/);
});

function stateHarness(model) {
  const names = ['plural', 'cap', 'COLNAME', 'PR_PATH', 'prNo', 'prName', 'noUrl', 'webUrl', 'CHECKS', 'sessionLeads', 'batchOfCard', 'stateLine'];
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  return new Function('model', `const M = () => model;\n${names.map((n) => pageCode(html, n)).join('\n')}\nreturn { stateLine, noUrl, prName };`)(model);
}

test('page: one function words where a card stands, and a card in a pull request names its number and checks, never its address', () => {
  const url = 'https://forge.example/acme/shop/pull/42';
  const model = {
    cards: { 7: { no: 7, col: 'doing', batch: 'B3' }, 8: { no: 8, col: 'ready', place: 1 } },
    doing: [{ batch: 'B3', state: 'reported', pr: url, checks: 'pending', cards: [{ no: 7 }] }],
    running: [], handed: [], lead: { who: 'session', sessions: [] },
  };
  const h = stateHarness(model);
  assert.deepEqual(h.stateLine({ no: 7 }), { level: 'pending', text: 'In pull request #42 · checks running', pr: url });
  assert.deepEqual(h.stateLine({ no: 7, column: 'doing', batch: { label: 'B3', pr: url } }).text, 'In pull request #42 · checks running', 'the sheet words it like the tile');
  for (const [checks, text] of [['green', 'checks passed'], ['red', 'checks failed'], [null, 'checks not seen yet']]) {
    model.doing[0].checks = checks;
    assert.equal(h.stateLine({ no: 7 }).text, `In pull request #42 · ${text}`);
  }
  assert.equal(h.stateLine({ no: 8 }).text, 'Ready · to be handed out');
  assert.equal(h.stateLine({ no: 9, column: 'checking' }).text, 'Landed · being checked');
  assert.equal(h.noUrl(`B3 in a pull request: ${url}`), 'B3 in a pull request: #42');
  assert.equal(h.noUrl('in a pull request: https://forge.example/changes/abc'), 'in a pull request');
  assert.equal(h.noUrl('see https://example.org/page'), 'see https://example.org/page');
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(pageCode(html, 'palItems'), /stateLine\(/, 'the palette words the state with the one function');
  assert.doesNotMatch(html, /Nothing cut from it yet/);
});

test('page: a tile of a running reviewer or lead says what kind of agent it is and what it does, not where its cards stand', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const tile = pageCode(html, 'nowTile');
  assert.doesNotMatch(tile, /stateLine\(|lineOf\(/);
  assert.match(html, /^const ROLE_WORD = \{ worker: 'Worker', reviewer: 'Reviewer', lead: 'Lead' \};$/m);
  assert.match(pageCode(html, 'nowModel'), /none: \(NOCARD\[a\.role\] \|\| 'Work on the board'\)/, 'an agent with no card says what it does');
});

test('page: the state sent to the page carries what a pull request to merge needs to be named and opened', () => {
  const views = fs.readFileSync(new URL('../lib/views.mjs', import.meta.url), 'utf8');
  assert.match(views, /kind === 'merge' \? \{ url, base, look, lookParts: seen \} : \{\}/);
  assert.match(views, /const outputKey = \(role\) => `runner\.\$\{role === 'visit' \? 'worker' : role\}\.output`;/, 'a visit\'s last line is read as its worker runner\'s output');
});

test('page: below 1000 px the page is compact: the document scrolls, lanes come from the tab row and no floating lane button is left', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const { modeFor } = new Function(`${pageCode(html, 'modeFor')}\nreturn { modeFor };`)();
  assert.deepEqual([320, 759, 760, 820, 999, 1000, 1100, 1440].map(modeFor), ['phone', 'phone', 'tablet', 'tablet', 'tablet', 'narrow', 'mid', 'wide']);
  assert.match(html, /html\.doc, html\.doc body \{[^}]*overflow: visible/);
  assert.doesNotMatch(html, /class="peek|\.peek/);
});

test('page: on a touch screen every size under 12 px reads one floor of 12 px', () => {
  for (const file of ['index.html', 'hub.html', 'picker.js']) {
    const text = fs.readFileSync(path.join(path.dirname(PAGE_FILE), file), 'utf8');
    const small = [...text.matchAll(/\bfont(?:-size)?:\s*(?:(?:italic|normal|bold|\d00)\s+){0,2}(\d+(?:\.\d+)?)px/g)].filter((m) => Number(m[1]) < 12).map((m) => m[0]);
    assert.deepEqual(small, [], file);
    if (file !== 'picker.js') assert.match(text, /@media \(pointer: coarse\) \{[\s\S]*?--t-min: 12px;/, file);
  }
});

test('page: the note with Undo hides after a while and on another screen, while the Undo stands; the note of a held act stays until it is sent', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const h = new Function(`
    let timers = []; let toastTimer = null, toastInfo = false, UNDO = null; let shown = false, held = false;
    const setTimeout = (f, ms) => { timers.push({ f, ms }); return f; };
    const clearTimeout = () => {};
    const S = { screen: 'board' };
    const toastEl = { matches: () => held, contains: () => false, classList: { remove: () => { shown = false; } } };
    const $ = () => toastEl;
    const document = { activeElement: null };
    const app = { classList: { remove: () => {} } };
    const paintToast = () => { shown = true; };
    ${['UNDO_SHOWN_MS', 'noteShows', 'lapseNote', 'showUndo', 'leftScreen', 'toast'].map((n) => pageCode(html, n)).join('\n')}
    return {
      toast, ms: UNDO_SHOWN_MS, shown: () => shown, undo: () => UNDO, hover: (v) => { held = v; },
      lapse: () => { const due = timers.filter((x) => x.ms === UNDO_SHOWN_MS); timers = timers.filter((x) => x.ms !== UNDO_SHOWN_MS); due.forEach((x) => x.f()); },
      go: (s) => { S.screen = s; leftScreen(); },
    };`)();
  assert.ok(h.ms >= 5000 && h.ms <= 15000, 'a few seconds');
  h.toast('Moved card 3.', () => {});
  h.hover(true);
  h.lapse();
  assert.equal(h.shown(), true, 'it stays under the pointer');
  h.hover(false);
  h.lapse();
  assert.equal(h.shown(), false);
  assert.ok(h.undo(), 'the Undo stands after its note is gone');

  h.toast('Put away card 3.', () => {});
  h.go('live');
  assert.equal(h.shown(), false);
  h.go('board');
  assert.equal(h.shown(), false, 'a note left behind does not come back');

  h.toast('Accepted card 4.', () => {}, { held: {} });
  h.lapse();
  assert.equal(h.shown(), true, 'no timer hides the only way to take back what is not sent yet');
  h.go('live');
  assert.equal(h.shown(), false);
  h.go('board');
  assert.equal(h.shown(), true);
});

test('page: the page drops and moves no card: the Board\'s Drop, Move up, Move down and Move to top are gone', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const acts = pageCode(html, 'ACT');
  for (const a of ['dropcard', 'moveup', 'movedown', 'totop']) assert.doesNotMatch(acts, new RegExp(`^  ${a}: `, 'm'));
  assert.doesNotMatch(html, /function askDrop|function moveReady/);
});

test('page: a pull request put off leaves the pull requests in care at once', () => {
  const h = pageHelpers(['withoutHeldPrs', 'mergesOf']);
  const st = { merges: { count: 2, batches: [{ batch: 'B1', cards: [1], can: false, look: null }, { batch: 'B2', cards: [2], can: false, look: null }] } };
  assert.deepEqual(h.mergesOf(h.withoutHeldPrs(st, new Set(['merge-B1']))).batches.map((x) => x.batch), ['B2']);
  assert.equal(h.mergesOf(h.withoutHeldPrs(st, new Set())).count, 2);
  assert.deepEqual(h.withoutHeldPrs({}, new Set(['merge-B1'])), {});
});

test('page: a pull request still in care is no item of For you, so the heading and the list count alike', () => {
  const h = pageHelpers(['mergesOf', 'thingsOnYou']);
  const batches = [{ batch: 'B1', url: 'u1', cards: [1], can: true, look: null }, { batch: 'B2', url: 'u2', cards: [2], can: false, look: null }];
  const st = { merges: { count: 2, batches } };
  const queue = [{ kind: 'question' }, { kind: 'merge' }];
  assert.equal(h.thingsOnYou({ queue, st }), queue.length);
  const build = pageCode(fs.readFileSync(PAGE_FILE, 'utf8'), 'buildModel');
  assert.match(build, /M\.queue = waitingOf\(st\)\.map\(queueItem\)\.concat\(\(st\.own \|\| \[\]\)\.filter\(\(t\) => !S\.hideCards\.has\(t\.no\)\)\.map\(ownItem\), stopItems\(M\)\)/, 'his own tasks and what stopped all work are items of the list');
  assert.doesNotMatch(build, /openPrItem/);
});


test('page: a state that differs from the last only in its stamp and the seconds a piece has run redraws nothing, but still refreshes the open details', async () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const h = new Function(`
    let loading = null, loadAgain = false;
    const calls = []; let next = null;
    const S = { ready: true, connected: true, stale: false, loadErr: null, data: null, hide: new Set(), hideWords: false, hideCards: new Set(), screen: 'board' };
    const now = () => 1; const getJson = async () => next; const queueItem = (w) => w; const pendingHides = () => new Set(); const pendingKind = () => false; const PENDING = [];
    const cardsOfHeld = () => []; const buildModel = (st) => st; const route = () => {};
    const applyUpdate = (r) => calls.push('redraw ' + r); const refreshDetails = () => calls.push('details');
    ${['same', 'timeless', 'loadState'].map((n) => pageCode(html, n)).join('\n')}
    return { S, calls, load: async (st, reason) => { next = st; await loadState(reason); } };`)();
  const state = (at, secs, line) => ({ n: 4, at, columns: { doing: [{ batch: 'B1', secs, line }] }, agents: [{ label: 'A1', secs }], waiting: [] });
  await h.load(state('2026-12-06T10:00:00Z', 5, 'a'), 'first');
  h.calls.length = 0;
  await h.load(state('2026-12-06T10:00:09Z', 14, 'a'), 'event');
  assert.deepEqual(h.calls, ['details'], 'only the stamp and the seconds moved: nothing is redrawn');
  await h.load(state('2026-12-06T10:00:12Z', 17, 'b'), 'event');
  assert.deepEqual(h.calls, ['details', 'redraw event', 'details'], 'the last line of the agent changed: the board is redrawn');
  await h.load(state('2026-12-06T10:00:13Z', 18, 'b'), 'act');
  assert.deepEqual(h.calls.slice(3), ['redraw act', 'details'], 'a change the owner made is always redrawn');
});

test('page: with the engine on and no tag listed, one line says the engine takes nothing and names the command; the line goes once a tag is listed or the engine is off', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const { engineNoneHtml } = pageHelpers(['esc', 'engineNoneHtml']);
  assert.equal(engineNoneHtml({ engine: { on: true }, engineTags: [] }), '<p class="muted" data-k="engine-none">The engine takes nothing until a tag is listed: <code>minions set engine.tags &quot;&lt;tag&gt;&quot; --words &quot;&lt;the owner&#39;s exact words&gt;&quot;</code></p>');
  assert.equal(engineNoneHtml({ engine: { on: false }, engineTags: [] }), '');
  assert.equal(engineNoneHtml({ engine: { on: true }, engineTags: ['release:0.4.0'] }), '');
  assert.match(pageCode(html, 'engineFacts'), /engineNoneHtml\(b\)/);
});
