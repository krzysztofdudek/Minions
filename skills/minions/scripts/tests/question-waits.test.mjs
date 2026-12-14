import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf } from './helpers.mjs';
import { HEAD, setup, tick, of, settle, coming, started } from './engine-kit.mjs';

const TWICE = `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'once-' + label);
const inbox = path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json');
if (!fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync('first.txt', 'first\\n');
  git('add', '-A');
  git('commit', '-q', '-m', '1: first half');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'stuck', note: 'which menu, the top or the side one?' } } }));
  m('report', label);
} else {
  const brief = m('brief', label).stdout;
  const head = spawnSync('git', ['log', '--format=%s'], { encoding: 'utf8' }).stdout;
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'seen-' + label + '.json'), JSON.stringify({ cwd: process.cwd(), first: fs.existsSync('first.txt'), head, brief }));
  fs.writeFileSync('second.txt', 'second\\n');
  git('add', '-A');
  git('commit', '-q', '-m', '1: second half');
  m('report', label, '--done', 'all', '--note', 'both halves');
}
`;

test('a question on the only card of a batch keeps the batch open with its branch and checkout; after the answer the next worker goes on in that batch from the earlier commits', withEnv({}, async (e) => {
  setup(e, { worker: TWICE });
  e.ok(['set', 'attempts', '1', '--words', 'one try']);
  e.ok(['add', '--tag', 'feature:work', 'menu', '--c', 'works', '--area', 'ui', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const b1 = e.json(['show', 'B1']);
  assert.equal(b1.state, 'back');
  assert.deepEqual(b1.cards, [1]);
  assert.ok(fs.existsSync(path.join(b1.worktree, 'first.txt')));
  assert.equal(git(e.dir, 'rev-parse', '--verify', '-q', b1.branch).length > 0, true);
  assert.equal(e.json(['show', '1']).column, 'doing');
  assert.equal(of(e, 'batch.cancel').length, 0);
  assert.deepEqual(coming(e).filter((x) => x[0] === 'worker'), [['worker', 'B1', 'the answer to Q1']]);
  assert.match(e.ok(['next']), /B1 waits: card 1 waits on the answer to Q1; its worker continues in the same checkout after the answer/);
  assert.equal(e.json(['health']).stalled.value, 0);
  e.ok(['answer', 'Q1', 'the top menu']);
  const t = tick(e);
  assert.match(t, /A2 worker w1 started on B1/);
  assert.doesNotMatch(t, /B2 dispatched|lead call/);
  await settle(e);
  const seen = JSON.parse(fs.readFileSync(path.join(e.base, 'seen-B1.json'), 'utf8'));
  assert.equal(path.resolve(seen.cwd), path.resolve(b1.worktree));
  assert.equal(seen.first, true);
  assert.match(seen.head, /^1: first half$/m);
  assert.match(seen.brief, /## What came back\n- card 1 stopped on Q1: "which menu, the top or the side one\?" Answer: "the top menu"\n/);
  assert.match(seen.brief, /## Already done here\n[0-9a-f]+ 1: first half/);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(fs.readFileSync(path.join(e.dir, 'first.txt'), 'utf8'), 'first\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'second.txt'), 'utf8'), 'second\n');
  assert.equal(of(e, 'batch.open').length, 1);
  assert.deepEqual(started(e), ['worker', 'worker']);
}));

test('a batch of two cards where one waits on an answer keeps the other card\'s work, and both land together after the answer', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1', '2']));
  commitFile(wt, 'menu.txt', 'menu\n', '1: menu');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done', 2: { state: 'stuck', note: 'which footer, the short or the long one?' } } }) });
  assert.match(out, /^card 2 waits in B1 on a question to the lead; after the answer a worker continues it in .+, on branch \S+$/m);
  assert.match(out, /^B1 waits for the answer, with its branch and checkout; nothing lands before the next report\. Your part is done\.$/m);
  assert.doesNotMatch(out, /landed|B1 ended/);
  assert.equal(fs.existsSync(path.join(e.dir, 'menu.txt')), false);
  const b1 = e.json(['show', 'B1']);
  assert.equal(b1.state, 'back');
  assert.deepEqual(b1.cards, [1, 2]);
  assert.deepEqual(b1.left, []);
  assert.equal(e.json(['show', '1']).column, 'doing');
  assert.equal(e.json(['show', '2']).column, 'doing');
  assert.match(e.run(['dispatch', '2', '--force']).err, /card 2 is doing, not ready/);
  e.ok(['answer', 'Q1', 'the short footer']);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /## What came back\n- card 2 stopped on Q1: "which footer, the short or the long one\?" Answer: "the short footer"\n/);
  commitFile(wt, 'footer.txt', 'footer\n', '2: footer');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at .* · cards 1 2 /);
  assert.equal(fs.readFileSync(path.join(e.dir, 'menu.txt'), 'utf8'), 'menu\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'footer.txt'), 'utf8'), 'footer\n');
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.equal(of(e, 'batch.open').length, 1);
}));

test('a defect its worker could not reproduce still leaves its batch for Ready, to wait for a probe', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'the menu jumps', '--kind', 'defect', '--probe', `node -e "process.exit(require('fs').existsSync('fixed.txt')?0:1)"`, '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1', '2']));
  commitFile(wt, 'footer.txt', 'footer\n', '2: footer');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'the steps of the card show no fault', reproduced: false }, 2: 'done' } }) });
  assert.match(out, /card 1 back in Ready, held by a question to the lead/);
  assert.doesNotMatch(out, /waits for the answer/);
  assert.notEqual(e.json(['show', '1']).column, 'doing');
}));

test('a defect its worker could not reproduce, alone in a batch with committed work, keeps the batch waiting with that work', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'the menu jumps', '--kind', 'defect', '--probe', `node -e "process.exit(require('fs').existsSync('fixed.txt')?0:1)"`, '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'the fix\n', '1: the fix');
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'land this batch with card 1 still open?', reproduced: false } } }) });
  assert.match(out, /card 1 waits in B1 on a question to the lead/);
  assert.match(out, /B1 waits for the answer/);
  assert.doesNotMatch(e.ok(['show', 'B1']), /^B1 cancelled/m);
  assert.equal(e.json(['show', '1']).column, 'doing');
}));

test('after the lead answers about a defect its worker could not reproduce, the next report that still cannot reproduce it lands the batch\'s work and sends the card to Ready for a probe, with no new question', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'the menu jumps', '--kind', 'defect', '--probe', 'node -e "process.exit(1)"', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'the fix\n', '1: the fix');
  const stuck = (note) => JSON.stringify({ cards: { 1: { state: 'stuck', note, reproduced: false } } });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: stuck('land this batch with card 1 still open?') });
  e.ok(['answer', 'Q1', 'Land this batch now, with card 1 still open']);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: stuck('landing as the lead ruled; the fault is still not reproduced') });
  assert.match(out, /^card 1 back in Ready, still unreproduced after the answer to Q1: it waits there for a probe that shows its fault, and B1's committed work goes on without it$/m);
  assert.match(out, /B1 landed at /);
  assert.doesNotMatch(out, /waits in B1 on a question|still fails|back to you/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'work.txt'), 'utf8'), 'the fix\n');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.doesNotMatch(e.ok(['list', 'questions']), /^Q2 /m);
  assert.notEqual(e.json(['show', '1']).column, 'done');
  assert.match(e.run(['dispatch', '1']).err, /card 1 is a defect its worker could not reproduce \(B1\): it is not given to a worker again until a probe that shows its fault is added/);
}));

test('a worker that stopped on a question without marking its defect unreproduced: once the answer rules to land the work with the card back in Ready, its next report that still cannot reproduce the card lands the batch, and no new batch is opened for the card', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'the menu jumps', '--kind', 'defect', '--probe', 'node -e "process.exit(1)"', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'the fix\n', '1: the fix');
  const first = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'land this batch with card 1 back in Ready, or hold it?' } } }) });
  assert.match(first, /^card 1 waits in B1 on a question to the lead/m);
  e.ok(['answer', 'Q1', 'Land this batch now, with card 1 back in Ready']);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'landed as the lead ruled; the fault is still not reproduced', reproduced: false } } }) });
  assert.match(out, /^card 1 back in Ready, still unreproduced after the answer to Q1: it waits there for a probe that shows its fault, and B1's committed work goes on without it$/m);
  assert.match(out, /B1 landed at /);
  assert.equal(fs.readFileSync(path.join(e.dir, 'work.txt'), 'utf8'), 'the fix\n');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(of(e, 'batch.open').length, 1);
  assert.doesNotMatch(e.ok(['list', 'questions']), /^Q2 /m);
  assert.notEqual(e.json(['show', '1']).column, 'done');
  assert.match(e.run(['dispatch', '1']).err, /card 1 is a defect its worker could not reproduce \(B1\): it is not given to a worker again until a probe that shows its fault is added/);
}));

test('a card ruled to land with its batch is given to no new batch while that batch has not landed, even once a newer probe would let a worker take it', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('work.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'the menu jumps', '--kind', 'defect', '--probe', 'node -e "process.exit(1)"', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'the fix\n', '1: the fix');
  const stuck = (note) => JSON.stringify({ cards: { 1: { state: 'stuck', note, reproduced: false } } });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: stuck('land this batch with card 1 back in Ready?') });
  e.ok(['answer', 'Q1', 'Land this batch now, with card 1 back in Ready']);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: stuck('landed as the lead ruled; the fault is still not reproduced') }), /landing check fast RED/);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  e.ok(['probe', '1', 'node -e "process.exit(require(\'fs\').existsSync(\'fixed.txt\') ? 0 : 1)"']);
  assert.match(e.run(['dispatch', '1']).err, /card 1 is blocked by B1, which lands its work with the card back in Ready/);
  assert.equal(of(e, 'batch.open').length, 1);
  assert.equal(e.json(['show', 'B1']).state, 'back');
}));

test('a card ruled to land whose batch then ends on a red landing check: once the check is green, the next report lands the batch\'s work and the batch is not cancelled', withEnv({}, (e) => {
  const red = path.join(e.base, 'red-now');
  fs.writeFileSync(red, '');
  const check = script(e, 'check.mjs', `import fs from 'node:fs';\nprocess.exit(fs.existsSync('work.txt') && fs.existsSync(${JSON.stringify(red)}) ? 1 : 0);\n`);
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'the menu jumps', '--kind', 'defect', '--probe', 'node -e "process.exit(1)"', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'the fix\n', '1: the fix');
  const stuck = (note) => JSON.stringify({ cards: { 1: { state: 'stuck', note, reproduced: false } } });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: stuck('land this batch with card 1 back in Ready?') });
  e.ok(['answer', 'Q1', 'Land this batch now, with card 1 back in Ready']);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: stuck('landed as the lead ruled; the fault is still not reproduced') }), /landing check fast RED/);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  fs.rmSync(red);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: stuck('landed as the lead ruled; the fault is still not reproduced') });
  assert.match(out, /B1 landed at /);
  assert.doesNotMatch(out, /B1 ended/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'work.txt'), 'utf8'), 'the fix\n');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('the brief of a defect whose question is answered says how to report a ruling to land it with the card back in Ready', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'the menu jumps', '--kind', 'defect', '--probe', 'node -e "process.exit(1)"', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'work.txt', 'the fix\n', '1: the fix');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'land this batch with card 1 back in Ready, or hold it?' } } }) });
  e.ok(['answer', 'Q1', 'Hold it']);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /^- card 1 is a defect: if the answer rules to land its work with the card back in Ready, report it stuck with "reproduced": false/m);
}));

test('an answer the lead gives to a question that holds a card, with no scope, reaches that card: the brief of its next batch prints the answer', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'menu', '--c', 'works', '--area', 'ui', '--words', 'w']);
  e.ok(['ask', 'which menu, the top or the side one?', '--to', 'lead', '--blocks', '1']);
  e.ok(['answer', 'Q1', 'the top menu']);
  e.ok(['dispatch', '1']);
  assert.match(e.ok(['brief', 'B1']), /which menu, the top or the side one\? Answer: the top menu/);
}));

const WAITS = `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync(fs.existsSync(once) ? 'again-' + label + '.txt' : 'work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B1' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'card 1 can be checked only once card 2 is done' } } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;

test('a card that stopped in its batch and is then made to wait for another card rests with its batch, which gives up its area; its worker goes on once that card is done', withEnv({}, async (e) => {
  setup(e, { worker: WAITS });
  e.ok(['add', '--tag', 'feature:work', 'first piece', '--c', 'works', '--area', 'ui', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'second piece', '--c', 'works', '--area', 'ui', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  e.ok(['edit', '1', '--after', '2', '--words', 'it waits for the second piece']);
  e.ok(['answer', 'Q1', 'it waits for card 2']);
  assert.deepEqual(coming(e).filter((x) => x[0] === 'worker' && x[1] === 'B1'), [['worker', 'B1', 'card 2 to be done']]);
  assert.match(e.ok(['next']), /B1 waits: card 1 waits for card 2 to be done; its worker continues in the same checkout once it is/);
  const t1 = tick(e);
  assert.doesNotMatch(t1, /started on B1/);
  assert.match(t1, /B2 dispatched/);
  await settle(e);
  assert.match(tick(e), /worker w1 started on B1/);
  assert.equal(e.json(['show', '2']).column, 'done');
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.ok(fs.existsSync(path.join(e.dir, 'again-B1.txt')));
}));

const WAITS_IN_BATCH = `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync(fs.existsSync(once) ? 'again-' + label + '.txt' : 'work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B1' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'card 1 can be checked only once card 2 is done' }, 2: { state: 'done', proof: 'it works' } } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;

test('a stopped card made to wait for a card its own batch already has done does not rest the batch: its worker goes on and both land together', withEnv({}, async (e) => {
  setup(e, { worker: WAITS_IN_BATCH });
  e.ok(['add', '--tag', 'feature:work', 'first piece', '--c', 'works', '--area', 'ui', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'second piece', '--c', 'works', '--area', 'ui', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  assert.deepEqual(e.json(['show', 'B1']).cards.sort(), [1, 2]);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  e.ok(['edit', '1', '--after', '2', '--words', 'it waits for the second piece']);
  e.ok(['answer', 'Q1', 'it waits for card 2']);
  assert.doesNotMatch(e.ok(['next']), /B1 waits: card 1 waits for card 2/);
  assert.match(tick(e), /worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.equal(of(e, 'batch.land').length, 1);
}));

test('a batch whose card is done does not rest on its other card once the answer makes that card wait for a card outside the batch: its worker goes on, reports the waiting card, and the done card lands', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] green', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', '[run] green', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'three', '--c', '[run] green', '--words', 'go']);
  const wt = wtOf(e.ok(['dispatch', '1,2']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'done', proof: 'a' }, 2: { state: 'stuck', note: 'card 2 can be checked only once card 3 is done' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  e.ok(['edit', '2', '--after', '3', '--words', 'it waits for card 3']);
  e.ok(['answer', 'Q1', 'it waits for card 3']);
  assert.doesNotMatch(e.ok(['next']), /B1 waits: card 2 waits for card 3/);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /^\d+\. Card 2 waits for card 3, as its record says\. Report it "waiting", with no question:/m);
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'done', proof: 'a' }, 2: { state: 'waiting' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'ready');
  assert.match(e.ok(['show', '2']), /blocked by: card 3/);
}));

test('the brief of a batch does not tell its worker to report a card waiting when its wait is a card of the same batch that is already done', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] green', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', '[run] green', '--words', 'go']);
  const wt = wtOf(e.ok(['dispatch', '1,2']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  commitFile(wt, 'b.txt', 'b\n', '2: b');
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'stuck', note: 'card 1 can be checked only once card 2 is done' }, 2: { state: 'done', proof: 'b' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  e.ok(['edit', '1', '--after', '2', '--words', 'it waits for the second piece']);
  e.ok(['answer', 'Q1', 'it waits for card 2']);
  assert.doesNotMatch(e.ok(['next']), /B1 waits: card 1 waits for card 2/);
  assert.doesNotMatch(e.ok(['brief', 'B1'], { cwd: wt }), /Card 1 waits for card 2/);
}));

test('a card whose only wait is a card of its own batch that is already done is not sent back to Ready: reported waiting it is refused, and reported done it lands with that batch', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] green', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'two', '--c', '[run] green', '--words', 'go']);
  const wt = wtOf(e.ok(['dispatch', '1,2']));
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  commitFile(wt, 'b.txt', 'b\n', '2: b');
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'stuck', note: 'card 1 can be checked only once card 2 is done' }, 2: { state: 'done', proof: 'b' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  e.ok(['edit', '1', '--after', '2', '--words', 'it waits for the second piece']);
  e.ok(['answer', 'Q1', 'it waits for card 2']);
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'waiting' } } }));
  assert.match(e.run(['report', 'B1'], { cwd: wt }).err, /is reported as waiting, but every card it waits for is done/);
  assert.notEqual(e.json(['show', '1']).column, 'ready');
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 1);
  fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'done', proof: 'a' }, 2: { state: 'done', proof: 'b' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.equal(of(e, 'batch.land').length, 1);
}));

function prBoard(e) {
  const check = script(e, 'check.mjs', 'process.exit(0);\n');
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['init', 'the goal', '--words', 'go', '--local', '--check', `fast=${check}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'make the page']);
}

function stopOnCardOne(e, wt2) {
  commitFile(wt2, 'style.txt', 'bold\n', '2: style');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B2.json'), JSON.stringify({ cards: { 2: { state: 'stuck', note: 'card 2 can be checked only once card 1 is done' } } }));
  e.ok(['report', 'B2'], { cwd: wt2 });
  assert.equal(e.json(['show', 'B2']).state, 'back');
  e.ok(['edit', '2', '--after', '1', '--words', 'it waits for the page']);
  e.ok(['answer', 'Q1', 'it waits for card 1']);
}

test('a stopped card made to wait for a card whose batch waits in a pull request it does not stand on rests its batch, whose checkout lacks that work', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a style for the page', '--c', '[run] green', '--area', 'styles', '--words', 'style it']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt1, 'page.txt', 'the page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  stopOnCardOne(e, wt2);
  assert.match(e.ok(['next']), /B2 waits: card 2 waits for card 1/);
}));

test('a stopped card made to wait for a card whose pull request its batch stands on does not rest the batch: that work is in its checkout', withEnv({}, (e) => {
  prBoard(e);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt1, 'page.txt', 'the page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['add', '--tag', 'feature:work', 'a style for the page', '--c', '[run] green', '--area', 'styles', '--after', '1', '--words', 'style it']);
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  assert.ok(fs.existsSync(path.join(wt2, 'page.txt')));
  stopOnCardOne(e, wt2);
  assert.doesNotMatch(e.ok(['next']), /B2 waits: card 2 waits for card 1/);
}));

test('a stopped card whose wait card has landed since its checkout was made is told to bring the target in before it goes on, and is not told once the checkout holds that work', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'a style for the page', '--c', '[run] green', '--area', 'styles', '--words', 'style it']);
  e.ok(['add', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'make the page']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt1, 'style.txt', 'bold\n', '1: style');
  e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { 1: { state: 'stuck', note: 'card 1 can be checked only once card 2 is done' } } }) });
  e.ok(['edit', '1', '--after', '2', '--words', 'it waits for the page']);
  e.ok(['answer', 'Q1', 'it waits for card 2']);
  commitFile(wt2, 'page.txt', 'the page\n', '2: page');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.match(e.ok(['brief', 'B1']), /card 2 landed in main, and this checkout does not hold its work yet: merge main into your branch \(git merge main\), then go on with card 1/);
  git(wt1, 'merge', '-q', '--no-edit', 'main');
  assert.doesNotMatch(e.ok(['brief', 'B1']), /does not hold its work yet/);
}));
