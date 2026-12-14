import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, script, commitFile, BIN, SCRIPT, parts, probeScript, markRunnable } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';
import { runnerPrompt } from '../lib/batches.mjs';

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

test('decisions reach exactly the briefs their scope names; --until ends one; a boundary comes first', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'ux card', '--c', 'works', '--area', 'ui', '--tag', 'ux', '--words', 'w']);
  e.ok(['add', 'api card', '--c', 'works', '--area', 'api', '--words', 'w']);
  e.ok(['add', 'gate card', '--c', 'works', '--area', 'gate', '--words', 'w']);
  assert.match(e.ok(['decide', 'workers only', '--scope', 'worker']), /D1 recorded: reaches workers$/m);
  assert.match(e.ok(['decide', 'ux series rule', '--scope', 'tag:ux']), /D2 recorded: reaches every brief holding tag ux/);
  e.ok(['decide', 'ui reviewers', '--scope', 'reviewer', '--scope', 'area:ui']);
  e.ok(['decide', 'until api done', '--scope', 'all', '--until', '2']);
  e.ok(['decide', 'never push', '--boundary', '--scope', 'all', '--words', 'nie pushuj']);
  assert.match(e.ok(['decide', 'note to self', '--scope', 'once']), /reaches nobody/);
  e.ok(['decide', 'lead rule', '--scope', 'lead']);
  const w1 = wtOf(e.ok(['dispatch', '1']));
  const w2 = wtOf(e.ok(['dispatch', '2']));
  const b1 = e.ok(['brief', 'B1']);
  const b2 = e.ok(['brief', 'B2']);
  const has = (t, n) => t.includes(`D${n} (`);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((n) => has(b1, n)), [true, true, false, true, true, false, false]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((n) => has(b2, n)), [true, false, false, true, true, false, false]);
  assert.ok(b1.indexOf('## Boundaries') < b1.indexOf('## Cards'));
  assert.match(b1, /## Boundaries\n- D5 \(owner: "nie pushuj"\): never push/);
  commitFile(w1, 'u.txt', 'u\n', '1: u');
  commitFile(w2, 'a.txt', 'a\n', '2: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: w1 });
  e.ok(['report', 'B2', '--done', 'all'], { cwd: w2 });
  e.ok(['review', 'B1']);
  e.ok(['review', 'B2']);
  const v1 = e.ok(['brief', 'V1']);
  const v2 = e.ok(['brief', 'V2']);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((n) => has(v1, n)), [false, true, true, true, true, false, false]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((n) => has(v2, n)), [false, false, false, true, true, false, false]);
  e.ok(['land', 'B2']);
  const w3 = wtOf(e.ok(['dispatch', '3']));
  assert.ok(fs.existsSync(w3));
  assert.equal(has(e.ok(['brief', 'B3']), 4), false);
  assert.match(e.ok(['next']), /boundaries and rules for you:\n- D5 \(owner: "nie pushuj"\): never push\n- D7 \(lead\): lead rule/);
}));

test('a stuck card becomes a question to the lead; the lead brief states the situation; lead closes the call', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'pick a db', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', 'other', '--c', 'works', '--area', 'db', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1', '2']));
  commitFile(wt, 'o.txt', 'o\n', '2: other');
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'postgres or sqlite?' }, 2: 'done' } }));
  const out = e.ok(['report', 'B1'], { cwd: wt });
  assert.match(out, /card 1 waits in B1 on a question to the lead/);
  assert.match(out, /B1 waits for the answer, with its branch and checkout/);
  const q = e.json(['show', 'Q1']);
  assert.equal(q.text, 'postgres or sqlite?');
  assert.equal(e.json(['show', '1']).blocked, true);
  const ctx = libCtx(e);
  const qid = e.events().find((x) => x.do === 'question').id;
  const lead = openLead(ctx, 'stuck', qid);
  const brief = e.ok(['brief', `L${lead.no}`]);
  assert.match(brief, /^# Lead brief · L1\nYou decide one thing on the board "the goal of the board" and then stop\. You write no code\./);
  assert.match(brief, /## Situation\nWorker w1 of batch B1 stopped on card 1: "postgres or sqlite\?"\./);
  assert.match(brief, /- answer it yourself when it is yours to decide: minions answer Q1 "…"/);
  assert.match(brief, /- when card 1 has to wait for another card .*: record the wait, minions edit 1 --after <card>, then answer as above\. The card stays out of work until that card is done/);
  assert.match(brief, /^Not yours, or you cannot decide it: minions lead L1 --waits --note "<what it waits for>"; it waits for the lead\. Never hand it to the owner\.$/m);
  assert.match(brief, /## Finish\nminions lead L1 --made <D\|Q\|card\|B\|V> --note "<what you decided and why, one line>"\nWithout --made the call counts as failed\./);
  e.ok(['answer', 'Q1', 'sqlite']);
  assert.match(e.ok(['lead', 'L1', '--made', 'Q1', '--note', 'sqlite: one file is enough']), /L1 closed: made Q1 · sqlite/);
  assert.equal(e.json(['show', '1']).blocked, false);
  const shape = openLead(ctx, 'escalated', e.events().find((x) => x.do === 'batch.open').id);
  assert.match(e.ok(['brief', `L${shape.no}`]), /Batch B1 \(cards 1 2\) has come back 0 times/);
}));

test('a lead whose question names a reported batch offers the move that sends the batch back to work, and no such move once it is taken over', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'pick a db', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['ask', 'which db?', ...parts({ meanwhile: 'postgres' }), '--card', '1']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: pick a db');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  e.ok(['answer', 'Q1', 'wybierz sqlite', '--words', 'wybierz sqlite']);
  const ctx = libCtx(e);
  const lead = openLead(ctx, 'keeps', e.events().find((x) => x.do === 'question').id);
  const brief = e.ok(['brief', `L${lead.no}`]);
  assert.match(brief, /Built under the default: B1 \(reported\)/);
  assert.match(brief, /^- send B1 back to work: a fresh worker takes it over, and nothing lands it until that worker reports: minions takeover B1 --why "…"$/m);
  e.ok(['takeover', 'B1', '--why', 'the answer changes the work']);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  assert.doesNotMatch(e.ok(['brief', `L${lead.no}`]), /send B1 back to work/);
}));

test('a lead on a reported batch that waits to land offers the move that sends the batch back to work', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'pick a db', '--c', 'works', '--area', 'db', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'a.txt', 'a\n', '1: pick a db');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const ctx = libCtx(e);
  const batch = ctx.board().batches.get(e.events().find((x) => x.do === 'batch.open').id);
  const lead = openLead(ctx, 'wait', batch.id, { key: `unlanded:${batch.id}`, cards: batch.active });
  assert.match(e.ok(['brief', `L${lead.no}`]), /^- send B1 back to work: a fresh worker takes it over, and nothing lands it until that worker reports: minions takeover B1 --why "…"$/m);
  e.ok(['takeover', 'B1', '--why', 'it does not land as it is']);
  assert.doesNotMatch(e.ok(['brief', `L${lead.no}`]), /send B1 back to work/);
}));

test('the budgets of 8.5: the static text of a worker brief under 3300 characters, of a reviewer brief under 3200, of a lead brief under 3000 (the board\'s folder, the tool\'s path and full commit ids left out), the digest of 200 cards under 3000', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'x', '--c', 'y', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const wb = e.ok(['brief', 'B1']);
  const own = (text) => text.split(e.base).join('').split(SCRIPT).join('').split(SCRIPT.split(path.sep).join('/')).join('').replace(/\b[0-9a-f]{40}\b/g, '');
  assert.ok(own(wb).length < 3300, `worker brief ${own(wb).length}`);
  assert.match(wb, /^1\. Commit as you go, each message by the repository's own rules\./m);
  assert.match(wb, /^ {3}Nothing you write into the repository names Minions, a board label \(B12, P12\) or a card number/m);
  assert.match(wb, /Never use `git stash`/);
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const rb = e.ok(['brief', 'V1']);
  assert.ok(own(rb).length < 3200, `reviewer brief ${own(rb).length}`);
  const lead = openLead(libCtx(e), 'shape', null);
  const lb = e.ok(['brief', `L${lead.no}`]);
  assert.ok(own(lb).length < 3000, `lead brief ${own(lb).length}`);
  const cards = [];
  for (let i = 0; i < 200; i++) cards.push({ plain: 'The owner would lose time.', title: `card number ${i} with a reasonably long title`, area: `area${i % 17}`, c: ['[see] ok'], kind: i % 9 === 0 ? 'idea' : 'task' });
  const f = path.join(e.base, 'many.json');
  fs.writeFileSync(f, JSON.stringify(cards));
  e.ok(['add', '--file', f, '--words', 'all']);
  for (let i = 0; i < 6; i++) e.ok(['decide', `rule number ${i} that is somewhat long to read in the digest of the board`, '--scope', 'lead']);
  e.ok(['ask', 'a question?', ...parts({ meanwhile: 'yes' })]);
  const d = e.ok(['next']);
  assert.ok(d.length < 3000, `digest ${d.length}`);
  assert.ok(d.split('\n').length <= 32);
}));

test('hook session-start: nothing without a record, a valid envelope per platform with one', withEnv({}, (e) => {
  const empty = e.run(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.base }), cwd: e.base });
  assert.equal(empty.code, 0);
  assert.equal(empty.out, '');
  const broken = e.run(['hook', 'session-start', '--platform', 'claude'], { input: 'not json', cwd: e.base });
  assert.equal(broken.code, 0);
  setup(e);
  e.ok(['decide', 'never push', '--boundary', '--scope', 'all', '--words', 'nie']);
  e.ok(['tag', 'rel', '--title', 'R', '--words', 'w']);
  const paths = { claude: ['hookSpecificOutput', 'additionalContext'], codex: ['hookSpecificOutput', 'additionalContext'], copilot: ['additionalContext'], cursor: ['additional_context'] };
  for (const [platform, keys] of Object.entries(paths)) {
    const r = e.run(['hook', 'session-start', '--platform', platform], { input: JSON.stringify({ cwd: e.dir }), cwd: e.base });
    assert.equal(r.code, 0);
    const j = JSON.parse(r.out);
    const text = keys.reduce((o, k) => o[k], j);
    assert.match(text, /^Minions board at .*\. This is the state from the record, not a summary: act on it\.\nYou are this board's console/);
    assert.match(text, /\nGoal: the goal of the board\nTags: rel 0\/0\nBoundaries:\n- D1 \(owner: "nie"\): never push\ncards: /);
    assert.match(text, /Use the minions skill for how to work the board\. Never work a card that is not in Ready\. Never change the goal, the intake or a protection without the owner's words\.\nThe tool: minions$/);
    assert.ok(text.length <= 6000);
  }
}));

test('hook session-start: with no minions on PATH, every line names the tool by its full command and none by the short name', withEnv({}, (e) => {
  setup(e);
  const long = `node "${SCRIPT}"`;
  const r = e.run(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }), cwd: e.base, env: { PATH: process.env.PATH } });
  assert.equal(r.code, 0);
  const text = JSON.parse(r.out).hookSpecificOutput.additionalContext;
  assert.doesNotMatch(text, /minions below is/);
  assert.match(text, new RegExp(`\\nThe tool: ${long.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
  for (const line of text.split('\n')) {
    if (/\bminions \w/.test(line)) assert.ok(line.includes(long) || line.includes('minions skill'), line);
  }
}));

test('gate: not ready with blockers, debt, a red checkpoint check or a red standing probe; ready without', withEnv({}, async (e) => {
  const flag = path.join(e.base, 'red.flag');
  const full = script(e, 'full.mjs', `import fs from 'node:fs';\nprocess.exit(fs.existsSync(${JSON.stringify(flag)}) ? 1 : 0);\n`);
  setup(e);
  e.ok(['set', 'land.auto', 'true', '--words', 'w']);
  e.ok(['set', 'checks.full.cmd', full, '--words', 'w']);
  e.ok(['set', 'checkpoint.cards', '1', '--words', 'w']);
  const g0 = e.run(['gate']);
  assert.match(g0.out, /^full \(before a release\): green at \S+ \(R\d+\)$/m, 'the release gate runs a check that has not run at the tip');
  assert.equal(g0.code, 0);
  assert.match(e.ok(['gate']), /^ready$/m);
  e.ok(['add', 'blocking', '--kind', 'defect', '--tag', 'blocker', '--c', '[see] ok', '--words', 'w']);
  assert.match(e.run(['gate']).out, /not ready: 1 open card \(1 blocker\)/);
  e.ok(['drop', '1', '--why', 'x', '--words', 'x']);
  e.ok(['mode', 'fast', '--words', 'fast']);
  e.ok(['add', 'debt card', '--c', '[see] ok', '--area', 'd', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'd.txt', 'd\n', '2: d');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.run(['gate']).out, /not ready: .*debt 1 card\b/);
  e.ok(['see', '2', '--note', 'ok']);
  e.ok(['run', 'full']);
  assert.equal(e.run(['gate']).code, 0);
  fs.writeFileSync(flag, 'x');
  assert.equal(e.run(['run', 'full']).code, 1);
  assert.match(e.run(['gate']).out, /not ready: full red at the tip/);
  fs.rmSync(flag);
  e.ok(['run', 'full']);
  const pr = probeScript(e, 'p.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('g.txt') ? 0 : 1);\n");
  e.ok(['add', 'guarded', '--c', 'works', '--area', 'g', '--probe', pr, '--words', 'w']);
  const wt2 = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt2, 'g.txt', 'g\n', '3: g');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /landed/);
  e.ok(['run', 'full']);
  assert.equal(e.run(['gate']).code, 0);
  const { git } = await import('./helpers.mjs');
  git(e.dir, 'rm', '-q', 'g.txt');
  git(e.dir, 'commit', '-q', '-m', 'side change that breaks the guard');
  const g = e.run(['gate']);
  assert.equal(g.code, 1);
  assert.match(g.out, /1 standing probe red/);
}));

test('doctor and close', withEnv({}, (e) => {
  setup(e);
  const doc = e.ok(['doctor']);
  assert.match(doc, /^node \d+.* · git /m);
  assert.match(doc, /target main checked out at /);
  e.ok(['add', 'x', '--c', 'y', '--words', 'w']);
  e.ok(['dispatch', '1']);
  assert.equal(e.run(['close']).code, 1);
  e.ok(['cancel', 'B1', '--why', 'x']);
  assert.match(e.ok(['close', '--summary', 'done', '--words', 'done']), /closed: .* removed/);
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions')));
}));

test('three systems: no shell in the code, a root with a space, placeholders, runner prompts, the cmd shim', withEnv({ name: 'my repo' }, (e) => {
  const libDir = path.resolve(BIN, '..', 'skills', 'minions', 'scripts');
  for (const f of [...fs.readdirSync(path.join(libDir, 'lib')).map((x) => path.join(libDir, 'lib', x)), path.join(libDir, 'minions.mjs')]) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /spawn(Sync)?\(\s*['"`](sh|bash|cmd|cmd\.exe|rm|cp|mv|cat|grep|find|kill|xargs|sed|awk)['"`]/, f);
    assert.doesNotMatch(src, /(^|[^.\w])exec(Sync|File|FileSync)?\(/, f);
    assert.doesNotMatch(src, /['"`]sh['"`],\s*\[\s*['"`]-c/, f);
  }
  const cmd = fs.readFileSync(path.join(BIN, 'minions.cmd'), 'utf8');
  assert.match(cmd, /skills\\minions\\scripts\\minions\.mjs/);
  assert.match(runnerPrompt('worker', 'B12'), /^[A-Za-z0-9 .,:\-_/]+$/);
  assert.match(runnerPrompt('reviewer', 'V3'), /^[A-Za-z0-9 .,:\-_/]+$/);
  const show = script(e, 'show.mjs', "console.log('ARGS ' + JSON.stringify(process.argv.slice(2)) + ' ENV ' + process.env.MINIONS_PROBES);\n");
  e.ok(['init', 'spaces', '--words', 'go', '--check', `fast=${show} {dir} {root} {probes}/x`]);
  e.ok(['run', 'fast']);
  const tail = e.events().find((x) => x.do === 'run').tail;
  const args = JSON.parse(tail.match(/ARGS (\[.*\]) ENV/)[1]);
  assert.deepEqual(args, [e.dir, e.dir, path.join(e.dir, '.minions', 'probes') + '/x']);
  const pf = path.join(e.dir, '.minions', 'probes', 'p', 'has.mjs');
  fs.mkdirSync(path.dirname(pf), { recursive: true });
  fs.writeFileSync(pf, "import fs from 'node:fs';\nprocess.exit(fs.existsSync('f.txt') ? 0 : 1);\n");
  e.ok(['add', 'make f', '--c', 'works', '--probe', 'node {probes}/p/has.mjs', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'f.txt', 'f\n', '1: f');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at .* · probes 1\/1 · cards 1 done/);
}));

test('a decision with a scope the tool does not know prints a try line that corrects it', withEnv({}, (e) => {
  setup(e);
  const r = e.run(['decide', 'ui reviewers', '--scope', 'role:reviewer', '--scope', 'area:ui']);
  assert.equal(r.code, 1);
  assert.equal(r.err, 'minions: scope role:reviewer means nothing: use lead, all, worker, reviewer, once, area:<a>, tag:<t> or card:<cards>\ntry: minions decide "ui reviewers" --scope reviewer --scope area:ui\n');
  assert.match(e.ok(['decide', 'ui reviewers', '--scope', 'reviewer', '--scope', 'area:ui']), /D1 recorded: reaches reviewers holding area ui/);
}));

test('the briefs ask for a difficulty: the worker for each found entry, the reviewer for each finding, the lead for each card it shapes', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'x', '--c', 'y', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const wb = e.ok(['brief', 'B1']);
  assert.match(wb, /Give each found entry a difficulty, how hard the work is: mechanical \(one obvious way\)/);
  assert.match(wb, /"kind": "defect", "difficulty": "…"\}\],/);
  commitFile(wt, 'x.txt', 'x\n', 'x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const rb = e.ok(['brief', 'V1']);
  assert.match(rb, /Give each finding a difficulty, how hard the work is: mechanical \(one obvious way\)/);
  assert.match(rb, /"kind": "defect", "difficulty": "…"\}\],/);
  const lead = openLead(libCtx(e), 'shape', null);
  assert.match(e.ok(['brief', `L${lead.no}`]), /give each card criteria, a class, a difficulty and an area: .*--difficulty … --area …\. The difficulty is how hard the work is: mechanical \(one obvious way\)/);
}));

test('a worker brief asks for each repository test its cards deliberately change to be rewritten and listed, on a board with no rules', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'flags card', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const wb = e.ok(['brief', 'B1']);
  assert.doesNotMatch(wb, /## Rules in force for you/);
  assert.match(wb, /except a test that asserts behaviour your cards deliberately change: rewrite it to assert the new behaviour in this batch, and list it in the report under "test_rewrites" as \{test, file, old, new\}\./);
  assert.match(wb, /Any other test that is wrong stays as it is, and the report says so\./);
}));

test('a report keeps the test rewrites it lists and refuses a malformed one; the reviewer brief lists them to judge', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'flags card', '--c', 'works', '--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'flags.txt', 'flags\n', '1: flags');
  const cards = { 1: { state: 'done', proof: 'flags.txt' } };
  const bad = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards, test_rewrites: [{ test: 'a bare flag is refused', file: 'test/flags.test.mjs', new: 'exit code 0' }] }) });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /test rewrite entry 1: old is one string; nothing is recorded/);
  const rewrite = { test: 'a bare flag is refused', file: 'test/flags.test.mjs', old: 'exit code 1', new: 'exit code 0, the flag read as on' };
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards, not_covered: 'nothing else', test_rewrites: [rewrite] }) });
  e.ok(['review', 'B1']);
  const vb = e.ok(['brief', 'V1']);
  assert.match(vb, /Test rewrites the worker reported, each to judge \(1\):\n- a bare flag is refused in test\/flags\.test\.mjs \(B1\): was exit code 1; now exit code 0, the flag read as on/);
  assert.match(vb, /Test rewrites: judge each one listed under What the tool saw\. A rewrite is right when its new expectation asserts the same act the old one guarded/);
  assert.match(vb, /Name each rewrite you judged in "covered"\./);
}));

test('a worker the engine starts is told its agent number and that a question goes into a stuck report; a reviewer is told neither', () => {
  assert.match(runnerPrompt('worker', 'B1', '', null, 'A7'), /^You are a Minions worker\. Run: node \S+ brief B1\. Do what it prints\. Your agent number is A7\. A question goes into a stuck report, never into your last message, and a run ends only with a report, done or stuck\. End with the one line the tool gives you\.$/);
  assert.equal(runnerPrompt('worker', 'B1'), runnerPrompt('worker', 'B1', '', null, null));
  assert.doesNotMatch(runnerPrompt('worker', 'B1'), /agent number/);
  assert.equal(runnerPrompt('reviewer', 'V1', '', null, 'A7'), runnerPrompt('reviewer', 'V1'));
});

test('a worker brief of a board with a full check says nothing about GitHub, unless a decision says where the whole suite runs', withEnv({}, (e) => {
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `full=${script(e, 'full.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'first card', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  assert.doesNotMatch(e.ok(['brief', 'B1']), /GitHub/);
  e.ok(['decide', 'No agent runs the whole test suite on this machine; it runs on GitHub', '--scope', 'all']);
  e.ok(['add', 'second card', '--c', 'works', '--area', 'b', '--words', 'w']);
  e.ok(['dispatch', '2']);
  const brief = e.ok(['brief', 'B2']);
  assert.match(brief, /No agent runs the whole test suite on this machine; it runs on GitHub/);
  assert.doesNotMatch(brief, /gh run list, gh run view/);
}));

test('a worker brief of a board with no full check says nothing about GitHub', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'flags card', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  assert.doesNotMatch(e.ok(['brief', 'B1']), /GitHub/);
}));

test('printing a worker brief starts no dev container and no Docker process', { skip: process.platform === 'win32' && 'a stub run by its shebang line' }, withEnv({}, (e) => {
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "brief" }\n', 'a dev container for the checkout');
  setup(e);
  const pr = probeScript(e, 'p.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('g.txt') ? 0 : 1);\n");
  // the probe's first run, at dispatch, is in the checkout's dev container: a stand-in runs the command here, as a Mac has no
  // devcontainer and no timeout(1) to run it with
  const runBin = path.join(e.base, 'run-bin');
  fs.mkdirSync(runBin, { recursive: true });
  fs.writeFileSync(path.join(runBin, 'devcontainer'), '#!/bin/sh\ncase "$1" in\n  up) exit 0 ;;\n  exec) shift; [ "$1" = --workspace-folder ] && { cd "$2" || exit 1; shift 2; }; while [ "$1" = --remote-env ]; do export "$2"; shift 2; done; exec "$@" ;;\n  *) exit 2 ;;\nesac\n', { mode: 0o755 });
  fs.writeFileSync(path.join(runBin, 'timeout'), '#!/bin/sh\nwhile [ "$1" = -k ]; do shift 2; done; shift; exec "$@"\n', { mode: 0o755 });
  for (const name of ['devcontainer', 'timeout']) markRunnable(path.join(runBin, name));
  e.ok(['add', 'guarded', '--c', 'works', '--area', 'g', '--probe', `${pr} {dir}`, '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1'], { env: { PATH: [runBin, process.env.PATH].join(path.delimiter) } }));
  const bin = path.join(e.base, 'container-bin');
  const log = path.join(e.base, 'container-calls.log');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['devcontainer', 'docker']) {
    fs.writeFileSync(path.join(bin, name), `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, [${JSON.stringify(name)}, ...process.argv.slice(2)].join(' ') + '\\n');\n`, { mode: 0o755 });
    markRunnable(path.join(bin, name));
  }
  // the dev container a test runs in has /.dockerenv, which makes the brief take its checkout for one inside a container: the file is hidden here
  const hide = path.join(e.base, 'hide-dockerenv.cjs');
  fs.writeFileSync(hide, "const fs = require('node:fs');\nconst exists = fs.existsSync;\nfs.existsSync = (p) => (p === '/.dockerenv' ? false : exists(p));\n");
  const r = spawnSync(process.execPath, ['-r', hide, SCRIPT, 'brief', 'B1'], { cwd: e.dir, encoding: 'utf8', env: e.env({ PATH: [bin, process.env.PATH].join(path.delimiter) }) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /passes in the dev container of its checkout: `export MINIONS_WS="\$PWD"; node \//);
  assert.doesNotMatch(r.stdout, /devcontainer (up|exec)/);
  // the checkout is named by the shell's folder, never by its path on this machine
  const line = r.stdout.split('\n').find((l) => l.includes('passes in the dev container of its checkout: `'));
  assert.ok(line, r.stdout);
  assert.match(line, /`export MINIONS_WS="\$PWD"; node \S+ \$MINIONS_WS`/);
  assert.ok(!line.includes(wt) && !line.includes(fs.realpathSync(wt)), line);
  assert.equal(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', '', 'the brief started no container and no Docker process');
}));

const RESOURCE_LINE = /^Run every command that loads gpu as: `(.*)`$/m;

test('a worker brief names the machine resource its cards need, the line that runs a command under it and how to hold it; a reviewer brief names the resource and the line; a brief whose cards need none carries none of it', withEnv({}, (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', 'loading or running a model']);
  setup(e);
  e.ok(['add', 'train', '--c', 'works', '--area', 'a', '--needs', 'gpu', '--words', 'w']);
  e.ok(['add', 'tidy', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const wb = e.ok(['brief', 'B1']);
  assert.match(wb, /^## Resources your cards need$/m);
  assert.match(wb, /^This machine's gpu is shared with every other board that uses it\. What loads it: loading or running a model\.$/m);
  assert.equal(wb.match(RESOURCE_LINE)?.[1], 'minions use gpu -- <command>', wb);
  assert.match(wb, /^It waits while another command uses gpu, runs yours, and frees gpu when yours ends\. Put only the command that loads gpu under it: no build, no test that leaves it alone, nothing of your own between two commands\. It may wait long, so start it in the background and wait for it to end\. A command you ran bare that loaded gpu goes into `found`\.$/m);
  e.ok(['dispatch', '2']);
  const tb = e.ok(['brief', 'B2']);
  assert.doesNotMatch(tb, /shared with every other board|Run every command that loads|Resources your cards need/);
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const rb = e.ok(['brief', 'V1']);
  assert.match(rb, /^## Resources your cards need$/m);
  assert.match(rb, /^This machine's gpu is shared with every other board that uses it\./m);
  assert.equal(rb.match(RESOURCE_LINE)?.[1], 'minions use gpu -- <command>', rb);
  assert.doesNotMatch(rb, /It waits while another command uses gpu/);
}));

test('a reviewer brief of cards that need no machine resource carries none of the resource text, though the machine has one', withEnv({}, (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', 'loading or running a model']);
  setup(e);
  e.ok(['add', 'tidy', '--c', 'works', '--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  assert.doesNotMatch(e.ok(['brief', 'V1']), /Resources your cards need|shared with every other board|Run every command that loads/);
}));

test('the line a brief gives for a machine resource runs the command in the dev container when the checkout has one', withEnv({}, (e) => {
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "resources" }\n', 'a dev container for the checkout');
  e.ok(['hub', 'resource', 'gpu', '--what', 'loading or running a model']);
  setup(e);
  e.ok(['add', 'train', '--c', 'works', '--area', 'a', '--needs', 'gpu', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  // the dev container a test runs in has /.dockerenv, which makes the brief take its checkout for one inside a container: the file is hidden here
  const hide = path.join(e.base, 'hide-dockerenv.cjs');
  fs.writeFileSync(hide, "const fs = require('node:fs');\nconst exists = fs.existsSync;\nfs.existsSync = (p) => (p === '/.dockerenv' ? false : exists(p));\n");
  const printed = (args) => {
    const r = spawnSync(process.execPath, ['-r', hide, SCRIPT, ...args], { cwd: e.dir, encoding: 'utf8', env: e.env() });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const wb = printed(['brief', 'B1']);
  const line = wb.match(RESOURCE_LINE)?.[1];
  assert.match(line ?? '', /^minions use gpu -- devcontainer exec --workspace-folder (\S+|"[^"]+") <command>$/, wb);
  assert.ok(line.includes(path.basename(wt)), line);
  commitFile(wt, 'x.txt', 'x\n', '1: x');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const rb = printed(['brief', 'V1']);
  assert.match(rb.match(RESOURCE_LINE)?.[1] ?? '', /^minions use gpu -- devcontainer exec --workspace-folder (\S+|"[^"]+") <command>$/, rb);
}));
