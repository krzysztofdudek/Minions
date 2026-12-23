import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, wtOf, commitFile } from '../board.mjs';

const PLAIN = 'The owner would lose time.';
const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const titled = (e, title) => {
  const c = e.json(['list', 'cards']).cards.find((x) => x.title === title);
  return c && e.json(['show', String(c.no)]);
};
const checksOf = (e, title) => titled(e, title).evidence.map((x) => x.text.match(/^\[(\w+)/)[1]);
const column = (e, no) => e.json(['show', String(no)]).column;

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

// a tree whose one requirement has a criterion, a task cut from it, and the engine on one tag
function shop(e, { tags = ['epic:shop'] } = {}) {
  e.board('a shop that sells', words);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);
  for (const t of tags) e.ok(['tag', t, '--title', t, ...words]);
  if (tags.length) e.ok(['set', 'engine.tags', tags.join(' '), ...words]);
  owner(e, ['add', '--under', '2.1']);
}

function reportFound(e, found) {
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'work.txt', 'work\n', 'work');
  const data = { cards: { 3: { state: 'done', proof: 'work.txt' } }, found };
  return { wt, data, run: () => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify(data) }) };
}

test('a found entry is filed as a defect or a proposed requirement and a review finding as a proposed requirement or a defect unless its filer names another kind, with a run or see criterion, and one without such a criterion is refused saying what is missing; the engine files a defect with one', withEnv({}, (e) => {
  shop(e);
  const r = reportFound(e, [
    { beyond: true, plain: PLAIN, title: 'a receipt shows the shop name', why: 'w' },
  ]);
  let refused;
  assert.equal(e.wrote(() => { refused = r.run(); }), false, 'a refused report records nothing');
  assert.equal(refused.code, 1);
  assert.match(refused.all, /found entry 1 \("a receipt shows the shop name"\) has no \[run\] or \[see\] criterion; give it "criteria": \["\[run\] <what a test shows once it is fixed>"\] or \["\[see\] <what a person sees once it is fixed>"\]; nothing is recorded/);
  const owned = r.data;
  owned.found = [{ beyond: true, plain: PLAIN, title: 'an owner criterion only', why: 'w', criteria: ['[owner] he likes it'] }];
  const onlyOwner = e.run(['report', 'B1', '-'], { cwd: r.wt, input: JSON.stringify(owned) });
  assert.match(onlyOwner.all, /found entry 1 \("an owner criterion only"\) has no \[run\] or \[see\] criterion: an \[owner\] criterion is ticked by the owner alone; .*; nothing is recorded/);
  assert.doesNotMatch(onlyOwner.all, /or a "probe" that fails now/);
  owned.found = [
    { beyond: true, plain: PLAIN, title: 'a receipt shows the shop name', why: 'w', criteria: ['[see] the receipt shows the shop name'] },
    { argues: { requirement: 2, quote: 'every invoice total adds up' }, plain: PLAIN, title: 'a total rounds per line', why: 'w', criteria: ['[run] each line rounds'] },
    { under: '2.1', test: 'a total is exact' },
    { beyond: true, kind: 'requirement', plain: PLAIN, title: 'the shop keeps every receipt', why: 'w', criteria: ['[see] a receipt is kept'] },
  ];
  const out = e.ok(['report', 'B1', '-'], { cwd: r.wt, input: JSON.stringify(owned) });
  assert.equal(out.match(/proposed as a requirement/g).length, 3);
  assert.equal(titled(e, 'invoices add up (criterion 1): the test "a total is exact" fails').kind, 'defect');
  for (const t of ['a receipt shows the shop name', 'a total rounds per line', 'the shop keeps every receipt']) {
    assert.equal(titled(e, t).kind, 'requirement', t);
    assert.ok(checksOf(e, t).some((by) => ['run', 'see'].includes(by)), `${t} carries a run or see criterion`);
  }
  assert.equal(column(e, titled(e, 'a receipt shows the shop name').no), 'ideas', 'a proposed requirement waits for a yes');

  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [{ beyond: true, plain: PLAIN, blocks: false, title: 'a refund prints a receipt', why: 'w' }] });
  const noCriterion = e.run(['verdict', 'V1', '--code', codeOf(d)]);
  assert.equal(noCriterion.code, 1);
  assert.match(noCriterion.all, /finding 1 \("a refund prints a receipt"\) has no \[run\] or \[see\] criterion; give it "done": .*; nothing is recorded/);
  assert.doesNotMatch(noCriterion.all, /or a "probe" that fails now/, 'a probe does not stand for the criterion of a finding beyond what is written');
  inbox(e, 'V1', { findings: [
    { beyond: true, plain: PLAIN, blocks: false, title: 'a refund prints a receipt', why: 'w', done: ['[see] a refund prints a receipt'] },
    { breaks: { requirement: 2, quote: 'every invoice total adds up' }, test: 'a refund total adds up', plain: PLAIN, blocks: false, title: 'a refund total is off', why: 'w' },
  ] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.equal(titled(e, 'a refund prints a receipt').kind, 'requirement', 'a proposed requirement, which only the owner takes into the tree');
  assert.equal(titled(e, 'invoices add up (criterion 1): the test "a refund total adds up" fails').kind, 'defect');
  assert.deepEqual(checksOf(e, 'a refund prints a receipt'), ['see']);

  const counter = path.join(e.base, 'count.txt');
  const flaky = script(e, 'flaky.mjs', `import fs from 'node:fs';\nconst f = ${JSON.stringify(counter)};\nconst n = fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0;\nfs.writeFileSync(f, String(n + 1));\nprocess.exit(n % 2 === 0 ? 1 : 0);\n`);
  e.ok(['set', 'checks.wobbly.cmd', flaky, ...words]);
  e.ok(['set', 'checks.wobbly.retries', '1', ...words]);
  e.ok(['probe', String(e.leaf('the till never wobbles', '[run] steady')), '--test', 'wobbly', '--check', 'wobbly']);
  const filed = e.ok(['run', 'wobbly']).match(/filed card (\d+), marked flaky, for the result of check wobbly itself/);
  assert.ok(filed);
  const engine = e.thing(filed[1]);
  assert.equal(engine.kind, 'defect');
  assert.ok(engine.evidence.some((x) => /^\[run/.test(x.text)), 'the engine gives its card a criterion');
}));

test("a card an agent files carries no engine tag, whatever cards it came from; the card the tool files for a flaky check carries the board's one engine tag", withEnv({}, (e) => {
  shop(e);
  e.ok(['tag', 'feature:till', '--parent', 'epic:shop', ...words]);
  e.ok(['edit', '3', '--tag', 'feature:till', ...words]);
  const r = reportFound(e, [{ beyond: true, plain: PLAIN, title: 'a till opens by itself', why: 'w', criteria: ['[see] the till stays shut'] }]);
  e.ok(['report', 'B1', '-'], { cwd: r.wt, input: JSON.stringify(r.data) });
  assert.deepEqual(titled(e, 'a till opens by itself').tags, [], 'a finding carries no engine tag of the batch\'s card');

  const untagged = e.card('untagged work', '[see] done', words);
  const followUp = (title) => {
    const leaf = e.leaf(title, '[see] done');
    return Number(e.ok(['add', '--under', `${leaf}.1`, '--from', String(untagged), '--by', 'V9']).match(/^(\d+) /m)[1]);
  };
  assert.deepEqual(e.thing(followUp('a follow-up of untagged work')).tags, [], 'nor the board\'s one engine tag');

  const counter = path.join(e.base, 'count.txt');
  const flaky = script(e, 'flaky.mjs', `import fs from 'node:fs';\nconst f = ${JSON.stringify(counter)};\nconst n = fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0;\nfs.writeFileSync(f, String(n + 1));\nprocess.exit(n % 2 === 0 ? 1 : 0);\n`);
  e.ok(['set', 'checks.wobbly.cmd', flaky, ...words]);
  e.ok(['set', 'checks.wobbly.retries', '1', ...words]);
  e.ok(['probe', String(e.leaf('the till never wobbles', '[run] steady')), '--test', 'wobbly', '--check', 'wobbly']);
  const no = e.ok(['run', 'wobbly']).match(/filed card (\d+), marked flaky/)[1];
  assert.deepEqual(e.thing(no).tags, ['epic:shop', 'flaky']);

  e.ok(['tag', 'epic:post', '--title', 'Post', ...words]);
  e.ok(['set', 'engine.tags', 'epic:shop epic:post', ...words]);
  assert.deepEqual(e.thing(followUp('another follow-up of untagged work')).tags, []);
}));

test("accepting a filed finding with the owner's words takes a defect into Ready and a proposed requirement into the tree with no further command, and the lead's accept of either is refused", withEnv({}, (e) => {
  shop(e);
  const r = reportFound(e, [{ under: '2.1', test: 'a total is exact' }]);
  e.ok(['report', 'B1', '-'], { cwd: r.wt, input: JSON.stringify(r.data) });
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [
    { beyond: true, plain: PLAIN, blocks: false, title: 'a receipt shows the shop name', why: 'w', done: ['[see] the receipt shows the shop name'] },
    { argues: { requirement: 2, quote: 'every invoice total adds up' }, plain: PLAIN, blocks: false, title: 'a total rounds per line', why: 'w', done: ['[run] each line rounds'] },
    { beyond: true, plain: PLAIN, blocks: false, title: 'a receipt names the cashier', why: 'w', done: ['[see] the cashier is named'] },
  ] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const beyond = titled(e, 'a receipt shows the shop name').no;
  const argues = titled(e, 'a total rounds per line').no;
  const defect = titled(e, 'invoices add up (criterion 1): the test "a total is exact" fails').no;
  const lead = titled(e, 'a receipt names the cashier').no;
  for (const n of [beyond, argues, defect, lead]) assert.equal(column(e, n), 'ideas');

  assert.match(owner(e, ['accept', String(beyond)]), new RegExp(`^accepted ${beyond}: agreed`, 'm'));
  assert.match(owner(e, ['accept', String(argues)]), new RegExp(`^accepted ${argues}: agreed`, 'm'), 'his yes on a proposed requirement that argues with a text takes it into the tree');
  const refusedAccept = (n, why) => {
    const refused = e.run(['accept', String(n), '--note', 'a buyer meets it', '--line', 'Wzięte.']);
    assert.equal(refused.code, 1);
    assert.match(refused.all, why);
    assert.equal(column(e, n), 'ideas');
  };
  refusedAccept(defect, new RegExp(`card ${defect} is a finding an agent filed: .*only the owner's words take it in, or the lead when a named test of it fails at the tip of the target; nothing is recorded`));
  refusedAccept(lead, new RegExp(`lead only proposes a requirement: agreeing requirement ${lead} takes the owner's words; nothing is recorded`));
  assert.match(owner(e, ['accept', String(defect)]), new RegExp(`^accepted ${defect}: ready`, 'm'));
  assert.match(owner(e, ['accept', String(lead)]), new RegExp(`^accepted ${lead}: agreed`, 'm'));
  assert.equal(column(e, defect), 'ready');
  for (const n of [beyond, argues, lead]) assert.equal(column(e, n), 'agreed');
  for (const n of [beyond, argues, defect, lead]) assert.deepEqual(e.json(['show', String(n)]).tags, []);
  assert.equal(e.run(['accept', String(argues), '--note', 'x', '--line', 'y']).code, 1, 'nothing is left to take in');
}));
