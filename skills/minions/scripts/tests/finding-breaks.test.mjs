import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, probeScript } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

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
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'invoice totals', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'card-1.txt', 'x\n', '1: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-1.txt'], { cwd: wt });
  return e.ok(['review', '--debt']);
}

const finding = (more) => ({ plain: PLAIN, title: 'long invoices drop their last line', why: 'twelve lines or more', blocks: false, about: 1, kind: 'defect', done: ['[see] every line is counted'], ...more });

test('a blocking finding of a debt review that its probe confirms waits on the list of findings and holds the release', withEnv({}, (e) => {
  const d = landedOwnerCard(e);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  inbox(e, 'V1', { findings: [finding({ blocks: true, probe: fail, breaks: { card: 1, quote: 'adds up every line' } })], covered: 'all' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /blocker 2 waits on the list of findings the owner reads at the release/);
  assert.equal(col(e, 2), 'ideas');
  assert.match(e.run(['gate', '--tag', 'feature:work']).all, /held in ideas: 2 \(blocker of V1\)/);
}));
