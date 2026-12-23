import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, SCRIPT, codeOf, parts, probeScript, wtOf } from '../board.mjs';

const inboxDir = (e) => path.join(e.dir, '.minions', 'local', 'inbox');

test('init, dispatch and review make sure the inbox exists', withEnv({}, (e) => {
  e.board('g', ['--mode', 'strict']);
  assert.ok(fs.statSync(inboxDir(e)).isDirectory());
  const card = e.card('a', '[see] ok', ['--area', 'a', '--words', 'w']);
  fs.rmSync(inboxDir(e), { recursive: true });
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  assert.ok(fs.statSync(inboxDir(e)).isDirectory());
  commitFile(wt, 'a.txt', 'a\n', 'a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  fs.rmSync(inboxDir(e), { recursive: true });
  e.ok(['review', 'B1']);
  assert.ok(fs.statSync(inboxDir(e)).isDirectory());
}));

test('a probe-less blocking finding of a critical batch: [see] holds after a delta round with no confirmed finding', withEnv({}, (e) => {
  e.board('g');
  const card = e.card('crit', '[see] reads well', ['--class', 'critical', '--area', 'c', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'c.txt', 'c\n', '1: c');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'c.txt'], { cwd: wt });
  const c1 = codeOf(e.ok(['review', 'B1']));
  fs.writeFileSync(path.join(inboxDir(e), 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], breaks: { card, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'admins lose access', blocks: true, about: card }] }));
  assert.match(e.ok(['verdict', 'V1', '--code', c1]), /V1 changes/);
  commitFile(wt, 'c.txt', 'safe\n', '1: safe');
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'c.txt'], { cwd: wt }), /waits for a review/);
  const c2 = codeOf(e.ok(['review', 'B1']));
  fs.writeFileSync(path.join(inboxDir(e), 'V2.json'), JSON.stringify({ findings: [] }));
  assert.match(e.ok(['verdict', 'V2', '--code', c2]), new RegExp(`B1 landed at .* · card(s)? ${card} done`));
  assert.equal(e.json(['show', String(card)]).column, 'done');
}));

test('own name: outputs of several lines name the long form once; counts take singular and plural; init words show once', withEnv({}, (e) => {
  const chk = script(e, 'ok.mjs', 'process.exit(0)\n');
  e.board('g', ['--words', 'start it', '--check', `fast=${chk}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const card = e.card('a', '[see] ok', ['--area', 'a', '--tag', 'feature:work', '--words', 'w']);
  const noBin = { PATH: process.env.PATH };
  const long = `node "${SCRIPT}"`;
  for (const args of [['next'], ['owner'], ['health']]) {
    const out = e.ok(args, { env: noBin });
    const lines = out.split('\n');
    assert.equal(lines[0], `minions below is: ${long}`, args[0]);
    assert.equal(out.split(long).length, 2, args[0]);
  }
  assert.match(e.ok(['next'], { env: noBin }), new RegExp(`→ minions dispatch ${card}$`, 'm'));
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const brief = e.ok(['brief', 'B1'], { env: noBin, cwd: wt });
  assert.doesNotMatch(brief, /minions below is/);
  assert.ok(brief.split('\n').includes(`Then run: ${long} report B1`), brief);
  assert.match(e.ok(['next'], { env: noBin }).split('\n')[1], /^Minions · g$/);
  assert.doesNotMatch(e.ok(['next']), /minions below is/);
  const words = e.json(['owner']).words.filter((w) => w.words === 'start it');
  assert.deepEqual(words.map((w) => [w.what, w.via]), [['board set up, 2 settings, trace', 'lead']]);
  assert.match(e.ok(['health']), /side work: 0 commits/);
  e.ok(['set', 'stale', '0']);
  commitFile(e.dir, 'side.txt', 'x\n', 'side');
  assert.match(e.ok(['health']), /side work: 1 commit\b/);
}));

test('ask --option keeps the choices on the question for show, owner and the board JSON', withEnv({}, (e) => {
  e.board('g');
  assert.match(e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ options: ['gold', 'bone'], meanwhile: 'gold' })]), /Q1 asked to the owner/);
  const show = e.ok(['show', 'Q1']);
  assert.match(show, /^option 1: gold => the work goes on that way$/m);
  assert.match(show, /^option 2: bone => the work goes on that way$/m);
  assert.deepEqual(e.json(['show', 'Q1']).options, ['gold', 'bone']);
  assert.match(e.ok(['owner']), /Q1: which colour\?   → .*\n   context: .*\n   option 1: gold => the work goes on that way\n   option 2: bone => the work goes on that way\n/);
  const w = e.state().waiting.find((x) => x.label === 'Q1');
  assert.deepEqual(w.options, ['gold', 'bone']);
  assert.ok(!e.state().waiting.some((x) => x.kind === 'return'));
}));

test('a probe of the batch that fails only after the merge is a landing failure of kind probe', withEnv({}, (e) => {
  e.board('g');
  const probe = probeScript(e, 'p.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('x.txt') && !fs.existsSync('other.txt') ? 0 : 1);\n");
  const card = e.card('x', '[see] ok', ['--area', 'x', '--words', 'w']);
  e.ok(['probe', String(card), probe]);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'x.txt', 'x\n', 'x');
  commitFile(e.dir, 'other.txt', 'o\n', 'other');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /B1 back to you: P1 still fails after the merge/);
  const [fail] = e.thing('B1').fails;
  assert.equal(fail.kind, 'probe');
  assert.match(e.ok(['health']), /red landings: 1 · red 0, tests 0, probe 1, guard 0/);
}));
