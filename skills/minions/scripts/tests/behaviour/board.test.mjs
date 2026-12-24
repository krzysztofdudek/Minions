import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, parts, probeScript } from '../board.mjs';

test('his acts are refused without his words and recorded with them; the acts of the console are refused to any caller but the session that leads the board', withEnv({}, (e) => {
  e.board('g');
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  const agent = (title, ...flags) => e.ok(['add', '--plain', 'The owner would lose time.', title, '--result', 'record', ...flags]);
  agent('a card');
  // the console accepts a card of the product that waits, never a matter
  const leaf = e.leaf('the product works', '[see] it works');
  const waiting = String(e.ok(['add', '--under', `${leaf}.1`]).match(/^(\d+) /m)[1]);
  const cases = [
    [['goal', 'other']],
    [['tick', '1']],
    [['return', '1']],
    [['close']],
    [['mode', 'fast']], [['set', 'review.critical', 'none']], [['set', 'runner.worker.cmd', 'x']], [['set', 'budget.agents.day', '4']],
    [['set', 'checks.fast.cmd', 'node -e 0']], [['set', 'land.size', '2']], [['set', 'models.worker.standard', 'any']],
  ];
  for (const [args] of cases) {
    const r = e.run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /it needs his exact words\ntry: .*--words "<the owner's exact words>"/, args.join(' '));
  }
  const consoleCases = [
    ['tag', 'rel', '--c', '[owner] it ships'], ['accept', waiting], ['engine', 'on'], ['tag', 'rel', '--park'],
  ];
  const wrote = e.wrote(() => {
    for (const args of consoleCases) {
      const r = e.run([...args, '--by', 'agentA']);
      assert.equal(r.code, 1, `${args.join(' ')}\n${r.all}`);
      assert.match(r.err, /is the console's: this call comes from agentA, not the session that leads the board; nothing is recorded/, args.join(' '));
    }
  });
  assert.equal(wrote, false);
  assert.equal(e.run(['seen', '--words', 'seen']).code, 2);
  const other = path.join(e.base, 'other');
  fs.mkdirSync(other);
  const init = e.run(['init', 'a goal of an agent'], { cwd: other });
  assert.equal(init.code, 1);
  assert.match(init.err, /starting a board is the owner's/);
  assert.ok(!fs.existsSync(path.join(other, '.minions')));
  e.ok(['set', 'wip', '2']);
  e.ok(['decide', 'never push', '--scope', 'lead', '--words', 'nie pushuj']);
  assert.equal(e.run(['decide', 'push is fine', '--by', 'agentA']).code, 1);
  e.ok(['decide', 'push is fine', '--replaces', 'D1', '--scope', 'lead', '--words', 'ok push']);
  agent('with probe', '--kind', 'defect', '--probe', fail);
  assert.equal(e.run(['probe', 'retire', 'P1', '--why', 'x', '--by', 'agentA']).code, 1);
  e.ok(['probe', 'retire', 'P1', '--why', 'x']);
  e.ok(['goal', 'other', '--words', 'zmien cel']);
  // filed lists what is recorded in the owner's name, so a sentence it gives is his
  const g = e.json(['filed', '--all']).sentences.find((x) => x.words === 'zmien cel');
  assert.deepEqual([g.also, g.via], [['goal: other'], 'lead']);
  assert.match(e.ok(['next']), /^Minions · other$/m);
  const eng = e.run(['engine', 'on', '--words', 'go']);
  assert.match(eng.err, /needs a worker runner\ntry: minions runner preset/);
}));

test('questions: a default holds nothing, blocks holds exactly those cards, an answer closes it', withEnv({}, (e) => {
  e.board('g');
  for (const t of ['a', 'b', 'c']) e.matter(t, ['--c', '[see] looks right']);
  assert.match(e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ meanwhile: 'blue' })]), /Q1 asked to the owner: holds nothing; meanwhile: blue/);
  assert.equal(e.json(['show', '1']).blocked, false);
  assert.match(e.ok(['ask', 'which size?', ...parts({ blocks: '1,2' })]), /holds cards 1 2/);
  assert.equal(e.json(['show', '1']).blocked, true);
  assert.equal(e.json(['show', '2']).blocked, true);
  assert.equal(e.json(['show', '3']).blocked, false);
  assert.equal(e.run(['answer', 'Q2', 'large']).code, 1);
  assert.match(e.ok(['answer', 'Q2', 'large', '--read', 'rule', '--words', 'large']), /Q2 answered: “large” · recorded as D1 · cards 1 2 free/);
  assert.equal(e.json(['show', '1']).blocked, false);
  const r = e.ok(['answer', 'Q1', '--read', 'rule', '--pick', 'none', '--words', 'change course']);
  assert.match(r, /the default was in force since .*: file what must be undone \(minions add --under <requirement>\.<n> --from Q1\)/);
  assert.equal(e.run(['answer', 'Q1', 'again', '--words', 'x']).code, 1);
  e.ok(['ask', 'is the api frozen?', '--to', 'lead', '--blocks', '3']);
  assert.match(e.ok(['answer', 'Q3', 'yes, frozen']), /Q3 answered/);
}));

test('the interface has no language setting: config lists none, set refuses it, the page state has none', withEnv({}, (e) => {
  e.board('g');
  const refused = e.run(['set', 'lang', 'pl', '--words', 'w']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /there is no setting lang/);
  assert.equal('lang' in e.json(['config']), false);
}));

test('with no land.check set, the first check a board was given is the landing check, and init names it', withEnv({}, (e) => {
  const out = e.board('g', ['--check', 'test=node -e 0', '--check', 'fast=node -e 0']);
  assert.match(out, /^checks test \(before a landing\), fast \(before a release\) · land\.auto /m);
  assert.doesNotMatch(out, /no landing check/);
  assert.equal(e.json(['config'])['land.check'], 'test');
  e.ok(['set', 'land.check', 'fast', '--words', 'w']);
  assert.equal(e.json(['config'])['land.check'], 'fast');
}));

test('a check set after init becomes the landing check when the board had none, and a later one does not take over', withEnv({}, (e) => {
  e.board('g');
  assert.equal(e.json(['config'])['land.check'], null);
  e.ok(['set', 'checks.unit.cmd', 'node -e 0', '--words', 'w']);
  e.ok(['set', 'checks.fast.cmd', 'node -e 0', '--words', 'w']);
  e.ok(['set', 'checks.unit.cmd', 'node -v', '--words', 'w']);
  assert.equal(e.json(['config'])['land.check'], 'unit');
}));

test('edit --after none takes every wait off a card, which is then dispatched like any other', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('g', ['--check', `fast=${chk}`]);
  const first = e.matter('first', ['--c', '[see] ok', '--area', 'a']);
  const second = e.matter('second', ['--c', '[see] ok', '--area', 'b']);
  const third = e.matter('third', ['--c', '[see] ok', '--area', 'c', '--after', `${first},${second}`]);
  assert.match(e.ok(['show', String(third)]), new RegExp(`^blocked by: card ${first}, card ${second}$`, 'm'));
  const mixed = e.run(['edit', String(third), '--after', `none,${first}`]);
  assert.equal(mixed.code, 1);
  assert.match(mixed.err, /--after none takes every wait off the card/);
  assert.match(e.ok(['edit', String(third), '--after', 'none']), new RegExp(`^${third} edited: after`, 'm'));
  const shown = e.ok(['show', String(third)]);
  assert.doesNotMatch(shown, /^(after|blocked by):/m);
  assert.deepEqual(e.json(['show', String(third)]).after ?? [], []);
  assert.match(e.ok(['dispatch', String(third)]), /^B1 open: /m);
}));

test('when wip is full, next says which ready cards stay and why', withEnv({}, (e) => {
  e.board('the goal');
  e.ok(['set', 'wip', '1', '--words', 'one at a time']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.matter('a page', ['--c', '[see] it shows', '--area', 'pages', '--tag', 'feature:work']);
  e.matter('a style', ['--c', '[see] it shows', '--area', 'styles', '--tag', 'feature:work']);
  e.matter('a menu', ['--c', '[see] it shows', '--area', 'menus', '--tag', 'feature:work']);
  assert.doesNotMatch(e.ok(['next']), /wip is/);
  e.ok(['dispatch', '1']);
  assert.match(e.ok(['next']), /cards 2 3 stay in Ready: 1 batch is open \(B1\) and wip is 1: nothing new starts until it lands/);
  e.ok(['set', 'wip', '2']);
  assert.doesNotMatch(e.ok(['next']), /wip is/);
}));

test('a setting with no default is cleared back to none, and the board shows it so', withEnv({}, (e) => {
  e.board('the goal');
  e.ok(['set', 'budget.agents.day', '3', '--words', 'three a day']);
  assert.equal(e.json(['config'])['budget.agents.day'], 3);
  assert.match(e.ok(['set', 'budget.agents.day', 'none', '--words', 'no limit']), /^budget\.agents\.day = \(none\) \(was 3\) · kept by this machine$/m);
  assert.equal(e.json(['config'])['budget.agents.day'], null);
  assert.match(e.ok(['config']), /^budget\.agents\.day = \(none\) {3}· this machine$/m);
}));

test('the branch the target is pushed to after a landing is the owner\'s setting, shown by config and the page, and none turns it off', withEnv({}, (e) => {
  e.board('the goal');
  assert.equal(e.json(['config'])['push.branch'], null);
  assert.match(e.ok(['config']), /^push\.branch = \(none\) {3}· the board$/m);
  assert.equal(e.state().board.push, null);
  assert.notEqual(e.run(['set', 'push.branch', 'next']).code, 0, 'push.branch is the owner\'s');
  for (const bad of ['-x', 'a..b', 'a b', 'x.lock', 'x/', '.x']) assert.notEqual(e.run(['set', 'push.branch', bad, '--words', 'push there']).code, 0, bad);
  assert.match(e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']), /^push\.branch = next · kept by the board$/m);
  assert.equal(e.json(['config'])['push.branch'], 'next');
  assert.match(e.ok(['config']), /^push\.branch = next {3}· the board$/m);
  assert.equal(e.state().board.push, 'next');
  assert.match(e.ok(['set', 'push.branch', 'release/next', '--words', 'push it there']), /^push\.branch = release\/next \(was next\) · kept by the board$/m);
  assert.match(e.ok(['set', 'push.branch', 'none', '--words', 'push nothing']), /^push\.branch = \(none\) \(was release\/next\) · kept by the board$/m);
  assert.equal(e.json(['config'])['push.branch'], null);
  assert.equal(e.state().board.push, null);
}));

test('a card of a bulk add keeps its own series, named tags or tag, over the series of the defaults', withEnv({}, (e) => {
  e.board('g');
  for (const tag of ['shared', 'own']) e.ok(['tag', tag, '--title', tag, '--words', 'w']);
  e.ok(['add', '-', '--words', 'w'], { input: JSON.stringify({ defaults: { tags: ['shared'], result: 'record' }, cards: [{ title: 'short form', tag: 'own' }, { title: 'long form', tags: ['own'] }, { title: 'none of its own' }] }) });
  e.ok(['add', '-', '--words', 'w'], { input: JSON.stringify({ defaults: { tag: 'shared', result: 'record' }, cards: [{ title: 'long over short', tags: ['own'] }, { title: 'short default' }] }) });
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => e.json(['show', String(n)]).tags), [['own'], ['own'], ['shared'], ['own'], ['shared']]);
}));

test('a card of a bulk add keeps its own criteria, caused-by and need over the long names of the defaults', withEnv({}, (e) => {
  e.board('g');
  e.matter('first cause', ['--c', '[see] ok']);
  e.matter('second cause', ['--c', '[see] ok']);
  e.ok(['add', '-', '--words', 'w'], { input: JSON.stringify({ defaults: { criteria: ['[see] shared'], caused_by: [1], needs: ['vpn'], result: 'record' }, cards: [{ title: 'short names', c: ['[see] mine'], 'caused-by': [2], need: ['test-vm'] }] }) });
  const card = e.ok(['show', '3']);
  assert.match(card, /\[see\] mine$/m);
  assert.doesNotMatch(card, /shared/);
  assert.match(card, /^caused by: 2$/m);
  assert.match(card, /^needs: test-vm/m);
  assert.doesNotMatch(card, /vpn/);
}));
