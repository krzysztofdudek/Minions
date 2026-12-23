import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, SCRIPT, codeOf, parts, probeScript } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const inboxDir = (e) => path.join(e.dir, '.minions', 'local', 'inbox');

test('init, dispatch and review make sure the inbox exists', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go', '--mode', 'strict']);
  assert.ok(fs.statSync(inboxDir(e)).isDirectory());
  e.ok(['add', 'a', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  fs.rmSync(inboxDir(e), { recursive: true });
  const wt = wtOf(e.ok(['dispatch', '1']));
  assert.ok(fs.statSync(inboxDir(e)).isDirectory());
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  fs.rmSync(inboxDir(e), { recursive: true });
  e.ok(['review', 'B1']);
  assert.ok(fs.statSync(inboxDir(e)).isDirectory());
}));

test('a probe-less blocking finding of a critical batch: [see] holds after a delta round with no confirmed finding', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'crit', '--c', '[see] reads well', '--class', 'critical', '--area', 'c', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'c.txt', 'c\n', '1: c');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'c.txt'], { cwd: wt });
  const c1 = codeOf(e.ok(['review', 'B1']));
  fs.writeFileSync(path.join(inboxDir(e), 'V1.json'), JSON.stringify({ findings: [{ done: ['[see] it is settled'], breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'unsafe', why: 'admins lose access', blocks: true, about: 1 }] }));
  assert.match(e.ok(['verdict', 'V1', '--code', c1]), /V1 changes/);
  commitFile(wt, 'c.txt', 'safe\n', '1: safe');
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'c.txt'], { cwd: wt }), /waits for a review/);
  const c2 = codeOf(e.ok(['review', 'B1']));
  fs.writeFileSync(path.join(inboxDir(e), 'V2.json'), JSON.stringify({ findings: [] }));
  assert.match(e.ok(['verdict', 'V2', '--code', c2]), /B1 landed at .* · card(s)? 1 done/);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('own name: outputs of several lines name the long form once; counts take singular and plural; init words show once', withEnv({}, (e) => {
  const chk = script(e, 'ok.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'start it', '--check', `fast=${chk}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', 'a', '--c', '[see] ok', '--area', 'a', '--tag', 'feature:work', '--words', 'w']);
  const noBin = { PATH: process.env.PATH };
  const long = `node "${SCRIPT}"`;
  for (const args of [['next'], ['owner'], ['health']]) {
    const out = e.ok(args, { env: noBin });
    const lines = out.split('\n');
    assert.equal(lines[0], `minions below is: ${long}`, args[0]);
    assert.equal(out.split(long).length, 2, args[0]);
  }
  assert.match(e.ok(['next'], { env: noBin }), /→ minions dispatch 1$/m);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const brief = e.ok(['brief', 'B1'], { env: noBin, cwd: wt });
  assert.doesNotMatch(brief, /minions below is/);
  assert.ok(brief.split('\n').includes(`Then run: ${long} report B1`), brief);
  assert.match(e.ok(['next'], { env: noBin }).split('\n')[1], /^Minions · g$/);
  assert.doesNotMatch(e.ok(['next']), /minions below is/);
  const words = e.json(['owner']).words.filter((w) => w.words === 'start it');
  assert.deepEqual(words.map((w) => [w.what, w.via]), [['board set up, 2 settings', 'lead']]);
  assert.match(e.ok(['health']), /side work: 0 commits/);
  e.ok(['set', 'stale', '0']);
  commitFile(e.dir, 'side.txt', 'x\n', 'side');
  assert.match(e.ok(['health']), /side work: 1 commit\b/);
}));

test('ask --option keeps the choices on the question for show, owner and the board JSON', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  assert.match(e.ok(['ask', '--scope', 'once', 'which colour?', ...parts({ options: ['gold', 'bone'], meanwhile: 'gold' })]), /Q1 asked to the owner/);
  const show = e.ok(['show', 'Q1']);
  assert.match(show, /^option 1: gold => the work goes on that way$/m);
  assert.match(show, /^option 2: bone => the work goes on that way$/m);
  assert.deepEqual(e.json(['show', 'Q1']).options, ['gold', 'bone']);
  assert.match(e.ok(['owner']), /Q1: which colour\?   → .*\n   context: .*\n   option 1: gold => the work goes on that way\n   option 2: bone => the work goes on that way\n/);
  const w = e.json(['board']).waiting.find((x) => x.label === 'Q1');
  assert.deepEqual(w.options, ['gold', 'bone']);
  assert.ok(!e.json(['board']).waiting.some((x) => x.kind === 'return'));
}));

test('a probe of the batch that fails only after the merge is a landing failure of kind probe', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const probe = probeScript(e, 'p.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('x.txt') && !fs.existsSync('other.txt') ? 0 : 1);\n");
  e.ok(['add', 'x', '--c', '[see] ok', '--area', 'x', '--words', 'w']);
  e.ok(['probe', '1', probe]);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  commitFile(e.dir, 'other.txt', 'o\n', 'other');
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /B1 back to you: P1 still fails after the merge/);
  const fail = e.events().find((x) => x.do === 'batch.fail');
  assert.equal(fail.kind, 'probe');
  assert.match(e.ok(['health']), /red landings: 1 · red 0, tests 0, probe 1, guard 0/);
}));
