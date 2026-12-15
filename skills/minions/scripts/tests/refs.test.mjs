import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, beforeTracing } from './helpers.mjs';

const PLAIN = 'The owner would file the same ticket twice.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a card carries several references from add, edit and a list; one with no system or no key is refused and records nothing', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'export', '--c', '[see] ok', '--ref', 'jira:ABC-12', '--ref', 'Meet:2026-12-01 planning', '--ref', 'jira:ABC-12', '--words', 'w']);
  assert.deepEqual(e.json(['show', '1']).refs, ['jira:ABC-12', 'meet:2026-12-01 planning']);
  assert.match(e.ok(['show', '1']), /^refs: jira:ABC-12 meet:2026-12-01 planning$/m);

  const before = e.events().length;
  for (const [bad, why] of [['ABC-12', /"ABC-12" has no system/], ['jira:', /"jira:" has no key/], [':ABC-12', /":ABC-12" has no system/], ['two words:x', /a system is one word/]]) {
    const r = e.run(['add', 'bad', '--plain', PLAIN, '--ref', bad]);
    assert.equal(r.code, 1, bad);
    assert.match(r.err, why);
    assert.match(r.err, /nothing is recorded/);
  }
  const list = JSON.stringify([{ title: 'fine', plain: PLAIN, refs: ['jira:ABC-13'] }, { title: 'broken', plain: PLAIN, ref: 'jira' }]);
  assert.equal(e.run(['add', '-'], { input: list }).code, 1);
  assert.equal(e.run(['edit', '1', '--ref', 'nokey:']).code, 1);
  assert.equal(e.events().length, before);

  e.ok(['add', '-'], { input: JSON.stringify({ defaults: { refs: ['jira:ABC-13'] }, cards: [{ title: 'a', plain: PLAIN }, { title: 'b', plain: PLAIN, ref: 'mail:42' }] }) });
  assert.deepEqual(e.json(['show', '2']).refs, ['jira:ABC-13']);
  assert.deepEqual(e.json(['show', '3']).refs, ['mail:42']);

  e.ok(['edit', '2', '--ref', 'jira:ABC-13', '--ref', 'jira:ABC-12']);
  assert.deepEqual(e.json(['show', '2']).refs, ['jira:ABC-13', 'jira:ABC-12']);
  const drop = e.run(['edit', '3', '--ref', '']);
  assert.equal(drop.code, 1);
  assert.match(drop.err, /--replace-ref/);
  assert.match(drop.err, /nothing is recorded/);
  assert.deepEqual(e.json(['show', '3']).refs, ['mail:42']);
  e.ok(['edit', '3', '--replace-ref', '']);
  assert.deepEqual(e.json(['show', '3']).refs, []);
}));

test('edit --ref adds a reference and keeps the others; --unref takes one away alone; --replace-ref sets the whole list', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--ref', 'jira:A-2', '--words', 'w']);
  e.ok(['edit', '1', '--ref', 'jira:A-3']);
  assert.deepEqual(e.json(['show', '1']).refs, ['jira:A-1', 'jira:A-2', 'jira:A-3']);
  e.ok(['edit', '1', '--unref', 'JIRA:A-2']);
  assert.deepEqual(e.json(['show', '1']).refs, ['jira:A-1', 'jira:A-3']);
  const absent = e.run(['edit', '1', '--unref', 'jira:A-9']);
  assert.equal(absent.code, 1);
  assert.match(absent.err, /does not hold jira:A-9/);
  const both = e.run(['edit', '1', '--ref', 'jira:A-4', '--replace-ref', 'jira:A-5']);
  assert.equal(both.code, 1);
  assert.deepEqual(e.json(['show', '1']).refs, ['jira:A-1', 'jira:A-3']);
  e.ok(['edit', '1', '--replace-ref', 'jira:B-1', '--replace-ref', 'meet:x']);
  assert.deepEqual(e.json(['show', '1']).refs, ['jira:B-1', 'meet:x']);
  const empty = e.run(['edit', '1', '--ref', '']);
  assert.equal(empty.code, 1);
  assert.match(empty.err, /--replace-ref/);
  assert.match(empty.err, /--unref/);
  assert.deepEqual(e.json(['show', '1']).refs, ['jira:B-1', 'meet:x']);
  e.ok(['edit', '1', '--replace-ref', '']);
  assert.deepEqual(e.json(['show', '1']).refs, []);
}));

test('show ref and list refs give the cards by column and where the whole stands, as text and as JSON', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'one', '--c', '[see] ok', '--ref', 'jira:A-1', '--ref', 'jira:A-2', '--words', 'w']);
  e.ok(['add', 'two', '--plain', PLAIN, '--ref', 'jira:A-1']);
  e.ok(['add', 'three', '--plain', PLAIN, '--ref', 'jira:A-3', '--kind', 'idea']);
  e.ok(['add', 'four', '--c', '[see] ok', '--ref', 'jira:A-4', '--words', 'w']);
  e.ok(['drop', '4', '--why', 'not ours', '--words', 'not ours']);

  assert.deepEqual(e.ok(['show', 'ref', 'jira:A-1']).trimEnd().split('\n'), [
    'jira:A-1 · in work · 2 cards: 1 ideas · 1 ready',
    'ideas:',
    '  2 · two',
    'ready:',
    '  1 · one',
  ]);
  const j = e.json(['show', 'ref', 'JIRA:A-1']);
  assert.equal(j.ref, 'jira:A-1');
  assert.equal(j.system, 'jira');
  assert.equal(j.key, 'A-1');
  assert.equal(j.stand, 'in work');
  assert.equal(j.columns.ideas, 1);
  assert.equal(j.columns.ready, 1);
  assert.deepEqual(j.cards.map((c) => [c.no, c.column]), [[1, 'ready'], [2, 'ideas']]);

  assert.match(e.ok(['show', 'ref', 'jira:A-3']), /^jira:A-3 · nothing accepted · 1 card: 1 ideas$/m);
  assert.match(e.ok(['show', 'ref', 'jira:A-4']), /^jira:A-4 · all dropped · 1 card: 1 dropped$/m);
  assert.match(e.ok(['show', 'ref', 'jira:none']), /^jira:none · no card carries it$/m);
  assert.equal(e.run(['show', 'ref', 'nothing']).code, 1);

  e.ok(['done', '1', '--note', 'shipped']);
  e.ok(['see', '1', '--note', 'looked', '--by', 'r1']);
  assert.match(e.ok(['show', 'ref', 'jira:A-2']), /^jira:A-2 · all done · 1 card: 1 done$/m);

  assert.deepEqual(e.ok(['list', 'refs']).trimEnd().split('\n'), [
    'jira:A-1 · in work · 2 cards: 1 ideas · 1 done',
    'jira:A-2 · all done · 1 card: 1 done',
    'jira:A-3 · nothing accepted · 1 card: 1 ideas',
    'jira:A-4 · all dropped · 1 card: 1 dropped',
  ]);
  const refs = e.json(['list', 'refs']).refs;
  assert.deepEqual(refs.map((r) => [r.ref, r.stand, r.cards]), [['jira:A-1', 'in work', [1, 2]], ['jira:A-2', 'all done', [1]], ['jira:A-3', 'nothing accepted', [3]], ['jira:A-4', 'all dropped', [4]]]);
}));

test('filed --ref answers a pass what is filed already; add --once refuses a second card with the same reference and title in any column', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.deepEqual(e.ok(['filed', '--ref', 'jira:A-1']).trimEnd(), 'jira:A-1: none filed');
  e.ok(['add', 'Export the list', '--plain', PLAIN, '--ref', 'jira:A-1', '--once']);
  e.ok(['add', 'Import the list', '--plain', PLAIN, '--ref', 'jira:A-1', '--once']);
  e.ok(['drop', '1', '--why', 'not now']);
  assert.deepEqual(e.ok(['filed', '--ref', 'jira:A-1', '--ref', 'jira:B-9']).trimEnd().split('\n'), [
    'jira:A-1: filed as 1 (dropped) "Export the list", 2 (ideas) "Import the list"',
    'jira:B-9: none filed',
  ]);
  assert.deepEqual(e.json(['filed', '--ref', 'jira:A-1']), { refs: [{ ref: 'jira:A-1', cards: [{ no: 1, title: 'Export the list', column: 'dropped' }, { no: 2, title: 'Import the list', column: 'ideas' }] }] });

  const before = e.events().length;
  const again = e.run(['add', 'export the list.', '--plain', PLAIN, '--ref', 'jira:A-1', '--once']);
  assert.equal(again.code, 1);
  assert.match(again.err, /card 1 \(dropped\) carries jira:A-1 with this title already: "Export the list"; nothing is filed/);
  const list = JSON.stringify({ defaults: { once: true }, cards: [{ title: 'New one', plain: PLAIN, refs: ['jira:A-7'] }, { title: 'Import the list', plain: PLAIN, refs: ['mail:1', 'jira:A-1'] }] });
  assert.match(e.run(['add', '-'], { input: list }).err, /card 2 \(ideas\) carries jira:A-1/);
  const twice = JSON.stringify([{ title: 'Same', plain: PLAIN, refs: ['jira:A-8'], once: true }, { title: 'same', plain: PLAIN, refs: ['jira:A-8'], once: true }]);
  assert.match(e.run(['add', '-'], { input: twice }).err, /the list holds the title "same" with jira:A-8 twice/);
  assert.equal(e.events().length, before);

  e.ok(['add', 'Export the list', '--plain', PLAIN, '--ref', 'jira:A-2', '--once']);
  e.ok(['add', 'Export the list', '--plain', PLAIN, '--ref', 'jira:A-1', '--again']);
  assert.equal(e.json(['filed', '--ref', 'jira:A-1']).refs[0].cards.length, 3);
}));

test('a rule that accepts ref:<system> lets cards about that system into Ready, and nothing else', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.equal(e.run(['decide', 'tracker', '--accepts', 'ticket:jira', '--words', 'w']).code, 1);
  e.ok(['decide', 'the tracker cards go in', '--scope', 'lead', '--accepts', 'ref:jira kind:task', '--words', 'let the tracker in']);
  e.ok(['add', 'the product', '--kind', 'requirement', '--plain', 'The product works.', '--words', 'w']);
  e.ok(['add', 'the tracker is read', '--kind', 'requirement', '--from', '1', '--plain', PLAIN, '--c', '[see] the tracker is read', '--words', 'w']);
  assert.match(e.ok(['add', 'from jira', '--plain', PLAIN, '--ref', 'Jira:X-1', '--from', '2']), /^3 ready \(rule D1\)/m);
  assert.match(e.ok(['add', 'from mail', '--plain', PLAIN, '--ref', 'mail:X-1', '--from', '2']), /^4 ideas/m);
  assert.match(e.ok(['add', 'no reference', '--plain', PLAIN, '--from', '2']), /^5 ideas/m);
  assert.match(e.ok(['add', 'a jira idea', '--plain', PLAIN, '--ref', 'jira:X-2', '--kind', 'idea', '--from', '2']), /^6 ideas/m);
  e.ok(['edit', '4', '--ref', 'jira:X-3']);
  assert.equal(e.json(['show', '4']).column, 'ideas');
}));

test('a found entry of a report carries references; a record written before references reads with none', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'page', '--c', '[see] looks right', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'x.txt'), 'x');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: page');
  const bad = JSON.stringify({ cards: { 1: { state: 'done', proof: 'x.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'odd', plain: PLAIN, refs: ['nosystem'] }] });
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: bad });
  assert.equal(r.code, 1);
  assert.match(r.err, /found entry 1: "nosystem" has no system/);
  const good = JSON.stringify({ cards: { 1: { state: 'done', proof: 'x.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'odd', plain: PLAIN, kind: 'idea', refs: ['jira:Q-1', 'meet:standup'] }] });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: good });
  assert.deepEqual(e.json(['show', '2']).refs, ['jira:Q-1', 'meet:standup']);

  const file = path.join(e.dir, '.minions', 'events', fs.readdirSync(path.join(e.dir, '.minions', 'events'))[0]);
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const last = lines[lines.length - 1];
  const old = { id: `${last.id.split('.')[0]}.${Number(last.id.split('.')[1]) + 1}`, n: last.n + 1, at: last.at, by: 'owner', words: 'old', do: 'card.add', no: 3, title: 'from an older tool', criteria: [], tags: [], after: [], caused_by: [], rank: 3 };
  fs.appendFileSync(file, JSON.stringify(old) + '\n');
  assert.deepEqual(e.json(['show', '3']).refs, []);
  assert.match(e.ok(['list', 'refs']), /^jira:Q-1 · nothing accepted · 1 card: 1 ideas$/m);
  const board = e.json(['board']);
  assert.ok(board.columns.ready.every((c) => Array.isArray(c.refs)));
}));

test('a card in consideration is counted and listed under its reference', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'an idea', '--kind', 'idea', '--ref', 'jira:A-1', '--plain', PLAIN]);
  e.ok(['consider', '1', '--note', 'analysing it']);
  assert.deepEqual(e.ok(['show', 'ref', 'jira:A-1']).trimEnd().split('\n'), ['jira:A-1 · nothing accepted · 1 card: 1 considering', 'considering:', '  1 · an idea']);
  assert.equal(e.json(['show', 'ref', 'jira:A-1']).columns.considering, 1);
}));

test('show of a decision names the cards it let in, also after it is taken back', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  beforeTracing(e);
  e.ok(['decide', 'the tracker cards go in', '--scope', 'lead', '--accepts', 'ref:jira', '--words', 'let the tracker in']);
  e.ok(['add', 'the product', '--kind', 'requirement', '--plain', 'The product works.', '--words', 'w']);
  e.ok(['add', 'the tracker is read', '--kind', 'requirement', '--from', '1', '--plain', 'The tracker is read.', '--c', '[see] the tracker is read', '--words', 'w']);
  e.ok(['add', 'first from the tracker', '--c', '[see] ok', '--ref', 'jira:ABC-1', '--plain', 'A total can be off by one cent.', '--from', '2', '--by', 'jira-pass']);
  e.ok(['add', 'his own', '--c', '[see] ok', '--ref', 'jira:ABC-2', '--from', '2', '--words', 'w']);
  assert.match(e.ok(['show', 'D1']), /^let in 1 card:\n  3 · first from the tracker.* \(ready\)$/m);
  e.ok(['decide', 'the tracker cards wait again', '--scope', 'lead', '--replaces', 'D1', '--words', 'stop']);
  assert.match(e.ok(['show', 'D1']), /^let in 1 card:\n  3 · first from the tracker/m);
  assert.doesNotMatch(e.ok(['show', 'D2']), /let in/);
  assert.deepEqual(e.json(['show', 'D1']).letIn.map((c) => c.no), [3]);
}));
