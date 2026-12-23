import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, wtOf, probeScript } from './helpers.mjs';

function setup(e) {
  const chk = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('BROKEN') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${chk}`]);
}

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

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
