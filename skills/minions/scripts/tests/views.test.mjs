import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, parts, probeScript, beforeTracing } from './helpers.mjs';

const column = (e, no) => e.json(['show', String(no)]).column;

test('putting a tag away counts the cards it puts away: a dropped card is not one', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'a', '--tag', 'feature:x', '--c', '[see] ok', '--area', 'x', '--words', 'w']);
  e.ok(['add', 'b', '--tag', 'feature:x', '--c', '[see] ok', '--area', 'x', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--title', 'x', '--words', 'w']);
  e.ok(['drop', '1', '--why', 'not wanted', '--words', 'w']);
  assert.match(e.ok(['tag', 'feature:x', '--park', '--why', 'later', '--words', 'later']), /^tag feature:x parked: 1 card put away$/m);
}));

test('series: progress counts, parking hides cards from Ready and proposals, an agent cannot close a declared series', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  for (const t of ['a', 'b', 'c']) e.ok(['add', t, '--tag', 'rel', '--c', '[see] ok', '--area', 'x', '--words', 'w']);
  e.ok(['add', '--tag', 'work', 'other', '--c', '[see] ok', '--area', 'y', '--words', 'w']);
  e.ok(['add', 'old', '--tag', 'rel', '--done', '--words', 'w']);
  assert.match(e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships']), /tag rel declared: 1\/4 done/);
  assert.deepEqual([e.events().at(-1).by, e.events().at(-1).words], ['lead', undefined], 'the console declares a series without his words');
  e.ok(['set', 'engine.tags', 'rel work', '--words', 'the work is on']);
  assert.match(e.ok(['next']), /^tags: rel 1\/4$/m);
  assert.match(e.ok(['next']), /dispatch 1 2 3/);
  assert.match(e.ok(['tag', 'rel', '--park', '--why', 'later', '--words', 'later']), /parked: 3 cards put away/);
  assert.equal(column(e, 1), 'parked');
  assert.equal(column(e, 5), 'done');
  const n = e.ok(['next']);
  assert.doesNotMatch(n, /dispatch 1/);
  assert.match(n, /dispatch 4/);
  e.ok(['tag', 'rel', '--unpark', '--words', 'back']);
  assert.equal(column(e, 1), 'ready');
  const r = e.run(['tag', 'rel', '--close', '--by', 'agentA']);
  assert.equal(r.code, 1);
  assert.match(r.err, /closing the tag rel is the console's: this call comes from agentA/);
  e.ok(['drop', '1-3', '--why', 'the release ships without them', '--words', 'w']);
  e.ok(['tag', 'rel', '--close', '--words', 'done with it']);
}));

test('next proposes batches by area and respects after, wip, batch.max, unshaped and parked cards; next --check', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  assert.equal(e.run(['next', '--check']).code, 3);
  e.ok(['set', 'batch.max', '2']);
  e.ok(['set', 'wip', '2']);
  const cards = [
    { plain: 'The owner would lose time.', title: 'ui 1', area: 'ui', c: ['[see] a'] }, { plain: 'The owner would lose time.', title: 'ui 2', area: 'ui', c: ['[see] a'] }, { plain: 'The owner would lose time.', title: 'ui 3', area: 'ui', c: ['[see] a'] },
    { plain: 'The owner would lose time.', title: 'api 1', area: 'api', c: ['[see] a'] }, { plain: 'The owner would lose time.', title: 'api 2', area: 'api', c: ['[see] a'], after: [4] },
    { plain: 'The owner would lose time.', title: 'no shape', area: 'db' }, { plain: 'The owner would lose time.', title: 'deferred', area: 'db', c: ['[see] a'] },
    { plain: 'The owner would lose time.', title: 'loose 1', c: ['[see] a'] }, { plain: 'The owner would lose time.', title: 'crit', area: 'ui', c: ['[see] a'], class: 'critical' }, { plain: 'The owner would lose time.', title: 'crit sec', area: 'sec', c: ['[see] a'], class: 'critical' }, { plain: 'The owner would lose time.', title: 'sec plain', area: 'sec', c: ['[see] a'] },
  ];
  const f = path.join(e.base, 'c.json');
  fs.writeFileSync(f, JSON.stringify(cards.map((c) => ({ ...c, tags: ['work'] }))));
  e.ok(['add', '--file', f, '--words', 'all of them']);
  e.ok(['set', 'engine.tags', 'work', '--words', 'the work is on']);
  e.ok(['defer', '7', '--why', 'later', '--words', 'later']);
  const out = e.ok(['next']);
  assert.match(out, /1 ready card has no criterion and waits for the lead, who writes what done means: 6/);
  assert.match(out, /2 ready cards in area ui +→ minions dispatch 1 2$/m);
  assert.match(out, /1 ready card in area api +→ minions dispatch 4$/m);
  assert.doesNotMatch(out, /dispatch 3\b/);
  assert.doesNotMatch(out, /dispatch 8\b/);
  assert.equal(e.run(['next', '--check']).code, 0);
  e.ok(['set', 'wip', '9']);
  const out2 = e.ok(['next']);
  assert.match(out2, /1 ready card in area api +→ minions dispatch 4$/m);
  assert.doesNotMatch(out2, /dispatch [^\n]*\b5\b/);
  assert.doesNotMatch(out2, /dispatch 3\b/);
  assert.doesNotMatch(out2, /dispatch 9\b/);
  assert.match(out2, /1 ready card \(critical\) in area sec +→ minions dispatch 10$/m);
  assert.match(out2, /no area: collisions are not checked +→ minions dispatch 8$/m);
}));

test('loose input: card lists, tag selectors, missing markers, read as, try with the caller values', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--check', 'fast=node -v']);
  beforeTracing(e);
  const r = e.ok(['add', 'x', '--c', 'it works', '--c', '[see] it looks right', '--words', 'w']);
  assert.match(r, /^read as: "it works" as \[run\]: it has no marker$/m);
  e.ok(['tag', 'grp', '--title', 'Group', '--words', 'w']);
  for (const t of ['b', 'c', 'd', 'e']) e.ok(['add', '--plain', 'The owner would lose time.', t, '--tag', 'grp']);
  assert.match(e.ok(['accept', '2-4', '--words', 'ok']), /^read as: cards 2 3 4$/m);
  assert.match(e.ok(['defer', '#2,3', '--why', 'x', '--words', 'x']), /2 3 deferred/);
  assert.match(e.ok(['reopen', '2', '3', '--words', 'back']), /2 3 reopened/);
  assert.match(e.ok(['accept', 'tag:grp', '--words', 'ok']), /read as: cards 5\naccepted 5: ready/);
  const bad = e.run(['tick', '1', '1']);
  assert.match(bad.err, /try: minions tick 1 1 --words "<the owner's exact words>"/);
  const bad2 = e.run(['add', 'y', '--class', 'huge', '--plain', 'The owner would lose time.']);
  assert.equal(bad2.code, 1);
  assert.match(bad2.err, /class is routine, standard or critical, got huge\ntry: minions add y --class huge/);
  assert.equal(e.run(['show', 'q9']).code, 1);
  assert.match(e.ok(['show', 'd1'].slice(0, 1).concat(['1'])), /1 · x/);
}));

test('a plain folder: cards, decisions, questions, done, see, tick work; dispatch without --here works a card in the folder and its report finishes it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'plain goal', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'write notes', '--c', '[see] readable', '--c', '[owner] I like them', '--words', 'w']);
  e.ok(['add', 'second', '--c', '[see] ok', '--words', 'w']);
  e.ok(['decide', 'keep it short', '--scope', 'all']);
  e.ok(['ask', 'which tone?', ...parts({ meanwhile: 'plain' })]);
  assert.match(e.ok(['done', '1', '--note', 'written']), /1 checking \(\[see\] needs someone else to look, \[owner\] tick 2\)/);
  e.ok(['see', '1', '--note', 'read it', '--by', 'r1']);
  assert.deepEqual(e.json(['owner']).waiting.map((w) => w.label), ['Q1']);
  assert.match(e.ok(['next']), /^\d\. card 1 waits for the owner's tick on 1 criterion: settle it, or write it up for the owner → minions ask .* --nothing-waits --card 1 \[--look <card>\/<exhibit>\]$/m);
  assert.match(e.ok(['tick', '1', '--words', 'nice']), /1 done/);
  assert.equal(column(e, 1), 'done');
  const d = e.ok(['dispatch', '2']);
  assert.ok(d.includes(`B1 open: cards 2 · worker w1 · ${fs.realpathSync(e.dir)}`), d);
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'see the file']), /^B1 finished by its report in .*: nothing lands · cards 2 done$/m);
}));

test('views: show, list, owner, health, stats, board text and json, move and edit', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  for (const t of ['a', 'b', 'c']) e.ok(['add', t, '--c', '[see] ok', '--area', 'z', '--words', 'w']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'idea one', '--kind', 'idea']);
  assert.match(e.ok(['move', '3', '--top']), /3 is 1 of 3 in ready/);
  assert.match(e.ok(['move', '1', '--after', '2']), /1 is 3 of 3 in ready/);
  assert.match(e.ok(['edit', '2', '--class', 'critical', '--title', 'B card']), /2 edited: title, class/);
  const list = e.json(['list', 'cards', '--column', 'ready']).cards.map((c) => c.no);
  assert.deepEqual(list, [3, 2, 1]);
  const bj = e.json(['board']);
  for (const k of ['n', 'at', 'board', 'tags', 'columns', 'waiting', 'settle', 'agents', 'health', 'words', 'feed']) assert.ok(k in bj, k);
  assert.deepEqual(Object.keys(bj.columns), ['ideas', 'considering', 'ready', 'doing', 'carried', 'checking', 'done', 'parked']);
  assert.equal(bj.columns.ideas[0].no, 4);
  assert.deepEqual(Object.keys(bj.columns.ready[0]), ['no', 'title', 'class', 'kind', 'area', 'repo', 'tags', 'refs', 'by', 'blocked', 'unshaped', 'outside', 'evidence', 'links', 'place']);
  assert.equal(bj.columns.ready[0].outside, true);
  assert.deepEqual(bj.waiting.map((w) => [w.kind, w.label]), [['idea', '4']]);
  assert.deepEqual(bj.settle.map((x) => [x.kind, x.cards]), []);
  assert.match(e.ok(['board']), /READY \(3\)/);
  assert.match(e.ok(['owner']), /^1\. 4 {3}→ minions accept 4 --words "…"\n {3}A new idea, not agreed yet: The owner would lose time\.$/m);
  assert.match(e.ok(['health']), /side work: 0 commits/);
  assert.ok(e.json(['stats']).cards.columns.ready === 3);
  assert.match(e.ok(['list', 'decisions']), /no decisions/);
  const fail = probeScript(e, 'f.mjs', 'process.exit(1)');
  e.ok(['probe', '1', fail]);
  assert.match(e.ok(['list', 'probes']), /P1 card 1 · last red \(R1\)/);
}));

test('the state the Health screen reads lists what was recorded in the owner\'s name and the rulings made without asking him', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'a card', '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  e.ok(['decide', 'dates stay as written', '--scope', 'card:1']);
  e.ok(['decide', 'keep it short', '--scope', 'all', '--words', 'short']);
  const st = e.json(['board']);
  assert.deepEqual(st.words.map((w) => w.words), ['short', 'w', 'go']);
  assert.deepEqual(st.decided.map((d) => [d.label, d.by, d.text]), [['D1', 'lead', 'dates stay as written']]);
}));

test('the state the Health screen reads gives the last 50 events as plain lines, the newest first', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  for (let i = 1; i <= 60; i++) e.ok(['add', `card ${i}`, '--c', '[see] it works', '--area', 'a', '--words', 'w']);
  const feed = e.json(['board']).feed;
  assert.equal(feed.length, 50);
  assert.match(feed[0].text, /filed 60: card 60$/);
  assert.match(feed[49].text, /filed 11: card 11$/);
  assert.ok(feed.every((f) => typeof f.text === 'string' && !f.text.includes('\n')));
}));
