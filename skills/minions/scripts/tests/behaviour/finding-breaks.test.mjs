import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, probeScript } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const col = (e, no) => e.json(['show', String(no)]).column;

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

// card 1 is the owner's and landed; V1 is a review of the debt it left
function landedOwnerCard(e) {
  e.board('the goal');
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const totals = e.card('invoice totals', '[see] the total of an invoice adds up every line', ['--tag', 'feature:work', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', String(totals)]));
  commitFile(wt, 'card-1.txt', 'x\n', 'the work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-1.txt'], { cwd: wt });
  return { d: e.ok(['review', '--debt']), totals };
}

const finding = (more) => ({ plain: PLAIN, title: 'long invoices drop their last line', why: 'twelve lines or more', blocks: false, kind: 'defect', done: ['[see] every line is counted'], ...more });

test('a blocking finding of a debt review that its probe confirms waits on the list of findings and holds the release', withEnv({}, (e) => {
  const { d, totals } = landedOwnerCard(e);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { findings: [finding({ blocks: true, probe: fail, about: totals, breaks: { card: totals, quote: 'adds up every line' } })], covered: 'all' });
  const out = e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const blocker = e.json(['list', 'findings']).findings[0].no;
  assert.match(out, new RegExp(`blocker ${blocker} waits on the list of findings the owner reads at the release`));
  assert.equal(col(e, blocker), 'ideas');
  assert.match(e.run(['gate', '--tag', 'feature:work']).all, new RegExp(`held in ideas: ${blocker} \\(blocker of V1\\)`));
}));
