import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { script, commitFile, wtOf } from '../helpers.mjs';

const words = ['--words', 'yes'];
const PLAIN = 'The owner sends a page that is not safe.';

// every result of the check is read from results.txt of the folder it runs in; the check itself ends green, so a landing takes the work
const RESULTS = "import fs from 'node:fs';\nif (fs.existsSync('results.txt')) process.stdout.write(fs.readFileSync('results.txt', 'utf8'));\n";

function board(e, { flags = ['--class', 'critical'], files = {} } = {}) {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  e.ok(['set', 'checks.fast.outcomes', `command ${script(e, 'results.mjs', RESULTS)}`, ...words]);
  e.ok(['set', 'review.standard', 'before', ...words]);
  const no = e.card('it is safe', '[see] nobody sees another one\'s order', flags);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  for (const [name, text] of Object.entries({ 'app.txt': 'open\n', 'results.txt': 'passed the page opens\nfailed the page is safe\n', ...files })) commitFile(wt, name, text, `add ${name}`);
  e.ok(['report', 'B1', '--done', 'all', '--note', 'app.txt'], { cwd: wt });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  const finding = (more) => ({ title: 'the page is open', plain: PLAIN, why: 'anyone reads it', blocks: true, about: no, breaks: { card: no, quote: 'nobody sees another one\'s order' }, done: ['[see] it is closed'], ...more });
  const judge = (more) => {
    fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [finding(more)], covered: 'all' }));
    return e.run(['verdict', 'V1', '--code', code]);
  };
  return { no, wt, judge };
}

const open = (e) => e.thing('V1').verdict == null;

function refused(e, judge, more, why) {
  const r = judge(more);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, why);
  assert.match(r.err, /nothing is recorded/);
  assert.ok(open(e), 'the review waits for its verdict still');
  assert.equal(e.thing('B1').state, 'reported');
}

test('a command that fails now sends the batch back whole, with a space in the name of its file, and stands on the card as it was given', withEnv({}, (e) => {
  const { no, wt, judge } = board(e, { files: { 'checks/Is it closed.mjs': "import fs from 'node:fs';\nprocess.exit(fs.readFileSync('app.txt', 'utf8') === 'closed\\n' ? 0 : 1);\n" } });
  const cmd = 'node "checks/Is it closed.mjs" --as "two words"';
  assert.match(judge({ probe: cmd }).out, /^V1 changes: B1 back to w1 · 1 confirmed finding \(P1\)/m);
  assert.equal(e.thing('P1').cmd, cmd);
  assert.deepEqual(e.thing('P1').cards, [no]);
  assert.match(e.ok(['brief', 'B1']), /probe P1 passes: `node "checks\/Is it closed\.mjs" --as "two words"`/);
  commitFile(wt, 'app.txt', 'closed\n', 'close it');
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'closed'], { cwd: wt }), /B1 landed/);
}));

test('a file named with its space escaped, and one after cd, are found in the judged commit', withEnv({}, (e) => {
  const { judge } = board(e, { files: { 'checks/Is it closed.mjs': 'process.exit(1);\n' } });
  assert.match(judge({ probe: 'cd checks && node Is\\ it\\ closed.mjs' }).out, /^V1 changes/m);
}));

test('a named result that fails now sends the batch back, and the card and the brief name it', withEnv({}, (e) => {
  const { no, judge } = board(e);
  assert.match(judge({ test: 'the page is safe' }).out, /^V1 changes: B1 back to w1 · 1 confirmed finding \(the result "the page is safe" of fast\)/m);
  assert.match(e.ok(['show', String(no)]), /^sent back by V1: the page is open: the result "the page is safe" of fast fails \(R\d+\)$/m);
  assert.match(e.ok(['brief', 'B1']), /V1 finding: the page is open: .* The result "the page is safe" of fast, which failed in R\d+, must pass\./);
}));

test('a blocking finding whose result passes, is not listed or is of no check is refused, and nothing is recorded', withEnv({}, (e) => {
  const { judge } = board(e);
  refused(e, judge, { test: 'the page opens' }, /the result "the page opens" of fast passes \(R\d+\)/);
  refused(e, judge, { test: 'the page sings' }, /R\d+ of fast lists no result "the page sings"/);
  refused(e, judge, { test: 'fast' }, /the result of check fast itself passes \(R\d+\)/);
  refused(e, judge, { test: 'the page is safe', check: 'slow' }, /there is no check named slow/);
}));

test('a blocking finding whose command names a file that cannot be found, passes, or fails another way than exit 1 is refused, and nothing is recorded', withEnv({}, (e) => {
  const { wt, judge } = board(e, { files: { 'green.mjs': '\n', 'throws.mjs': "throw new Error('no');\n" } });
  const outside = path.join(e.base, 'mine.mjs');
  fs.writeFileSync(outside, 'process.exit(1);\n');
  fs.writeFileSync(path.join(wt, 'left here.mjs'), 'process.exit(1);\n');
  refused(e, judge, { probe: 'node "checks/not there.mjs"' }, /its command runs checks\/not there\.mjs, which cannot be found: [0-9a-f]{7} holds no such file/);
  refused(e, judge, { probe: 'node --test tests/gone.test.mjs' }, /its command runs tests\/gone\.test\.mjs, which cannot be found/);
  refused(e, judge, { probe: 'node "left here.mjs"' }, /its command names left here\.mjs, a file [0-9a-f]{7} does not hold/);
  refused(e, judge, { probe: `node "${outside}"` }, /its command names .*mine\.mjs, a file outside the checkout it judges/);
  refused(e, judge, { probe: 'node green.mjs' }, /its command passes \(R\d+\)/);
  refused(e, judge, { probe: 'node -e "process.exit(2)"' }, /its command shows nothing \(R\d+\): it exits 2, not 1/);
  refused(e, judge, { probe: 'node throws.mjs' }, /its command shows nothing \(R\d+\): it stops on an error it does not catch/);
  assert.match(judge({ probe: 'node -e "process.exit(1)"' }).out, /^V1 changes/m);
}));

test('a file of the judged commit that the reviewer changed in the checkout shows nothing', withEnv({}, (e) => {
  const { wt, judge } = board(e, { files: { 'green.mjs': '\n' } });
  fs.writeFileSync(path.join(wt, 'green.mjs'), 'process.exit(1);\n');
  refused(e, judge, { probe: 'node green.mjs' }, /its command names green\.mjs, which differs in the checkout from what [0-9a-f]{7} holds/);
  refused(e, judge, { probe: 'node -e "process.exit(1)"' }, /the checkout holds changes [0-9a-f]{7} does not \(green\.mjs\): put them back/);
  refused(e, judge, { test: 'the page is safe' }, /the checkout holds changes [0-9a-f]{7} does not \(green\.mjs\)/);
}));

test('a test the reviewer wrote into the checkout, or a commit made there after the report, shows nothing of the judged commit', withEnv({}, (e) => {
  const { wt, judge } = board(e);
  fs.writeFileSync(path.join(wt, 'mine.test.mjs'), "test('the page is safe', () => {});\n");
  refused(e, judge, { test: 'the page is safe' }, /the test "the page is safe" stands in mine\.test\.mjs, a file [0-9a-f]{7} does not hold/);
  commitFile(wt, 'later.txt', 'x\n', 'after the report');
  refused(e, judge, { probe: 'node -e "process.exit(1)"' }, /the checkout stands at [0-9a-f]{7}, not at [0-9a-f]{7}, which this review judges/);
}));

test('a verdict that names a script of the board\'s folder is refused with the forms that work, whether its finding blocks or not', withEnv({}, (e) => {
  const { judge } = board(e);
  const file = path.join(e.dir, '.minions', 'probes', 'V1', 'is it safe.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'process.exit(1);\n');
  for (const blocks of [true, false]) {
    refused(e, judge, { probe: 'node "{probes}/V1/is it safe.mjs"', blocks }, /its command names the board's own folder \(\{probes\}\/ or \{root\}\)/);
    assert.match(judge({ probe: 'node "{probes}/V1/is it safe.mjs"', blocks }).err, /do: show it with "probe": "<one command, whole, as text: .*", .* or "test": "<a result of a check that fails now, by its exact name>"/);
  }
}));

test('with neither a result nor a command a blocking finding sends back a batch that holds a critical card', withEnv({}, (e) => {
  assert.match(board(e).judge({}).out, /^V1 changes: B1 back to w1 · 1 confirmed finding \(only described\)/m);
}));

test('a blocking finding with nothing that shows it, in a batch with no critical card, is filed as an ordinary finding and the batch lands', withEnv({}, (e) => {
  const { judge } = board(e, { flags: [] });
  const r = judge({});
  assert.match(r.out, /^V1 approve: B1 · 1 card filed/m);
  assert.match(r.out, /"the page is open": a blocking finding that no result and no command shows blocks only in a batch with a critical card: it becomes a card/);
  assert.equal(e.thing('B1').state, 'landed');
}));
