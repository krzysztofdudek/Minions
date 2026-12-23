import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf, wtOf, stubDocker, inlineScript, handedIn } from '../board.mjs';

function setup(e) {
  const chk = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('BROKEN') ? 1 : 0);\n");
  e.board('the goal', e.passing(chk));
}

const filedIn = (out, re = /cards? filed \(([\d ]+)\)/) => out.match(re)[1].split(' ').map(Number);

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

test('a critical batch waits for a review; a failing probe sends it back; the fix lands without a second review; round limit', withEnv({}, (e) => {
  setup(e);
  const auth = e.card('auth check', ['[run] works', '[see] reads well'], ['--class', 'critical', '--area', 'auth', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(auth)]));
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
  const closed = inlineScript("import fs from 'node:fs';\nprocess.exit(fs.readFileSync('auth.txt', 'utf8').includes('closed') ? 0 : 1);\n");
  const passing = inlineScript('process.exit(0)\n');
  inbox(e, 'V1', { findings: [
    { breaks: { card: auth, quote: 'works' }, plain: 'The owner would lose time.', title: 'auth stays open', why: 'anyone gets in', where: 'auth.txt:1', blocks: true, probe: closed, about: auth },
    { done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'already fine', why: 'x', blocks: false, probe: passing },
    { done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'naming', why: 'odd name', blocks: false },
  ], covered: 'auth.txt', not_covered: 'nothing else' });
  assert.match(e.run(['verdict', 'V1'], { cwd: wt }).err, /needs the review's code/);
  const v = e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  assert.match(v, /^V1 changes: B1 back to w1 · 1 confirmed finding \(P1\) · 2 cards filed \(\d+ \d+\)$/m);
  const [fine, naming] = filedIn(v);
  assert.match(v, /"already fine": its command passes \(R\d+\): it becomes a card without it/);
  assert.match(e.ok(['show', 'V1']), /^V1 of B1 · round 1 · reviewer r1 · .* · changes$/m);
  assert.equal(e.json(['show', String(fine)]).column, 'ideas');
  assert.equal(e.json(['show', String(naming)]).column, 'ideas');
  const wb = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(wb, /- V1 finding: auth stays open: anyone gets in \(auth.txt:1\)\. Its probe P1 must pass; its command stands whole under Cards\./);
  commitFile(wt, 'auth.txt', 'closed\n', '1: close it');
  const r2 = e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt });
  assert.match(r2, new RegExp(`B1 landed at .* · probes 1/1 · cards ${auth} done`));
  assert.match(e.ok(['show', String(auth)]), /said: \[see\] reads well: V1 by r1/);
  assert.equal(e.json(['show', String(auth)]).column, 'done');
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'rounds', '2', '--words', 'w']);
  const two = e.card('crit two', '[run] works', ['--class', 'critical', '--area', 'auth2', '--words', 'w']);
  const wt2 = wtOf(e.ok(['dispatch', String(two)]));
  commitFile(wt2, 'x.txt', 'x\n', '4: x');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const c2 = codeOf(e.ok(['review', 'B2']));
  inbox(e, 'V2', { findings: [{ done: ['[see] it is settled'], breaks: { card: two, quote: 'works' }, plain: 'The owner would lose time.', title: 'design flaw', why: 'breaks for admins', blocks: true, about: two }] });
  assert.match(e.ok(['verdict', 'V2', '--code', c2]), /V2 changes: B2 back to w2 · 1 confirmed finding \(only described\)/);
  commitFile(wt2, 'y.txt', 'y\n', '4: y');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /waits for a review/);
  const d = e.ok(['review', 'B2']);
  assert.match(d, /V3 open: batch B2 \(round 2 of 2\)/);
  assert.match(e.ok(['brief', 'V3']), /Round 2 of 2\. Read only the changes since [0-9a-f]{7} and the open findings below\./);
  inbox(e, 'V3', { findings: [{ done: ['[see] it is settled'], breaks: { card: two, quote: 'works' }, plain: 'The owner would lose time.', title: 'design flaw', why: 'still', blocks: true, about: two }] });
  e.ok(['verdict', 'V3', '--code', codeOf(d)]);
  commitFile(wt2, 'z.txt', 'z\n', '4: z');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  const r3 = e.run(['review', 'B2']);
  assert.equal(r3.code, 1);
  assert.match(r3.err, /B2 has had 2 rounds: hand it to another worker \(minions takeover B2 …\) or ask the owner/);
}));

test('a blocking finding that nothing shows becomes a card outside a critical batch', withEnv({}, (e) => {
  setup(e);
  e.ok(['mode', 'strict', '--words', 'w']);
  const plain = e.card('plain', '[run] works', ['--area', 'p', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(plain)]));
  commitFile(wt, 'p.txt', 'p\n', '1: p');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /waits for a review/);
  const c1 = codeOf(e.ok(['review', 'B1', '--reviewer', 'ann']));
  assert.equal(e.run(['review', 'B1', '--reviewer', 'w1']).code, 1);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'feels slow', why: 'maybe', blocks: true }] });
  const v = e.ok(['verdict', 'V1', '--code', c1]);
  assert.match(v, /"feels slow": a blocking finding that no result and no command shows blocks only in a batch with a critical card: it becomes a card/);
  assert.match(v, /V1 approve: B1 · 1 card filed \(\d+\)/);
  assert.match(v, /B1 landed at/);
}));

test('debt accrues, a debt review clears it, its blocker waits on the list of findings with the probe and leads Ready once the owner takes it in, [see] is satisfied, drift goes to the lead', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
  const one = e.card('one', '[see] reads well', ['--area', 'a', '--words', 'w']);
  const two = e.card('two', '[see] reads well', ['--area', 'b', '--words', 'w']);
  e.card('ready card', '[run] works', ['--words', 'w']);
  const wt1 = wtOf(e.ok(['dispatch', String(one)]));
  commitFile(wt1, 'one.txt', '1\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 });
  const wt2 = wtOf(e.ok(['dispatch', String(two)]));
  commitFile(wt2, 'two.txt', '2\n', '2: two');
  const r = e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 });
  assert.match(r, /debt 2 cards, \d+ lines: review due \(minions review --debt\)/);
  assert.equal(e.json(['show', String(one)]).column, 'checking');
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
  const probe = inlineScript("import fs from 'node:fs';\nprocess.exit(fs.existsSync('two.txt') ? 1 : 0);\n");
  inbox(e, 'V1', { findings: [{ breaks: { card: two, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'two.txt must not ship', why: 'leaks', blocks: true, probe, about: two }], drift: [{ question: 'The login page changed although you never asked for it: keep the change?', context: 'The sign-in screen got a new layout while other work was done.', options: ['leave it => the new layout stays', 'undo it => the sign-in screen goes back to how it was'], recommend: 1, because: 'nothing on it broke' }] });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const [blocker] = filedIn(v);
  assert.match(v, new RegExp(`V1 findings: 2 batches leave the debt · 1 card filed \\(${blocker}\\) · blocker ${blocker} waits on the list of findings the owner reads at the release · 1 drift entry to the lead \\(V1 drift 1\\)`));
  assert.ok(!fs.existsSync(wt));
  assert.equal(e.json(['show', String(one)]).column, 'done');
  assert.equal(e.json(['show', String(two)]).column, 'checking');
  assert.equal(e.json(['show', String(blocker)]).column, 'ideas');
  e.ok(['accept', String(blocker), '--words', 'fix it first']);
  const ready = e.json(['list', 'cards', '--column', 'ready']).cards;
  assert.equal(ready[0].no, blocker);
  assert.ok(ready[0].tags.includes('blocker'));
  assert.match(e.ok(['show', String(blocker)]), /probe P1/);
  assert.deepEqual(e.json(['list', 'questions']).questions, []);
  assert.match(e.ok(['show', 'V1']), /^drift: The login page changed although you never asked for it: keep the change\? → waits for the lead \(V1 drift 1\)$/m);
  assert.match(e.ok(['next']), /V1 saw work that went beyond what was asked \(V1 drift 1\): "The login page changed.* +→ minions drift V1 1 --criterion <requirement>\.<n>\|--card <n> --note "<why, one line>" {3}or {3}when he has said it stays: /m);
  assert.match(e.ok(['health']), /debt: 0 cards/);
}));

test('a drift entry that speaks to agents, or lacks a part, is refused, and nothing of the verdict is recorded', withEnv({}, (e) => {
  setup(e);
  const login = e.card('login', '[run] works', ['--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', String(login)]));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const entry = { question: 'Cards 63 and 75 each changed the changelog: keep both?', context: 'The list of changes was written twice.', options: ['keep both => the list stays as it is', 'keep one => one of the two goes'], recommend: 2, because: 'one list is easier to read' };
  const wrote = e.wrote(() => {
  for (const [drift, what] of [
    [[entry], /drift entry 1 \("Cards 63 and 75 each changed the changelog: keep …"\) may reach the owner, and the question does not stand: it holds a card or batch number/],
    [['The changelog was rewritten twice: keep both?'], /drift entry 1 \("The changelog was rewritten twice: keep both\?"\) may reach the owner, and the context does not stand: it is missing/],
    [[{ ...entry, question: 'The list of changes was written twice: keep both?', blocks: [1] }], /says what waits: an entry for work beyond the order carries no "meanwhile", no "nothing_waits" and no "blocks"/],
    [[{ ...entry, question: 'The list of changes was written twice: keep both?', meanwhile: 1 }], /says what waits: an entry for work beyond the order carries no "meanwhile"/],
    [[{ ...entry, question: 'The list of changes was written twice: keep both?', nothing_waits: true }], /says what waits: an entry for work beyond the order carries no "meanwhile"/],
  ]) {
    inbox(e, 'V1', { findings: [], drift });
    const r = e.run(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
    assert.equal(r.code, 1);
    assert.match(r.err, what);
    assert.match(r.err, /nothing is recorded/);
  }
  });
  assert.equal(wrote, false);
}));

test('a debt review asked for again while one is open brings that review again and opens no second one', withEnv({}, (e) => {
  setup(e);
  const one = e.card('one', '[see] reads well', ['--area', 'a', '--words', 'w']);
  const two = e.card('two', '[see] reads well', ['--area', 'b', '--words', 'w']);
  e.ok(['done', String(one), String(two), '--note', 'finished by hand']);
  assert.match(e.ok(['review', '--debt']), /^V1 open: the debt/m);
  assert.match(e.ok(['review', '--debt']), /^V1 open: the debt/m);
  assert.doesNotMatch(e.ok(['list', 'reviews']), /^V2 /m);
  const three = e.card('three', '[see] reads well', ['--area', 'c', '--words', 'w']);
  e.ok(['done', String(three), '--note', 'finished by hand']);
  assert.match(e.ok(['review', '--debt']), /^V1 open: the debt/m);
  assert.doesNotMatch(e.ok(['list', 'reviews']), /^V2 /m);
}));

test('after a debt review, the [see] criteria of a card a blocker is about are satisfied when the blocker card is done', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'checkpoint.cards', '5', '--words', 'w']);
  const two = e.card('two', '[see] reads well', ['--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(two)]));
  commitFile(wt, 'two.txt', '2\n', '1: two');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', String(two)]).column, 'checking');
  assert.deepEqual(e.json(['next']).moves.filter((m) => !m.thread && !m.cmd.includes('--test "fast"')), [], 'nothing needs a move but setting the lead thread and naming the check');
  assert.doesNotMatch(e.ok(['next']), /review --debt/, 'a drained board offers no debt review: its debt waits for the release');
  const d = e.ok(['review', '--debt']);
  assert.match(d, /V1 open: the debt of 1 batch \(1 card, \d+ lines?\)/);
  const probe = inlineScript("import fs from 'node:fs';\nprocess.exit(fs.existsSync('fixed.txt') ? 0 : 1);\n");
  inbox(e, 'V1', { findings: [{ breaks: { card: two, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'two misses a case', why: 'users hit it', blocks: true, probe, about: two }] });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const [blocker] = filedIn(v);
  assert.match(v, new RegExp(`^V1 findings: 1 batch leaves the debt · 1 card filed \\(${blocker}\\) · blocker ${blocker} waits on the list of findings the owner reads at the release$`, 'm'));
  assert.equal(e.json(['show', String(two)]).column, 'checking');
  assert.equal(e.json(['show', String(blocker)]).column, 'ideas');
  e.ok(['accept', String(blocker), '--words', 'fix it']);
  assert.equal(e.json(['show', String(blocker)]).column, 'ready');
  const wt2 = wtOf(e.ok(['dispatch', String(blocker)]));
  commitFile(wt2, 'fixed.txt', 'f\n', '2: fixed');
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt2, input: handedIn([blocker]) }), new RegExp(`B2 landed at .* cards ${blocker} done`));
  assert.equal(e.json(['show', String(two)]).column, 'done');
}));

test("under closed intake a confirmed blocker of a debt review waits on the list of findings, with the review's idea, and holds the gate", withEnv({}, (e) => {
  setup(e);
  const two = e.card('two', '[see] reads well', ['--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(two)]));
  commitFile(wt, 'two.txt', '2\n', '1: two');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['set', 'intake', 'closed', '--words', 'only what I accept']);
  const d = e.ok(['review', '--debt']);
  const probe = inlineScript("import fs from 'node:fs';\nprocess.exit(fs.existsSync('fixed.txt') ? 0 : 1);\n");
  inbox(e, 'V1', { findings: [{ breaks: { card: two, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'two misses a case', why: 'users hit it', blocks: true, probe, about: two }, { done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', blocks: false, title: 'a nicer word', why: 'reads better' }] });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const [blocker, word] = filedIn(v);
  assert.match(v, new RegExp(`blocker ${blocker} waits on the list of findings the owner reads at the release`));
  assert.equal(e.json(['show', String(blocker)]).column, 'ideas');
  assert.equal(e.json(['show', String(word)]).column, 'ideas');
  assert.deepEqual(e.json(['owner']).waiting.map((w) => [w.kind, w.label]), []);
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no).sort(), [blocker, word].sort());
  assert.doesNotMatch(e.ok(['next']), /idea waits for a word/);
  assert.match(e.run(['gate']).out, /^not ready: .*1 blocker waiting in ideas/m);
}));

test('a drift entry the lead passes on keeps the option the reviewer names, written in the owner\'s language', withEnv({}, (e) => {
  e.board('g', ['--words', 'Zróbcie to porządnie od początku']);
  const page = e.card('a page', '[see] ok', ['--words', 'Chcę zobaczyć nową stronę']);
  const wt = e.ok(['dispatch', String(page)]).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = codeOf(e.ok(['review', '--debt']));
  inbox(e, 'V1', { findings: [], drift: [{ question: 'Zmieniła się strona logowania, o co nie prosisz: zostawić tę zmianę?', context: 'Ekran logowania dostał nowy układ przy innej pracy.', options: ['zostawić jak jest => nowy układ zostaje', 'cofnąć => ekran wraca do poprzedniego wyglądu'], recommend: 1, because: 'nic się na nim nie zepsuło' }] });
  e.ok(['verdict', 'V1', '--code', code]);
  const ask = e.state().matters.find((m) => m.kind === 'drift').cmd.match(/(ask "Zmieniła się.*--because "nic się na nim nie zepsuło" --scope card:\d+), then minions drift V1 1 --asked <Q>/)[1];
  assert.ok(ask.endsWith(`--scope card:${page}`), ask);
  assert.match(ask, /--option "zostawić jak jest => nowy układ zostaje"/);
  assert.match(e.ok(ask.match(/"[^"]*"|\S+/g).map((x) => x.replace(/^"|"$/g, ''))), /^Q1 asked to the owner: /m);
  assert.match(e.ok(['drift', 'V1', '1', '--asked', 'Q1', '--note', 'he sees the screen']), /^V1 drift 1 settled: asked the owner as Q1 · he sees the screen$/m);
  assert.match(e.ok(['list', 'questions']), /o co nie prosisz: zostawić tę zmianę\? · drift seen by V1$/m);
  assert.match(e.ok(['show', 'V1']), /→ asked the owner as Q1, not answered yet \(V1 drift 1\): he sees the screen$/m);
}));

test('the lead settles a drift entry with what became of it: kept by his words, or filed as a card', withEnv({}, (e) => {
  setup(e);
  const login = e.card('login', '[run] works', ['--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', String(login)]));
  commitFile(wt, 'login.txt', 'login\n', '1: login');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const entry = (question) => ({ question, context: 'The work needs this settled.', options: ['leave it => it stays as it is', 'undo it => it goes back'], recommend: 1, because: 'nothing broke' });
  inbox(e, 'V1', { findings: [], drift: [entry('A page changed: keep it?'), entry('A footer changed: keep it?')] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)]), /^V1 approve: B1 · 2 drift entries to the lead \(V1 drift 1, V1 drift 2\)$/m);
  const [first] = e.state().matters.filter((m) => m.kind === 'drift');
  assert.match(first.line, /^V1 saw work that went beyond what was asked \(V1 drift 1\): "A page changed: keep it\?"$/);
  assert.match(first.cmd, /^minions drift V1 1 --criterion <requirement>\.<n>\|--card <n> --note "<why, one line>" {3}or {3}when he has said it stays: minions drift V1 1 --words "<his exact words>" --note "<why, one line>" {3}or {3}when it goes against his words or changes what he sees or gets: minions ask "A page changed: keep it\?" .*--because "nothing broke" --scope card:\d+, then minions drift V1 1 --asked <Q> --note "<why, one line>"$/);
  assert.match(first.cmd, new RegExp(`--scope card:${login}, then`));
  assert.equal(e.run(['show', 'L1']).code, 1);
  const settle = e.wrote(() => {
  assert.match(e.run(['drift', 'V1', '1', '--note', 'fine']).err, /a drift entry is settled with one of --criterion, --card, --asked, --words/);
  assert.match(e.run(['drift', 'V1', '1', '--words', 'keep', '--card', String(login), '--note', 'fine']).err, /a drift entry is settled with one of --criterion, --card, --asked, --words/);
  assert.match(e.run(['drift', 'V1', '3', '--words', 'keep', '--note', 'fine']).err, /V1 has no drift entry 3: open ones are 1 2/);
  });
  assert.equal(settle, false);
  assert.match(e.ok(['drift', 'V1', '1', '--words', 'leave it', '--note', 'nobody sees it']), /^V1 drift 1 settled: kept by his words: "leave it" · nobody sees it$/m);
  const footer = Number(e.ok(['add', 'put the footer back', '--c', '[run] works', '--plain', 'The footer looks as before.', '--from', 'V1', '--result', 'record']).match(/^(\d+) /m)[1]);
  e.ok(['drift', 'V1', '2', '--card', String(footer), '--note', 'he never asked']);
  const shown = e.ok(['show', 'V1']);
  assert.match(shown, /^drift: A page changed: keep it\? → kept by his words: "leave it" \(V1 drift 1\): nobody sees it$/m);
  assert.match(shown, new RegExp(`^drift: A footer changed: keep it\\? → filed as card ${footer} \\(V1 drift 2\\): he never asked$`, 'm'));
  assert.deepEqual(e.json(['list', 'questions']).questions, []);
  assert.doesNotMatch(e.ok(['next']), /saw work that went beyond/);
}));

test('a card waiting for a look is named in the debt brief, and the debt verdict gives it the look and moves it on', withEnv({}, (e) => {
  setup(e);
  const page = e.card('page', '[see] reads well', ['--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', String(page)]).column, 'checking');
  const d = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V1']);
  assert.match(brief, /^## Waiting for a look$/m);
  assert.match(brief, /^Each card here waits for a look\. This review gives it/m);
  assert.match(brief, new RegExp(`^${page} · page \\(criterion 1\\)   \\[.*\\]   \\[see\\] reads well · landed .* \\(B1\\)$`, 'm'));
  inbox(e, 'V1', { findings: [], covered: 'page.txt' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /^V1 /m);
  assert.equal(e.json(['show', String(page)]).column, 'done');
  assert.match(e.ok(['show', String(page)]), /said: \[see\] reads well: V1 by r1/);
}));

test('a card that waits for a look longer than checkpoint.look is a debt move, though the debt is far under the card count', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'checkpoint.look', '60', '--words', 'w']);
  e.ok(['set', 'wip', '1']);
  const page = e.card('page', '[see] reads well', ['--area', 'ui', '--words', 'w']);
  e.card('later', '[run] works', ['--area', 'other', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', String(page)]).column, 'checking');
  assert.doesNotMatch(e.ok(['next']), /waited for a look/);
  e.clock.shift(59 * 60000);
  assert.doesNotMatch(e.ok(['next']), /waited for a look/);
  e.clock.shift(2 * 60000);
  assert.match(e.ok(['next']), /1 card has waited for a look longer than 60 min: review the debt/);
  assert.match(e.ok(['review', '--debt']), /^V1 open: the debt of 1 batch \(1 card, \d+ lines?\)/m);
}));

function debtReview(e) {
  setup(e);
  const one = e.card('one', '[run] works', ['--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(one)]));
  commitFile(wt, 'one.txt', '1\n', '1: one');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  return { card: one, out: e.ok(['review', '--debt']) };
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
  const opened = debtReview(e).out;
  const wt = wtOf(opened);
  const elsewhere = path.join(e.base, 'elsewhere');
  const docker = stubDocker(e, { id1: wt, id2: elsewhere });
  verdictWithDocker(e, opened, docker);
  assert.ok(!fs.existsSync(wt));
  assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
  assert.deepEqual(docker.left(), { id2: elsewhere });
}));

test('a debt review whose checkout git cannot remove keeps its dev container', { skip: process.platform === 'win32' && 'a stub run by its shebang line' }, withEnv({}, (e) => {
  const opened = debtReview(e).out;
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

test('a blocking finding whose command fails for another reason than the defect is refused, and the review waits for its verdict still', withEnv({}, (e) => {
  setup(e);
  const auth = e.card('auth check', '[run] works', ['--class', 'critical', '--area', 'auth', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(auth)]));
  commitFile(wt, 'auth.txt', 'open\n', '1: auth');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'cannot look', why: 'its setup broke', blocks: true, probe: inlineScript('process.exit(2)\n') }], covered: 'auth.txt', not_covered: 'nothing else' });
  const cards = () => e.json(['list', 'cards']).cards.length;
  const before = cards();
  const v = e.run(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  assert.equal(v.code, 1);
  assert.match(v.err, /"cannot look" blocks, and its command shows nothing \(R\d+\): it exits 2, not 1: a probe exits 1 to show its fault, and any other failure says it could not run: nothing shows it at [0-9a-f]{7}; nothing is recorded/);
  assert.equal(cards(), before);
  assert.equal(e.json(['list', 'reviews']).reviews[0].verdict, null);
  assert.deepEqual(e.json(['list', 'probes']).probes, []);
}));

test('a blocking finding beyond what is written blocks nothing: its failing probe neither sends a batch back nor probes its card', withEnv({}, (e) => {
  setup(e);
  const auth = e.card('auth check', '[run] works', ['--class', 'critical', '--area', 'auth', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(auth)]));
  commitFile(wt, 'auth.txt', 'open\n', '1: auth');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'auth.txt'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const fails = inlineScript('process.exit(1)\n');
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'no logout button', why: 'users hit it', blocks: true, probe: fails, about: auth }], covered: 'auth.txt', not_covered: 'nothing else' });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  assert.match(v, /"no logout button": it breaks nothing written, so it blocks nothing: it becomes a requirement that waits for a yes/);
  assert.match(v, /^V1 approve: B1 · 1 card filed \(\d+\)/m);
  assert.match(v, /B1 landed at /m);
  assert.deepEqual(e.json(['list', 'probes']).probes, []);
  assert.equal(e.json(['show', String(filedIn(v)[0])]).column, 'ideas');
}));

test('a blocking finding beyond what is written blocks nothing in a debt review either: no blocker goes to the top of Ready', withEnv({}, (e) => {
  const opened = debtReview(e);
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'no logout button', why: 'users hit it', blocks: true, probe: inlineScript('process.exit(1)\n'), about: opened.card }], covered: 'all', not_covered: 'nothing else' });
  const v = e.ok(['verdict', 'V1', '--code', codeOf(opened.out)]);
  assert.match(v, /"no logout button": it breaks nothing written, so it blocks nothing: it becomes a requirement that waits for a yes/);
  assert.equal(e.json(['show', String(filedIn(v)[0])]).column, 'ideas');
  assert.ok(!e.json(['list', 'cards', '--column', 'ready']).cards.some((c) => c.tags.includes('blocker')));
}));
