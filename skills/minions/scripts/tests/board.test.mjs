import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, parts, probeScript, beforeTracing } from './helpers.mjs';

const col = (e, no) => e.json(['show', String(no)]).column;

test('init, bulk add, acceptance by each rule and intake, add --done', withEnv({}, (e) => {
  const out = e.ok(['init', 'ship the board', '--words', 'ship it']);
  assert.match(out, /no landing check: work will land unverified by a machine \(minions set checks.fast.cmd "<command>"\)/);
  assert.match(out, /^the record is local: .* it stays local, because it sits in /m);
  assert.equal(out.split('\n').filter((l) => l && !l.startsWith('no landing') && !l.startsWith('next:')).length, 6);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  const bulk = path.join(e.base, 'cards.json');
  fs.writeFileSync(bulk, JSON.stringify({ defaults: { area: 'ui' }, cards: [
    { plain: 'The owner would lose time.', title: 'an agent task' },
    { plain: 'The owner would lose time.', title: 'an idea', kind: 'idea' },
    { plain: 'The owner would lose time.', title: 'a defect caused by 1', kind: 'defect', caused_by: [1] },
    { plain: 'The owner would lose time.', title: 'a defect with a probe', kind: 'defect', probe: fail },
  ] }));
  const r = e.ok(['add', '--file', bulk]);
  assert.match(r, /^1 ideas, held: the owner's accept is refused until an agreed requirement stands behind it$/m);
  assert.match(r, /^2 ideas, held: /m);
  assert.match(r, /^3 ideas \(waits for the owner/m);
  assert.match(r, /^4 ideas \(waits for the owner/m);
  assert.match(r, /^P1 registered: red now/m);
  e.ok(['add', 'the product', '--kind', 'requirement', '--plain', 'The product works.', '--words', 'w']);
  e.ok(['add', 'the ui works', '--kind', 'requirement', '--from', '5', '--plain', 'The ui works.', '--c', '[see] the ui works', '--words', 'w']);
  assert.match(e.ok(['add', 'owner card', '--c', '[see] ok', '--from', '6', '--words', 'please']), /^7 ready \(owner\)/m);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'five.txt', '5\n', '5: five');
  e.ok(['land', '--here', '7', '--since', start]);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'caused by a landed card', '--kind', 'defect', '--caused-by', '7', '--probe', fail]), /^8 ready \(defect caused by 7\)/m);
  assert.equal(e.run(['run', 'smoke', '--cmd', fail]).code, 1);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'from an ad hoc run', '--kind', 'defect', '--from', 'R3']), /^9 ideas/m);
  e.ok(['set', 'checks.smoke.cmd', fail, '--words', 'smoke is a check']);
  assert.equal(e.run(['run', 'smoke']).code, 1);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'from a run', '--kind', 'defect', '--from', 'R4']), /^10 ready \(defect from R4\)/m);
  e.ok(['drop', '8', '9', '10', '--why', 'done with them', '--words', 'drop them']);
  assert.equal(e.run(['decide', 'ui tasks go', '--accepts', 'kind:task area:ui']).code, 1);
  e.ok(['decide', 'ui tasks go', '--scope', 'lead', '--accepts', 'kind:task area:ui', '--words', 'ui tasks are fine']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'ui task', '--area', 'ui', '--from', '6']), /^11 ready \(rule D1\)/m);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'api task', '--area', 'api']), /^12 ideas/m);
  e.ok(['set', 'intake', 'open', '--words', 'open it']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'open task', '--from', '6']), /^13 ready \(open intake\)/m);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'open idea', '--kind', 'idea']), /^14 ideas/m);
  e.ok(['set', 'intake', 'closed', '--words', 'w']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'closed defect', '--kind', 'defect', '--caused-by', '7']), /^15 ideas/m);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'closed ui', '--area', 'ui']), /^16 ideas/m);
  e.ok(['tag', 'history', '--title', 'History', '--words', 'w']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'shipped long ago', '--done', '--note', 'in 0.9', '--tag', 'history', '--result', 'record']), /^17 done \(register entry\)/m);
  assert.equal(col(e, 17), 'done');
  e.ok(['edit', '1', '--kind', 'defect', '--caused-by', '7']);
  assert.equal(col(e, 1), 'ideas');
  assert.equal(e.run(['accept', '1']).code, 2);
  e.ok(['accept', '1', '--note', 'a defect in the card 7 the owner accepted']);
  assert.notEqual(e.run(['accept', '2', '--words', 'take them']).code, 0, 'his words do not take an idea in with no requirement behind it');
  e.ok(['home', '2', '6']);
  e.ok(['accept', '2', '--words', 'take them']);
  assert.equal(col(e, 1), 'ready');
}));

test('his acts are refused without his words and recorded with them; the acts of the console are refused to any caller but the session that leads the board', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  e.ok(['add', '--plain', 'The owner would lose time.', 'a card']);
  const cases = [
    [['goal', 'other']],
    [['tick', '1']],
    [['return', '1']],
    [['close']],
  ];
  for (const [args] of cases) {
    const r = e.run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /it needs his exact words\ntry: .*--words "<the owner's exact words>"/, args.join(' '));
  }
  const consoleCases = [
    ['set', 'intake', 'open'], ['mode', 'fast'], ['set', 'review.critical', 'none'], ['tag', 'rel', '--c', '[owner] it ships'], ['accept', '1'], ['set', 'runner.worker.cmd', 'x'], ['set', 'budget.agents.day', '4'],
    ['engine', 'on'], ['set', 'checks.fast.cmd', 'node -e 0'], ['set', 'land.parallel', '2'], ['set', 'models.worker.standard', 'any'], ['decide', 'never push', '--boundary'], ['tag', 'rel', '--park'],
  ];
  const quiet = e.events().length;
  for (const args of consoleCases) {
    const r = e.run([...args, '--by', 'agentA']);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /is the console's: this call comes from agentA, not the session that leads the board; nothing is recorded/, args.join(' '));
  }
  assert.equal(e.events().length, quiet);
  assert.equal(e.run(['seen', '--words', 'seen']).code, 2);
  const other = path.join(e.base, 'other');
  fs.mkdirSync(other);
  const init = e.run(['init', 'a goal of an agent'], { cwd: other });
  assert.equal(init.code, 1);
  assert.match(init.err, /starting a board is the owner's/);
  assert.ok(!fs.existsSync(path.join(other, '.minions')));
  e.ok(['set', 'wip', '2']);
  e.ok(['decide', 'never push', '--scope', 'lead', '--words', 'nie pushuj']);
  assert.equal(e.run(['decide', 'push is fine', '--replaces', 'D1', '--by', 'agentA']).code, 1);
  e.ok(['decide', 'push is fine', '--replaces', 'D1', '--scope', 'lead', '--words', 'ok push']);
  e.ok(['add', '--plain', 'The owner would lose time.', 'with probe', '--kind', 'defect', '--probe', fail]);
  assert.equal(e.run(['probe', 'retire', 'P1', '--why', 'x', '--by', 'agentA']).code, 1);
  e.ok(['probe', 'retire', 'P1', '--why', 'x']);
  e.ok(['goal', 'other', '--words', 'zmien cel']);
  const g = e.events().filter((x) => x.do === 'goal')[0];
  assert.deepEqual([g.by, g.words, g.via], ['owner', 'zmien cel', 'lead']);
  assert.match(e.ok(['next']), /^Minions · other$/m);
  const eng = e.run(['engine', 'on', '--words', 'go']);
  assert.match(eng.err, /needs a worker runner\ntry: minions runner preset/);
}));

test('questions: a default holds nothing, blocks holds exactly those cards, an answer closes it', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  for (const t of ['a', 'b', 'c']) e.ok(['add', t, '--c', '[see] looks right', '--words', 'w']);
  assert.match(e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'blue' })]), /Q1 asked to the owner: holds nothing; meanwhile: blue/);
  assert.equal(e.json(['show', '1']).blocked, false);
  assert.match(e.ok(['ask', 'which size?', ...parts({ blocks: '1,2' })]), /holds cards 1 2/);
  assert.equal(e.json(['show', '1']).blocked, true);
  assert.equal(e.json(['show', '2']).blocked, true);
  assert.equal(e.json(['show', '3']).blocked, false);
  assert.equal(e.run(['answer', 'Q2', 'large']).code, 1);
  assert.match(e.ok(['answer', 'Q2', 'large', '--words', 'large']), /Q2 answered: “large” · recorded as D1 · cards 1 2 free/);
  assert.equal(e.json(['show', '1']).blocked, false);
  const r = e.ok(['answer', 'Q1', 'change course', '--words', 'change course']);
  assert.match(r, /the default was in force since .*: file what must be undone \(minions add … --kind defect --from Q1\)/);
  assert.equal(e.run(['answer', 'Q1', 'again', '--words', 'x']).code, 1);
  e.ok(['ask', 'is the api frozen?', '--to', 'lead', '--blocks', '3']);
  assert.match(e.ok(['answer', 'Q3', 'yes, frozen']), /Q3 answered/);
}));

test('the interface has no language setting: config lists none, set refuses it, the page state has none', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const refused = e.run(['set', 'lang', 'pl', '--words', 'w']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /there is no setting lang/);
  assert.equal('lang' in e.json(['config']), false);
  assert.equal('lang' in e.json(['board']).board, false);
}));

test('with no land.check set, the first check a board was given is the landing check, and init names it', withEnv({}, (e) => {
  const out = e.ok(['init', 'g', '--words', 'go', '--check', 'test=node -e 0', '--check', 'fast=node -e 0']);
  assert.match(out, /^checks test \(before a landing\), fast \(before a release\) · land\.auto /m);
  assert.doesNotMatch(out, /no landing check/);
  assert.equal(e.json(['config'])['land.check'], 'test');
  e.ok(['set', 'land.check', 'fast', '--words', 'w']);
  assert.equal(e.json(['config'])['land.check'], 'fast');
}));

test('a check set after init becomes the landing check when the board had none, and a later one does not take over', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.equal(e.json(['config'])['land.check'], null);
  e.ok(['set', 'checks.unit.cmd', 'node -e 0', '--words', 'w']);
  e.ok(['set', 'checks.fast.cmd', 'node -e 0', '--words', 'w']);
  e.ok(['set', 'checks.unit.cmd', 'node -v', '--words', 'w']);
  assert.equal(e.json(['config'])['land.check'], 'unit');
}));

test('edit --after none takes every wait off a card, which is then dispatched like any other', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${chk}`]);
  beforeTracing(e);
  e.ok(['add', 'first', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'second', '--c', '[see] ok', '--area', 'b', '--words', 'w']);
  e.ok(['add', 'third', '--c', '[see] ok', '--area', 'c', '--after', '1,2', '--words', 'w']);
  assert.match(e.ok(['show', '3']), /^blocked by: card 1, card 2$/m);
  const mixed = e.run(['edit', '3', '--after', 'none,1']);
  assert.equal(mixed.code, 1);
  assert.match(mixed.err, /--after none takes every wait off the card/);
  assert.match(e.ok(['edit', '3', '--after', 'none']), /^3 edited: after/m);
  const shown = e.ok(['show', '3']);
  assert.doesNotMatch(shown, /^(after|blocked by):/m);
  assert.deepEqual(e.json(['show', '3']).after ?? [], []);
  assert.match(e.ok(['dispatch', '3']), /^B1 open: /m);
}));

test('when wip is full, next says which ready cards stay and why', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  beforeTracing(e);
  e.ok(['set', 'wip', '1', '--words', 'one at a time']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'a page', '--c', '[see] it shows', '--area', 'pages', '--tag', 'feature:work', '--words', 'w']);
  e.ok(['add', 'a style', '--c', '[see] it shows', '--area', 'styles', '--tag', 'feature:work', '--words', 'w']);
  e.ok(['add', 'a menu', '--c', '[see] it shows', '--area', 'menus', '--tag', 'feature:work', '--words', 'w']);
  assert.doesNotMatch(e.ok(['next']), /wip is/);
  e.ok(['dispatch', '1']);
  assert.match(e.ok(['next']), /cards 2 3 stay in Ready: 1 batch is open \(B1\) and wip is 1: nothing new starts until it lands/);
  e.ok(['set', 'wip', '2']);
  assert.doesNotMatch(e.ok(['next']), /wip is/);
}));

test('a setting with no default is cleared back to none, and the board shows it so', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'budget.agents.day', '3', '--words', 'three a day']);
  assert.equal(e.json(['config'])['budget.agents.day'], 3);
  assert.match(e.ok(['set', 'budget.agents.day', 'none', '--words', 'no limit']), /^budget\.agents\.day = \(none\) \(was 3\)$/m);
  assert.equal(e.json(['config'])['budget.agents.day'], null);
  assert.match(e.ok(['config']), /^budget\.agents\.day = \(none\)$/m);
}));

test('the branch the target is pushed to after a landing is the owner\'s setting, shown by config and the page, and none turns it off', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  assert.equal(e.json(['config'])['push.branch'], null);
  assert.match(e.ok(['config']), /^push\.branch = \(none\)$/m);
  assert.equal(e.json(['board']).board.push, null);
  assert.notEqual(e.run(['set', 'push.branch', 'next']).code, 0, 'push.branch is the owner\'s');
  for (const bad of ['-x', 'a..b', 'a b', 'x.lock', 'x/', '.x']) assert.notEqual(e.run(['set', 'push.branch', bad, '--words', 'push there']).code, 0, bad);
  assert.match(e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']), /^push\.branch = next$/m);
  assert.equal(e.json(['config'])['push.branch'], 'next');
  assert.match(e.ok(['config']), /^push\.branch = next$/m);
  assert.equal(e.json(['board']).board.push, 'next');
  assert.match(e.ok(['set', 'push.branch', 'release/next', '--words', 'push it there']), /^push\.branch = release\/next \(was next\)$/m);
  assert.match(e.ok(['set', 'push.branch', 'none', '--words', 'push nothing']), /^push\.branch = \(none\) \(was release\/next\)$/m);
  assert.equal(e.json(['config'])['push.branch'], null);
  assert.equal(e.json(['board']).board.push, null);
}));

test('a card of a bulk add keeps its own series, named tags or tag, over the series of the defaults', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  for (const tag of ['shared', 'own']) e.ok(['tag', tag, '--title', tag, '--words', 'w']);
  e.ok(['add', '-', '--words', 'w'], { input: JSON.stringify({ defaults: { tags: ['shared'] }, cards: [{ title: 'short form', tag: 'own' }, { title: 'long form', tags: ['own'] }, { title: 'none of its own' }] }) });
  e.ok(['add', '-', '--words', 'w'], { input: JSON.stringify({ defaults: { tag: 'shared' }, cards: [{ title: 'long over short', tags: ['own'] }, { title: 'short default' }] }) });
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => e.json(['show', String(n)]).tags), [['own'], ['own'], ['shared'], ['own'], ['shared']]);
}));

test('a card of a bulk add keeps its own criteria, caused-by and need over the long names of the defaults', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'first cause', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'second cause', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', '-', '--words', 'w'], { input: JSON.stringify({ defaults: { criteria: ['[see] shared'], caused_by: [1], needs: ['vpn'] }, cards: [{ title: 'short names', c: ['[see] mine'], 'caused-by': [2], need: ['test-vm'] }] }) });
  const card = e.ok(['show', '3']);
  assert.match(card, /\[see\] mine$/m);
  assert.doesNotMatch(card, /shared/);
  assert.match(card, /^caused by: 2$/m);
  assert.match(card, /^needs: test-vm/m);
  assert.doesNotMatch(card, /vpn/);
}));
