import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, parts } from './helpers.mjs';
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
  e.ok(['add', 'rules while planning', '--c', 'works', '--area', 'views', '--words', 'w']);
  e.ok(['add', 'other', '--c', 'works', '--area', 'views', '--words', 'w']);
}

function stopOn(e, batch, wt) {
  commitFile(wt, `${batch}.txt`, 'o\n', '2: other');
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${batch}.json`), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'work it now or leave it out?' }, 2: 'done' } }));
  return e.ok(['report', batch], { cwd: wt });
}

test('a lead that answers a second stop on the same card is told the card stays out of work until the owner speaks about it or its criteria change, and how to give it what the stops lacked', withEnv({}, (e) => {
  setup(e);
  stopOn(e, 'B1', wtOf(e.ok(['dispatch', '1', '2'])));
  const ctx = libCtx(e);
  const firstQ = e.events().filter((x) => x.do === 'question').at(-1).id;
  const first = e.ok(['brief', `L${openLead(ctx, 'stuck', firstQ).no}`]);
  assert.doesNotMatch(first, /stopped before/);
  assert.match(first, /^- an answer of yours frees card 1, and it goes on in work: its batch continues it, or it goes back to Ready and the next batch takes it\. When it should stay out of work \(set aside, put off, back to ideas\), that is the owner's, since only he puts an accepted card away: it waits for the lead, as Finish says$/m);
  const once = e.ok(['answer', 'Q1', 'leave card 1 out until the owner decides']);
  assert.match(once, /Q1 answered: recorded as D1 · cards 1 free/);
  assert.doesNotMatch(once, /stopped before/);
  e.ok(['cancel', 'B1', '--why', 'the lead leaves card 1 out']);
  assert.equal(e.json(['show', '1']).blocked, false);

  stopOn(e, 'B2', wtOf(e.ok(['dispatch', '1', '2'])));
  const againQ = e.events().filter((x) => x.do === 'question').at(-1).id;
  const second = e.ok(['brief', `L${openLead(libCtx(e), 'stuck', againQ).no}`]);
  assert.match(second, /^Card 1 stopped before, and the lead answered each stop itself \(D1; last: D1 \(lead\)[^\n]*leave card 1 out until the owner decides[^\n]*\)\. Each answer freed the card into Ready, and the next batch took it again: a ruling of yours keeps no card out of work\.$/m);
  assert.match(second, /^This is card 1's stop number 2 since the owner last spoke about it or its criteria or why changed: an answer of yours no longer frees it: the card stays out of work until the owner speaks about it or its criteria or why change, and this call waits for the lead\.$/m);
  const twice = e.ok(['answer', 'Q2', 'leave card 1 out until the owner decides']);
  assert.doesNotMatch(twice, /cards? 1 free/);
  assert.match(twice, /^card 1 stays out of work: it stopped 2 times on a question \(Q1 Q2\) since the owner last spoke about it or its criteria or why changed, and no ruling frees it: it waits until the owner speaks about it or its criteria or why change\. Give it what the stops lacked: minions edit 1 --add-c "<what the stops lacked>"$/m);
  assert.equal(e.json(['show', '1']).blocked, true, 'held before he is asked');
  e.ok(['cancel', 'B2', '--why', 'the lead leaves card 1 out']);

  const refused = e.run(['defer', '1', '--why', 'set aside by the lead']);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.all, /putting away the accepted card 1 is the owner's: it needs his exact words; nothing is recorded/);
  assert.match(refused.all, /to keep it out of work until he decides, ask him: minions ask .* --blocks 1; his question holds it, and no batch takes it until he answers/);

  e.ok(['ask', 'work the rules change now or leave it out?', ...parts({ blocks: '1' })]);
  assert.equal(e.json(['show', '1']).blocked, true);
  assert.equal(e.run(['dispatch', '1']).code === 0, false);
}));
