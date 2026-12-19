import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, wtOf, commitFile } from './helpers.mjs';
import { fold } from '../lib/state.mjs';

const PLAIN = 'The owner would lose time.';
const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const titled = (e, title) => {
  const c = e.json(['list', 'cards', '--all']).cards.find((x) => x.title === title);
  return c && e.json(['show', String(c.no)]);
};
const checksOf = (e, title) => [...fold(e.events()).cards.values()].find((c) => c.title === title).criteria.map((c) => c.by);
const column = (e, no) => e.json(['show', String(no)]).column;

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

// a tree whose one requirement has a criterion, a task cut from it, and the engine on one tag
function shop(e, { tags = ['epic:shop'] } = {}) {
  e.ok(['init', 'a shop that sells', ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every invoice total adds up']);
  for (const t of tags) e.ok(['tag', t, '--title', t, ...words]);
  if (tags.length) e.ok(['set', 'engine.tags', tags.join(' '), ...words]);
  e.older(['add', 'sell a thing', '--from', '2', '--c', '[see] sold', '--plain', 'Selling.', ...words]);
}

function reportFound(e, found) {
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'work.txt', 'work\n', 'work');
  const data = { cards: { 3: { state: 'done', proof: 'work.txt' } }, found };
  return { wt, data, run: () => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify(data) }) };
}

test('a found entry or a review finding is filed as a task or a defect unless its filer names another kind, with a run or see criterion, and one without such a criterion is refused saying what is missing; the engine files a defect with one', withEnv({}, (e) => {
  shop(e);
  const r = reportFound(e, [
    { beyond: true, plain: PLAIN, title: 'a receipt shows the shop name', why: 'w' },
  ]);
  const before = e.events().length;
  const refused = r.run();
  assert.equal(refused.code, 1);
  assert.match(refused.all, /found entry 1 \("a receipt shows the shop name"\) has no \[run\] or \[see\] criterion; give it "criteria": \["\[run\] <what a test shows once it is fixed>"\] or \["\[see\] <what a person sees once it is fixed>"\]; nothing is recorded/);
  assert.equal(e.events().length, before, 'a refused report records nothing');
  const owned = r.data;
  owned.found = [{ breaks: { requirement: 2, quote: 'every invoice total adds up' }, plain: PLAIN, title: 'an owner criterion only', why: 'w', criteria: ['[owner] he likes it'] }];
  const onlyOwner = e.run(['report', 'B1', '-'], { cwd: r.wt, input: JSON.stringify(owned) });
  assert.match(onlyOwner.all, /found entry 1 \("an owner criterion only"\) has no \[run\] or \[see\] criterion: an \[owner\] criterion is ticked by the owner alone; .*, or a "probe" that fails now; nothing is recorded/);
  owned.found = [
    { beyond: true, plain: PLAIN, title: 'a receipt shows the shop name', why: 'w', criteria: ['[see] the receipt shows the shop name'] },
    { argues: { requirement: 2, quote: 'every invoice total adds up' }, plain: PLAIN, title: 'a total rounds per line', why: 'w', criteria: ['[run] each line rounds'] },
    { breaks: { requirement: 2, quote: 'every invoice total adds up' }, plain: PLAIN, title: 'a total is a cent off', why: 'w', criteria: ['[see] the total adds up'] },
    { beyond: true, kind: 'requirement', plain: PLAIN, title: 'the shop keeps every receipt', why: 'w', criteria: ['[see] a receipt is kept'] },
    { beyond: true, kind: 'defect', plain: PLAIN, title: 'a receipt prints twice', why: 'w', criteria: ['[see] one receipt prints'] },
  ];
  const out = e.ok(['report', 'B1', '-'], { cwd: r.wt, input: JSON.stringify(owned) });
  assert.doesNotMatch(out, /proposed as a requirement/);
  assert.equal(titled(e, 'a receipt shows the shop name').kind, 'task');
  assert.equal(titled(e, 'a total rounds per line').kind, 'task');
  assert.equal(titled(e, 'a total is a cent off').kind, 'defect');
  assert.equal(titled(e, 'the shop keeps every receipt').kind, 'task', 'an agent files no requirement: one it names is a task that waits for a yes');
  assert.equal(titled(e, 'a receipt prints twice').kind, 'defect');
  for (const t of ['a receipt shows the shop name', 'a total rounds per line', 'a total is a cent off', 'the shop keeps every receipt', 'a receipt prints twice']) {
    assert.ok(checksOf(e, t).some((by) => ['run', 'see'].includes(by)), `${t} carries a run or see criterion`);
  }
  assert.equal(column(e, titled(e, 'a receipt shows the shop name').no), 'ideas', 'a finding beyond what is written waits for a yes');

  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [{ beyond: true, plain: PLAIN, title: 'a refund prints a receipt', why: 'w' }] });
  const noCriterion = e.run(['verdict', 'V1', '--code', codeOf(d)]);
  assert.equal(noCriterion.code, 1);
  assert.match(noCriterion.all, /finding 1 \("a refund prints a receipt"\) has no \[run\] or \[see\] criterion; give it "done": .*; nothing is recorded/);
  assert.doesNotMatch(noCriterion.all, /or a "probe" that fails now/, 'a probe does not stand for the criterion of a finding beyond what is written');
  inbox(e, 'V1', { findings: [
    { beyond: true, plain: PLAIN, title: 'a refund prints a receipt', why: 'w', done: ['[see] a refund prints a receipt'] },
    { breaks: { requirement: 2, quote: 'every invoice total adds up' }, plain: PLAIN, title: 'a refund total is off', why: 'w', done: ['[run] a refund total adds up'] },
  ] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.equal(titled(e, 'a refund prints a receipt').kind, 'task');
  assert.equal(titled(e, 'a refund total is off').kind, 'defect');
  assert.deepEqual(checksOf(e, 'a refund prints a receipt'), ['see']);

  const counter = path.join(e.base, 'count.txt');
  const flaky = script(e, 'flaky.mjs', `import fs from 'node:fs';\nconst f = ${JSON.stringify(counter)};\nconst n = fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0;\nfs.writeFileSync(f, String(n + 1));\nprocess.exit(n % 2 === 0 ? 1 : 0);\n`);
  e.ok(['set', 'checks.wobbly.cmd', flaky, ...words]);
  e.ok(['set', 'checks.wobbly.retries', '1', ...words]);
  assert.match(e.ok(['run', 'wobbly']), /filed card \d+: check wobbly is flaky/);
  const engine = titled(e, 'check wobbly is flaky');
  assert.equal(engine.kind, 'defect');
  assert.ok(checksOf(e, 'check wobbly is flaky').some((by) => ['run', 'see'].includes(by)), 'the engine gives its card a criterion');
}));

test("a card an agent files carries no engine tag, whatever cards it came from; the card the tool files for a flaky check carries the board's one engine tag", withEnv({}, (e) => {
  shop(e);
  e.ok(['tag', 'feature:till', '--parent', 'epic:shop', ...words]);
  e.ok(['edit', '3', '--tag', 'feature:till', ...words]);
  const r = reportFound(e, [{ beyond: true, plain: PLAIN, title: 'a till opens by itself', why: 'w', criteria: ['[see] the till stays shut'] }]);
  e.ok(['report', 'B1', '-'], { cwd: r.wt, input: JSON.stringify(r.data) });
  assert.deepEqual(titled(e, 'a till opens by itself').tags, [], 'a finding carries no engine tag of the batch\'s card');

  e.older(['add', 'untagged work', '--from', '2', '--c', '[see] done', '--plain', 'Work.', ...words]);
  e.older(['add', 'a follow-up of untagged work', '--from', String(titled(e, 'untagged work').no), '--c', '[see] done', '--plain', PLAIN, '--by', 'V9']);
  assert.deepEqual(titled(e, 'a follow-up of untagged work').tags, [], 'nor the board\'s one engine tag');

  const counter = path.join(e.base, 'count.txt');
  const flaky = script(e, 'flaky.mjs', `import fs from 'node:fs';\nconst f = ${JSON.stringify(counter)};\nconst n = fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0;\nfs.writeFileSync(f, String(n + 1));\nprocess.exit(n % 2 === 0 ? 1 : 0);\n`);
  e.ok(['set', 'checks.wobbly.cmd', flaky, ...words]);
  e.ok(['set', 'checks.wobbly.retries', '1', ...words]);
  e.ok(['run', 'wobbly']);
  assert.deepEqual(titled(e, 'check wobbly is flaky').tags, ['epic:shop', 'flaky']);

  e.ok(['tag', 'epic:post', '--title', 'Post', ...words]);
  e.ok(['set', 'engine.tags', 'epic:shop epic:post', ...words]);
  e.older(['add', 'another follow-up of untagged work', '--from', String(titled(e, 'untagged work').no), '--c', '[see] done', '--plain', PLAIN, '--by', 'V9']);
  assert.deepEqual(titled(e, 'another follow-up of untagged work').tags, []);
}));

test("accepting a filed finding with the owner's words takes it into Ready with no further command, and the lead's accept of one is refused", withEnv({}, (e) => {
  shop(e);
  const r = reportFound(e, [
    { beyond: true, plain: PLAIN, title: 'a receipt shows the shop name', why: 'w', criteria: ['[see] the receipt shows the shop name'] },
    { argues: { requirement: 2, quote: 'every invoice total adds up' }, plain: PLAIN, title: 'a total rounds per line', why: 'w', criteria: ['[run] each line rounds'] },
    { beyond: true, kind: 'defect', plain: PLAIN, title: 'a receipt prints twice', why: 'w', criteria: ['[see] one receipt prints'] },
    { beyond: true, plain: PLAIN, title: 'a receipt names the cashier', why: 'w', criteria: ['[see] the cashier is named'] },
  ]);
  e.ok(['report', 'B1', '-'], { cwd: r.wt, input: JSON.stringify(r.data) });
  const beyond = titled(e, 'a receipt shows the shop name').no;
  const argues = titled(e, 'a total rounds per line').no;
  const defect = titled(e, 'a receipt prints twice').no;
  const lead = titled(e, 'a receipt names the cashier').no;
  for (const n of [beyond, argues, defect, lead]) assert.equal(column(e, n), 'ideas');

  assert.match(owner(e, ['accept', String(beyond)]), new RegExp(`^accepted ${beyond}: ready`, 'm'));
  assert.match(owner(e, ['accept', String(argues)]), new RegExp(`^accepted ${argues}: ready`, 'm'), 'his yes on a finding that argues with a text takes it in');
  for (const n of [defect, lead]) {
    const refused = e.run(['accept', String(n), '--note', 'a buyer meets it', '--line', 'Wzięte.', ...(n === defect ? ['--under', '2.1'] : [])]);
    assert.equal(refused.code, 1);
    assert.match(refused.all, new RegExp(`card ${n} is a finding an agent filed: .*only the owner's words take it in, or the lead when a named test of it fails at the tip of the target; nothing is recorded`));
    assert.equal(column(e, n), 'ideas');
  }
  assert.match(owner(e, ['accept', String(defect), '--under', '2.1']), new RegExp(`^accepted ${defect}: ready`, 'm'));
  assert.match(owner(e, ['accept', String(lead)]), new RegExp(`^accepted ${lead}: ready`, 'm'));
  for (const n of [beyond, argues, defect, lead]) {
    assert.equal(column(e, n), 'ready');
    assert.deepEqual(e.json(['show', String(n)]).tags, []);
  }
  assert.match(e.ok(['next']), /4 ready/);
  assert.equal(e.run(['accept', String(argues), '--note', 'x', '--line', 'y']).code, 1, 'nothing is left to take in');
}));
