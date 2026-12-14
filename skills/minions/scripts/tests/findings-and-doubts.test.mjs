import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, probeScript, wtOf } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead, DOUBT_HOW } from '../lib/briefs.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';
const RELEASE = 'release:1.0';

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const titled = (e, title) => e.json(['list', 'cards']).cards.find((c) => c.title === title);

test('a finding a worker or a reviewer files, and a defect an agent files, is let in by no rule and no lead, carries no release or engine tag, raises no lead call and waits on the one list the owner reads at the release; a check red on the target still files its one card into work', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--intake', 'open', '--check', `fast=${check}`]);
  e.ok(['tag', RELEASE, '--title', 'One', '--words', 'w']);
  e.ok(['set', 'engine.tags', RELEASE, '--words', 'the release is on']);
  e.ok(['decide', 'every defect goes into work', '--scope', 'all', '--accepts', 'kind:defect', '--words', 'every defect goes into work']);
  e.ok(['add', 'invoice totals', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--tag', RELEASE, '--words', 'make it']);
  e.ok(['add', 'credit notes', '--c', '[see] a credit note lowers the total', '--area', 'b', '--tag', RELEASE, '--words', 'make it']);
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  commitFile(wt1, 'totals.txt', 'x\n', 'totals');
  e.ok(['report', 'B1', '-'], { cwd: wt1, input: JSON.stringify({ cards: { 1: { state: 'done', proof: 'totals.txt' } }, found: [
    { title: 'a total drops its last line', plain: PLAIN, kind: 'defect', difficulty: 'ordinary', probe: fail, criteria: ['[see] every line is counted'], breaks: { card: 1, quote: 'adds up every line' }, tags: [RELEASE] },
    { title: 'totals could be printed', plain: PLAIN, kind: 'task', difficulty: 'ordinary', criteria: ['[see] a total prints'], beyond: true },
  ] }) });
  assert.equal(e.json(['show', 'B1']).state, 'landed');

  commitFile(e.dir, 'broken.txt', 'from outside\n', 'someone breaks main');
  commitFile(wt2, 'credit.txt', 'x\n', 'credit notes');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt2 }), /it is red on main by itself too/);
  const red = e.json(['list', 'cards']).cards.find((c) => /red|fails on/.test(c.title) && c.kind === 'defect');
  assert.ok(red, 'the red check on the target files its card');
  assert.equal(red.column, 'ready', 'a check red on the target is no finding: its one card goes into work');

  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { covered: 'all', findings: [
    { title: 'a credit note is counted twice', plain: PLAIN, why: 'two notes', blocks: true, about: 2, kind: 'defect', probe: fail, done: ['[see] a credit note is counted once'], breaks: { card: 2, quote: 'a credit note lowers the total' } },
    { title: 'a zero total shows a dash', plain: PLAIN, why: 'empty invoice', blocks: false, about: 1, kind: 'defect', probe: fail, done: ['[see] a zero total shows 0'], breaks: { card: 1, quote: 'adds up every line' } },
  ] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.match(e.ok(['add', 'a total changes after an edit', '--kind', 'defect', '--caused-by', '1', '--c', '[see] a total stays right after an edit', '--plain', PLAIN, '--tag', RELEASE, '--by', 'w9']), /^card \d+ is a finding: it waits on the list of findings the owner reads at the release, with no release or engine tag, and no rule, lead or engine takes it into work/m);

  const findings = ['a total drops its last line', 'totals could be printed', 'a credit note is counted twice', 'a zero total shows a dash', 'a total changes after an edit'].map((t) => titled(e, t));
  for (const c of findings) {
    assert.equal(c.column, 'ideas', `${c.title}: no rule, intake or decision lets it in`);
    assert.ok(!c.tags.some((t) => t.startsWith('release:')), `${c.title} carries no release or engine tag: ${c.tags}`);
  }
  const nos = findings.map((c) => c.no);
  const settle = e.json(['board']).settle;
  assert.ok(!settle.some((x) => (x.cards ?? []).some((n) => nos.includes(n))), 'no lead call is raised on a finding');
  const ids = e.events().filter((x) => x.do === 'card.add' && x.finding).map((x) => x.id);
  assert.equal(ids.length, findings.length);
  assert.ok(!e.events().some((x) => x.do === 'lead.open' && (ids.includes(x.ref) || (x.cards ?? []).some((id) => ids.includes(id)))), 'and none to write its plain line');
  const listed = e.json(['list', 'findings']).findings.map((c) => c.no);
  assert.deepEqual([...listed].sort((x, y) => x - y), [...nos].sort((x, y) => x - y));

  const lead = e.run(['accept', String(nos[0]), '--note', 'a customer hits it', '--line', 'Taken.']);
  assert.notEqual(lead.code, 0);
  assert.match(lead.err, new RegExp(`card ${nos[0]} is a finding an agent filed: it waits on the list of findings the owner reads at the release`));
  assert.equal(e.json(['show', String(nos[0])]).column, 'ideas');

  const release = e.ok(['release', '1.0.0']);
  assert.match(release, new RegExp(`^5 findings that agents filed wait for the owner to read at this release, and none is taken in without his yes: ${listed.join(' ')} \\(minions list findings\\)`, 'm'));
  assert.deepEqual(e.json(['release', '1.0.0']).findings, listed);

  e.ok(['accept', String(nos[3]), '--words', 'yes, that one']);
  assert.equal(e.json(['show', String(nos[3])]).column, 'ready', 'his yes takes it in');
  assert.ok(!e.json(['list', 'findings']).findings.some((c) => c.no === nos[3]));
}));

test('the worker, reviewer and lead briefs tell the agent that meets a doubt to decide it by the reading that keeps what exists, say why in one line and go on, and that a criterion needing the owner\'s act waits on him and stops nothing else', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'invoice totals', '--c', '[see] the total adds up', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const worker = e.ok(['brief', 'B1'], { cwd: wt });
  commitFile(wt, 'totals.txt', 'x\n', 'totals');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['review', 'B1']);
  const reviewer = e.ok(['brief', 'V1']);
  const lead = e.ok(['brief', `L${openLead(libCtx(e), 'shape', null).no}`]);
  assert.equal(DOUBT_HOW, "A doubt is yours: decide it by the reading that keeps what exists, say why in one line, go on; a criterion that needs the owner's act waits on him and stops nothing else.");
  for (const [who, brief] of [['worker', worker], ['reviewer', reviewer], ['lead', lead]]) assert.ok(brief.includes(DOUBT_HOW), `the ${who} brief says how a doubt is decided`);
  assert.match(worker, /^\d+\. A doubt is yours: .* Only what leaves this machine or cannot be undone waits for him: report that card "stuck": /m);
  assert.doesNotMatch(worker, /Stuck, or a decision is not yours|Do not work around it/);
  assert.match(worker, /^\d+\. Something outside your cards goes into `found`\. Do not fix it: it is not work, and waits on the list the owner reads at the release\. Each needs a \[run\] or \[see\] criterion\.$/m);
  assert.doesNotMatch(reviewer, /goes to Ready|waits for a yes as a task/);
  assert.match(lead, /stops nothing else\. Never yours: the goal, a protection, the intake \(not commissioned ideas\), anything leaving the machine, money, stopping the agents\.$/m);
}));
