import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf, SCRIPT, PATIENCE, inlineScript, handedIn } from '../board.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const col = (e, no) => e.json(['show', String(no)]).column;
const cls = (e, no) => e.json(['show', String(no)]).class;
const causes = (e, no) => e.ok(['show', String(no)]).match(/^caused by: (.*)$/m)?.[1].split(' ').map(Number) ?? [];
const numberOf = (out) => Number(out.match(/^(\d+) /m)[1]);
// a requirement with a criterion for the owner's card and one for its repair, and the card that brings the code to the first
function ownerCard(e, title, criteria, flags = []) {
  const leaf = e.leaf(title, criteria);
  const no = numberOf(e.ok(['add', '--under', `${leaf}.1`, '--tag', 'feature:work', '--words', 'make it', ...flags]));
  return { leaf, no };
}
const defect = (e, leaf, causedBy, probe) => e.ok(['add', '--under', `${leaf}.2`, '--kind', 'defect', '--caused-by', String(causedBy), ...(probe ? ['--probe', probe] : [])]);
const filedBy = (out) => out.match(/cards? filed \(([\d ]+)\)/)[1].split(' ').map(Number);

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

const until = (file) => `import fs from 'node:fs';\nprocess.exit(fs.existsSync(${JSON.stringify(file)}) ? 0 : 1);\n`;

function work(e, no, batch, input) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, `card-${no}.txt`, 'x\n', `${no}: work`);
  if (input) return e.ok(['report', batch, '-'], { cwd: wt, input: JSON.stringify(input) });
  return e.ok(['report', batch, '-'], { cwd: wt, input: handedIn([no], `card-${no}.txt`) });
}

function start(e, flags = []) {
  e.board('the goal', flags);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

function ownerCardFound(e) {
  start(e, e.passing());
  const owner = ownerCard(e, 'owner card', ['[see] reads well', '[run] the case works'], ['--area', 'a']);
  work(e, owner.no, 'B1');
  const d = e.ok(['review', '--debt']);
  const probe = inlineScript(until('card-2.txt'));
  inbox(e, 'V1', { findings: [{ breaks: { card: owner.no, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'one misses a case', why: 'users hit it', blocks: true, probe, about: owner.no }], covered: 'all' });
  const [found] = filedBy(e.ok(['verdict', 'V1', '--code', codeOf(d)]));
  return { ...owner, found };
}

function ownerCardFixed(e, { see = false } = {}) {
  start(e, e.passing());
  const owner = ownerCard(e, 'owner card', ['[see] reads well', see ? '[see] the case reads right' : '[run] the case works'], ['--area', 'a']);
  const landed = work(e, owner.no, 'B1');
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], covered: 'all' });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const probe = inlineScript(until(`card-${owner.no + 1}.txt`));
  const filed = defect(e, owner.leaf, owner.no, probe);
  const fix = numberOf(filed);
  assert.match(filed, new RegExp(`^${fix} ready \\(defect `, 'm'));
  assert.deepEqual(causes(e, fix), [owner.no]);
  return { ...owner, fix, landed };
}

test('one hop: a blocker of a debt review charged to the fix of a defect waits in ideas and holds the release', withEnv({}, (e) => {
  const { fix } = ownerCardFixed(e, { see: true });
  work(e, fix, 'B2');
  assert.match(e.ok(['health']), /debt: 1 card/);
  const d = e.ok(['review', '--debt']);
  const probe = inlineScript(until('more.txt'));
  inbox(e, 'V2', { findings: [{ breaks: { card: fix, quote: 'the case reads right' }, plain: 'The owner would lose time.', title: 'the fix breaks paging', why: 'users lose rows', blocks: true, probe, about: fix }] });
  const said = e.ok(['verdict', 'V2', '--code', codeOf(d)]);
  const [blocker] = filedBy(said);
  assert.match(said, new RegExp(`^V2 findings: 1 batch leaves the debt · 1 card filed \\(${blocker}\\) · blocker ${blocker} waits on the list of findings the owner reads at the release$`, 'm'));
  assert.equal(col(e, blocker), 'ideas');
  assert.deepEqual(e.json(['owner']).waiting, []);
  assert.deepEqual(e.state().settle, [], 'a finding raises nothing to settle');
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [blocker]);
  const g = e.run(['gate']);
  assert.equal(g.code, 1);
  assert.match(g.out, new RegExp(`^held in ideas: ${blocker} \\(blocker of V2\\)`, 'm'));
  assert.match(g.out, /^not ready: .*1 blocker waiting in ideas/m);
}));

test('one hop: under closed intake a blocker of a debt review holds the release at the gate too', withEnv({}, (e) => {
  start(e);
  const { no } = ownerCard(e, 'owner card', '[see] reads well', ['--area', 'a']);
  work(e, no, 'B1');
  e.ok(['set', 'intake', 'closed', '--words', 'only what I accept']);
  const d = e.ok(['review', '--debt']);
  const probe = inlineScript(until('card-2.txt'));
  inbox(e, 'V1', { findings: [{ breaks: { card: no, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'one misses a case', why: 'users hit it', blocks: true, probe, about: no }] });
  const said = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const [blocker] = filedBy(said);
  assert.match(said, new RegExp(`blocker ${blocker} waits on the list of findings the owner reads at the release`));
  assert.match(e.run(['gate']).out, /^not ready: .*1 blocker waiting in ideas/m);
}));

test('one hop: an about outside the review\'s scope counts as none', withEnv({}, (e) => {
  const { no, fix } = ownerCardFixed(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'I land']);
  assert.match(work(e, fix, 'B2'), /B2 reported/);
  const rv = e.ok(['review', 'B2']);
  const probe = inlineScript(until('more.txt'));
  inbox(e, 'V2', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'blamed on the owner card', why: 'x', blocks: false, probe, about: no }] });
  const v = e.ok(['verdict', 'V2', '--code', codeOf(rv)]);
  assert.match(v, new RegExp(`^"blamed on the owner card": card ${no} is outside this review: charged to no card$`, 'm'));
  const [blamed] = filedBy(v);
  assert.deepEqual(causes(e, blamed), []);
  assert.equal(col(e, blamed), 'ideas');
}));

test('one hop: the debt brief lists the batches in its range that it does not judge', withEnv({}, (e) => {
  start(e);
  const { no: invoices } = ownerCard(e, 'invoices', '[see] ok', ['--area', 'a']);
  const { no: numbers } = ownerCard(e, 'invoice numbers never repeat', '[see] ok', ['--class', 'critical', '--area', 'c']);
  const { no: typo } = ownerCard(e, 'a typo', '[owner] looks right', ['--class', 'routine', '--area', 'r']);
  work(e, invoices, 'B1');
  work(e, numbers, 'B2');
  const rv = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], covered: 'all' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)]), /B2 landed at/);
  work(e, typo, 'B3');
  const d = e.ok(['review', '--debt']);
  const brief = e.ok(['brief', 'V2']);
  const at = (no) => e.thing(`B${no}`).landed.commit.slice(0, 7);
  const also = brief.split('## Also in this range, not yours to judge\n')[1];
  assert.ok(also, brief);
  const lines = also.split('\n\n')[0].split('\n');
  assert.deepEqual(lines, [`B2, landed at ${at(2)}: ${numbers} invoice numbers never repeat (criterion 1)`, `B3, landed at ${at(3)}: ${typo} a typo (criterion 1)`]);
  assert.ok(brief.indexOf('## Cards in scope') < brief.indexOf('## Also in this range'));
  assert.match(brief, /^6\. Drift: does every change serve a card named in this brief, and every card what the owner asked for in his words\? List what does not under "drift", one question each, written as the owner would be asked it; the board's lead decides whether it reaches him: the question, its context, two to four options and what each leads to, the one you recommend and why, and the option things stay with meanwhile, or that nothing waits\. Ask only what he could answer from knowing the product alone\.$/m);
  inbox(e, 'V2', { findings: [], covered: 'all' });
  e.ok(['verdict', 'V2', '--code', codeOf(d)]);
  const { no: totals } = ownerCard(e, 'totals', '[see] ok', ['--area', 'a']);
  const { no: second } = ownerCard(e, 'a second typo', '[owner] looks right', ['--class', 'routine', '--area', 'r']);
  work(e, totals, 'B4');
  work(e, second, 'B5');
  e.ok(['review', '--debt']);
  const next = e.ok(['brief', 'V3']);
  assert.match(next, new RegExp(`^B5, landed at [0-9a-f]{7}: ${second} a second typo \\(criterion 1\\)$`, 'm'));
  assert.doesNotMatch(next, /^B[23], landed/m);
}));

const S = JSON.stringify(SCRIPT);
const HEAD = `import fs from 'node:fs';\nimport path from 'node:path';\nimport { spawnSync } from 'node:child_process';\nconst m = (...a) => { const r = spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr); return r; };\nconst label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];\nconst git = (...a) => spawnSync('git', a, { stdio: 'ignore' });\n`;
const WORKER = `${HEAD}fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
const own = JSON.parse(spawnSync(process.execPath, [${S}, 'show', label, '--json'], { encoding: 'utf8' }).stdout).cards;
spawnSync(process.execPath, [${S}, 'report', label, '-'], { stdio: ['pipe', 'inherit', 'inherit'], input: JSON.stringify({ cards: Object.fromEntries(own.map((c) => [c, { state: 'done', no_test: 'no test of the suite can show this fault' }])) }) });
`;
const fixedBy = (gap) => inlineScript(`// ${gap} gap\nimport fs from 'node:fs';\nprocess.exit(fs.readdirSync('.').some((f) => f.startsWith('work-') && f !== 'work-B1.txt') ? 0 : 1);\n`);
const reviewer = (no) => `${HEAD}const root = process.env.MINIONS_ROOT;
fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [
  { breaks: { card: ${no}, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'first gap', why: 'users hit it', blocks: true, probe: ${JSON.stringify(fixedBy('first'))}, about: ${no} },
  { breaks: { card: ${no}, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'second gap', why: 'users hit it', blocks: true, probe: ${JSON.stringify(fixedBy('second'))}, about: ${no} },
], covered: 'all', drift: [] }));
m('verdict', label);
`;

test('one hop with the engine: a debt review finds two proven defects, the owner takes them in from the list of findings, both land, and the engine goes idle without another review', withEnv({}, async (e) => {
  start(e);
  const { no } = ownerCard(e, 'owner card', '[see] reads well');
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'use the script']);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', reviewer(no))} {prompt}`, '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'review every landed card']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const agents = () => e.state().agents;
  const settle = async () => {
    const end = Date.now() + PATIENCE;
    for (;;) {
      const alive = agents().filter((a) => a.alive && !fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `${a.label}.result.json`)));
      if (!alive.length) return;
      assert.ok(Date.now() < end, `agents still running: ${alive.map((a) => a.label).join(' ')}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  let quiet = 0;
  for (let i = 0; i < 12 && quiet < 2; i++) {
    const wrote = await e.wrote(async () => {
    e.ok(['_engine', '--once']);
    await settle();
    for (const c of e.json(['list', 'findings']).findings) e.ok(['accept', String(c.no), '--words', 'fix them']);
    for (const c of e.json(['list', 'cards', '--column', 'ready']).cards) if (!c.tags.includes('feature:work')) e.ok(['edit', String(c.no), '--tag', 'feature:work', '--words', 'the work is on']);
    });
    quiet = wrote ? 0 : quiet + 1;
  }
  assert.equal(quiet, 2, 'the engine did not settle');
  assert.equal(e.json(['list', 'reviews', '--all']).reviews.length, 1);
  assert.deepEqual(agents().map((a) => a.role).filter((r) => r === 'reviewer'), ['reviewer']);
  const [first, next] = e.json(['list', 'cards']).cards.filter((c) => /gap/.test(c.title)).map((c) => c.no);
  assert.deepEqual([col(e, first), col(e, next)], ['done', 'done']);
  assert.deepEqual([cls(e, first), cls(e, next)], ['routine', 'routine']);
  assert.equal(col(e, no), 'done');
  assert.match(e.ok(['health']), /debt: 0 cards/);
  assert.doesNotMatch(e.ok(['next']), /review --debt/);
}));

test('a remark is filed in the territory it was found in: a finding in the area of its card; a found entry in the area it names, and in none when it names none', withEnv({}, (e) => {
  const { no, found } = ownerCardFound(e);
  assert.equal(e.thing(found).area, 'a');
  const { no: another } = ownerCard(e, 'another card', '[run] works', ['--area', 'b']);
  work(e, another, 'B2', { cards: { [another]: { done: true, proof: [`card-${another}.txt`] } }, found: [{ criteria: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'seen on the way', why: 'it is odd' }, { criteria: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'seen elsewhere', why: 'it is odd', area: 'c' }] });
  const byTitle = (t) => e.thing(e.json(['list', 'cards']).cards.find((c) => c.title === t).no);
  assert.equal(byTitle('seen on the way').area ?? null, null);
  assert.equal(byTitle('seen elsewhere').area, 'c');
}));
