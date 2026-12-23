import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, probeScript, wtOf } from '../board.mjs';
const PLAIN = 'The owner would lose time.';

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', ['--check', `fast=${chk}`]);
  commitFile(e.dir, 'README.md', 'Minions keeps a board.\n', 'the readme');
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
}

test('a sentence a batch adds to the product description reaches the reviewer as a change to what protects', withEnv({}, (e) => {
  setup(e);
  const no = e.card('mail', 'y', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'README.md', 'Minions keeps a board.\nMinions also mails you.\n', '1: say it');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^Changes to what protects, not cleared \(1\); you judge each one, on his words "reviewers may clear what they looked at":$/m);
  assert.match(brief, /^- B1: new sentence in the product description \(README\.md\): Minions also mails you\.$/m);
  assert.match(brief, /A new sentence of the product description, or a new command that shows a defect on a card this batch does not carry, is judged the same way/);
  assert.match(brief, /"flags": \[\{"flag": "B1", "clear": "<why it is right>"\}\]/);
}));

test('a standing check a batch files for a card it does not carry reaches the reviewer as a change to what protects', withEnv({}, (e) => {
  setup(e);
  const no = e.card('page', 'y', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'page.txt', 'x\n', '1: page');
  const fail = probeScript(e, 'f.mjs', 'process.exit(1)\n');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: 'done' }, found: [{ under: `${e.thing(no).brings[0].requirement}.1`, test: 'the page jumps', area: 'a', probe: fail }] }) });
  e.ok(['review', 'B1']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^Changes to what protects, not cleared \(1\); you judge each one, on his words "reviewers may clear what they looked at":$/m);
  assert.match(brief, new RegExp(`^- B1: new command P1 shows a defect on card ${no + 1}, which this batch does not carry: node \{probes\}/t/f\.mjs$`, 'm'));
  assert.match(brief, /"flags": \[\{"flag": "B1", "clear": "<why it is right>"\}\]/);
}));

test('a batch that adds neither a sentence to the product description nor a standing check gets no flag', withEnv({}, (e) => {
  setup(e);
  const no = e.card('page', 'y', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'page.txt', 'x\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const brief = e.ok(['brief', 'V1']);
  assert.doesNotMatch(brief, /Changes to what protects/);
  assert.doesNotMatch(brief, /new sentence in the product description/);
  assert.doesNotMatch(brief, /new command P/);
}));

test('a standing check a batch files for a card it does not carry reaches the debt review when the batch lands without a review', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', ['--check', `fast=${chk}`]);
  commitFile(e.dir, 'README.md', 'Minions keeps a board.\n', 'the readme');
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
  const no = e.card('page', 'y', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'page.txt', 'x\n', '1: page');
  const fail = probeScript(e, 'f.mjs', 'process.exit(1)\n');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: 'done' }, found: [{ under: `${e.thing(no).brings[0].requirement}.1`, test: 'the page jumps', area: 'a', probe: fail }] }) });
  e.ok(['review', '--debt']);
  assert.match(e.ok(['brief', 'V1']), new RegExp(`new command P1 shows a defect on card ${no + 1}, which this batch does not carry`));
}));
