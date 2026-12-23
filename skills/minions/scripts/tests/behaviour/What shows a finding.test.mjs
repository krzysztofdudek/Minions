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
  const hand = (verdict) => {
    fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), typeof verdict === 'string' ? verdict : JSON.stringify(verdict));
    return e.run(['verdict', 'V1', '--code', code]);
  };
  const judge = (more) => hand({ findings: [finding(more)], covered: 'all' });
  return { no, wt, judge, hand, finding };
}

const open = (e) => e.thing('V1').verdict == null;

function refused(e, judge, more, why) {
  const r = judge(more);
  assert.equal(r.code, 1, `${JSON.stringify(more)}\n${r.all}`);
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
  for (const shown of [{ probe: 'node -e "process.exit(1)"' }, { test: 'the page opens' }, { test: 'fast' }]) {
    assert.equal(e.wrote(() => refused(e, judge, shown, /the checkout stands at [0-9a-f]{7}, not at [0-9a-f]{7}, which this review judges/)), false, 'nothing runs there');
  }
}));

test("a verdict that names a script of the board's folder is refused with the forms that work, whether its finding blocks or not", withEnv({}, (e) => {
  const { judge } = board(e);
  const file = path.join(e.dir, '.minions', 'probes', 'V1', 'is it safe.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'process.exit(1);\n');
  for (const blocks of [true, false]) {
    refused(e, judge, { probe: 'node "{probes}/V1/is it safe.mjs"', blocks }, /its command names \{probes\}\/V1\/is it safe\.mjs, in the board's own folder/);
    assert.match(judge({ probe: 'node "{probes}/V1/is it safe.mjs"', blocks }).err, /do: show it with "probe": "<one command, whole, as text: .*>", or "test": "<a result of a check that fails now, by its exact name>"/);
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

const RED = 'node -e "process.exit(1)"';
const BREAKS = { quote: "nobody sees another one's order" };

// what a verdict holds, what is wrong with it, and the words of the refusal; a value under "finding" is laid over a blocking finding that would send the batch back
const FORMS = [
  ['the verdict is a list', { whole: [] }, /the verdict is \[\], not one object with "findings"/],
  ['the verdict is nothing', { whole: null }, /the verdict is null, not one object/],
  ['the verdict is empty', { whole: {} }, /the verdict lacks "findings", which is a list of findings, \[\] when there is none/],
  ['no findings', { verdict: { findings: undefined } }, /the verdict lacks "findings"/],
  ['findings misspelt', { verdict: { findings: undefined, finding: [] } }, /the tool does not know, "finding": did you mean "findings"\?/],
  ['findings given as text', { verdict: { findings: 'none' } }, /the verdict gives "findings" as "none": it is a list of findings/],
  ['a field of the verdict nobody knows', { verdict: { verdict: 'changes' } }, /the verdict has a field the tool does not know, "verdict"; it takes findings, covered, not_covered, drift, flags/],
  ['covered as a list', { verdict: { covered: ['all'] } }, /the verdict gives "covered" as \["all"\]: it is what you read and tried, as one string/],
  ['not_covered as a number', { verdict: { not_covered: 0 } }, /the verdict gives "not_covered" as 0/],
  ['drift as one entry', { verdict: { drift: { question: 'x?' } } }, /the verdict gives "drift" as .*: it is a list of entries/],
  ['a drift entry of text', { verdict: { drift: ['more than was asked'] } }, /drift entry 1 \("more than was asked"\) may reach the owner, and .* does not stand/],
  ['a field of a drift entry misspelt', { verdict: { drift: [{ question: 'x?', option: [] }] } }, /drift entry 1 has a field the tool does not know, "option": did you mean "options"\?/],
  ['flags as one judgment', { verdict: { flags: { flag: 'B1', doubt: 'x' } } }, /the verdict gives "flags" as .*: it is a list of judgments/],
  ['a flag entry of text', { verdict: { flags: ['B1'] } }, /flag entry 1 is "B1", not one object/],
  ['a doubt about a change the brief does not list', { verdict: { flags: [{ flag: 'B1', doubt: 'A check was removed.' }] } }, /judges 1 change to what protects under "flags", and the brief of V1 lists none to judge/],
  ['a finding of text', { verdict: { findings: ['the page is open'] } }, /finding 1 is "the page is open", not one object with a title/],
  ['a finding that is nothing', { verdict: { findings: [null] } }, /finding 1 is null, not one object/],
  ['title missing', { finding: { title: undefined } }, /finding 1 lacks "title"/],
  ['title empty', { finding: { title: ' ' } }, /finding 1 gives "title" as " "/],
  ['title misspelt', { finding: { title: undefined, titel: 'the page is open' } }, /"titel": did you mean "title"\?/],
  ['title as an object', { finding: { title: { text: 'x' } } }, /finding 1 gives "title" as/],
  ['blocks missing', { finding: { blocks: undefined } }, /finding 1 \("the page is open"\) lacks "blocks", which is true or false/],
  ['blocks as nothing', { finding: { blocks: null } }, /lacks "blocks"/],
  ['blocks as text', { finding: { blocks: 'true' } }, /gives "blocks" as "true": it is true or false/],
  ['blocks as a number', { finding: { blocks: 1 } }, /gives "blocks" as 1/],
  ['blocks misspelt', { finding: { blocks: undefined, block: true } }, /"block": did you mean "blocks"\?/],
  ['blocks under another name', { finding: { blocking: true } }, /"blocking": did you mean "blocks"\?/],
  ['blocks given twice', { text: (f) => JSON.stringify({ findings: [f] }).replace('"blocks":true', '"blocks":true,"blocks":false') }, /the verdict gives "blocks" twice in one object/],
  ['findings given twice', { text: (f) => `{"findings": ${JSON.stringify([f])}, "findings": []}` }, /the verdict gives "findings" twice in one object/],
  ['plain missing', { finding: { plain: undefined } }, /needs a plain line for the owner, and it is missing/],
  ['plain as a list', { finding: { plain: [PLAIN] } }, /needs a plain line for the owner, and it is not one string/],
  ['why as a list', { finding: { why: ['x'] } }, /gives "why" as/],
  ['where as an object', { finding: { where: { file: 'app.txt' } } }, /gives "where" as/],
  ['probe empty', { finding: { probe: '' } }, /gives "probe" as "": it is one command, as one string/],
  ['probe as a list', { finding: { probe: ['node', 'x.mjs'] } }, /gives "probe" as/],
  ['probe under another name', { finding: { probe: undefined, command: RED } }, /"command": did you mean "probe"\?/],
  ['test as a list', { finding: { probe: undefined, test: ['the page is safe'] } }, /gives "test" as/],
  ['test empty', { finding: { test: '' } }, /gives "test" as ""/],
  ['test on a proposal', { finding: { blocks: false, beyond: true, breaks: undefined, probe: undefined, test: 'the page is safe' } }, /proposes and gives "test": no result shows what nothing written promises yet/],
  ['check with no test', { finding: { check: 'fast' } }, /gives "check" with no "test"/],
  ['check that is not there', { finding: { probe: undefined, test: 'the page is safe', check: 'slow' } }, /there is no check named slow/],
  ['about a card that is not there', { finding: { about: 99 } }, /"about" names a card that exists, got 99/],
  ['about as a list', { finding: { about: [1] } }, /gives "about" as \[1\]: it is a number or a label/],
  ['kind unknown', { finding: { kind: 'bug' } }, /kind is .*, got bug/],
  ['difficulty empty', { finding: { difficulty: '' } }, /gives "difficulty" as ""/],
  ['difficulty unknown', { finding: { difficulty: 'easy' } }, /difficulty is mechanical, ordinary, hard or hardest, got easy/],
  ['done as an object', { finding: { done: { see: 'closed' } } }, /gives "done" as .*: it is a list of criteria/],
  ['done with an entry of another type', { finding: { done: ['[see] it is closed', 7] } }, /gives "done" as/],
  ['done under another name', { finding: { done: undefined, criteria: ['[see] closed'] } }, /"criteria": did you mean "done"\?/],
  ['breaks missing', { finding: { breaks: undefined } }, /it names nothing it breaks/],
  ['breaks as text', { finding: { breaks: "nobody sees another one's order" } }, /gives "breaks" as .*: it is one object/],
  ['a field of breaks misspelt', { breaks: { card: undefined, requirment: 1 } }, /"requirment": did you mean "requirement"\? \(in "breaks"\)/],
  ['a quote that is not there', { breaks: { quote: 'it is painted green' } }, /its quote is not in what it names: copy the words exactly/],
  ['a quote as a list', { breaks: { quote: ['nobody'] } }, /gives "quote" as .*\(in "breaks"\)/],
  ['a criterion as text', { breaks: { criterion: 'one' } }, /gives "criterion" as "one": it is the number of a criterion/],
  ['a criterion that does not hold the quote', { requirement: { criterion: 2 } }, /names criterion 2 of requirement \d+, and its quote is not in that criterion/],
  ['a quote beside a test', { finding: { breaks: { test: 'the page is safe', quote: 'x y z' } } }, /gives a quote beside a test/],
  ['breaks and argues at once', { finding: { argues: { owner: 'D1', quote: 'x y z' } } }, /it says both what it breaks and what it argues with/],
  ['beyond as text', { finding: { beyond: 'yes' } }, /gives "beyond" as "yes": it is true or false/],
  ['beyond beside breaks', { finding: { beyond: true } }, /it says both what it breaks and that it is beyond/],
  ['stops beside breaks', { finding: { stops: 1 } }, /"stops" goes with a finding that is beyond/],
  ['adds_to a card that is not there', { finding: { adds_to: 99 } }, /adds_to names a card that exists, got 99/],
  ['pruned under nothing', { finding: { pruned: 'X9' } }, /"pruned" names the pruning it falls under/],
  ['for somebody else', { finding: { for: 'lead' } }, /for is owner/],
  ['needs as an object', { finding: { needs: { a: 1 } } }, /gives "needs" as/],
  ['result unknown', { finding: { result: 'failed' } }, /result is merge, show or record/],
  ['on with no result', { finding: { on: 'main' } }, /on is a branch name, and goes with result record/],
  ['a field of a finding nobody knows', { finding: { severity: 'high' } }, /has a field the tool does not know, "severity"; it takes title, blocks, plain, /],
  ['a command cut off at its limit', { finding: { probe: 'node -e "process.exit(124)"' } }, /its command shows nothing \(R\d+\): it was cut off at its time limit/],
  ['a command whose container never came up', { finding: { probe: 'node -e "process.exit(69)"' } }, /its command shows nothing \(R\d+\): the dev container of this checkout could not be brought up/],
];

test('whatever the tool does not understand in a verdict refuses it, and the review stays open: each field missing, misspelt, unknown, given twice or of another type', withEnv({}, (e) => {
  const { no, hand, finding } = board(e);
  const top = e.leaf('a page is quick', ['[see] it opens at once', '[see] it closes at once']);
  const shown = finding({ probe: RED });
  const whole = (form) => {
    if ('whole' in form) return form.whole;
    if (form.text) return form.text(shown);
    const breaks = form.breaks ? { card: no, ...BREAKS, ...form.breaks } : form.requirement ? { requirement: top, quote: 'it opens at once', ...form.requirement } : shown.breaks;
    return { findings: [{ ...shown, breaks, ...form.finding }], covered: 'all', ...form.verdict };
  };
  const wrong = [];
  for (const [what, form, why] of FORMS) {
    const r = hand(whole(form));
    if (r.code !== 1 || !why.test(r.err) || !/nothing is recorded/.test(r.err)) wrong.push(`${what}: exit ${r.code}, ${r.all.split('\n')[0]}`);
    assert.ok(open(e), `${what}: the review waits for its verdict still`);
  }
  assert.deepEqual(wrong, []);
  assert.equal(e.thing('B1').state, 'reported');
  assert.equal(e.json(['list', 'findings']).findings.length, 0, 'none of them left a card');
  assert.match(hand({ findings: [shown], covered: 'all', not_covered: null }).out, /^V1 changes: B1 back to w1/m, 'the finding they are made from sends the batch back');
}));

test('a verdict that says there is nothing to find is taken: an empty list, with the rest left out', withEnv({}, (e) => {
  const { hand } = board(e);
  assert.match(hand({ findings: [] }).out, /^V1 approve: B1/m);
}));

test('a confirmed finding is named with what shows it where its batch is shown, in its brief and in the message that raises the next worker', withEnv({}, (e) => {
  const { wt, judge } = board(e);
  assert.match(judge({ test: 'the page is safe' }).out, /^V1 changes: B1 back to w1/m);
  const named = /the page is open: anyone reads it\. The result "the page is safe" of fast, which failed in R\d+, must pass\. Run it: `[^`]* run fast`/;
  assert.match(e.ok(['show', 'B1']), new RegExp(`^stands from V1: ${named.source}`, 'm'));
  assert.match(e.ok(['brief', 'B1'], { cwd: wt }), /V1 finding: the page is open: .*Run it: `[^`]* run fast`/);
  assert.match(e.ok(['takeover', 'B1', '--worker', 'w2', '--why', 'the first one is gone']), new RegExp(`Mend this finding:\\n- V1\\.1 ${named.source}`));
}));

// show of the batch, the brief of its next round and the message that raises the next worker, each as the one line it gives the finding
function threePlaces(e, wt, round) {
  const line = (text, re) => text.split('\n').map((l) => l.match(re)?.[1]).filter(Boolean);
  return [
    line(e.ok(['show', 'B1']), /^(?:stands from V1[^:]*: |(?=finding V1\.1 ))(.*)$/),
    line(e.ok(['brief', 'B1'], { cwd: wt }), /^- (?:V1 finding: |(?=finding V1\.1 ))(.*)$/),
    line(e.ok(['takeover', 'B1', '--worker', `w${round}`, '--why', 'the last one is gone']), /^- (?:V1\.1 |(?=finding V1\.1 ))(.*)$/),
  ];
}

function same(e, wt, round, expected) {
  const [show, brief, raise] = threePlaces(e, wt, round);
  assert.equal(show.length, 1, show.join('\n'));
  assert.match(show[0], expected);
  assert.deepEqual(brief, show, 'the brief');
  assert.deepEqual(raise, show, 'the message that raises the worker');
  return show[0];
}

const RESULT = 'the page is open: anyone reads it\\. The result "the page is safe" of fast, which failed in R\\d+, must pass\\.';

test('a finding reads the same in show, the brief and the raising message while it stands, and once it is ended by the lead', withEnv({}, (e) => {
  const { wt, judge } = board(e);
  e.ok(['set', 'takeovers', '9', ...words]);
  assert.match(judge({ test: 'the page is safe' }).out, /^V1 changes/m);
  same(e, wt, 2, new RegExp(`^${RESULT} Run it: \`[^\`]* run fast\``));
  e.ok(['set', 'checks.fast.only', 'node -e 0 {tests}', ...words]);
  same(e, wt, 3, new RegExp(`^${RESULT} Run it: \`[^\`]* run fast --test "the page is safe"[^\`]*\``));
  e.ok(['set', 'checks.fast.ci', 'true', ...words]);
  same(e, wt, 4, new RegExp(`^${RESULT} Check fast reads the CI, which runs it after a landing: no command here runs it\\.$`));
  e.ok(['finding', 'V1.1', '--end', '--note', 'it is wrong', ...words]);
  same(e, wt, 5, /^finding V1\.1 "the page is open" ended by .*: it is wrong \(/);
}));

test('a finding a review of it judges mended reads the same in the three places, with nothing to run', withEnv({}, (e) => {
  const { wt, judge } = board(e);
  assert.match(judge({ test: 'the page is safe' }).out, /^V1 changes/m);
  const code = e.ok(['review', 'B1', '--finding', 'V1.1', '--why', 'it is closed']).match(/--code ([a-z0-9]+)/)[1];
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V2.json'), JSON.stringify({ says: 'mended', because: 'the page is closed now' }));
  e.ok(['verdict', 'V2', '--code', code]);
  same(e, wt, 2, /^finding V1\.1 "the page is open" mended: .*judged it in V2: the page is closed now \(/);
}));

test('a finding mended by the report that landed the batch is told as mended where the batch is shown', withEnv({}, (e) => {
  const { wt, judge } = board(e);
  assert.match(judge({ test: 'the page is safe' }).out, /^V1 changes/m);
  commitFile(wt, 'results.txt', 'passed the page is safe\n', 'close it');
  assert.match(e.ok(['report', 'B1', '--done', 'all', '--note', 'closed'], { cwd: wt }), /B1 landed/);
  assert.match(e.ok(['show', 'B1']), /^finding V1\.1 "the page is open" mended by w1 in B1: what shows it passed on what landed \(/m);
}));

test('a worker that has yet to bring its checkout is raised with no command of a finding, and its brief and show of the batch give them', withEnv({}, (e) => {
  const { no, judge } = board(e, { files: { 'checks/closed.mjs': 'process.exit(1);\n' } });
  assert.match(judge({ probe: 'node "{dir}/checks/closed.mjs"' }).out, /^V1 changes/m);
  e.ok(['cancel', 'B1', '--why', 'start again']);
  const raised = e.ok(['dispatch', String(no), '--bring']);
  assert.match(raised, /^- V1\.1 the page is open: anyone reads it\. Its probe P1 must pass\.\nYour brief gives the commands that show them, once it has taken your checkout\.$/m);
  assert.doesNotMatch(raised, /checks\/closed\.mjs/);
}));

test('a batch review with no confirmed finding approves the batch, and it lands by itself', withEnv({}, (e) => {
  const { hand } = board(e);
  assert.match(hand({ findings: [], covered: 'all' }).out, /^V1 approve: B1[\s\S]*B1 landed/m);
}));
