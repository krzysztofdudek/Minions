import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, script, wtOf, codeOf } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { workerBrief } from '../../lib/briefs.mjs';
import { backReason } from '../../lib/moves.mjs';
import { conflicted } from '../../lib/turns.mjs';

const CHECK = "import fs from 'node:fs';\nconst bad = fs.readdirSync('.').filter((f) => f.startsWith('broken')).sort();\nbad.forEach((f, i) => console.log(`not ok ${i + 1} - ${f} (${i + 3}ms)`));\nprocess.exit(bad.length ? 1 : 0);\n";

const asking = (e) => new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });

// the board as it stands, with every past entry, run, ended agent and judged review thrown away
function forgetful(e) {
  const ctx = asking(e);
  const whole = ctx.board.bind(ctx);
  ctx.board = () => {
    const b = whole();
    b.events.length = 0;
    b.runs.clear();
    for (const index of Object.values(b.runIdx)) index.clear();
    for (const [id, a] of b.agents) if (a.state !== 'running') b.agents.delete(id);
    for (const [id, r] of b.reviews) if (r.verdict) b.reviews.delete(id);
    for (const batch of b.batches.values()) {
      batch.fails.length = 0;
      batch.backList.length = 0;
      batch.marks.length = 0;
    }
    return b;
  };
  return ctx;
}

function answers(ctx, label) {
  const b = ctx.board();
  const batch = [...b.batches.values()].find((x) => `B${x.no}` === label);
  return {
    tries: b.attemptsUsed(batch),
    rounds: b.roundsSpent(batch),
    why: backReason(b, batch),
    conflicts: conflicted(batch),
    green: b.greenTip(batch),
    open: b.lastVerdict(batch)?.verdict.findings.map((f) => f.title) ?? [],
    passed: b.passedAt(batch)?.tip ?? null,
    known: b.knownRed(null).map((k) => [k.check, k.card.no]),
    brief: String(workerBrief(ctx, batch, { reads: false })),
  };
}

function same(e, label) {
  const before = answers(asking(e), label);
  assert.deepEqual(answers(forgetful(e), label), before);
  return before;
}

test('With nothing but the present state, the tool tells how many tries and rounds a batch used since its last takeover, why it came back, and that a known red check is not charged to it.', withEnv({}, (e) => {
  e.board('g', ['--check', `fast=${script(e, 'suite.mjs', CHECK)}`]);
  e.ok(['probe', String(e.leaf('the suite stays green', '[run] the suite is green')), '--test', 'fast']);
  const first = e.card('a menu');
  const second = e.card('a footer');
  const report = (label, wt) => e.run(['report', label, '--done', 'all'], { cwd: wt }).all;

  const wt1 = wtOf(e.ok(['dispatch', String(first)]));
  const wt2 = wtOf(e.ok(['dispatch', String(second)]));
  commitFile(e.dir, 'broken-a.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt1, 'menu.txt', 'menu\n', 'menu');
  assert.match(report('B1', wt1), /^B1 not charged for fast: /m);

  commitFile(wt2, 'broken-b.txt', 'the batch breaks another test\n', 'footer');
  assert.match(report('B2', wt2), /^B2 back to you: landing check fast RED/m);
  const red = same(e, 'B2');
  assert.match(red.why, /^landing check red/);
  assert.equal(red.known.length, 1);
  assert.match(red.brief, /- landing check red \(R\d+\): not ok 1 - broken-a\.txt/);

  git(wt2, 'rm', '-q', 'broken-b.txt');
  git(wt2, 'commit', '-q', '-m', 'mend');
  commitFile(wt2, 'shared.txt', 'mine\n', 'shared');
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  report('B2', wt2);
  commitFile(e.dir, 'shared.txt', 'theirs\n', 'main moves');
  e.run(['land', 'B2']);
  const clash = same(e, 'B2');
  assert.match(clash.why, /^conflict with main in shared\.txt/);
  assert.deepEqual(clash.conflicts, { times: 1, files: ['shared.txt'] });

  e.ok(['takeover', 'B2', '--why', 'a fresh pair of eyes']);
  const taken = same(e, 'B2');
  assert.equal(taken.tries, 0);
  assert.match(taken.brief, /- conflict with main in shared\.txt/);

  const third = e.card('a door', '[see] ok', ['--class', 'critical']);
  const wt3 = wtOf(e.ok(['dispatch', String(third)]));
  commitFile(wt3, 'door.txt', 'door\n', 'door');
  assert.match(report('B3', wt3), /waits for a review/);
  const review = e.ok(['review', 'B3']);
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], breaks: { card: third, quote: 'ok' }, plain: 'The owner would lose time.', title: 'the door is wrong', why: 'it opens nothing', blocks: true, about: third }] }));
  e.ok(['verdict', 'V1', '--code', codeOf(review)]);
  const judged = same(e, 'B3');
  assert.equal(judged.rounds, 1);
  assert.deepEqual(judged.open, ['the door is wrong']);
  assert.match(judged.brief, /- V1 finding: the door is wrong: it opens nothing/);
  e.ok(['set', 'rounds', '1', '--words', 'w']);
  e.ok(['takeover', 'B3', '--why', 'a fresh pair of eyes']);
  const anew = same(e, 'B3');
  assert.equal(anew.rounds, 0);
  assert.match(anew.brief, /- V1 finding: the door is wrong/);
  commitFile(wt3, 'door.txt', 'door, mended\n', 'mend the door');
  assert.match(report('B3', wt3), /waits for a review/);
  assert.match(e.ok(['review', 'B3']), /^V2 open: batch B3 /m);
  assert.match(e.ok(['brief', 'V2']), /- V1 finding: the door is wrong[\s\S]*and the open findings below/);
  assert.equal(same(e, 'B3').rounds, 1);
}));
