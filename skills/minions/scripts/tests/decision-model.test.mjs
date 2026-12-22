import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, script, boardOf, codeOf, until } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';
import { pidAlive } from '../lib/util.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

// answers every question the way the tests expect, and keeps each request beside itself
const MODEL = `
const fs = require('fs');
const path = require('path');
const input = fs.readFileSync(0, 'utf8');
const req = JSON.parse(input);
fs.appendFileSync(path.join(__dirname, 'asked.jsonl'), JSON.stringify(req) + '\\n');
const answers = {};
for (const [id, q] of Object.entries(req.questions)) {
  let choice;
  let p = 0.9;
  if (id === 'quote') { choice = 'misses'; p = 0.83; }
  else if (/^X/.test(id)) choice = 'under';
  else if (/^R/.test(id)) { choice = 'contradicts'; p = 0.7; }
  else if (id === 'pick') { choice = Object.keys(q.criteria)[0]; p = 0.66; }
  else if (/^L/.test(id)) { choice = Object.keys(q.criteria)[0]; p = 0.66; }
  else { choice = req.state.includes('src/total.mjs') ? 'contradicts' : 'holds'; p = 0.61; }
  answers[id] = { type: 'choice', choice, probabilities: { [choice]: p } };
}
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;

function model(e) {
  return script(e, 'model.cjs', MODEL);
}

function asked(e) {
  const f = path.join(e.base, 'scripts', 'asked.jsonl');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}

// requirement 1 holds card 3; requirement 2 stands beside it and is pruned of paper receipts (X1); card 3 lands with three findings
function story(e, cmd) {
  commitFile(e.dir, 'src/total.mjs', 'export const total = (lines) => lines.reduce((x, y) => x + y, 0);\n', 'Add up the lines');
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  if (cmd) e.ok(['set', 'sift.cmd', cmd, '--words', 'włącz model decyzyjny']);
  e.ok(['add', '--tag', 'feature:work', 'invoices are right', '--kind', 'requirement', '--plain', 'Every invoice adds up.', '--c', '[owner] for every invoice, its total is the sum of its lines', '--words', 'we promise this']);
  e.ok(['add', '--tag', 'feature:work', 'receipts come out', '--kind', 'requirement', '--plain', 'A receipt comes out of every sale.', '--c', '[owner] for every sale, a receipt comes out', '--words', 'and this']);
  e.ok(['add', '--tag', 'feature:work', 'invoice totals', '--from', '1', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--words', 'make it']);
  e.ok(['prune', '--branch', '2', 'printing receipts on paper', '--why', 'every receipt goes by e-mail', '--words', 'papieru nie drukujemy']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'card-3.txt', 'x\n', '3: work');
  commitFile(wt, 'src/total.mjs', 'export const total = (lines) => lines.reduce((sum, line) => sum + line, 0);\n', '3: the total');
  const reported = e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'card-3.txt' } }, found: [
    { criteria: ['[see] it is settled'], title: 'long invoices drop their last line', plain: PLAIN, kind: 'defect', breaks: { card: 3, quote: 'the total of an invoice adds up every line' } },
    { criteria: ['[see] it is settled'], title: 'invoices could be printed and posted', plain: PLAIN, kind: 'requirement', beyond: true },
    { criteria: ['[see] it is settled'], title: 'a total could round each line', plain: PLAIN, kind: 'defect', argues: { requirement: 1, quote: 'its total is the sum of its lines' } },
  ] }) });
  e.ok(['see', '3', '--note', 'looked at the totals', '--by', 'tester']);
  const change = e.ok(['edit', '1', '--plain', 'Every invoice and every credit note adds up.']);
  const source = e.ok(['source', 'doc:sales', '--file', '-'], { input: 'Invoices add up to the sum of their lines.\nA receipt can be printed on request.\n' });
  return { reported, change, source };
}

// the time and the record's own ids differ between two boards by nature
const timeless = (x) => JSON.parse(JSON.stringify(x, (k, v) => (['at', 'since', 'ref'].includes(k) ? undefined : v)));

// what the board does with its work: no answer of the decision model may change any of it
function work(e) {
  const b = e.json(['board']);
  return {
    cards: e.json(['list', 'cards', '--all']).cards.map((c) => [c.no, c.column, c.kind, c.blocked]),
    prunings: e.json(['list', 'prunings']).prunings.map((p) => [p.label, p.knocks ?? null, p.state ?? null]),
    changes: e.json(['list', 'changes']).changes.map((c) => [c.label, c.state]),
    questions: e.json(['list', 'questions']).questions.map((q) => [q.label, q.to, q.answered]),
    waiting: timeless(b.waiting),
    requirements: timeless(e.json(['requirements'])),
  };
}

test('with the decision model off, nothing is asked and nothing is recorded or shown of it, and the board says how to turn it on', withEnv({}, (e) => {
  const { reported, change, source } = story(e, null);
  assert.equal(e.json(['config'])['sift.cmd'], null, 'off by default');
  assert.match(e.ok(['config']), /^sift\.cmd = \(none\)$/m);
  for (const out of [reported, change, source]) assert.doesNotMatch(out, /sifted|decision model/);
  assert.equal(e.events().filter((x) => x.do === 'sift').length, 0);
  for (const no of ['1', '4', '5', '6']) {
    assert.doesNotMatch(e.ok(['show', no]), /sifted/);
    assert.equal('sifted' in e.json(['show', no]), false);
  }
  assert.doesNotMatch(e.ok(['show', 'C1']), /sifted/);
  assert.equal(e.json(['show', 'source', 'doc:sales']).lines.some((l) => 'sifted' in l), false);
  assert.doesNotMatch(e.ok(['stats']), /decision model/);
  const off = e.run(['sift', '1']);
  assert.equal(off.code, 1);
  assert.match(off.all, /the decision model is off on this board: the owner turns it on by naming the command that reaches it; nothing is recorded/);
  assert.match(off.all, /set sift\.cmd "<command>" --words/);
}));

test('turned on, the decision model\'s answers create, close and change no work: the board stands as it does with the model off', withEnv({}, (e) => {
  const cmd = model(e);
  story(e, cmd);
  assert.match(e.ok(['show', 'C1']), /requirement 2/, 'the model named requirement 2 for the account of C1');
  e.ok(['change', 'account', 'C1', '2', '--as', 'untouched', '--why', 'credit notes leave the invoice totals as they are']);
  const on = work(e);
  const read = e.ok(['sift', '1']);
  assert.match(read, /^sifted, requirement 1: read against 2 files of its 2 places in code/m);
  assert.deepEqual(work(e), on, 'reading the code changed nothing');
  const asks = asked(e);
  assert.ok(asks.some((r) => Object.values(r.questions).some((q) => /The owner pruned this out of the product: "printing receipts on paper"/.test(q.instructions))), 'every finding was asked about the pruning in force');

  return withEnv({}, (f) => {
    story(f, null);
    const off = work(f);
    assert.deepEqual(on, off, 'the same story with the model off leaves the same board');
    assert.deepEqual(on.prunings, [['X1', 0, on.prunings[0][2]]], 'the model said each finding falls under X1, and none was closed there');
    assert.deepEqual(on.changes, [['C1', 'proposed']], 'it said the change turns requirement 2 stale, and nothing was applied or suspended');
  })();
}));

test('its answers show as sifted, never as seen or failed, and each call is recorded with its token count', withEnv({}, (e) => {
  const cmd = model(e);
  const { reported, change, source } = story(e, cmd);
  assert.match(reported, /^sifted, card 4: its quote may not cover it \(0\.83\); it may fall under X1 \(0\.90\), "printing receipts on paper" \(1,005 tokens; not proof: it creates, closes and changes nothing; the lead or the owner decides\)$/m);
  assert.match(reported, /^sifted, card 5: it may fall under X1 \(0\.90\), "printing receipts on paper" \(1,005 tokens; not proof: it creates, closes and changes nothing; the lead or the owner decides\)$/m);
  assert.match(reported, /^sifted, card 6: its quote may not cover it \(0\.83\); it may fall under X1 \(0\.90\), "printing receipts on paper" \(1,005 tokens; not proof: it creates, closes and changes nothing; the lead or the owner decides\)$/m);
  assert.match(change, /^sifted, C1: it contradicts criterion 1 of requirement 2 \(0\.70\); of 1 criterion and rule it was asked about, the rest are unrelated \(2,010 tokens; not proof/m);
  assert.match(source, /^sifted, doc:sales: line 1 under requirement 1 \(0\.66\), line 2 under requirement 1 \(0\.66\) \(1,005 tokens/m);
  e.ok(['sift', '1']);

  const sifts = e.events().filter((x) => x.do === 'sift');
  assert.deepEqual(sifts.map((x) => x.task), ['finding', 'finding', 'finding', 'offer', 'change', 'source', 'code', 'code']);
  assert.ok(sifts.every((x) => x.tokens === 1005), 'every call carries the tokens the model reported');
  assert.deepEqual(asked(e).length, sifts.length, 'one record per call');

  const shown = e.json(['show', '6']);
  assert.deepEqual(shown.sifted.map((x) => [x.level, x.task, x.tokens]), [['sifted', 'finding', 1005]]);
  assert.ok(shown.evidence.every((x) => x.level !== 'sifted'), 'a sifted answer is never a criterion\'s evidence');
  assert.ok(!JSON.stringify(shown.evidence).includes('decision model'));
  const text = e.ok(['show', '6']);
  assert.match(text, /^sifted by the decision model \(not proof: it creates, closes and changes nothing; the lead or the owner decides\):$/m);
  assert.match(text, /^ {2}its quote may not cover it \(0\.83\); it may fall under X1 \(0\.90\), "printing receipts on paper" · \d{4}-\d{2}-\d{2}, 1,005 tokens$/m);
  assert.doesNotMatch(text, /^ {2}\d+\. (seen|failed): .*sifted/m);

  const req = e.json(['show', '1']);
  assert.deepEqual(req.sifted.map((x) => [x.level, x.task, x.text, x.tokens, x.calls]), [['sifted', 'code', 'criterion 1 may be broken in src/total.mjs (0.61)', 2010, 2]]);
  assert.match(e.ok(['show', 'C1']), /^ {2}it contradicts criterion 1 of requirement 2 \(0\.70\); of 1 criterion and rule it was asked about, the rest are unrelated · /m);
  assert.deepEqual(e.json(['show', 'C1']).sifted.map((x) => x.level), ['sifted']);
  const src = e.json(['show', 'source', 'doc:sales']);
  assert.deepEqual(src.lines.map((l) => [l.state, l.sifted ?? null]), [['not decomposed yet', { level: 'sifted', requirement: '1', p: 0.66 }], ['not decomposed yet', { level: 'sifted', requirement: '1', p: 0.66 }]]);
  assert.match(e.ok(['show', 'source', 'doc:sales']), /^ {2}1 · not decomposed yet · sifted: under requirement 1 \(0\.66\) · Invoices add up/m);
  assert.match(e.ok(['stats']), /^decision model: 8 calls · tokens 8,040 · no answer 0 · finding 3 \(3,015 tokens\) · offer 1 \(1,005 tokens\) · change 1 \(1,005 tokens\) · source 1 \(1,005 tokens\) · code 2 \(2,010 tokens\)$/m);
}));

test('a reviewer\'s findings are sifted as a worker\'s are, and stay where the review put them', withEnv({}, (e) => {
  story(e, model(e));
  const d = e.ok(['review', '--debt']);
  const label = d.match(/^(V\d+) open/m)[1];
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify({ covered: 'all', findings: [
    { done: ['[see] it is settled'], title: 'a receipt could be faxed', plain: PLAIN, why: 'some shops ask', blocks: false, about: 3, kind: 'requirement', beyond: true },
  ] }));
  const out = e.ok(['verdict', label, '--code', codeOf(d)]);
  assert.match(out, /^V\d+ findings: .*1 card filed \(7\)$/m);
  assert.equal(e.json(['show', '7']).kind, 'task', 'a review files no requirement');
  assert.match(out, /^sifted, card 7: it may fall under X1 \(0\.90\), "printing receipts on paper" \(1,005 tokens; not proof/m);
  assert.equal(e.json(['show', '7']).column, 'ideas', 'the proposal stands, not closed under X1');
  assert.equal(e.json(['show', 'X1']).knocks, 0);
}));

test('a decision model that does not answer in time is stopped with what it started, and the call is recorded with no answer', { skip: process.platform === 'win32' ? 'Windows has no process groups to stop' : false }, withEnv({}, async (e) => {
  const pidFile = path.join(e.base, 'child.pid');
  const cmd = script(e, 'slow.cjs', `const { spawn } = require('child_process'); const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' }); require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(c.pid)); setTimeout(() => {}, 60000);\n`);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'sift.cmd', cmd, '--words', 'tak']);
  e.ok(['set', 'sift.timeout', '1', '--words', 'tak']);
  e.ok(['add', 'receipts come out', '--kind', 'requirement', '--words', 'w']);
  e.ok(['add', 'a receipt by fax', '--c', '[see] faxed', '--words', 'w']);
  e.ok(['prune', '--branch', '1', 'printing receipts on paper', '--why', 'e-mail', '--words', 'nie']);
  assert.match(e.ok(['sift', '2']), /^sifted, card 2: the decision model gave no answer: no answer within 1 s \(sift\.timeout\)/m);
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  await until('what the model started is stopped', () => !pidAlive(pid), 10000);
  const [x] = e.events().filter((v) => v.do === 'sift');
  assert.equal(x.failed, 'no answer within 1 s (sift.timeout)');
  assert.equal(x.tokens, null);
}));

test('a decision model that fails is recorded as a call with no answer, and the work goes on as without it', withEnv({}, (e) => {
  const cmd = script(e, 'broken.cjs', 'process.stderr.write("the gateway is off\\n"); process.exit(3);\n');
  const { reported } = story(e, cmd);
  assert.match(reported, /^sifted, card 6: the decision model gave no answer: the command ended with 3: the gateway is off \(tokens not reported; not proof/m);
  assert.match(reported, /^B1 landed at /m);
  const sifts = e.events().filter((x) => x.do === 'sift');
  assert.ok(sifts.length && sifts.every((x) => x.failed && x.tokens === null && Object.keys(x.answers).length === 0));
  assert.equal(e.json(['show', '3']).column, 'done', 'its card is done');
}));

test('the command that reaches the decision model is the owner\'s, and no address or key is written into the record', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const agent = e.run(['set', 'sift.cmd', 'sift-model'], { env: { MINIONS_BY: 'w1' } });
  assert.notEqual(agent.code, 0);
  for (const cmd of ['curl -s https://gateway.example/v1/systemone -d @-', 'sift --at 100.64.0.7:3920', 'sift --token=abcdef123456', 'sift sk-ant-0123456789abcdef', 'sift -H "Authorization: Bearer abc"', 'sift 0123456789abcdef0123456789abcdef01234567']) {
    const r = e.run(['set', 'sift.cmd', cmd, '--words', 'tak']);
    assert.equal(r.code, 1, cmd);
    assert.match(r.all, /sift\.cmd names a command with no address and no key in it: every setting is kept in the record, which goes where the repository goes; let the command read the address and the key from its own environment/);
  }
  assert.equal(e.events().filter((x) => x.do === 'config' && x.key === 'sift.cmd').length, 0);
  e.ok(['set', 'sift.cmd', 'node /tmp/minions-suite-1796776973-3718802/minions-test-oPsUiK/sift.cjs', '--words', 'tak']);
  e.ok(['set', 'sift.cmd', 'sift-model --token "$SIFT_TOKEN"', '--words', 'tak']);
  assert.equal(e.json(['config'])['sift.cmd'], 'sift-model --token "$SIFT_TOKEN"');
  e.ok(['set', 'sift.cmd', 'none', '--words', 'wyłącz']);
  assert.equal(e.json(['config'])['sift.cmd'], null, 'none turns it off');
}));

async function serve(e, fn) {
  const { server } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  try {
    await fn({ base, json: (p) => boardOf(async () => JSON.parse(await (await fetch(new URL(p, base))).text())) });
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

test('the board\'s state carries the decision model\'s answers as sifted, apart from the proof of the criteria', withEnv({}, async (e) => {
  story(e, model(e));
  e.ok(['sift', '1']);
  await serve(e, async ({ json }) => {
    assert.deepEqual((await json('state?requirements=1')).branch.sifted.map((x) => x.level), ['sifted']);
    const card = (await json('state?card=6')).card;
    assert.equal(card.sifted.length, 1);
    assert.match(card.sifted[0].text, /its quote may not cover it \(0\.83\); it may fall under X1 \(0\.90\), "printing receipts on paper"/);
    assert.ok(!(card.criteria || []).some((c) => c.level === 'sifted'), 'no criterion takes the model\'s answer as its proof');
  });
}));

test('on a board whose folder is outside its repository, sift.cmd \'node .minions/x.mjs\' runs the file in the board\'s .minions folder', withEnv({}, (e) => {
  const topic = path.join(e.dir, 'Topics', 'Image work');
  fs.mkdirSync(topic, { recursive: true });
  const m = (args, opts = {}) => e.ok([...args, '--root', topic], opts);
  m(['init', 'the goal', '--words', 'go']);
  fs.writeFileSync(path.join(topic, '.minions', 'x.mjs'), `import fs from 'node:fs';
fs.writeFileSync('.minions/ran-in.txt', process.cwd());
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
const answers = Object.fromEntries(Object.keys(req.questions).map((id) => [id, { type: 'choice', choice: 'none', probabilities: { none: 0.9 } }]));
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 10, output_tokens: 1 } }));
`);
  m(['set', 'sift.cmd', 'node .minions/x.mjs', '--words', 'włącz model decyzyjny']);
  m(['add', 'invoices are right', '--kind', 'requirement', '--plain', 'Every invoice adds up.', '--c', '[owner] for every invoice, its total is the sum of its lines', '--words', 'we promise this']);
  m(['source', 'doc:sales', '--file', '-'], { input: 'Invoices add up to the sum of their lines.\n' });
  const dir = path.join(topic, '.minions', 'events');
  const calls = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))).filter((x) => x.do === 'sift');
  assert.ok(calls.length, 'the decision model was called');
  assert.deepEqual(calls.map((x) => x.failed ?? null), calls.map(() => null), 'no call failed');
  assert.equal(fs.realpathSync(fs.readFileSync(path.join(topic, '.minions', 'ran-in.txt'), 'utf8')), fs.realpathSync(topic));
}));
