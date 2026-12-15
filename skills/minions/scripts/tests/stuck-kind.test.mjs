import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

test('a stuck question about a standing check that a lead ruled before names that ruling and offers a rule; another question offers none', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'briefs', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'briefs', '--words', 'w']);
  e.ok(['add', 'third', '--c', 'works', '--area', 'pages', '--words', 'w']);
  e.ok(['add', 'fourth', '--c', 'works', '--area', 'pages', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1', '2', '3', '4']));
  commitFile(wt, 'four.txt', 'four\n', '4: four');
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: {
    1: { state: 'stuck', note: 'May the standing probe P3 be replaced by a copy that passes the new key?' },
    2: { state: 'stuck', note: 'May the standing probe P4 be retired, since card 2 changes what it guards?' },
    3: { state: 'stuck', note: 'Which database should card 3 use, postgres or sqlite?' },
    4: 'done',
  } }));
  e.ok(['report', 'B1'], { cwd: wt });
  const [q1, q2, q3] = e.events().filter((x) => x.do === 'question');
  e.ok(['answer', `Q${q1.no}`, 'Yes: replace it, the card changes it on purpose.', '--by', 'lead']);
  const ruling = e.events().filter((x) => x.do === 'decision').at(-1);
  assert.equal(ruling.by, 'lead');

  const ctx = libCtx(e);
  const again = e.ok(['brief', `L${openLead(ctx, 'stuck', q2.id).no}`]);
  assert.match(again, new RegExp(`A question of this kind was ruled before, and this one may be the same: D${ruling.no} \\(lead\\) \\[card 1\\]: May the standing probe P3`));
  assert.match(again, /on the second time, when it is technical: answer it as above, and name in your note the rule the next question of this kind should follow: a rule beyond your own card is the lead's to record/);
  assert.doesNotMatch(again, /minions decide "<the rule, in plain words>"/);
  assert.match(again, /on the second time, when it is his/);
  assert.match(again, /on the second time, when it is his \(a consent, a ban, a change in what he gets\): it waits for the lead, as Finish says/);
  assert.doesNotMatch(again, /--act "1 rule/);
  assert.match(again, /minions list decisions/);

  const other = e.ok(['brief', `L${openLead(ctx, 'stuck', q3.id).no}`]);
  assert.doesNotMatch(other, /ruled before/);
  assert.doesNotMatch(other, /second time/);
  assert.doesNotMatch(other, /--act "1 rule/);
  assert.match(other, /minions list decisions/);
  assert.match(other, /minions answer Q3 "…"/);
}));
