import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, wtOf } from '../board.mjs';
import { HEAD, WORKER, runner, tick, settle, coming } from '../engine-kit.mjs';

const twice = (menu) => `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'once-' + label);
const inbox = path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json');
if (!fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync('first.txt', 'first\\n');
  git('add', '-A');
  git('commit', '-q', '-m', '${menu}: first half');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { ${menu}: { state: 'stuck', note: 'which menu, the top or the side one?' } } }));
  m('report', label);
} else {
  const brief = m('brief', label).stdout;
  const head = spawnSync('git', ['log', '--format=%s'], { encoding: 'utf8' }).stdout;
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'seen-' + label + '.json'), JSON.stringify({ cwd: process.cwd(), first: fs.existsSync('first.txt'), head, brief }));
  fs.writeFileSync('second.txt', 'second\\n');
  git('add', '-A');
  git('commit', '-q', '-m', '${menu}: second half');
  m('report', label, '--done', 'all', '--note', 'both halves');
}
`;

const batches = (e) => e.json(['list', 'batches']).batches;
const started = (e) => e.json(['list', 'agents']).agents.filter((a) => a.role).map((a) => a.role);
const columnOf = (e, no) => e.thing(no).column;
const card = (e, title, criteria = '[run] works', flags = []) => e.card(title, criteria, [...flags, '--words', 'w']);
const tagged = (e, title) => card(e, title, '[run] works', ['--tag', 'feature:work', '--area', 'ui']);
const work = (e, code) => e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', code), '--words', 'use the script']);

// a board whose landing check is green and reports the test of each [run] criterion as passed
function board(e, check = script(e, 'check.mjs', 'process.exit(0)\n'), flags = []) {
  e.board('the goal', [...flags, ...e.passing(check)]);
}

function setup(e) {
  board(e, script(e, 'ok.mjs', 'process.exit(0)\n'), ['--local']);
  work(e, WORKER);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

test('a question on the only card of a batch keeps the batch open with its branch and checkout; after the answer the next worker goes on in that batch from the earlier commits', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'attempts', '1', '--words', 'one try']);
  const menu = tagged(e, 'menu');
  work(e, twice(menu));
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const b1 = e.json(['show', 'B1']);
  assert.equal(b1.state, 'back');
  assert.deepEqual(b1.cards, [menu]);
  assert.ok(fs.existsSync(path.join(b1.worktree, 'first.txt')));
  assert.equal(git(e.dir, 'rev-parse', '--verify', '-q', b1.branch).length > 0, true);
  assert.equal(columnOf(e, menu), 'doing');
  assert.equal(batches(e).filter((x) => x.state === 'cancelled').length, 0);
  assert.deepEqual(coming(e).filter((x) => x[0] === 'worker'), [['worker', 'B1', 'the answer to Q1']]);
  assert.match(e.ok(['next']), new RegExp(`B1 waits: card ${menu} waits on the answer to Q1; its worker continues in the same checkout after the answer`));
  assert.equal(e.json(['health']).stalled.value, 0);
  e.ok(['answer', 'Q1', 'the top menu']);
  const t = tick(e);
  assert.match(t, /A2 worker w1 started on B1/);
  assert.doesNotMatch(t, /B2 dispatched|lead call/);
  await settle(e);
  const seen = JSON.parse(fs.readFileSync(path.join(e.base, 'seen-B1.json'), 'utf8'));
  assert.equal(path.resolve(seen.cwd), path.resolve(b1.worktree));
  assert.equal(seen.first, true);
  assert.match(seen.head, new RegExp(`^${menu}: first half$`, 'm'));
  assert.match(seen.brief, new RegExp(`## What came back\\n- card ${menu} stopped on Q1: "which menu, the top or the side one\\?" Answer: "the top menu"\\n`));
  assert.match(seen.brief, new RegExp(`## Already done here\\n[0-9a-f]+ ${menu}: first half`));
  tick(e);
  assert.equal(columnOf(e, menu), 'done');
  assert.equal(fs.readFileSync(path.join(e.dir, 'first.txt'), 'utf8'), 'first\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'second.txt'), 'utf8'), 'second\n');
  assert.equal(batches(e).length, 1);
  assert.deepEqual(started(e), ['worker', 'worker']);
}));

test('a batch of two cards where one waits on an answer keeps the other card\'s work, and both land together after the answer', withEnv({}, (e) => {
  board(e);
  const menu = card(e, 'menu', '[run] green', ['--area', 'ui']);
  const footer = card(e, 'footer', '[run] green', ['--area', 'ui']);
  const wt = wtOf(e.ok(['dispatch', `${menu}`, `${footer}`]));
  commitFile(wt, 'menu.txt', 'menu\n', `${menu}: menu`);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [menu]: 'done', [footer]: { state: 'stuck', note: 'which footer, the short or the long one?' } } }) });
  assert.match(out, new RegExp(`^card ${footer} waits in B1 on a question to the lead; after the answer a worker continues it in .+, on branch \\S+$`, 'm'));
  assert.match(out, /^B1 waits for the answer, with its branch and checkout; nothing lands before the next report\. Your part is done\.$/m);
  assert.doesNotMatch(out, /landed|B1 ended/);
  assert.equal(fs.existsSync(path.join(e.dir, 'menu.txt')), false);
  const b1 = e.json(['show', 'B1']);
  assert.equal(b1.state, 'back');
  assert.deepEqual(b1.cards, [menu, footer]);
  assert.deepEqual(b1.left, []);
  assert.equal(columnOf(e, menu), 'doing');
  assert.equal(columnOf(e, footer), 'doing');
  assert.match(e.run(['dispatch', `${footer}`, '--force']).err, new RegExp(`card ${footer} is doing, not ready`));
  e.ok(['answer', 'Q1', 'the short footer']);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), new RegExp(`## What came back\\n- card ${footer} stopped on Q1: "which footer, the short or the long one\\?" Answer: "the short footer"\\n`));
  commitFile(wt, 'footer.txt', 'footer\n', `${footer}: footer`);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), new RegExp(`B1 landed at .* · cards ${menu} ${footer} `));
  assert.equal(fs.readFileSync(path.join(e.dir, 'menu.txt'), 'utf8'), 'menu\n');
  assert.equal(fs.readFileSync(path.join(e.dir, 'footer.txt'), 'utf8'), 'footer\n');
  assert.equal(columnOf(e, menu), 'done');
  assert.equal(columnOf(e, footer), 'done');
  assert.equal(batches(e).length, 1);
}));

test('a defect its worker could not reproduce still leaves its batch for Ready with no question', withEnv({}, (e) => {
  board(e);
  const spec = e.leaf('the menu jumps', '[see] the menu stays');
  const jump = Number(e.ok(['add', '--kind', 'defect', '--under', `${spec}.1`, '--probe', `node -e "process.exit(require('fs').existsSync('fixed.txt')?0:1)"`, '--area', 'ui', '--words', 'w']).match(/^(\d+) /m)[1]);
  const footer = card(e, 'footer', '[run] green', ['--area', 'ui']);
  const wt = wtOf(e.ok(['dispatch', `${jump}`, `${footer}`]));
  commitFile(wt, 'footer.txt', 'footer\n', `${footer}: footer`);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [jump]: { state: 'stuck', note: 'the steps of the card show no fault', reproduced: false }, [footer]: 'done' } }) });
  assert.match(out, new RegExp(`card ${jump} back in Ready, not reproduced, and nothing is asked`));
  assert.doesNotMatch(out, /waits for the answer/);
  assert.doesNotMatch(e.ok(['list', 'questions']), /^Q\d+ /m);
  assert.notEqual(e.thing(jump).column, 'doing');
}));

test('a defect its worker could not reproduce, alone in a batch with committed work, lands that work and waits in Ready with no question', withEnv({}, (e) => {
  board(e);
  const spec = e.leaf('the menu jumps', '[see] the menu stays');
  const jump = Number(e.ok(['add', '--kind', 'defect', '--under', `${spec}.1`, '--probe', `node -e "process.exit(require('fs').existsSync('fixed.txt')?0:1)"`, '--area', 'ui', '--words', 'w']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', `${jump}`]));
  commitFile(wt, 'work.txt', 'the fix\n', `${jump}: the fix`);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [jump]: { state: 'stuck', note: 'the steps show no fault', reproduced: false } } }) });
  assert.match(out, /B1 landed at /);
  assert.equal(fs.readFileSync(path.join(e.dir, 'work.txt'), 'utf8'), 'the fix\n');
  assert.notEqual(e.thing(jump).column, 'doing');
  assert.doesNotMatch(e.ok(['list', 'questions']), /^Q\d+ /m);
}));

test("after the lead answers about a defect its worker could not reproduce, the next report that still cannot reproduce it lands the batch's work and sends the card to Ready, where the next batch works it by its criteria, with no new question", withEnv({}, (e) => {
  board(e);
  const spec = e.leaf('the menu jumps', '[see] the menu stays');
  const jump = Number(e.ok(['add', '--kind', 'defect', '--under', `${spec}.1`, '--probe', 'node -e "process.exit(1)"', '--area', 'ui', '--words', 'w']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', `${jump}`]));
  commitFile(wt, 'work.txt', 'the fix\n', `${jump}: the fix`);
  const stuck = (note) => JSON.stringify({ cards: { [jump]: { state: 'stuck', note, reproduced: false } } });
  const asks = (note) => JSON.stringify({ cards: { [jump]: { state: 'stuck', note } } });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: asks('land this batch with card 1 still open?') });
  e.ok(['answer', 'Q1', 'Land this batch now, with card 1 still open']);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: stuck('landing as the lead ruled; the fault is still not reproduced') });
  assert.match(out, new RegExp(`^card ${jump} back in Ready, still unreproduced after the answer to Q1: the next batch works it by its criteria, and B1's committed work goes on without it$`, 'm'));
  assert.match(out, /B1 landed at /);
  assert.doesNotMatch(out, /waits in B1 on a question|still fails|back to you/);
  assert.equal(fs.readFileSync(path.join(e.dir, 'work.txt'), 'utf8'), 'the fix\n');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.doesNotMatch(e.ok(['list', 'questions']), /^Q2 /m);
  assert.notEqual(e.thing(jump).column, 'done');
  assert.match(e.ok(['dispatch', `${jump}`]), /^B2 open: /m, 'a defect its worker could not reproduce is worked again by its criteria');
}));

test('a worker that stopped on a question without marking its defect unreproduced: once the answer rules to land the work with the card back in Ready, its next report that still cannot reproduce the card lands the batch, and no new batch is opened for the card', withEnv({}, (e) => {
  board(e);
  const spec = e.leaf('the menu jumps', '[see] the menu stays');
  const jump = Number(e.ok(['add', '--kind', 'defect', '--under', `${spec}.1`, '--probe', 'node -e "process.exit(1)"', '--area', 'ui', '--words', 'w']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', `${jump}`]));
  commitFile(wt, 'work.txt', 'the fix\n', `${jump}: the fix`);
  const first = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [jump]: { state: 'stuck', note: 'land this batch with card 1 back in Ready, or hold it?' } } }) });
  assert.match(first, new RegExp(`^card ${jump} waits in B1 on a question to the lead`, 'm'));
  e.ok(['answer', 'Q1', 'Land this batch now, with card 1 back in Ready']);
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [jump]: { state: 'stuck', note: 'landed as the lead ruled; the fault is still not reproduced', reproduced: false } } }) });
  assert.match(out, new RegExp(`^card ${jump} back in Ready, still unreproduced after the answer to Q1: the next batch works it by its criteria, and B1's committed work goes on without it$`, 'm'));
  assert.match(out, /B1 landed at /);
  assert.equal(fs.readFileSync(path.join(e.dir, 'work.txt'), 'utf8'), 'the fix\n');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(batches(e).length, 1);
  assert.doesNotMatch(e.ok(['list', 'questions']), /^Q2 /m);
  assert.notEqual(e.thing(jump).column, 'done');
  assert.match(e.ok(['dispatch', `${jump}`]), /^B2 open: /m, 'a defect its worker could not reproduce is worked again by its criteria');
}));

test('a card ruled to land with its batch is given to no new batch while that batch has not landed, even once a newer probe would let a worker take it', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('work.txt') ? 1 : 0);\n");
  board(e, check);
  const spec = e.leaf('the menu jumps', '[see] the menu stays');
  const jump = Number(e.ok(['add', '--kind', 'defect', '--under', `${spec}.1`, '--probe', 'node -e "process.exit(1)"', '--words', 'w']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', `${jump}`]));
  commitFile(wt, 'work.txt', 'the fix\n', `${jump}: the fix`);
  const stuck = (note) => JSON.stringify({ cards: { [jump]: { state: 'stuck', note, reproduced: false } } });
  const asks = (note) => JSON.stringify({ cards: { [jump]: { state: 'stuck', note } } });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: asks('land this batch with card 1 back in Ready?') });
  e.ok(['answer', 'Q1', 'Land this batch now, with card 1 back in Ready']);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: stuck('landed as the lead ruled; the fault is still not reproduced') }), /landing check fast RED/);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  e.ok(['probe', `${jump}`, 'node -e "process.exit(require(\'fs\').existsSync(\'fixed.txt\') ? 0 : 1)"']);
  assert.match(e.run(['dispatch', `${jump}`]).err, new RegExp(`card ${jump} is blocked by B1, which lands its work with the card back in Ready`));
  assert.equal(batches(e).length, 1);
  assert.equal(e.json(['show', 'B1']).state, 'back');
}));

test('a card ruled to land whose batch then ends on a red landing check: once the check is green, the next report lands the batch\'s work and the batch is not cancelled', withEnv({}, (e) => {
  const red = path.join(e.base, 'red-now');
  fs.writeFileSync(red, '');
  const check = script(e, 'check.mjs', `import fs from 'node:fs';\nprocess.exit(fs.existsSync('work.txt') && fs.existsSync(${JSON.stringify(red)}) ? 1 : 0);\n`);
  board(e, check);
  const spec = e.leaf('the menu jumps', '[see] the menu stays');
  const jump = Number(e.ok(['add', '--kind', 'defect', '--under', `${spec}.1`, '--probe', 'node -e "process.exit(1)"', '--area', 'ui', '--words', 'w']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', `${jump}`]));
  commitFile(wt, 'work.txt', 'the fix\n', `${jump}: the fix`);
  const stuck = (note) => JSON.stringify({ cards: { [jump]: { state: 'stuck', note, reproduced: false } } });
  const asks = (note) => JSON.stringify({ cards: { [jump]: { state: 'stuck', note } } });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: asks('land this batch with card 1 back in Ready?') });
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
  board(e);
  const spec = e.leaf('the menu jumps', '[see] the menu stays');
  const jump = Number(e.ok(['add', '--kind', 'defect', '--under', `${spec}.1`, '--probe', 'node -e "process.exit(1)"', '--area', 'ui', '--words', 'w']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', `${jump}`]));
  commitFile(wt, 'work.txt', 'the fix\n', `${jump}: the fix`);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [jump]: { state: 'stuck', note: 'land this batch with card 1 back in Ready, or hold it?' } } }) });
  e.ok(['answer', 'Q1', 'Hold it']);
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), new RegExp(`^- card ${jump} is a defect: if the answer rules to land its work with the card back in Ready, report it stuck with "reproduced": false`, 'm'));
}));

test('an answer the lead gives to a question that holds a card, with no scope, reaches that card: the brief of its next batch prints the answer', withEnv({}, (e) => {
  e.board('the goal');
  const menu = card(e, 'menu', '[run] works', ['--area', 'ui']);
  e.ok(['ask', 'which menu, the top or the side one?', '--to', 'lead', '--blocks', `${menu}`]);
  e.ok(['answer', 'Q1', 'the top menu']);
  e.ok(['dispatch', `${menu}`]);
  assert.match(e.ok(['brief', 'B1']), new RegExp(`^- card ${menu} · Q1: "which menu, the top or the side one\\?" answered by the lead: "the top menu"$`, 'm'));
}));

const waits = (one, two) => `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync(fs.existsSync(once) ? 'again-' + label + '.txt' : 'work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B1' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { [${one}]: { state: 'stuck', note: 'card ${one} can be checked only once card ${two} is done' } } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;

test('a card that stopped in its batch and is then made to wait for another card rests with its batch, which gives up its area; its worker goes on once that card is done', withEnv({}, async (e) => {
  setup(e);
  const one = tagged(e, 'first piece');
  const two = tagged(e, 'second piece');
  work(e, waits(one, two));
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  e.ok(['edit', `${one}`, '--after', `${two}`, '--words', 'it waits for the second piece']);
  e.ok(['answer', 'Q1', `it waits for card ${two}`]);
  assert.deepEqual(coming(e).filter((x) => x[0] === 'worker' && x[1] === 'B1'), [['worker', 'B1', `card ${two} to be done`]]);
  assert.match(e.ok(['next']), new RegExp(`B1 waits: card ${one} waits for card ${two} to be done; its worker continues in the same checkout once it is`));
  const t1 = tick(e);
  assert.doesNotMatch(t1, /started on B1/);
  assert.match(t1, /B2 dispatched/);
  await settle(e);
  assert.match(tick(e), /worker w1 started on B1/);
  assert.equal(columnOf(e, two), 'done');
  await settle(e);
  tick(e);
  assert.equal(columnOf(e, one), 'done');
  assert.ok(fs.existsSync(path.join(e.dir, 'again-B1.txt')));
}));

const waitsInBatch = (one, two) => `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync(fs.existsSync(once) ? 'again-' + label + '.txt' : 'work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B1' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { [${one}]: { state: 'stuck', note: 'card ${one} can be checked only once card ${two} is done' }, [${two}]: { state: 'done', proof: 'it works' } } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;

test('a stopped card made to wait for a card its own batch already has done does not rest the batch: its worker goes on and both land together', withEnv({}, async (e) => {
  setup(e);
  const one = tagged(e, 'first piece');
  const two = tagged(e, 'second piece');
  work(e, waitsInBatch(one, two));
  assert.match(tick(e), /A1 worker w1 started on B1/);
  assert.deepEqual(e.json(['show', 'B1']).cards.sort(), [one, two]);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  e.ok(['edit', `${one}`, '--after', `${two}`, '--words', 'it waits for the second piece']);
  e.ok(['answer', 'Q1', `it waits for card ${two}`]);
  assert.doesNotMatch(e.ok(['next']), new RegExp(`B1 waits: card ${one} waits for card ${two}`));
  assert.match(tick(e), /worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(columnOf(e, one), 'done');
  assert.equal(columnOf(e, two), 'done');
  assert.equal(batches(e).filter((x) => x.state === 'landed').length, 1);
}));

test('a batch whose card is done does not rest on its other card once the answer makes that card wait for a card outside the batch: its worker goes on, reports the waiting card, and the done card lands', withEnv({}, (e) => {
  board(e);
  const one = e.card('one', '[run] green', ['--tag', 'feature:work', '--words', 'go']);
  const two = e.card('two', '[run] green', ['--tag', 'feature:work', '--words', 'go']);
  const three = e.card('three', '[run] green', ['--tag', 'feature:work', '--words', 'go']);
  const wt = wtOf(e.ok(['dispatch', `${one},${two}`]));
  commitFile(wt, 'a.txt', 'a\n', `${one}: a`);
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { [one]: { state: 'done', proof: 'a' }, [two]: { state: 'stuck', note: 'card 2 can be checked only once card 3 is done' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  e.ok(['edit', `${two}`, '--after', `${three}`, '--words', `it waits for card ${three}`]);
  e.ok(['answer', 'Q1', `it waits for card ${three}`]);
  assert.doesNotMatch(e.ok(['next']), new RegExp(`B1 waits: card ${two} waits for card ${three}`));
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), new RegExp(`^\\d+\\. Card ${two} waits for card ${three}, as its record says\\. Report it "waiting", with no question:`, 'm'));
  fs.writeFileSync(inbox, JSON.stringify({ cards: { [one]: { state: 'done', proof: 'a' }, [two]: { state: 'waiting' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  assert.equal(columnOf(e, one), 'done');
  assert.equal(columnOf(e, two), 'ready');
  assert.match(e.ok(['show', `${two}`]), new RegExp(`blocked by: card ${three}`));
}));

test('the brief of a batch does not tell its worker to report a card waiting when its wait is a card of the same batch that is already done', withEnv({}, (e) => {
  board(e);
  const one = e.card('one', '[run] green', ['--tag', 'feature:work', '--words', 'go']);
  const two = e.card('two', '[run] green', ['--tag', 'feature:work', '--words', 'go']);
  const wt = wtOf(e.ok(['dispatch', `${one},${two}`]));
  commitFile(wt, 'a.txt', 'a\n', `${one}: a`);
  commitFile(wt, 'b.txt', 'b\n', `${two}: b`);
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { [one]: { state: 'stuck', note: 'card 1 can be checked only once card 2 is done' }, [two]: { state: 'done', proof: 'b' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  e.ok(['edit', `${one}`, '--after', `${two}`, '--words', 'it waits for the second piece']);
  e.ok(['answer', 'Q1', `it waits for card ${two}`]);
  assert.doesNotMatch(e.ok(['next']), new RegExp(`B1 waits: card ${one} waits for card ${two}`));
  assert.doesNotMatch(e.ok(['brief', 'B1'], { cwd: wt }), new RegExp(`Card ${one} waits for card ${two}`));
}));

test('a card whose only wait is a card of its own batch that is already done is not sent back to Ready: reported waiting it is refused, and reported done it lands with that batch', withEnv({}, (e) => {
  board(e);
  const one = e.card('one', '[run] green', ['--tag', 'feature:work', '--words', 'go']);
  const two = e.card('two', '[run] green', ['--tag', 'feature:work', '--words', 'go']);
  const wt = wtOf(e.ok(['dispatch', `${one},${two}`]));
  commitFile(wt, 'a.txt', 'a\n', `${one}: a`);
  commitFile(wt, 'b.txt', 'b\n', `${two}: b`);
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json');
  fs.writeFileSync(inbox, JSON.stringify({ cards: { [one]: { state: 'stuck', note: 'card 1 can be checked only once card 2 is done' }, [two]: { state: 'done', proof: 'b' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  e.ok(['edit', `${one}`, '--after', `${two}`, '--words', 'it waits for the second piece']);
  e.ok(['answer', 'Q1', `it waits for card ${two}`]);
  fs.writeFileSync(inbox, JSON.stringify({ cards: { [one]: { state: 'waiting' } } }));
  let refused;
  assert.equal(e.wrote(() => { refused = e.run(['report', 'B1'], { cwd: wt }); }), false);
  assert.match(refused.err, /is reported as waiting, but every card it waits for is done/);
  assert.notEqual(columnOf(e, one), 'ready');
  
  fs.writeFileSync(inbox, JSON.stringify({ cards: { [one]: { state: 'done', proof: 'a' }, [two]: { state: 'done', proof: 'b' } } }));
  e.ok(['report', 'B1'], { cwd: wt });
  tick(e);
  assert.equal(columnOf(e, one), 'done');
  assert.equal(columnOf(e, two), 'done');
  assert.equal(batches(e).filter((x) => x.state === 'landed').length, 1);
}));

function prBoard(e) {
  const check = script(e, 'check.mjs', 'process.exit(0);\n');
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  board(e, check, ['--local']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'deliver', 'pr', '--words', 'pull requests']);
  return e.card('a page', '[run] green', ['--tag', 'feature:work', '--area', 'pages', '--words', 'make the page']);
}

function stopOnCardOne(e, wt2, page, style) {
  commitFile(wt2, 'style.txt', 'bold\n', `${style}: style`);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B2.json'), JSON.stringify({ cards: { [style]: { state: 'stuck', note: `card ${style} can be checked only once card ${page} is done` } } }));
  e.ok(['report', 'B2'], { cwd: wt2 });
  assert.equal(e.json(['show', 'B2']).state, 'back');
  e.ok(['edit', `${style}`, '--after', `${page}`, '--words', 'it waits for the page']);
  e.ok(['answer', 'Q1', `it waits for card ${page}`]);
}

test('a stopped card made to wait for a card whose batch waits in a pull request it does not stand on rests its batch, whose checkout lacks that work', withEnv({}, (e) => {
  const page = prBoard(e);
  const style = e.card('a style for the page', '[run] green', ['--tag', 'feature:work', '--area', 'styles', '--words', 'style it']);
  const wt1 = wtOf(e.ok(['dispatch', `${page}`]));
  const wt2 = wtOf(e.ok(['dispatch', `${style}`]));
  commitFile(wt1, 'page.txt', 'the page\n', `${page}: page`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  stopOnCardOne(e, wt2, page, style);
  assert.match(e.ok(['next']), new RegExp(`B2 waits: card ${style} waits for card ${page}`));
}));

test('a stopped card made to wait for a card whose pull request its batch stands on does not rest the batch: that work is in its checkout', withEnv({}, (e) => {
  const page = prBoard(e);
  const wt1 = wtOf(e.ok(['dispatch', `${page}`]));
  commitFile(wt1, 'page.txt', 'the page\n', `${page}: page`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const style = e.card('a style for the page', '[run] green', ['--tag', 'feature:work', '--area', 'styles', '--after', `${page}`, '--words', 'style it']);
  const wt2 = wtOf(e.ok(['dispatch', `${style}`]));
  assert.ok(fs.existsSync(path.join(wt2, 'page.txt')));
  stopOnCardOne(e, wt2, page, style);
  assert.doesNotMatch(e.ok(['next']), new RegExp(`B2 waits: card ${style} waits for card ${page}`));
}));

test('a stopped card whose wait card has landed since its checkout was made is told to bring the target in before it goes on, and is not told once the checkout holds that work', withEnv({}, (e) => {
  board(e);
  const style = e.card('a style for the page', '[run] green', ['--area', 'styles', '--words', 'style it']);
  const page = e.card('a page', '[run] green', ['--area', 'pages', '--words', 'make the page']);
  const wt1 = wtOf(e.ok(['dispatch', `${style}`]));
  const wt2 = wtOf(e.ok(['dispatch', `${page}`]));
  commitFile(wt1, 'style.txt', 'bold\n', `${style}: style`);
  e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { [style]: { state: 'stuck', note: `card ${style} can be checked only once card ${page} is done` } } }) });
  e.ok(['edit', `${style}`, '--after', `${page}`, '--words', 'it waits for the page']);
  e.ok(['answer', 'Q1', `it waits for card ${page}`]);
  commitFile(wt2, 'page.txt', 'the page\n', `${page}: page`);
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  assert.equal(columnOf(e, page), 'done');
  assert.match(e.ok(['brief', 'B1']), new RegExp(`card ${page} landed in main, and this checkout does not hold its work yet: merge main into your branch \\(git merge main\\), then go on with card ${style}`));
  git(wt1, 'merge', '-q', '--no-edit', 'main');
  assert.doesNotMatch(e.ok(['brief', 'B1']), /does not hold its work yet/);
}));
