import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile } from './helpers.mjs';

function setup(e) {
  const chk = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('BROKEN') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`]);
}

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function probeFile(e, rel, code) {
  const f = path.join(e.dir, '.minions', 'probes', ...rel.split('/'));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, code);
  return `node {probes}/${rel}`;
}

test('a critical batch waits for a review; a failing probe sends it back; the fix lands without a second review; round limit', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'auth check', '--c', 'works', '--c', '[see] reads well', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'auth.txt', 'open\n', '1: auth');
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt }), /B1 reported: waits for a review \(minions review B1\)/);
  assert.equal(e.run(['land', 'B1']).code, 1);
  const rv = e.ok(['review', 'B1']);
  assert.match(rv, /^V1 open: batch B1 · reviewer r1 · /m);
  assert.match(rv, /You are a Minions reviewer\. Go to .* and run: minions brief V1\./);
  assert.equal(e.run(['review', 'B1']).code, 1);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^# Reviewer brief · review V1 of batch B1$/m);
  assert.match(brief, /This batch holds a critical card/);
  const closed = probeFile(e, 'V1/closed.mjs', "import fs from 'node:fs';\nprocess.exit(fs.readFileSync('auth.txt', 'utf8').includes('closed') ? 0 : 1);\n");
  const passing = script(e, 'pass.mjs', 'process.exit(0)\n');
  inbox(e, 'V1', { findings: [
    { title: 'auth stays open', why: 'anyone gets in', where: 'auth.txt:1', blocks: true, probe: closed, about: 1 },
    { title: 'already fine', why: 'x', blocks: true, probe: passing },
    { title: 'naming', why: 'odd name', blocks: false, kind: 'idea' },
  ], covered: 'auth.txt', not_covered: 'nothing else' });
  const v = e.ok(['verdict', 'V1'], { cwd: wt });
  assert.match(v, /^V1 changes: B1 back to w1 · 1 confirmed finding \(P1\) · 2 cards filed \(2 3\)$/m);
  assert.match(v, /"already fine": its probe passes \(R\d+\): it becomes a card, not a blocker/);
  assert.equal(e.events().filter((x) => x.do === 'review.verdict')[0].by, 'r1');
  assert.equal(e.json(['show', '2']).column, 'ready');
  assert.equal(e.json(['show', '3']).column, 'ideas');
  const wb = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(wb, /- V1 finding: auth stays open: anyone gets in \(auth.txt:1\)\. Its probe P1 must pass\./);
  commitFile(wt, 'auth.txt', 'closed\n', '1: close it');
  const r2 = e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt });
  assert.match(r2, /B1 landed at .* · probes 1\/1 · 1 checking/);
  assert.match(e.ok(["show", "1"]), /said: \[see\] reads well: said "auth.txt"/);
  assert.equal(e.run(['see', '1', '--note', 'x', '--by', 'r1']).code, 0);
  assert.equal(e.json(['show', '1']).column, 'done');
  e.ok(['set', 'land.auto', 'false']);
  e.ok(['set', 'rounds', '2']);
  e.ok(['add', 'crit two', '--c', 'works', '--class', 'critical', '--area', 'auth2', '--words', 'w']);
  const wt2 = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt2, 'x.txt', 'x\n', '4: x');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  e.ok(['review', 'B2']);
  inbox(e, 'V2', { findings: [{ title: 'design flaw', why: 'breaks for admins', blocks: true, about: 4 }] });
  assert.match(e.ok(['verdict', 'V2']), /V2 changes: B2 back to w2 · 1 confirmed finding \(no probe\)/);
  commitFile(wt2, 'y.txt', 'y\n', '4: y');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /waits for a review/);
  const d = e.ok(['review', 'B2']);
  assert.match(d, /V3 open: batch B2 \(round 2 of 2\)/);
  assert.match(e.ok(['brief', 'V3']), /Round 2 of 2\. Read only the changes since [0-9a-f]{7} and the open findings below\./);
  inbox(e, 'V3', { findings: [{ title: 'design flaw', why: 'still', blocks: true, about: 4 }] });
  e.ok(['verdict', 'V3']);
  commitFile(wt2, 'z.txt', 'z\n', '4: z');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const r3 = e.run(['review', 'B2']);
  assert.equal(r3.code, 1);
  assert.match(r3.err, /B2 has had 2 rounds: hand it to another worker \(minions takeover B2 …\) or ask the owner/);
}));

test('a probe-less blocking finding outside a critical batch becomes a card', withEnv({}, (e) => {
  setup(e);
  e.ok(['mode', 'strict']);
  e.ok(['add', 'plain', '--c', 'works', '--area', 'p', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'p.txt', 'p\n', '1: p');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /waits for a review/);
  e.ok(['review', 'B1', '--reviewer', 'ann']);
  assert.equal(e.run(['review', 'B1', '--reviewer', 'w1']).code, 1);
  inbox(e, 'V1', { findings: [{ title: 'feels slow', why: 'maybe', blocks: true }] });
  const v = e.ok(['verdict', 'V1']);
  assert.match(v, /"feels slow": a blocking finding without a probe blocks only in a batch with a critical card: it becomes a card/);
  assert.match(v, /V1 approve: B1 · 1 card filed \(2\)/);
  assert.match(v, /B1 landed at/);
}));

test('debt accrues, a debt review clears it, its blocker leads Ready with the probe, [see] is satisfied, drift asks the owner', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'checkpoint.cards', '1']);
  e.ok(['add', 'one', '--c', '[see] reads well', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[see] reads well', '--area', 'b', '--words', 'w']);
  e.ok(['add', 'ready card', '--c', 'works', '--words', 'w']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt1, 'one.txt', '1\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'two.txt', '2\n', '2: two');
  const r = e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  assert.match(r, /debt 2 cards, \d+ lines: review due \(minions review --debt\)/);
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.match(e.ok(['next']), /review debt is over the threshold: 2 cards/);
  assert.equal(e.run(['review', '--debt', '--reviewer', 'w1']).code, 1);
  const d = e.ok(['review', '--debt']);
  assert.match(d, /V1 open: the debt of 2 batches \(2 cards, \d+ lines\)/);
  const wt = d.match(/ · (\S+)$/m)[1];
  assert.ok(fs.existsSync(wt));
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^# Reviewer brief · review V1 of everything landed since [0-9a-f]{7}$/m);
  assert.match(brief, /6\. Drift: does every change serve a card/);
  assert.match(brief, /A confirmed blocking finding becomes the first card in Ready and holds the release\./);
  const probe = probeFile(e, 'V1/no-two.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('two.txt') ? 1 : 0);\n");
  inbox(e, 'V1', { findings: [{ title: 'two.txt must not ship', why: 'leaks', blocks: true, probe, about: 2 }], drift: ['card 2 was never asked for'] });
  const v = e.ok(['verdict', 'V1']);
  assert.match(v, /V1 findings: 2 batches leave the debt · 1 card filed \(4\) · blocker 4 first in Ready · 1 drift question to the owner/);
  assert.ok(!fs.existsSync(wt));
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'checking');
  const ready = e.json(['list', 'cards', '--column', 'ready']).cards;
  assert.equal(ready[0].no, 4);
  assert.ok(ready[0].tags.includes('blocker'));
  assert.match(e.ok(['show', '4']), /probe P1/);
  assert.match(e.ok(['list', 'questions']), /Q1 to the owner: Drift seen by V1: card 2 was never asked for · default: leave it/);
  assert.match(e.ok(['health']), /debt: 0 cards/);
}));
