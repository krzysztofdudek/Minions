import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';

const NO_LOAD = /Load nothing here: no heavy check, load run, CPU burner or looped test\./;
const NO_TRACE = /Nothing you write into the repository names Minions, a board label \(B12, P12\) or a card number: no code, comment, test, file, commit message, branch or pull request; the Minions repository itself is the one exception\./;

function freshBoard(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`, '--check', `full=${chk}`]);
  e.ok(['set', 'checks.full.heavy', 'true', '--words', 'w']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'greet the visitor', '--c', '[run:full] it greets', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const worker = e.ok(['brief', 'B1'], { cwd: wt });
  commitFile(wt, 'hello.txt', 'hello\n', 'Greet the visitor');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const reviewer = e.ok(['brief', 'V1']);
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  const lead = e.ok(['brief', `L${openLead(ctx, 'shape', null).no}`]);
  assert.match(e.ok(['list', 'decisions']), /no decisions/);
  return { worker, reviewer, lead };
}

test('a fresh board with no decisions speaks English of its own: its briefs, digest and views hold no letter outside a to z, and they name no language for the owner', withEnv({}, (e) => {
  const { worker, reviewer, lead } = freshBoard(e);
  const shown = { worker, reviewer, lead, next: e.ok(['next']), show: e.ok(['show', '1']), cards: e.ok(['list', 'cards']), health: e.ok(['health']) };
  for (const [name, text] of Object.entries(shown)) {
    const foreign = [...text.matchAll(/\p{L}/gu)].map((m) => m[0]).filter((c) => !/[A-Za-z]/.test(c));
    assert.deepEqual(foreign, [], `${name} holds letters outside a to z`);
    assert.doesNotMatch(text, /\b(Polish|German|French|Spanish|Ukrainian)\b/, `${name} names a language for the owner`);
  }
  assert.match(worker, /carries "plain": 1 to 3 sentences for the owner, in the language of his own words here/);
  assert.match(reviewer, /carries "plain": 1 to 3 sentences for the owner, in the language of his own words here/);
}));

test('a fresh board with no decisions tells its worker and reviewer to leave no trace of the board in the repository and to load nothing on purpose, marks a heavy check not to be run, and tells no agent to clean up', withEnv({}, (e) => {
  const { worker, reviewer, lead } = freshBoard(e);
  assert.doesNotMatch(worker, /## (Boundaries|Rules in force for you)/);
  assert.match(worker, NO_TRACE);
  assert.match(worker, NO_LOAD);
  assert.match(worker, /^full: .* \(heavy: do not run it\)$/m);
  assert.match(reviewer, /^1\. Do not repeat a run the tool recorded green on this commit\. Load nothing here: no heavy check, load run, CPU burner or looped test\./m);
  assert.match(reviewer, /A sign of the board written into the repository \(Minions, a board label, a card number\) is a finding, unless it is Minions itself\./);
  for (const [name, text] of Object.entries({ worker, reviewer, lead })) {
    assert.doesNotMatch(text, /clean(?:ing)? up|clean-up|tidy|worktree remove|remove (?:your|the|its) (?:checkout|branch|container|temporary)/i, `${name} tells an agent to clean up`);
  }
}));
