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

test('page: one file holds the seven screens, the token meta and the event stream, and asks no other host; its fonts are served with their licences', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(html, /<meta name="minions-token" content="__MINIONS_TOKEN__">/);
  for (const screen of ['For you', 'Plan', 'Board', 'Live', 'Rules', 'Health']) assert.ok(html.includes(`'${screen}'`), `no screen ${screen}`);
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

test('page: For you counts only its own items; a pull request still in care is listed under Around the board, and the rail names it there unless the engine already does', () => {
  const h = pageHelpers(['esc', 'plural', 'cardsTag', 'mergesOf', 'thingsOnYou', 'mergesBlock', 'mergesRail', 'lookHtml']);
  const merges = { count: 2, areas: ['ui'], batches: [
    { batch: 'B12', url: 'https://forge.example/pull/12', base: 'main', area: 'ui', repo: null, on: null, cards: [118, 174] },
    { batch: 'B13', url: 'https://forge.example/pull/13', base: 'b12', area: 'ui', repo: null, on: 'B12', cards: [179] },
  ] };
  const L = { queue: [{}], st: { merges } };
  assert.equal(h.thingsOnYou(L), 1, 'a pull request in care is no decision of his');
  assert.equal(h.thingsOnYou({ queue: [], st: {} }), 0);
  assert.equal(h.mergesBlock({ st: {} }), '');
  assert.equal(h.mergesRail({ st: {} }, null), '');
  const block = h.mergesBlock(L);
  assert.match(block, /Pull requests in care · 2/);
  assert.match(block, /<b>B12<\/b> cards 118 174/);
  assert.match(block, /<b>B13<\/b> card 179<span class="oc">area ui · stands on B12 · <a href="https:\/\/forge\.example\/pull\/13"/);
  assert.match(h.mergesRail(L, null), /href="#\/board\/around"[^]*2 pull requests to merge, in care/);
  assert.equal(h.mergesRail(L, { text: '2 pull requests to merge, holding 1 area' }), '');
  assert.match(h.mergesRail(L, { text: '1 question holds the work' }), /2 pull requests to merge/);
  const can = { count: 2, areas: ['ui'], batches: [
    { ...merges.batches[0], can: true, look: { line: 'said by w12 just now: gates green · no remark · can be merged' } },
    { ...merges.batches[1], can: false, look: { line: 'said by w13 just now: gates red · no remark · cannot be merged yet' } },
  ] };
  const one = { queue: [{ kind: 'merge', label: 'B12' }], st: { merges: can } };
  assert.equal(h.thingsOnYou(one), 1, 'a pull request that can be merged is counted once, as its item');
  const left = h.mergesBlock(one);
  assert.match(left, /Pull requests in care · 1/);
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

test('page: an idea offers to be taken into consideration in its card sheet only, held with an undo, never in the lane and never on a key', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.doesNotMatch(html, /data-act="consider" data-arg="' \+ c\.no/);
  assert.match(html, /acts\.splice\(1, 0, \['consider', 'Take into consideration', '', 'eye'\]\)/);
  assert.match(pageCode(html, 'ACT'), /^  consider: \(a\) => \{ const n = cno\(a\); const name = cardName\(n\); holdAct\(\{ do: 'consider', cards: \[n\] \}/m);
  assert.doesNotMatch(pageCode(html, 'SCREEN_KEYS'), /ACT\.consider/);
  assert.doesNotMatch(html, /row\('Take an idea into consideration'/);
  assert.match(html, /^  eye: '<path /m);
});

const RECORD_ACTS = ['undodone', 'accept', 'consider', 'owndone', 'park', 'unpark', 'dropcard', 'totop', 'moveup', 'movedown', 'keep', 'answer', 'tickyes', 'sendback', 'ideasaccept', 'ideasconsider', 'ideaspark', 'ideasdrop', 'parktag', 'reopentag', 'endrule', 'seenwords', 'protok', 'engine'];

test('page: a lane, a Live row, the owner\'s tasks and every list carry no act that changes the record; a tap on them only opens', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const acts = (code) => [...code.matchAll(/data-act="([a-z-]+)"/g)].map((m) => m[1]).filter((a) => RECORD_ACTS.includes(a));
  for (const name of ['colHtml', 'cardBtn', 'waitRow', 'outsideBlock', 'owedBlock', 'mergesBlock', 'vLive', 'decidedHtml', 'vHealth']) assert.deepEqual(acts(pageCode(html, name)), [], `${name} carries an act`);
  const rules = pageCode(html, 'vRules');
  assert.deepEqual(acts(rules.slice(rules.indexOf('const ruleHtml'), rules.indexOf('const why'))), [], 'a rule in the list carries an act');
  assert.match(rules, /data-act="rule" data-arg="' \+ r\.label/, 'a tap on a rule opens its sheet');
  assert.doesNotMatch(html, /function hovActs/);
  assert.doesNotMatch(pageCode(html, 'colHtml'), /cardBtn\(c, col\.id === 'ideas'/, 'an idea is not dragged into Ready');
  assert.doesNotMatch(pageCode(html, 'endDrag'), /do: 'accept'/, 'dropping an idea on Ready accepts nothing');
  const live = pageCode(html, 'vLive');
  assert.match(live, /const cardHref = \(cards\) => \(cards && cards\.length \? '#\/live\/card\/' \+ cards\[0\] : null\);/, 'a tile opens the sheet of its card over Live');
  assert.match(live, /const handTile = \(h\) => \{ const on = [^\n]*tile\(\{ k: 'hand-' \+ h\.batch, href: cardHref\(h\.cards\)/, 'work a session handed out opens a sheet over Live');
  assert.match(live, /const doneByHand = \(f\) => tile\(\{ k: 'fin-' \+ f\.label, fin: true, href: cardHref\(f\.cards\)/);
  assert.match(live, /inspector\(S\.liveCard, compact\(\) \? 'sheet' : 'over', true\)/, 'the sheet over Live is read only');
  assert.match(pageCode(html, 'inspector'), /if \(!readonly\) \{/);
  assert.match(pageCode(html, 'closeInspector'), /if \(S\.screen === 'live'\) \{ const n = S\.liveCard; go\('live'\)/, 'Back returns to Live');
});

test('page: on a laptop single keys and Enter only move and open; nothing that changes the record runs on a key', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const keys = pageCode(html, 'SCREEN_KEYS');
  for (const a of RECORD_ACTS) assert.doesNotMatch(keys, new RegExp(`ACT\\.${a}\\(`), `a key runs ${a}`);
  assert.doesNotMatch(keys, /moveReady|toggleEngine|ACT\.ideas/);
  const turn = pageCode(html, 'turnPrimary');
  for (const a of RECORD_ACTS) assert.doesNotMatch(turn, new RegExp(`ACT\\.${a}\\(`), `Enter on Your turn runs ${a}`);
  const primary = pageCode(html, 'primary');
  assert.doesNotMatch(primary, /toggleEngine/, 'Enter on Live switches the engine no more');
  const at = html.indexOf("document.addEventListener('keydown'");
  const handler = html.slice(at, html.indexOf('\n});\n', at));
  assert.doesNotMatch(handler, /toggleEngine/, 'Shift P switches the engine no more');
  assert.doesNotMatch(handler, /k === 'u' \|\| k === 'U'/, 'U undoes nothing');
  assert.match(handler, /a\.id === 'ans-text' \|\| a\.id === 'nothis-text'/, 'the chord sends an answer only from its field');
});

test('page: the engine switch is not in the Live header, asks first and is not offered while a session leads', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const header = pageCode(html, 'renderHeader');
  const live = header.slice(header.indexOf("} else if (s === 'live') {"), header.indexOf("} else if (s === 'rules') {"));
  assert.doesNotMatch(live, /primaryBtn|toggleEngine|Pause|Resume/);
  assert.match(live, /, ''\);$/m, 'the Live header has no tools of its own');
  const toggle = pageCode(html, 'toggleEngine');
  assert.match(toggle, /if \(!engineOffered\(L\)\) return;/);
  assert.match(toggle, /confirmAct\(\{ title: 'Pause the engine\?'/);
  assert.match(toggle, /confirmAct\(\{ title: 'Resume the engine\?'/);
  assert.match(toggle, /yes: 'Pause · ' \+ \(run \? plural\(run, 'agent'\)/, 'its button names how many agents finish');
  assert.match(pageCode(html, 'engineOffered'), /return !sessionLeads\(L\);/);
  assert.match(pageCode(html, 'renderRail'), /\(engineOffered\(L\) \? '<button type="button" class="btn sm" data-act="engine"/);
  assert.match(pageCode(html, 'openMore'), /\(engineOffered\(L\) \? '<button type="button" class="btn sm" data-dlg="eng"/);
  assert.match(pageCode(html, 'palItems'), /engineOffered\(L\) \? \[on \? 'Pause the engine…'/);
});

test('page: weighty acts ask first and name what they touch in numbers on their button', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const acts = pageCode(html, 'ACT');
  const body = (name) => { const at = acts.indexOf(`\n  ${name}: `); assert.ok(at >= 0, `no act ${name}`); const next = acts.slice(at + 1).search(/\n  [a-z'-]+: /); return acts.slice(at, next < 0 ? undefined : at + 1 + next); };
  assert.match(pageCode(html, 'askParkTag'), /confirmAct\([^]*yes: \(parked \? 'Bring back ' : 'Put away '\) \+ plural\(open, 'card'\)/);
  assert.match(pageCode(html, 'askReopenTag'), /confirmAct\([^]*yes: 'Reopen it · ' \+ plural\(info\.total, 'card'\)/);
  assert.match(pageCode(html, 'openCloseTag'), /'Close it · ' \+ info\.done \+ ' of ' \+ plural\(info\.total, 'card'\) \+ ' done/);
  assert.match(body('tickyes'), /confirmAct\([^]*yes: 'Tick ' \+ plural\(n, 'criterion', 'criteria'\) \+ ' of ' \+ tag/);
  assert.match(body('endrule'), /confirmAct\([^]*yes: 'End ' \+ a \+ \(nb \? ' · out of ' \+ plural\(nb, 'open brief'\)/);
  assert.match(body('seenwords'), /confirmAct\([^]*yes: 'Mark ' \+ \[nw \? plural\(nw, 'act'\)/);
  assert.match(body('protok'), /confirmAct\([^]*yes: 'It is fine · ' \+ stays/);
  assert.match(pageCode(html, 'openOverturnDialog'), /const nb = d\.holds \|\| 0;[^]*Overturn ' \+ esc\(label\) \+ ' · ' \+ \(nb \? plural\(nb, 'batch', 'batches'\) \+ ' held' : 'no batch built under it is held'\)/);
  assert.match(pageCode(html, 'openStop'), /const yes = 'Stop the ' \+ a\.role \+ \(n \? ' on ' \+ plural\(n, 'card'\) : ''\);/);
  const ideas = pageCode(html, 'ideasDo');
  assert.match(ideas, /if \(kind === 'accept' && sel\.length === 1\)/, 'one idea is light');
  assert.match(ideas, /yes: accept \? 'Accept ' \+ plural\(sel\.length, word\) \+ ' into Ready' : 'Drop ' \+ plural\(sel\.length, word\)/);
  const confirm = pageCode(html, 'confirmAct');
  assert.match(confirm, /\{ focus: '\[data-k="confirm-no"\]' \}/, 'Cancel takes the focus, so Enter does not confirm');
  assert.match(pageCode(html, 'stIdeas'), /const sel = S\.ideaSel\[it\.id\] \|\| \(S\.ideaSel\[it\.id\] = \[\]\);/, 'nothing is selected at first');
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
  assert.doesNotMatch(pageCode(html, 'ideasDo'), /undo: \{ do: 'unpark', cards: sel \}, text: 'Dropped ' \+ name \+ '\.', undone: 'Undone: ' \+ name \+ ' are back\.'/);
});

test('page: undo stays until the next act or until dismissed; a held decision goes after a spell of quiet and is dropped, not sent, when the page is hidden', () => {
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
  assert.match(acts, /owndone: \(a\) => \{ const n = cno\(a\); const name = cardName\(n\); holdAct\(\{ do: 'tick', card: n \}/, 'Done on an own task has an undo');
  assert.match(acts, /accept: \(a\) => \{ const n = cno\(a\); const name = cardName\(n\); const own = isOwnTask\(n\); holdAct\(\{ do: 'accept', cards: \[n\] \}/, 'Take it has an undo');
  assert.match(acts, /park: \(a\) => \{[^\n]*undo: \{ do: 'unpark', cards: \[n\] \}, text: 'Put away ' \+ name \+ '\.', undone: 'Undone: ' \+ name/, 'the undo says what was done to what');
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
  assert.doesNotMatch(pageCode(html, 'stTerminal'), /'<section class="sec"><h3 class="lbl">In a terminal/, 'commands on an item are folded');
});

test('page: For you is one list, the first item open and the others folded to their question and what waits on them; what was done here today, with its undo, is under Around the board', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(pageCode(html, 'route'), /const scr = ALL_SCREENS\.some\(\(s\) => s\.id === p\[0\]\) \? p\[0\] : 'turn';/, 'the page opens on For you, also when nothing waits');
  const turn = pageCode(html, 'vTurn');
  assert.match(turn, /q\.map\(\(w\) => \(w === it \? '<li class="fi open" data-k="fi-open">' \+ stageHtml\(w\) \+ '<\/li>' : waitRow\(w\)\)\)/);
  assert.doesNotMatch(turn, /standsHtml|doneBlock|ownBlock|outsideBlock|owedBlock|mergesBlock|laterBlock|ctxHtml|sinceLine/, 'nothing but the list is on the screen');
  assert.match(turn, /<h2>Nothing needs you\.<\/h2><a class="btn" href="#\/live" data-k="empty-live">' \+ \(n \? plural\(n, 'agent'\)/, 'the empty state says how many agents work, as a link to Live');
  assert.match(pageCode(html, 'renderHeader'), /hdr\('For you', total \? plural\(total, 'decision'\) \+ ' wait' \+ \(total === 1 \? 's' : ''\) : 'Nothing needs you', '', ''\);/, 'the header says how many decisions wait and nothing more');
  assert.match(pageCode(html, 'aroundHtml'), /mergesBlock\(L\) \+ outsideBlock\(L\) \+ owedBlock\(L\) \+ laterBlock\(L\)[^]*doneBlock\(\)/);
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
  assert.match(pageCode(html, 'doneBlock'), /\(e\.undo \|\| e\.asked\) && !e\.state \? '<button type="button" class="btn sm" data-act="undodone"/, 'Undo shows while it can still be taken back');
});

test('page: on a phone every deciding button says what it does; This is it names what it confirms', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(html, /#app\[data-page\] \.st-acts \.hint \{ order: -1; flex: 1 0 100%;/, 'the line that says what the buttons do shows on a phone');
  assert.doesNotMatch(html, /\.st-acts \.hint \{ display: none; \}/);
  const label = pageHelpers(['plural', 'tickLabel']).tickLabel;
  assert.equal(label({ no: 7, criteria: [{ by: 'owner', text: 'the header reads like paper' }, { by: 'run', text: 'tests' }] }), 'This is it: the header reads like paper');
  assert.equal(label({ no: 7, criteria: [{ by: 'owner', text: 'a' }, { by: 'owner', text: 'b' }] }), 'This is it: 2 criteria of card 7');
  assert.match(pageCode(html, 'stTick'), /ic\('check'\) \+ esc\(tickLabel\(c\)\)/);
});

test('page: Live shows tiles with a title, a plain state and since when; technical details are closed at first and never on a phone; the card sheet folds them too', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const live = pageCode(html, 'vLive');
  const tiles = live.slice(live.indexOf('const tile = '), live.indexOf('const techBtn'));
  assert.doesNotMatch(tiles, /tokens|\.model|agentTags|\.line \|\| 'started'|slot/, 'a tile shows no tokens, model or label');
  assert.match(live, /if \(compact\(\) \|\| !S\.liveTech\) \{ body\.classList\.add\('one', 'tilesonly'\); return agents \+ sheet; \}/);
  assert.match(live, /const techBtn = compact\(\) \? '' :/);
  assert.match(html, /screen: 'turn', turnId: null/);
  assert.doesNotMatch(html, /liveTech: true/, 'closed by default');
  const live2 = pageCode(html, 'renderHeader');
  assert.doesNotMatch(live2.slice(live2.indexOf("} else if (s === 'live') {"), live2.indexOf("} else if (s === 'rules') {")), /slot/, 'the Live header counts no slots');
  const insp = pageCode(html, 'inspector');
  assert.match(insp, /'<div class="insp-b" id="insp-b" data-scroll="insp-' \+ no \+ '">' \+ inspBody\(c, readonly, facts\) \+ '<\/div>' \+ actBar \+ '<\/aside>'/, 'the acts sit at the bottom, away from Close');
  assert.match(insp, /<p class="istate" data-k="insp-state">' \+ esc\(stateLine\(Object\.assign\(\{ no \}, c\)\)\.text\)/);
  const body = pageCode(html, 'inspBody');
  assert.match(body, /h \+= '<details class="tech"' \+ \(open \? ' open' : ''\) \+ '><summary data-k="insp-tech">Technical details/);
  assert.match(body, /' \+ facts \+ t \+ '<\/details>'/);
  assert.match(body, /t \+= inspBatch\(c\) \+ inspHistory\(c\);/);
  for (const k of ['Probes', 'Links', 'Also needed']) assert.match(body, new RegExp(`t \\+= '<section[^']*'?[^\\n]*${k}`), k + ' is folded');
  assert.match(body, /h \+= '<section><span class="lbl">Pictures and exhibits/);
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
  const names = ['plural', 'pad', 'clock', 'now', 'sameDay', 'DONE_MAX', 'esc', 'doneAdd', 'doneAll', 'doneBlock', 'tagInfo', 'askParkTag'];
  const stubs = `const M = () => S.MS; const ic = () => ''; const doneSend = () => {};
    const confirmAct = (o) => { calls.push(['confirm', o.yes, o.title]); S.last = o; };
    const doAct = (b, o) => { calls.push(['act', b.do, b.tag, o.text]); doneAdd(o.text, { do: b.do === 'park' ? 'unpark' : 'park', tag: b.tag }); };`;
  return new Function('S', 'calls', `${stubs}\n${names.map((n) => pageCode(html, n)).join('\n')}\nreturn { ${names.join(', ')} };`)(S, calls);
}

test('Plan puts a card aside for later', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(pageCode(html, 'planRegister'), /data-act="parktag" data-arg="' \+ esc\(tag\) \+ '" data-k="rg-park-' \+ esc\(tag\)/, 'the header of a tag on Plan carries the button that puts it away');
  assert.match(html, /^  parktag: \(a\) => askParkTag\(a\),$/m, 'the button opens the counted question');
  const S = { MS: { tags: [{ tag: 'later', title: 'Later work', declared: true, state: 'open', done: 0, total: 3 }] }, tagData: {}, done: [] };
  const calls = [];
  const h = planTagHarness(html, S, calls);
  h.askParkTag('later');
  assert.deepEqual(calls, [['confirm', 'Put away 3 cards', 'Put away Later work (later)?']], 'one tap asks first and counts the cards; nothing is sent yet');
  S.last.run();
  assert.deepEqual(calls[1], ['act', 'park', 'later', 'Put away the tag later: 3 cards left the board.'], 'the confirmed act puts the tag away');
  S.MS = { tags: [{ tag: 'later', title: 'Later work', declared: true, state: 'parked', done: 0, total: 3 }] };
  S.tagData.later = { data: { tag: { title: 'Later work', declared: true, state: 'open', done: 0, total: 3 } } };
  assert.equal(h.tagInfo('later').state, 'parked', 'the button reads the state the page holds, not a detail read before the act');
  h.askParkTag('later');
  assert.equal(calls[2][1], 'Bring back 3 cards', 'after the act the same button offers to bring the tag back');
});

test('Plan Done today reads tag later', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const S = { MS: { tags: [{ tag: 'later', title: 'Later work', declared: true, state: 'open', done: 0, total: 3 }] }, tagData: {}, done: [] };
  const calls = [];
  const h = planTagHarness(html, S, calls);
  h.askParkTag('later');
  S.last.run();
  const block = h.doneBlock();
  assert.match(block, /data-k="done-today"/, 'the Done here today section is there');
  assert.match(block, /Put away the tag later: 3 cards left the board\./, 'the line of the put-away tag reads tag later');
  assert.match(block, /data-act="undodone"/, 'the line keeps its Undo');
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

function ideasHarness(html) {
  return new Function(`
    const S = { ideaSel: { i: [] }, hideCards: new Set() }; const calls = [];
    const it = { id: 'i', kind: 'ideas', cards: [1, 2, 3, 4] };
    const curItem = () => it; const leaveItem = () => {}; const focusStage = () => {}; const hint = () => {};
    const titleOf = (n) => 'title ' + n; const cardName = (n) => 'card ' + n;
    const holdAct = (b, text, opts) => calls.push({ held: b, text, opts });
    const M = () => ({ cards: { 4: { col: 'considering' } } }); const SENT_WHEN = 'later.';
    const doAct = (body, opts) => calls.push({ body, opts });
    const confirmAct = (o) => calls.push({ ask: o });
    ${['esc', 'plural', 'cap', 'cardsName', 'askBringBack', 'ideasDo', 'askedAgain', 'undoAsk'].map((n) => pageCode(html, n)).join('\n')}
    return { ideasDo, askedAgain, undoAsk, calls, pick: (l) => { S.ideaSel.i = l.slice(); } };`)();
}

test('page: putting several ideas away asks first and counts them, and so does its Undo; one goes at once', () => {
  const h = ideasHarness(fs.readFileSync(PAGE_FILE, 'utf8'));
  h.pick([1, 2, 3, 4]);
  h.ideasDo('park');
  assert.equal(h.calls.length, 1);
  const q = h.calls[0].ask;
  assert.equal(q.title, 'Put away 4 ideas?');
  assert.equal(q.yes, 'Put away 4 ideas');
  for (const n of [1, 2, 3, 4]) assert.match(q.body, new RegExp(`title ${n}`));
  q.run();
  const sent = h.calls[1];
  assert.deepEqual(sent.body, { do: 'park', cards: [1, 2, 3, 4] });
  assert.equal(sent.opts.undo, undefined, 'no one-tap reverse');
  sent.opts.ask();
  assert.equal(h.calls[2].ask.yes, 'Bring back 4 cards');
  assert.equal(h.askedAgain(sent.body), true, 'what was done today asks again too');
  h.undoAsk(sent.body).open();
  assert.equal(h.calls[3].ask.yes, 'Bring back 4 cards');

  h.calls.length = 0;
  h.pick([2]);
  h.ideasDo('park');
  assert.deepEqual(h.calls[0].body, { do: 'park', cards: [2] });
  assert.deepEqual(h.calls[0].opts.undo, { do: 'unpark', cards: [2] });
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

test('page: the owner\'s own task has a plain state everywhere and its sheet says nobody is sent to it', () => {
  const h = pageHelpers(['COLNAME', 'noCriterion']);
  assert.equal(h.COLNAME.owner, 'Your task');
  assert.equal(stateHarness({}).stateLine({ no: 5, column: 'owner', accepted: 'owner' }).text, 'Your task');
  const own = h.noCriterion({ no: 5, column: 'owner' }, false);
  assert.match(own, /yours/);
  assert.doesNotMatch(own, /agent|unshaped|data-act/);
  assert.match(h.noCriterion({ no: 5, column: 'ready' }, false), /A card needs one before an agent takes it\..*data-act="edit" data-arg="5"/);
  assert.doesNotMatch(h.noCriterion({ no: 5, column: 'ready' }, true), /data-act/);
  assert.match(h.noCriterion({ no: 5, column: 'doing' }, false), /An agent took it without one, and a review of its batch judges the work\./);
  assert.match(h.noCriterion({ no: 5, column: 'checking' }, true), /An agent took it without one, and a review of its batch judges the work\./);
  assert.doesNotMatch(h.noCriterion({ no: 5, column: 'doing' }, false), /No agent takes it/);
  assert.doesNotMatch(h.noCriterion({ no: 5, column: 'ready' }, false), /No agent takes it/);
  for (const column of ['done', 'parked', 'dropped']) {
    const text = h.noCriterion({ no: 5, column }, false);
    assert.doesNotMatch(text, /took it/, `${column} card says an agent took it`);
    assert.match(text, /Nobody wrote one for it\./);
  }
  assert.match(pageCode(fs.readFileSync(PAGE_FILE, 'utf8'), 'inspBody'), /: noCriterion\(c, readonly\)\) \+ '<\/section>';/);
});

test('page: one agent finishes, and an undone put-away names the lane it went back to in plain words', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const yes = (n) => new Function('n', `
    const S = { M: { st: { board: { engine: { on: true }, wip: 2 } }, running: Array(n).fill({}), ready: [] } };
    let said; const engineOffered = () => true; const confirmAct = (o) => { said = o.yes; };
    ${['plural', 'toggleEngine'].map((x) => pageCode(html, x)).join('\n')}
    toggleEngine(); return said;`)(n);
  assert.equal(yes(1), 'Pause · 1 agent finishes, nothing new starts');
  assert.equal(yes(2), 'Pause · 2 agents finish, nothing new starts');
  assert.equal(yes(0), 'Pause · nothing new starts');
  const { backWhere } = pageHelpers(['backWhere']);
  assert.equal(backWhere({ col: 'ready', place: 9 }), 'in Ready, place 9');
  assert.equal(backWhere({ col: 'ready', blocked: true }), 'in Ready, waiting for other cards');
  assert.equal(backWhere({ col: 'ready', unshaped: true }), 'in Ready, with no criterion yet');
  assert.equal(backWhere({ col: 'ideas' }), 'in Ideas');
  assert.equal(backWhere({ col: 'considering' }), 'in consideration');
  assert.equal(backWhere({ col: 'owner' }), 'among your tasks');
  assert.equal(backWhere(undefined), 'in its place');
  assert.match(pageCode(html, 'ACT'), /^  park: [^\n]*const back = backWhere\(M\(\)\.cards\[n\]\);[^\n]*undone: 'Undone: ' \+ name \+ ' is back ' \+ back \+ '\.'/m);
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

test('page: the ideas on Your turn offer to be taken into consideration, held with an undo; a card in consideration is left out', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(pageCode(html, 'stIdeas'), /const considerBtn = cons \? '' : '<button type="button" class="btn" data-act="ideasconsider"/);
  assert.match(pageCode(html, 'stIdeas'), /'<\/button>' \+ considerBtn \+ '<button type="button" class="btn" data-act="ideaspark"/);
  assert.match(pageCode(html, 'ACT'), /^  ideasconsider: \(\) => ideasDo\('consider'\),$/m);
  const h = ideasHarness(html);
  h.pick([1, 2, 4]);
  h.ideasDo('consider');
  assert.equal(h.calls.length, 1, 'no question is asked');
  assert.deepEqual(h.calls[0].held, { do: 'consider', cards: [1, 2] });
  assert.deepEqual(h.calls[0].opts.hideCard, [1, 2]);
  assert.match(h.calls[0].text, /into consideration\. Recorded later\.$/);
  assert.match(h.calls[0].opts.undone, /stay in Ideas$/);
});

test('page: a held act can hide several cards at once', () => {
  const h = pageHelpers(['cardsOfHeld']);
  assert.deepEqual(h.cardsOfHeld({ hideCard: null }), []);
  assert.deepEqual(h.cardsOfHeld({ hideCard: 3 }), [3]);
  assert.deepEqual(h.cardsOfHeld({ hideCard: [3, 4] }), [3, 4]);
});

function sheetHarness(html, mode) {
  return new Function('mode', `
    const S = { card: {}, mode, inspTab: '', inspTech: false };
    const M = () => ({ cards: {}, ready: [] }); const queue = () => []; const ic = () => '';
    const critList = () => ''; const noCriterion = () => ''; const inspBatch = () => ''; const inspHistory = () => ''; const mdHtml = () => ''; const stateLine = () => ({ text: '' }); const viaWord = () => ''; const tc = () => '';
    const prLink = (url) => (url ? 'Open pull request' : '');
    ${['esc', 'COLNAME', 'compact', 'inspBody', 'inspector'].map((n) => pageCode(html, n)).join('\n')}
    return { S, inspBody, inspector };`)(mode);
}
const doingCard = { class: 'standard', kind: 'task', column: 'doing', title: 't', batch: { agents: [{ label: 'A1', role: 'worker' }] } };

test('page: the sheet of a card in work offers watching its worker on every screen size', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  for (const [mode, offered] of [['wide', true], ['phone', true]]) {
    const h = sheetHarness(html, mode);
    h.S.card[1] = { data: doingCard };
    for (const readonly of [false, true]) assert.equal(h.inspector(1, 'sheet', readonly).includes('data-act="openagent"'), offered, `${mode} ${readonly}`);
  }
});

test('page: the sheet of the owner\'s own task does not say it is in Ready', () => {
  const h = sheetHarness(fs.readFileSync(PAGE_FILE, 'utf8'), 'wide');
  const card = { class: 'standard', kind: 'task', why: 'w', accepted: 'owner' };
  assert.match(h.inspBody({ ...card, column: 'ready' }, false, ''), /In Ready by: you/);
  for (const column of ['doing', 'checking', 'done', 'parked']) {
    const sheet = h.inspBody({ ...card, column }, false, '');
    assert.match(sheet, /Let into Ready by: you/, column);
    assert.doesNotMatch(sheet, /In Ready by/, column);
  }
  assert.doesNotMatch(h.inspBody({ ...card, column: 'owner', for: 'owner' }, false, ''), /Ready by/);
  assert.doesNotMatch(h.inspBody({ ...card, column: 'done', for: 'owner' }, false, ''), /Ready by/);
});

test('page: dropping several ideas leaves an Undo in what was done today, which asks before it brings them back', () => {
  const h = ideasHarness(fs.readFileSync(PAGE_FILE, 'utf8'));
  h.pick([1, 2]);
  h.ideasDo('drop');
  h.calls[0].ask.run();
  const sent = h.calls[1];
  assert.deepEqual(sent.body, { do: 'drop', cards: [1, 2] });
  assert.equal(h.askedAgain(sent.body), true);
  h.undoAsk(sent.body).open();
  assert.equal(h.calls[2].ask.yes, 'Bring back 2 cards');
  assert.equal(h.askedAgain({ do: 'drop', cards: [1] }), false, 'one dropped card has its own one-tap undo');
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
  for (const name of ['cardBtn', 'inspector', 'vLive', 'palItems']) assert.match(pageCode(html, name), /stateLine\(|stateHtml\(|lineOf\(/, `${name} words the state with the one function`);
  assert.doesNotMatch(html, /Nothing cut from it yet/);
});

test('page: a Live tile of a running reviewer or lead says what the agent does, not where its cards stand', () => {
  const live = pageCode(fs.readFileSync(PAGE_FILE, 'utf8'), 'vLive');
  assert.match(live, /const on = a\.role === 'reviewer' \|\| a\.role === 'lead' \? \{ level: 'pending', text: RUN_WORD\[a\.role\] \} : lineOf\(a\.cards, RUN_WORD\[a\.role\] \|\| 'At work'\);/);
});

test('page: the state sent to the page carries what a pull request to merge needs to be named and opened', () => {
  const views = fs.readFileSync(new URL('../lib/views.mjs', import.meta.url), 'utf8');
  assert.match(views, /kind === 'merge' \? \{ url, base, look, lookParts: seen, say \} : \{\}/);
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

test('page: dropping one card asks first; the first card of Ready offers no move up', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const one = ideasHarness(html);
  one.pick([2]);
  one.ideasDo('drop');
  assert.equal(one.calls.length, 1);
  assert.equal(one.calls[0].ask.yes, 'Drop 1 idea');
  one.calls[0].ask.run();
  assert.deepEqual(one.calls[1].body, { do: 'drop', cards: [2] });
  assert.deepEqual(one.calls[1].opts.undo, { do: 'unpark', cards: [2] });
  assert.match(pageCode(html, 'ACT'), /^  dropcard: \(a\) => askDrop\(cno\(a\)\),$/m);
  assert.match(pageCode(html, 'askDrop'), /^  confirmAct\(/m);
  assert.match(pageCode(html, 'inspector'), /\.filter\(\(a\) => \(a\[0\] === 'movedown' \? base\.place < readyNos\(\)\.length : base\.place > 1\)\)/, 'the first card offers no move up and the last no move down');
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
