import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf, SCRIPT, PATIENCE, probeScript } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const col = (e, no) => e.json(['show', String(no)]).column;
const cls = (e, no) => e.json(['show', String(no)]).class;
const added = (e, no) => e.events().find((x) => x.do === 'card.add' && x.no === no);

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

const until = (file) => `import fs from 'node:fs';\nprocess.exit(fs.existsSync(${JSON.stringify(file)}) ? 0 : 1);\n`;

function work(e, no, batch, input) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, `card-${no}.txt`, 'x\n', `${no}: work`);
  if (input) return e.ok(['report', batch, '-'], { cwd: wt, input: JSON.stringify(input) });
  return e.ok(['report', batch, '--done', 'all', '--note', `card-${no}.txt`], { cwd: wt });
}

function ownerCardFound(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'owner card', '--c', '[see] reads well', '--area', 'a', '--words', 'make it']);
  work(e, 1, 'B1');
  const d = e.ok(['review', '--debt']);
  const probe = probeFile(e, 'V1/two.mjs', until('card-2.txt'));
  inbox(e, 'V1', { findings: [{ breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'one misses a case', why: 'users hit it', blocks: true, probe, about: 1 }], covered: 'all' });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
}

function ownerCardFixed(e, { see = false } = {}) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'owner card', '--c', '[see] reads well', '--area', 'a', '--words', 'make it']);
  work(e, 1, 'B1');
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], covered: 'all' });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const probe = probeFile(e, 'V1/two.mjs', until('card-2.txt'));
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'one misses a case', '--kind', 'defect', '--caused-by', '1', '--probe', probe, ...(see ? ['--c', '[see] the case reads right'] : [])]), /^2 ready \(defect caused by 1\)/m);
}

test('one hop: a proven defect in the owner\'s card goes to Ready as routine and its landing adds nothing to the debt under balanced', withEnv({}, (e) => {
  ownerCardFixed(e);
  assert.equal(col(e, 2), 'ready');
  assert.equal(cls(e, 2), 'routine');
  assert.match(e.ok(['health']), /debt: 0 cards/);
  assert.match(work(e, 2, 'B2'), /B2 landed at/);
  assert.equal(col(e, 2), 'done');
  assert.match(e.ok(['health']), /debt: 0 cards/);
  assert.doesNotMatch(e.ok(['next']), /review --debt/);
}));

test('one hop: a proven defect found in the fix of a defect waits in ideas, by caused_by and by the scope of the batch or review it comes from', withEnv({}, (e) => {
  ownerCardFixed(e, { see: true });
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  const r = work(e, 2, 'B2', { cards: { 2: 'done' }, found: [{ breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'the fix leaks', kind: 'defect', probe: fail }] });
  assert.match(r, /filed 3 ideas/);
  assert.equal(col(e, 3), 'ideas');
  assert.deepEqual(added(e, 3).caused_by, []);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'the fix broke the list', '--kind', 'defect', '--caused-by', '2', '--probe', fail]), /^4 ideas/m);
  const d = e.ok(['review', '--debt']);
  assert.match(d, /V2 open: the debt of 1 batch \(1 card/);
  const probe = probeFile(e, 'V2/more.mjs', until('more.txt'));
  inbox(e, 'V2', { findings: [{ breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'charged to nobody', why: 'x', blocks: false, probe }, { breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'charged to the fix', why: 'y', blocks: false, probe, about: 2 }] });
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(d)]), /V2 findings: 1 batch leaves the debt · 2 cards filed \(5 6\)/);
  assert.deepEqual([col(e, 5), col(e, 6)], ['ideas', 'ideas']);
  assert.deepEqual(added(e, 5).caused_by, []);
  assert.deepEqual(added(e, 6).caused_by, [added(e, 2).id]);
}));

test('one hop: a blocker of a debt review charged to the fix of a defect waits in ideas and holds the release', withEnv({}, (e) => {
  ownerCardFixed(e, { see: true });
  work(e, 2, 'B2');
  assert.match(e.ok(['health']), /debt: 1 card/);
  const d = e.ok(['review', '--debt']);
  const probe = probeFile(e, 'V2/more.mjs', until('more.txt'));
  inbox(e, 'V2', { findings: [{ breaks: { card: 2, quote: 'the case reads right' }, plain: 'The owner would lose time.', title: 'the fix breaks paging', why: 'users lose rows', blocks: true, probe, about: 2 }] });
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(d)]), /^V2 findings: 1 batch leaves the debt · 1 card filed \(3\) · blocker 3 waits on the list of findings the owner reads at the release$/m);
  assert.equal(col(e, 3), 'ideas');
  assert.deepEqual(e.json(['owner']).waiting, []);
  assert.deepEqual(e.json(['board']).settle, [], 'a finding raises nothing to settle');
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [3]);
  const g = e.run(['gate']);
  assert.equal(g.code, 1);
  assert.match(g.out, /^held in ideas: 3 \(blocker of V2\)/m);
  assert.match(g.out, /^not ready: .*1 blocker waiting in ideas/m);
}));

test('one hop: under closed intake a blocker of a debt review holds the release at the gate too', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'owner card', '--c', '[see] reads well', '--area', 'a', '--words', 'make it']);
  work(e, 1, 'B1');
  e.ok(['set', 'intake', 'closed', '--words', 'only what I accept']);
  const d = e.ok(['review', '--debt']);
  const probe = probeFile(e, 'V1/two.mjs', until('card-2.txt'));
  inbox(e, 'V1', { findings: [{ breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'one misses a case', why: 'users hit it', blocks: true, probe, about: 1 }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /blocker 2 waits on the list of findings the owner reads at the release/);
  assert.match(e.run(['gate']).out, /^not ready: .*1 blocker waiting in ideas/m);
}));

test('one hop: a defect charged to a critical card is critical', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make it safe']);
  assert.match(work(e, 1, 'B1'), /waits for a review/);
  const rv = e.ok(['review', 'B1']);
  const probe = probeFile(e, 'V1/two.mjs', until('card-2.txt'));
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'a side door', why: 'anyone gets in', blocks: false, probe, about: 1 }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)]), /V1 approve: B1 · 1 card filed \(2\)/);
  assert.equal(col(e, 2), 'ideas', 'a finding that does not block waits as an idea, even with a probe that fails');
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'a back door', '--kind', 'defect', '--caused-by', '1', '--probe', probe]), /^3 ready/m);
  assert.equal(cls(e, 3), 'critical');
}));

test('one hop: a red run of a standing probe on the target is still let in, as a routine defect', withEnv({}, (e) => {
  ownerCardFixed(e);
  work(e, 2, 'B2');
  assert.equal(col(e, 2), 'done');
  git(e.dir, 'rm', '-q', 'card-2.txt');
  git(e.dir, 'commit', '-q', '-m', 'lose card 2');
  assert.match(e.run(['gate']).out, /probes red at the tip: P1/);
  const red = e.events().filter((x) => x.do === 'run' && x.where === 'target').pop();
  assert.ok(red && red.exit !== 0);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'card 2 came undone', '--kind', 'defect', '--from', `R${red.no}`, '--caused-by', '2']), /^3 ready \(defect from R\d+\)/m);
  assert.equal(cls(e, 3), 'routine');
}));

test('one hop: a decision that accepts defects lets a defect found in a fix in', withEnv({}, (e) => {
  ownerCardFixed(e);
  work(e, 2, 'B2');
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  e.ok(['decide', 'fix every defect', '--scope', 'lead', '--accepts', 'kind:defect', '--words', 'every defect is worked']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'the fix broke the footer', '--kind', 'defect', '--caused-by', '2', '--probe', fail]), /^3 ready \(rule D1\)/m);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'the fix looks off', '--kind', 'defect', '--caused-by', '2']), /^4 ready \(rule D1\)/m);
}));

test('one hop: an about outside the review\'s scope counts as none', withEnv({}, (e) => {
  ownerCardFixed(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'I land']);
  assert.match(work(e, 2, 'B2'), /B2 reported/);
  const rv = e.ok(['review', 'B2']);
  const probe = probeFile(e, 'V2/more.mjs', until('more.txt'));
  inbox(e, 'V2', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'blamed on the owner card', why: 'x', blocks: false, probe, about: 1 }] });
  const v = e.ok(['verdict', 'V2', '--code', codeOf(rv)]);
  assert.match(v, /^"blamed on the owner card": card 1 is outside this review: charged to no card$/m);
  assert.deepEqual(added(e, 3).caused_by, []);
  assert.equal(col(e, 3), 'ideas');
}));

test('one hop: the debt brief lists the batches in its range that it does not judge', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'invoices', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'invoice numbers never repeat', '--c', '[see] ok', '--class', 'critical', '--area', 'c', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'a typo', '--c', '[owner] looks right', '--class', 'routine', '--area', 'r', '--words', 'w']);
  work(e, 1, 'B1');
  work(e, 2, 'B2');
  const rv = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], covered: 'all' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)]), /B2 landed at/);
  work(e, 3, 'B3');
  const d = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V2']);
  const at = (no) => e.events().filter((x) => x.do === 'batch.land')[no - 1].commit.slice(0, 7);
  const also = brief.split('## Also in this range, not yours to judge\n')[1];
  assert.ok(also, brief);
  const lines = also.split('\n\n')[0].split('\n');
  assert.deepEqual(lines, [`B2, landed at ${at(2)}: 2 invoice numbers never repeat`, `B3, landed at ${at(3)}: 3 a typo`]);
  assert.ok(brief.indexOf('## Cards in scope') < brief.indexOf('## Also in this range'));
  assert.match(brief, /^6\. Drift: does every change serve a card named in this brief, and every card what the owner asked for in his words\? List what does not under "drift", one question each, written as the owner would be asked it; the board's lead decides whether it reaches him: the question, its context, two to four options and what each leads to, the one you recommend and why, and the option things stay with meanwhile, or that nothing waits\. Ask only what he could answer from knowing the product alone\.$/m);
  inbox(e, 'V2', { findings: [], covered: 'all' });
  e.ok(['verdict', 'V2', '--code', codeOf(d)]);
  e.ok(['add', '--tag', 'feature:work', 'totals', '--c', '[see] ok', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'a second typo', '--c', '[owner] looks right', '--class', 'routine', '--area', 'r', '--words', 'w']);
  work(e, 4, 'B4');
  work(e, 5, 'B5');
  e.ok(['review', '--debt']);
  const next = e.ok(['brief', 'V3']);
  assert.match(next, /^B5, landed at [0-9a-f]{7}: 5 a second typo$/m);
  assert.doesNotMatch(next, /^B[23], landed/m);
}));

const S = JSON.stringify(SCRIPT);
const HEAD = `import fs from 'node:fs';\nimport path from 'node:path';\nimport { spawnSync } from 'node:child_process';\nconst m = (...a) => { const r = spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr); return r; };\nconst label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];\nconst git = (...a) => spawnSync('git', a, { stdio: 'ignore' });\n`;
const WORKER = `${HEAD}fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
m('report', label, '--done', 'all');
`;
const REVIEWER = `${HEAD}const root = process.env.MINIONS_ROOT;
const dir = path.join(root, '.minions', 'probes', label);
fs.mkdirSync(dir, { recursive: true });
const fixed = "import fs from 'node:fs';\\nprocess.exit(fs.readdirSync('.').some((f) => f.startsWith('work-') && f !== 'work-B1.txt') ? 0 : 1);\\n";
fs.writeFileSync(path.join(dir, 'a.mjs'), fixed);
fs.writeFileSync(path.join(dir, 'b.mjs'), fixed);
fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [
  { breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'first gap', why: 'users hit it', blocks: true, probe: 'node {probes}/' + label + '/a.mjs', about: 1 },
  { breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'second gap', why: 'users hit it', blocks: true, probe: 'node {probes}/' + label + '/b.mjs', about: 1 },
], covered: 'all', drift: [] }));
m('verdict', label);
`;

test('one hop with the engine: a debt review finds two proven defects, the owner takes them in from the list of findings, both land, and the engine goes idle without another review', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'use the script']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', REVIEWER)} {prompt}`, '--words', 'use the script']);
  e.ok(['add', '--tag', 'feature:work', 'owner card', '--c', '[see] reads well', '--words', 'make it']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const of = (kind) => e.events().filter((x) => x.do === kind);
  const settle = async () => {
    const end = Date.now() + PATIENCE;
    for (;;) {
      const alive = of('agent.start').filter((a) => !fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `A${a.no}.result.json`)) && !of('agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
      if (!alive.length) return;
      assert.ok(Date.now() < end, `agents still running: ${alive.map((a) => `A${a.no}`).join(' ')}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  let quiet = 0;
  for (let i = 0; i < 12 && quiet < 2; i++) {
    const before = e.events().length;
    e.ok(['_engine', '--once']);
    await settle();
    for (const c of e.json(['list', 'findings']).findings) e.ok(['accept', String(c.no), '--words', 'fix them']);
    for (const c of e.json(['list', 'cards', '--column', 'ready']).cards) if (!c.tags.includes('feature:work')) e.ok(['edit', String(c.no), '--tag', 'feature:work', '--words', 'the work is on']);
    quiet = e.events().length === before ? quiet + 1 : 0;
  }
  assert.equal(quiet, 2, 'the engine did not settle');
  assert.equal(of('review.open').length, 1);
  assert.deepEqual(of('agent.start').map((a) => a.role).filter((r) => r === 'reviewer'), ['reviewer']);
  assert.deepEqual([col(e, 2), col(e, 3)], ['done', 'done']);
  assert.deepEqual([cls(e, 2), cls(e, 3)], ['routine', 'routine']);
  assert.equal(col(e, 1), 'done');
  assert.match(e.ok(['health']), /debt: 0 cards/);
  assert.doesNotMatch(e.ok(['next']), /review --debt/);
}));

test('a remark is filed in the territory it was found in: a finding in the area of its card; a found entry in the area it names, and in none when it names none', withEnv({}, (e) => {
  ownerCardFound(e);
  assert.equal(e.json(['show', '2']).area, 'a');
  e.ok(['add', '--tag', 'feature:work', 'another card', '--c', 'works', '--area', 'b', '--words', 'w']);
  work(e, 3, 'B2', { cards: { 3: { done: true, proof: ['card-3.txt'] } }, found: [{ criteria: ['[see] it is settled'], breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'seen on the way', why: 'it is odd' }, { criteria: ['[see] it is settled'], breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'seen elsewhere', why: 'it is odd', area: 'c' }] });
  const byTitle = (t) => e.events().find((x) => x.do === 'card.add' && x.title === t);
  assert.equal(byTitle('seen on the way').area ?? null, null);
  assert.equal(byTitle('seen elsewhere').area, 'c');
}));
