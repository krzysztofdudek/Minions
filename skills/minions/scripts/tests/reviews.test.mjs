import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf, wtOf, stubDocker, PROCESSES, probeScript } from './helpers.mjs';
import { testClock } from '../lib/clock.mjs';

function setup(e) {
  const chk = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('BROKEN') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`]);
}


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
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt }), /B1 reported: waits for a review\. Your part is done\./);
  assert.equal(e.run(['land', 'B1']).code, 1);
  const rv = e.ok(['review', 'B1']);
  assert.match(rv, /^V1 open: batch B1 · reviewer r1 · /m);
  assert.match(rv, /You are a Minions reviewer\. Go to .* and run: minions brief V1 --code [a-z0-9]{12}\./);
  assert.equal(e.run(['review', 'B1']).code, 1);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^# Reviewer brief · review V1 of batch B1$/m);
  assert.match(brief, /This batch holds a critical card/);
  const closed = probeFile(e, 'V1/closed.mjs', "import fs from 'node:fs';\nprocess.exit(fs.readFileSync('auth.txt', 'utf8').includes('closed') ? 0 : 1);\n");
  const passing = probeFile(e, 'V1/pass.mjs', 'process.exit(0)\n');
  inbox(e, 'V1', { findings: [
    { breaks: { card: 1, quote: 'works' }, plain: 'The owner would lose time.', title: 'auth stays open', why: 'anyone gets in', where: 'auth.txt:1', blocks: true, probe: closed, about: 1 },
    { done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'already fine', why: 'x', blocks: true, probe: passing },
    { done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'naming', why: 'odd name', blocks: false, kind: 'idea' },
  ], covered: 'auth.txt', not_covered: 'nothing else' });
  assert.match(e.run(['verdict', 'V1'], { cwd: wt }).err, /needs the review's code/);
  const v = e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  assert.match(v, /^V1 changes: B1 back to w1 · 1 confirmed finding \(P1\) · 2 cards filed \(2 3\)$/m);
  assert.match(v, /"already fine": its probe passes \(R\d+\): it becomes a card, not a blocker/);
  assert.equal(e.events().filter((x) => x.do === 'review.verdict')[0].by, 'r1');
  assert.equal(e.json(['show', '2']).column, 'ideas');
  assert.equal(e.json(['show', '3']).column, 'ideas');
  const wb = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(wb, /- V1 finding: auth stays open: anyone gets in \(auth.txt:1\)\. Its probe P1 must pass\./);
  commitFile(wt, 'auth.txt', 'closed\n', '1: close it');
  const r2 = e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt });
  assert.match(r2, /B1 landed at .* · probes 1\/1 · cards 1 done/);
  assert.match(e.ok(['show', '1']), /said: \[see\] reads well: V1 by r1/);
  assert.equal(e.json(['show', '1']).column, 'done');
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'rounds', '2', '--words', 'w']);
  e.ok(['add', 'crit two', '--c', 'works', '--class', 'critical', '--area', 'auth2', '--words', 'w']);
  const wt2 = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt2, 'x.txt', 'x\n', '4: x');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const c2 = codeOf(e.ok(['review', 'B2']));
  inbox(e, 'V2', { findings: [{ done: ['[see] it is settled'], breaks: { card: 4, quote: 'works' }, plain: 'The owner would lose time.', title: 'design flaw', why: 'breaks for admins', blocks: true, about: 4 }] });
  assert.match(e.ok(['verdict', 'V2', '--code', c2]), /V2 changes: B2 back to w2 · 1 confirmed finding \(no probe\)/);
  commitFile(wt2, 'y.txt', 'y\n', '4: y');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /waits for a review/);
  const d = e.ok(['review', 'B2']);
  assert.match(d, /V3 open: batch B2 \(round 2 of 2\)/);
  assert.match(e.ok(['brief', 'V3']), /Round 2 of 2\. Read only the changes since [0-9a-f]{7} and the open findings below\./);
  inbox(e, 'V3', { findings: [{ done: ['[see] it is settled'], breaks: { card: 4, quote: 'works' }, plain: 'The owner would lose time.', title: 'design flaw', why: 'still', blocks: true, about: 4 }] });
  e.ok(['verdict', 'V3', '--code', codeOf(d)]);
  commitFile(wt2, 'z.txt', 'z\n', '4: z');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const r3 = e.run(['review', 'B2']);
  assert.equal(r3.code, 1);
  assert.match(r3.err, /B2 has had 2 rounds: hand it to another worker \(minions takeover B2 …\) or ask the owner/);
}));

test('a probe-less blocking finding outside a critical batch becomes a card', withEnv({}, (e) => {
  setup(e);
  e.ok(['mode', 'strict', '--words', 'w']);
  e.ok(['add', 'plain', '--c', 'works', '--area', 'p', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'p.txt', 'p\n', '1: p');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /waits for a review/);
  const c1 = codeOf(e.ok(['review', 'B1', '--reviewer', 'ann']));
  assert.equal(e.run(['review', 'B1', '--reviewer', 'w1']).code, 1);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'feels slow', why: 'maybe', blocks: true }] });
  const v = e.ok(['verdict', 'V1', '--code', c1]);
  assert.match(v, /"feels slow": a blocking finding without a probe blocks only in a batch with a critical card: it becomes a card/);
  assert.match(v, /V1 approve: B1 · 1 card filed \(2\)/);
  assert.match(v, /B1 landed at/);
}));

test('debt accrues, a debt review clears it, its blocker waits on the list of findings with the probe and leads Ready once the owner takes it in, [see] is satisfied, drift goes to the lead', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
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
  const wt = wtOf(d);
  assert.ok(fs.existsSync(wt));
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^# Reviewer brief · review V1 of everything landed since [0-9a-f]{7}$/m);
  assert.match(brief, /6\. Drift: does every change serve a card/);
  assert.match(brief, /A confirmed blocking finding waits on the list the owner reads and holds the release\./);
  const probe = probeFile(e, 'V1/no-two.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('two.txt') ? 1 : 0);\n");
  inbox(e, 'V1', { findings: [{ breaks: { card: 2, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'two.txt must not ship', why: 'leaks', blocks: true, probe, about: 2 }], drift: [{ question: 'The login page changed although you never asked for it: keep the change?', context: 'The sign-in screen got a new layout while other work was done.', options: ['leave it => the new layout stays', 'undo it => the sign-in screen goes back to how it was'], recommend: 1, because: 'nothing on it broke', meanwhile: 1 }] });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(v, /V1 findings: 2 batches leave the debt · 1 card filed \(4\) · blocker 4 waits on the list of findings the owner reads at the release · 1 drift entry to the lead \(V1 drift 1\)/);
  assert.ok(!fs.existsSync(wt));
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'checking');
  assert.equal(e.json(['show', '4']).column, 'ideas');
  e.ok(['accept', '4', '--words', 'fix it first']);
  const ready = e.json(['list', 'cards', '--column', 'ready']).cards;
  assert.equal(ready[0].no, 4);
  assert.ok(ready[0].tags.includes('blocker'));
  assert.match(e.ok(['show', '4']), /probe P1/);
  assert.equal(e.events().filter((x) => x.do === 'question').length, 0);
  assert.match(e.ok(['show', 'V1']), /^drift: The login page changed although you never asked for it: keep the change\? → waits for the lead \(V1 drift 1\)$/m);
  assert.match(e.ok(['next']), /V1 saw work that went beyond what was asked \(V1 drift 1\): "The login page changed.* +→ minions drift V1 1 --left\|--card <n> --note "<why, one line>" {3}or {3}when it goes against his words/m);
  assert.match(e.ok(['health']), /debt: 0 cards/);
}));

test('a drift entry that speaks to agents, or lacks a part, is refused, and nothing of the verdict is recorded', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'login', '--c', 'works', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const entry = { question: 'Cards 63 and 75 each changed the changelog: keep both?', context: 'The list of changes was written twice.', options: ['keep both => the list stays as it is', 'keep one => one of the two goes'], recommend: 2, because: 'one list is easier to read', meanwhile: 1 };
  const before = e.events().length;
  for (const [drift, what] of [
    [[entry], /drift entry 1 \("Cards 63 and 75 each changed the changelog: keep …"\) may reach the owner, and the question does not stand: it holds a card or batch number/],
    [['The changelog was rewritten twice: keep both?'], /drift entry 1 \("The changelog was rewritten twice: keep both\?"\) may reach the owner, and the context does not stand: it is missing/],
    [[{ ...entry, question: 'The list of changes was written twice: keep both?', meanwhile: undefined }], /what happens meanwhile does not stand: it is not said/],
    [[{ ...entry, question: 'The list of changes was written twice: keep both?', meanwhile: undefined, blocks: [1] }], /holds cards: a drift entry holds none/],
  ]) {
    inbox(e, 'V1', { findings: [], drift });
    const r = e.run(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
    assert.equal(r.code, 1);
    assert.match(r.err, what);
    assert.match(r.err, /nothing is recorded/);
  }
  assert.equal(e.events().length, before);
}));

test('the review code: verdict and brief need the code of the review; the worker of the batch cannot hand in a verdict', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'login', '--c', 'works', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const code = codeOf(rv);
  assert.match(code, /^[a-z0-9]{12}$/);
  const open = e.events().find((x) => x.do === 'review.open');
  assert.equal(open.code, undefined);
  const stored = e.events().find((x) => x.do === 'review.code' && x.review === open.id);
  assert.equal(stored.code, crypto.createHash('sha256').update(`${open.id}:${code}`).digest('hex'));
  assert.ok(!JSON.stringify(e.events()).includes(`"${code}"`));
  inbox(e, 'V1', { findings: [], covered: 'everything' });
  const none = e.run(['verdict', 'V1'], { cwd: wt });
  assert.equal(none.code, 1);
  assert.match(none.err, /the verdict of V1 needs the review's code/);
  assert.match(none.err, /^try: minions verdict V1 --code "<the code from your prompt>"$/m);
  const wrong = e.run(['verdict', 'V1', '--code', 'zzzzzz'], { cwd: wt });
  assert.equal(wrong.code, 1);
  assert.match(wrong.err, /that is not the code of V1/);
  assert.ok(!e.events().some((x) => x.do === 'review.verdict'));
  assert.equal(e.run(['brief', 'V1', '--code', 'zzzzzz']).code, 1);
  assert.match(e.ok(['brief', 'V1']), /^Then run: minions verdict V1 --code <the code from your prompt>$/m);
  assert.match(e.ok(['brief', 'V1', '--code', code]), new RegExp(`^Then run: minions verdict V1 --code ${code}$`, 'm'));
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^V1 approve: B1/m);
  assert.equal(e.events().find((x) => x.do === 'review.verdict').by, 'r1');
}));

test('a debt review asked for again while one is open brings that review again and opens no second one', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'one', '--c', '[see] reads well', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[see] reads well', '--area', 'b', '--words', 'w']);
  e.ok(['done', '1', '2', '--note', 'finished by hand']);
  assert.match(e.ok(['review', '--debt']), /^V1 open: the debt/m);
  assert.match(e.ok(['review', '--debt']), /^V1 open: the debt/m);
  assert.doesNotMatch(e.ok(['list', 'reviews']), /^V2 /m);
  e.ok(['add', 'three', '--c', '[see] reads well', '--area', 'c', '--words', 'w']);
  e.ok(['done', '3', '--note', 'finished by hand']);
  assert.match(e.ok(['review', '--debt']), /^V1 open: the debt/m);
  assert.doesNotMatch(e.ok(['list', 'reviews']), /^V2 /m);
}));

test('after a debt review, the [see] criteria of a card a blocker is about are satisfied when the blocker card is done', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'checkpoint.cards', '5', '--words', 'w']);
  e.ok(['add', 'two', '--c', '[see] reads well', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'two.txt', '2\n', '1: two');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.deepEqual(e.json(['next']).moves.filter((m) => !m.thread), [], 'nothing needs a move but setting the lead thread');
  assert.doesNotMatch(e.ok(['next']), /review --debt/, 'a drained board offers no debt review: its debt waits for the release');
  const d = e.ok(['review', '--debt']);
  assert.match(d, /V1 open: the debt of 1 batch \(1 card, \d+ lines?\)/);
  const probe = probeFile(e, 'V1/fixed.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('fixed.txt') ? 0 : 1);\n");
  inbox(e, 'V1', { findings: [{ breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'two misses a case', why: 'users hit it', blocks: true, probe, about: 1 }] });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(v, /^V1 findings: 1 batch leaves the debt · 1 card filed \(2\) · blocker 2 waits on the list of findings the owner reads at the release$/m);
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.equal(e.json(['show', '2']).column, 'ideas');
  e.ok(['accept', '2', '--words', 'fix it']);
  assert.equal(e.json(['show', '2']).column, 'ready');
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'fixed.txt', 'f\n', '2: fixed');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /B2 landed at .* cards 2 done/);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test("under closed intake a confirmed blocker of a debt review waits on the list of findings, with the review's idea, and holds the gate", withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'two', '--c', '[see] reads well', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'two.txt', '2\n', '1: two');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['set', 'intake', 'closed', '--words', 'only what I accept']);
  const d = e.ok(['review', '--debt']);
  const probe = probeFile(e, 'V1/fixed.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('fixed.txt') ? 0 : 1);\n");
  inbox(e, 'V1', { findings: [{ breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'two misses a case', why: 'users hit it', blocks: true, probe, about: 1 }, { done: ['[see] it is settled'], breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'a nicer word', why: 'reads better', kind: 'idea' }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /blocker 2 waits on the list of findings the owner reads at the release/);
  assert.equal(e.json(['show', '2']).column, 'ideas');
  assert.equal(e.json(['show', '3']).column, 'ideas');
  assert.deepEqual(e.json(['owner']).waiting.map((w) => [w.kind, w.label]), []);
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no).sort(), [2, 3]);
  assert.doesNotMatch(e.ok(['next']), /idea waits for a word/);
  assert.match(e.run(['gate']).out, /^not ready: .*1 blocker waiting in ideas/m);
}));

test('a finding filed from a review before its verdict is not accepted; after the verdict it is', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'page', '--c', 'works', '--class', 'critical', '--area', 'p', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'p.txt', 'p\n', '1: p');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'early', '--kind', 'defect', '--from', 'V1']), /^2 ideas/m);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'a small defect', why: 'users see it', blocks: false }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)]), /1 card filed \(3\)/);
  assert.equal(e.json(['show', '3']).column, 'ideas');
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'late', '--kind', 'defect', '--from', 'V1', '--probe', fail]), /^4 ready \(defect from V1\)/m);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'late and unshown', '--kind', 'defect', '--from', 'V1']), /^5 ideas/m);
  assert.equal(e.json(['show', '2']).column, 'ideas');
}));

test('a drift entry the lead passes on keeps the option the reviewer names, written in the owner\'s language', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'Zróbcie to porządnie od początku']);
  e.ok(['add', 'a page', '--c', '[see] ok', '--words', 'Chcę zobaczyć nową stronę']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = codeOf(e.ok(['review', '--debt']));
  inbox(e, 'V1', { findings: [], drift: [{ question: 'Zmieniła się strona logowania, o co nie prosisz: zostawić tę zmianę?', context: 'Ekran logowania dostał nowy układ przy innej pracy.', options: ['zostawić jak jest => nowy układ zostaje', 'cofnąć => ekran wraca do poprzedniego wyglądu'], recommend: 1, because: 'nic się na nim nie zepsuło', nothing_waits: false, meanwhile: 1 }] });
  e.ok(['verdict', 'V1', '--code', code]);
  const ask = e.json(['board']).matters.find((m) => m.kind === 'drift').cmd.match(/(ask "Zmieniła się.*--meanwhile 1 --scope card:1), then minions drift V1 1 --asked <Q>/)[1];
  assert.match(ask, /--option "zostawić jak jest => nowy układ zostaje"/);
  e.ok(['ask', '--scope', 'once', 'Zmieniła się strona logowania, o co nie prosisz: zostawić tę zmianę?', '--context', 'Ekran logowania dostał nowy układ przy innej pracy.', '--option', 'zostawić jak jest => nowy układ zostaje', '--option', 'cofnąć => ekran wraca do poprzedniego wyglądu', '--recommend', '1', '--because', 'nic się na nim nie zepsuło', '--meanwhile', '1']);
  assert.match(e.ok(['drift', 'V1', '1', '--asked', 'Q1', '--note', 'he sees the screen']), /^V1 drift 1 settled: asked the owner as Q1 · he sees the screen$/m);
  assert.match(e.ok(['list', 'questions']), /o co nie prosisz: zostawić tę zmianę\? · default: zostawić jak jest · drift seen by V1$/m);
  assert.match(e.ok(['show', 'V1']), /→ asked the owner as Q1, not answered yet \(V1 drift 1\): he sees the screen$/m);
}));

test('the lead settles a drift entry with what became of it: left by a ruling that reaches nobody, or filed as a card', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'login', '--c', 'works', '--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const entry = (question) => ({ question, context: 'The work needs this settled.', options: ['leave it => it stays as it is', 'undo it => it goes back'], recommend: 1, because: 'nothing broke', nothing_waits: true });
  inbox(e, 'V1', { findings: [], drift: [entry('A page changed: keep it?'), entry('A footer changed: keep it?')] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)]), /^V1 approve: B1 · 2 drift entries to the lead \(V1 drift 1, V1 drift 2\)$/m);
  const [first] = e.json(['board']).matters.filter((m) => m.kind === 'drift');
  assert.match(first.line, /^V1 saw work that went beyond what was asked \(V1 drift 1\): "A page changed: keep it\?"$/);
  assert.match(first.cmd, /^minions drift V1 1 --left\|--card <n> --note "<why, one line>" {3}or {3}when it goes against his words or changes what he sees or gets: minions ask "A page changed: keep it\?" .*--nothing-waits --scope card:1, then minions drift V1 1 --asked <Q> --note "<why, one line>"$/);
  assert.equal(e.events().filter((x) => x.do === 'lead.open').length, 0);
  const before = e.events().length;
  assert.match(e.run(['drift', 'V1', '1', '--note', 'fine']).err, /a drift entry is settled with one of --left, --card, --asked/);
  assert.match(e.run(['drift', 'V1', '1', '--left', '--card', '1', '--note', 'fine']).err, /a drift entry is settled with one of --left, --card, --asked/);
  assert.match(e.run(['drift', 'V1', '3', '--left', '--note', 'fine']).err, /V1 has no drift entry 3: open ones are 1 2/);
  assert.equal(e.events().length, before);
  assert.match(e.ok(['drift', 'V1', '1', '--left', '--note', 'nobody sees it']), /^V1 drift 1 settled: left as it is, recorded as D1 · nobody sees it$/m);
  assert.match(e.ok(['show', 'D1']), /Drift seen by V1, left as it is: A page changed: keep it\? Why: nobody sees it/);
  assert.match(e.ok(['show', 'D1']), /reaches nobody/);
  assert.match(e.ok(['show', '1']), /^ {2}D1 \(lead\): Drift seen by V1, left as it is: .* · reaches nobody \(recorded once\)$/m);
  e.ok(['add', 'put the footer back', '--c', 'works', '--plain', 'The footer looks as before.', '--from', 'V1']);
  e.ok(['drift', 'V1', '2', '--card', '2', '--note', 'he never asked']);
  const shown = e.ok(['show', 'V1']);
  assert.match(shown, /^drift: A page changed: keep it\? → left as it is \(D1, V1 drift 1\): nobody sees it$/m);
  assert.match(shown, /^drift: A footer changed: keep it\? → filed as card 2 \(V1 drift 2\): he never asked$/m);
  assert.equal(e.events().filter((x) => x.do === 'question').length, 0);
  assert.doesNotMatch(e.ok(['next']), /saw work that went beyond/);
}));

test('a card waiting for a look is named in the debt brief, and the debt verdict gives it the look and moves it on', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'checking');
  const d = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^## Waiting for a look$/m);
  assert.match(brief, /^Each card here waits for a look\. This review gives it/m);
  assert.match(brief, /^1 · page   \[.*\]   \[see\] reads well · landed .* \(B1\)$/m);
  inbox(e, 'V1', { findings: [], covered: 'page.txt' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /^V1 /m);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.match(e.ok(['show', '1']), /said: \[see\] reads well: V1 by r1/);
}));

test('a card that waits for a look longer than checkpoint.look is a debt move, though the debt is far under the card count', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'checkpoint.look', '60', '--words', 'w']);
  e.ok(['set', 'wip', '1']);
  e.ok(['add', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'later', '--c', 'works', '--area', 'other', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.doesNotMatch(e.ok(['next']), /waited for a look/);
  testClock.shift(59 * 60000);
  assert.doesNotMatch(e.ok(['next']), /waited for a look/);
  testClock.shift(2 * 60000);
  assert.match(e.ok(['next']), /1 card has waited for a look longer than 60 min: review the debt/);
  assert.match(e.ok(['review', '--debt']), /^V1 open: the debt of 1 batch \(1 card, \d+ lines?\)/m);
}));

function debtReview(e) {
  setup(e);
  e.ok(['add', 'one', '--c', 'works', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'one.txt', '1\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  return e.ok(['review', '--debt']);
}

function verdictWithDocker(e, opened, docker) {
  inbox(e, 'V1', { findings: [] });
  const was = process.env.PATH;
  process.env.PATH = docker.PATH;
  try {
    return e.ok(['verdict', 'V1', '--code', codeOf(opened)]);
  } finally {
    process.env.PATH = was;
  }
}

test('a debt review removes the dev container started in its checkout when the verdict is in, and no other', { skip: process.platform === 'win32' && 'a stub run by its shebang line' }, withEnv({}, (e) => {
  const opened = debtReview(e);
  const wt = wtOf(opened);
  const elsewhere = path.join(e.base, 'elsewhere');
  const docker = stubDocker(e, { id1: wt, id2: elsewhere });
  verdictWithDocker(e, opened, docker);
  assert.ok(!fs.existsSync(wt));
  assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
  assert.deepEqual(docker.left(), { id2: elsewhere });
}));

test('a debt review whose checkout git cannot remove keeps its dev container', { skip: process.platform === 'win32' && 'a stub run by its shebang line' }, withEnv({}, (e) => {
  const opened = debtReview(e);
  const wt = wtOf(opened);
  git(e.dir, 'worktree', 'lock', wt);
  const docker = stubDocker(e, { id1: wt });
  const v = verdictWithDocker(e, opened, docker);
  assert.match(v, /^V1 findings: 1 batch leaves the debt/m);
  assert.match(v, new RegExp(`^the checkout ${wt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} stays: `, 'm'));
  assert.ok(fs.existsSync(wt));
  assert.deepEqual(docker.calls('rm'), []);
  assert.deepEqual(docker.left(), { id1: wt });
}));

test('a blocking finding whose probe fails for another reason than the defect does not block: it becomes a card without it', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'auth check', '--c', 'works', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'auth.txt', 'open\n', '1: auth');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'cannot look', why: 'its setup broke', blocks: true, probe: probeFile(e, 'V1/blind.mjs', 'process.exit(2)\n') }], covered: 'auth.txt', not_covered: 'nothing else' });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  assert.match(v, /"cannot look": its probe shows nothing \(R\d+\): it exits 2, not 1: a probe exits 1 to show its fault, and any other failure says it could not run; it becomes a card, not a blocker/);
  assert.doesNotMatch(v, /confirmed finding/);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
}));

test('a blocking finding beyond what is written blocks nothing: its failing probe neither sends a batch back nor probes its card', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'auth check', '--c', 'works', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'auth.txt', 'open\n', '1: auth');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const fails = probeFile(e, 'V1/fails.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'no logout button', why: 'users hit it', blocks: true, probe: fails, about: 1 }], covered: 'auth.txt', not_covered: 'nothing else' });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  assert.match(v, /"no logout button": it breaks nothing written, so it blocks nothing: it becomes a task that waits for a yes/);
  assert.match(v, /^V1 approve: B1 · 1 card filed \(2\)/m);
  assert.match(v, /B1 landed at /m);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  assert.equal(e.json(['show', '2']).column, 'ideas');
}));

test('a blocking finding beyond what is written blocks nothing in a debt review either: no blocker goes to the top of Ready', withEnv({}, (e) => {
  const opened = debtReview(e);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'no logout button', why: 'users hit it', blocks: true, probe: probeFile(e, 'V1/fails.mjs', 'process.exit(1)\n'), about: 1 }], covered: 'all', not_covered: 'nothing else' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(opened)]), /"no logout button": it breaks nothing written, so it blocks nothing: it becomes a task that waits for a yes/);
  assert.equal(e.json(['show', '2']).column, 'ideas');
  assert.ok(!e.json(['list', 'cards', '--column', 'ready']).cards.some((c) => c.tags.includes('blocker')));
}));
