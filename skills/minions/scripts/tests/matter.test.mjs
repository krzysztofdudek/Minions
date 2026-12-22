import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, wtOf, commitFile, ruledByLead, git } from './helpers.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setup, settle } from './engine-kit.mjs';
import { fakeT3, presetTests } from './t3-workflow-kit.mjs';
import { PRESETS } from '../lib/presets.mjs';

const SCRIPT_PATH = fileURLToPath(new URL('../minions.mjs', import.meta.url));
import { fold } from '../lib/state.mjs';

const words = ['--words', 'tak'];
const owner = (e, args) => e.ok([...args, ...words]);
const card = (e, no) => e.json(['show', String(no)]);
const count = (e) => e.events().length;
const PLAIN = 'The prices of the three suppliers stand side by side.';
const NOTE = ['--result', 'record', '--c', '[see] each price has its source', '--plain', PLAIN];
const OUTSIDE = /is a matter, work that does not change the product .*, and names requirement 3: a matter names no requirement and stands outside the tree; nothing is recorded/;

// 1 the shop holds 2 invoices and 3 receipts; card 4 builds receipts
function tree(e, init = []) {
  e.ok(['init', 'a shop that sells', ...init, ...words]);
  owner(e, ['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.']);
  owner(e, ['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[see] every total adds up']);
  owner(e, ['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'A receipt prints.', '--c', '[see] a receipt prints']);
  e.older(['add', 'print the footer', '--from', '3', '--plain', 'A footer.', '--c', '[see] the footer prints', ...words]);
}

const refused = (e, args, what) => {
  const before = count(e);
  const r = e.run(args);
  assert.equal(r.code, 1, args.join(' '));
  assert.match(r.err, what);
  assert.equal(count(e), before, `${args.join(' ')} records nothing`);
  return r.err;
};

const matterOnBoard = (e) => {
    tree(e);
    owner(e, ['add', 'call the supplier', '--for', 'owner', '--plain', 'Only you have the number.', '--c', '[owner] the price is agreed']);
    owner(e, ['add', 'a note of prices', ...NOTE]);
    const his = card(e, 5);
    const agents = card(e, 6);
    assert.deepEqual([his.title, his.plain, his.column, his.criteria?.length ?? his.evidence.length], ['call the supplier', 'Only you have the number.', 'owner', 1]);
    assert.deepEqual([agents.title, agents.plain, agents.column, agents.criteria?.length ?? agents.evidence.length], ['a note of prices', PLAIN, 'ready', 1]);

    for (const kind of [['--for', 'owner', '--why', 'the price', '--plain', PLAIN], NOTE]) {
      const tried = refused(e, ['add', 'another matter', ...kind, '--from', '3'], OUTSIDE);
      assert.doesNotMatch(tried.match(/^try: .*$/m)[0], /--from/, 'the way out leaves the requirement out');
      refused(e, ['add', 'another matter', ...kind, '--related', '3', ...words], OUTSIDE);
    }
    refused(e, ['add', 'a wrong footer', '--kind', 'defect', '--under', '3.1', ...NOTE], OUTSIDE);
    fs.writeFileSync(path.join(e.base, 'list.json'), JSON.stringify([{ title: 'first', plain: PLAIN, result: 'record' }, { title: 'second', plain: PLAIN, result: 'record', from: [3] }]));
    refused(e, ['add', '--file', path.join(e.base, 'list.json')], /card 2 of the list is a matter.* names requirement 3/);
    refused(e, ['home', '6', '3'], OUTSIDE);
    refused(e, ['edit', '6', '--from', '3'], OUTSIDE);
    refused(e, ['edit', '6', '--related', '3'], OUTSIDE);
    refused(e, ['edit', '3', '--add-c', '[see] it prints in colour', '--with', '6'], /card 6 is a matter, work that does not change the product: a change of a requirement travels only with cards that build it/);
    assert.match(refused(e, ['edit', '4', '--result', 'record', ...words], /card 4 is a matter.* names requirement 3/), /^try: .*--unfrom 3/m);
    e.ok(['edit', '6', '--title', 'a note of all prices']);
    assert.equal(card(e, 6).title, 'a note of all prices', 'its words are its own to change');
};

test('on a board with a product repository a matter for the owner or for an agent is filed with its own title, description and criteria, and one that names a requirement is refused', withEnv({ git: true }, matterOnBoard));
test('on a board without a product repository a matter for the owner or for an agent is filed with its own title, description and criteria, and one that names a requirement is refused', withEnv({ git: false }, matterOnBoard));

test('a matter appears neither in the requirement tree, whatever it came from, nor in a release note', withEnv({}, (e) => {
  tree(e);
  const asked = path.join(e.base, 'asked.txt');
  owner(e, ['set', 'sift.cmd', script(e, 'model.cjs', `
const fs = require('fs');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(${JSON.stringify(asked)}, Object.keys(req.questions).join(' ') + '\\n');
process.stdout.write(JSON.stringify({ answers: {}, usage: { input_tokens: 1, output_tokens: 1 } }));
`)]);
  owner(e, ['add', 'a note of prices', '--from', '4', ...NOTE]);
  owner(e, ['add', 'call the supplier', '--for', 'owner', '--from', '4', '--plain', 'Only you have the number.']);
  assert.ok(!fs.existsSync(asked), 'the decision model is not asked where a matter hangs');
  for (const no of [5, 6]) {
    assert.match(e.ok(['show', String(no)]), /^place in the tree: none, it is a matter: work that does not change the product stands outside the tree$/m);
    assert.equal(card(e, no).home, null);
    assert.match(e.ok(['home', String(no)]), new RegExp(`^card ${no}: none, it is a matter`, 'm'));
  }
  assert.doesNotMatch(e.ok(['requirements']), /a note of prices|call the supplier/);
  const dir = path.join(e.base, 'tree files');
  e.ok(['requirements', 'export', dir]);
  assert.doesNotMatch(JSON.stringify(e.json(['requirements'])), /a note of prices|call the supplier/);
  const files = fs.readdirSync(dir, { recursive: true }).join('\n');
  assert.match(files, /print the footer/);
  assert.doesNotMatch(files, /a note of prices|call the supplier/);
  const { none, tops, subs } = e.json(['board']).branches;
  assert.equal(none.cards, 2);
  assert.equal(tops[0].cards, 4);
  assert.equal(subs.reduce((n, x) => n + x.cards, 0), 3);

  const wt = wtOf(e.ok(['dispatch', '5']));
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 5: { state: 'done', proof: 'the note', doc: '# Prices' } } }) });
  e.ok(['done', '4', '--note', 'printed']);
  owner(e, ['tick', '6']);
  e.ok(['cut', '3', '--finished', '--note', 'all of it']);
  const lines = (version) => e.json(['release', version]).leaves.map((x) => [x.no, x.group, x.cards]);
  assert.deepEqual(lines('0.1.0'), [[3, 'added', [4]]]);
  const note = e.ok(['release', '0.1.0', '--date', '2026-12-19']);
  assert.match(note, /print the footer/);
  assert.doesNotMatch(note, /prices|supplier/i);

  owner(e, ['release', '0.1.0', '--write']);
  assert.deepEqual(e.events().findLast((x) => x.do === 'release').cards, [e.events().find((x) => x.do === 'card.add' && x.no === 4).id]);
  owner(e, ['add', 'tell the printer shop', '--for', 'owner', '--kind', 'defect', '--from', '4', '--plain', 'The paper is wrong.']);
  owner(e, ['tick', '7']);
  assert.deepEqual(lines('0.2.0'), [], 'a matter that came from the work of a requirement gives that requirement no line');
}));

test('a card that becomes a matter gives no requirement a line in the release note', withEnv({}, (e) => {
  tree(e);
  e.older(['add', 'print the totals', '--from', '4', '--plain', 'Totals.', '--c', '[see] the totals print', ...words]);
  e.ok(['done', '4', '5', '--note', 'printed']);
  e.ok(['cut', '3', '--finished', '--note', 'all of it']);
  const cards = () => e.json(['release', '0.1.0']).leaves.map((x) => [x.no, x.cards]);
  assert.deepEqual(cards(), [[3, [4, 5]]]);
  owner(e, ['edit', '5', '--result', 'record']);
  assert.deepEqual(cards(), [[3, [4]]]);
  assert.doesNotMatch(e.ok(['release', '0.1.0']), /print the totals/);
}));

test('a matter an agent filed waits for the owner\'s yes under any intake and any rule of the lead, and an accept without his words is refused', withEnv({}, (e) => {
  tree(e, ['--intake', 'open']);
  ruledByLead(e, 'every task goes into work', ['all'], { accepts: 'kind:task' });
  assert.match(e.ok(['add', 'a note of prices', ...NOTE]), /^5 ideas \(waits for the owner: .* accept 5 --words "…"\)$/m);
  e.ok(['add', 'a mock of the till', '--result', 'show', '--from', '4', '--c', '[see] shown', '--plain', PLAIN]);
  e.ok(['add', 'call the supplier', '--for', 'owner', '--plain', PLAIN, '--why', 'the price']);
  e.ok(['add', 'a note of rents', ...NOTE, '--by', 'agentA']);
  assert.deepEqual([5, 6, 7, 8].map((no) => [card(e, no).column, card(e, no).accepted ?? null]), [['ideas', null], ['ideas', null], ['owner', null], ['ideas', null]]);
  assert.match(e.ok(['show', '6']), /held by: the owner: a matter an agent filed waits for his yes/, 'work he commissioned does not let its matter in');
  assert.match(e.ok(['owner']), /^2\. 6 .*accept 6 --words/m, 'it stands on his list');
  assert.doesNotMatch(e.ok(['next']), /accept [5-8] --note/);

  for (const no of ['5', '6', '7']) refused(e, ['accept', no, '--note', 'n', '--line', 'l'], new RegExp(`card ${no} is a matter, work that does not change the product, filed by an agent: only the owner's yes, or a rule of his own words that selects it, takes it in; nothing is recorded\\n.*accept ${no} --words`));
  refused(e, ['accept', '5', '6'], /cards 5 6 are matters/);
  refused(e, ['accept', '8', '--note', 'n'], /card 8 is a finding an agent filed/);
  owner(e, ['accept', '5', '6', '7', '8']);
  assert.deepEqual([5, 6, 7, 8].map((no) => card(e, no).column), ['ready', 'ready', 'owner', 'ready']);
  assert.ok(fold(e.events()).find('card', 7).accepted);
}));

test('a rule recorded with the owner\'s words lets a matter in as it is filed, and lets the lead accept one that waited before it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'my household', ...words]);
  e.ok(['add', 'a note of old prices', '--area', 'prices', ...NOTE]);
  e.ok(['add', 'a note of rents', '--area', 'rents', ...NOTE]);
  owner(e, ['decide', 'notes of prices need no word of mine', '--scope', 'all', '--accepts', 'area:prices']);
  assert.match(e.ok(['add', 'a note of new prices', '--area', 'prices', ...NOTE]), /^3 ready \(rule D1\)/m);
  assert.equal(card(e, 1).column, 'ideas');
  refused(e, ['accept', '1', '2'], /card 2 is a matter/);
  e.ok(['accept', '1']);
  const b = fold(e.events());
  const { accepted } = b.find('card', 1);
  assert.deepEqual([accepted.rule, accepted.by, b.label(accepted.decision)], ['decision', 'lead', 'D1']);
}));

test('product work that went in without the owner\'s words becomes a matter only with them', withEnv({}, (e) => {
  e.ok(['init', 'g', '--intake', 'open', ...words]);
  e.ok(['add', 'a page', '--c', '[see] ok', '--plain', PLAIN]);
  assert.equal(card(e, 1).column, 'ready');
  for (const how of [['--result', 'record'], ['--for', 'owner']]) refused(e, ['edit', '1', ...how], /card 1 went into work without the owner's words, and a matter takes his yes or a rule of his own words/);
  owner(e, ['edit', '1', '--result', 'record']);
  assert.equal(card(e, 1).column, 'ready');
}));

test('a matter an agent files waits for the owner, and a worker\'s report that holds a matter is refused', withEnv({}, (a) => {
  tree(a);
  const wt = wtOf(a.ok(['dispatch', '4']));
  commitFile(wt, 'footer.txt', 'f\n', '4: footer');
  const report = (found) => a.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 4: { state: 'done', proof: 'footer.txt' } }, found: [{ title: 'a note of fonts', plain: PLAIN, criteria: ['[see] written'], ...found }] }) });
  const before = count(a);
  for (const held of [{ result: 'record' }, { for: 'owner' }, { result: 'record', requirement: 3 }]) assert.match(report(held).err, /found entry 1 gives .*: work that does not change the product is no found entry: file it on its own, with .*add .*; nothing is recorded/);
  assert.equal(count(a), before);
  a.ok(['add', 'a note of fonts', '--result', 'record', '--plain', PLAIN, '--c', '[see] written', '--by', 'w1']);
  assert.equal(card(a, 5).column, 'ideas');
  owner(a, ['accept', '5']);

}));

test('a record written before matters waited replays with its matters accepted as they were', withEnv({}, (e) => {
  e.ok(['init', 'g', '--intake', 'open', ...words]);
  e.ok(['add', 'a note of prices', ...NOTE]);
  const events = e.events();
  assert.equal(fold(events).find('card', 1).accepted, null);
  assert.equal(fold(events.map(({ matter, ...x }) => x)).find('card', 1).accepted.rule, 'open');
}));

test('only the owner\'s tick or his words close a matter for him, and an agent\'s matter closes by its report when every criterion it carries is met, and stays open when one is not', withEnv({}, (e) => {
  tree(e);
  owner(e, ['add', 'call the supplier', '--for', 'owner', '--plain', 'Only you have the number.', '--c', '[owner] the price is agreed']);
  owner(e, ['add', 'call the bank', '--for', 'owner', '--plain', 'Only you have the number.']);
  owner(e, ['add', 'a note of prices', ...NOTE]);
  owner(e, ['add', 'a note of rents', '--result', 'record', '--plain', PLAIN, '--c', '[owner] the rent is agreed']);
  owner(e, ['add', 'a note of fees', '--result', 'record', '--plain', PLAIN, '--c', '[see] fees are listed', '--c', '[owner] the fee is agreed']);
  owner(e, ['add', 'a mock of the till', '--result', 'show', '--plain', PLAIN, '--c', '[see] the till shows the total']);

  refused(e, ['done', '5', '--note', 'called'], /closing card 5, the owner's own task is the owner's: it needs his exact words/);
  refused(e, ['tick', '5', '1'], /a tick is the owner's: it needs his exact words/);
  refused(e, ['dispatch', '5'], /card 5 is the owner's own task: he does it himself, and nobody is sent to it/);
  e.ok(['see', '5']);
  assert.equal(card(e, 5).column, 'owner', 'a look at his own task does not close it');
  owner(e, ['tick', '5']);
  assert.equal(card(e, 5).column, 'done', 'his tick closes it');
  refused(e, ['done', '6', '--note', 'called'], /closing card 6, the owner's own task is the owner's: it needs his exact words/);
  owner(e, ['done', '6', '--note', 'the rate is agreed']);
  assert.equal(card(e, 6).column, 'done', 'his words close it');

  const wt7 = wtOf(e.ok(['dispatch', '7']));
  refused(e, ['done', '7', '--note', 'printed'], /card 7 is in B1: it is done by its report/);
  e.ok(['report', 'B1', '-'], { cwd: wt7, input: JSON.stringify({ cards: { 7: { state: 'done', proof: 'the prices', doc: '# Prices' } } }) });
  assert.equal(card(e, 7).column, 'checking', 'its [see] criterion waits for someone else to look');
  owner(e, ['see', '7']);
  assert.equal(card(e, 7).column, 'done', 'the look meets it');

  owner(e, ['tick', '8', '1']);
  const wt8 = wtOf(e.ok(['dispatch', '8']));
  e.ok(['report', 'B2', '-'], { cwd: wt8, input: JSON.stringify({ cards: { 8: { state: 'done', proof: 'the rent', doc: '# Rents' } } }) });
  assert.equal(card(e, 8).column, 'done', 'its criterion met before the report, the report closes it');

  const wt9 = wtOf(e.ok(['dispatch', '9']));
  e.ok(['report', 'B3', '-'], { cwd: wt9, input: JSON.stringify({ cards: { 9: { state: 'done', proof: 'the fees', doc: '# Fees' } } }) });
  assert.equal(card(e, 9).column, 'checking', 'its [owner] criterion waits for his tick');
  owner(e, ['see', '9']);
  assert.equal(card(e, 9).column, 'checking', 'the look alone does not meet its [owner] criterion');
  owner(e, ['tick', '9', '2']);
  assert.equal(card(e, 9).column, 'done', 'with every criterion met it closes');

  const wt10 = wtOf(e.ok(['dispatch', '10']));
  fs.writeFileSync(path.join(wt10, 'till.txt'), 'till\n');
  e.ok(['report', 'B4', '-'], { cwd: wt10, input: JSON.stringify({ cards: { 10: { state: 'done', proof: 'the till' } }, links: ['http://example.invalid/till'] }) });
  assert.equal(card(e, 10).column, 'checking', 'a shown result waits for a look');
  owner(e, ['see', '10']);
  assert.equal(card(e, 10).column, 'done', 'the look closes it');
}));

const inputOf = (cards, more = {}) => JSON.stringify({ cards, ...more });
const gitState = (dir) => [git(dir, 'for-each-ref', '--format=%(refname)', 'refs/heads'), git(dir, 'worktree', 'list', '--porcelain'), git(dir, 'rev-parse', 'HEAD')];

test("a matter on a board with a product is worked in the board's folder with no branch and no copy, and a report that brings a change of the product is refused", withEnv({}, (e) => {
  tree(e);
  owner(e, ['add', 'a note of prices', ...NOTE]);
  owner(e, ['add', 'a mock of the till', '--result', 'show', '--plain', PLAIN, '--c', '[see] the till shows the total']);
  const before = gitState(e.dir);
  for (const [no, batch] of [['5', 'B1'], ['6', 'B2']]) {
    const place = wtOf(e.ok(['dispatch', no]));
    assert.equal(fs.realpathSync(place), fs.realpathSync(path.join(e.dir, '.minions', 'matters', no)));
    assert.deepEqual(gitState(e.dir), before, 'a matter opens no branch and no worktree of the product');
    const brief = e.ok(['brief', batch], { cwd: place });
    assert.match(brief, /This is a matter: it changes no product, so you get no copy of the product and no branch/);
    assert.doesNotMatch(brief, /Commit as you go|## Checks/);
    for (const [key, value] of [['commits', { [no]: [before[2]] }], ['landing_message', 'note'], ['test_rewrites', [{ test: 't', file: 'f', old: 'a', new: 'b' }]]]) {
      const events = count(e);
      const r = e.run(['report', batch, '-'], { cwd: place, input: inputOf({ [no]: { state: 'done', proof: 'written' } }, { [key]: value }) });
      assert.equal(r.code, 1, r.all);
      assert.match(r.err, new RegExp(`a matter changes no product: its report brings a change of the product \\("${key}"\\).*nothing is recorded\\n.*add .*--kind requirement`, 's'));
      assert.equal(count(e), events);
    }
    e.ok(['cancel', batch, '--why', 'next']);
  }
}));

test("the result of a matter lies in the board's folder as it is written, with no side copy, and its report meets its [run] criteria with no run of any check", withEnv({}, (e) => {
  e.ok(['init', 'a shop', '--check', 'fast=node -e "process.exit(1)"', ...words]);
  owner(e, ['add', 'a note of prices', '--result', 'record', '--plain', PLAIN, '--c', '[run] the note holds the prices']);
  const place = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(place, 'Prices.md'), 'prices\n');
  const out = e.ok(['report', 'B1', '-'], { cwd: place, input: inputOf({ 1: { state: 'done', proof: 'Prices.md', doc: '# Prices' } }) });
  assert.match(out, /^B1 recorded: nothing was merged into main · cards 1 done$/m);
  assert.equal(fs.readFileSync(path.join(place, 'Prices.md'), 'utf8'), 'prices\n');
  assert.match(e.ok(['show', '1']), /the note holds the prices: met by the report of w1: Prices\.md/);
  assert.deepEqual(e.events().filter((x) => x.do === 'run'), []);
}));

test('a matter to show and one to record on a board in a plain folder are offered and can be started', withEnv({ git: false }, (e) => {
  e.ok(['init', 'my household', ...words]);
  owner(e, ['add', '--tag', 'feature:work', 'a mock of the shelf', '--result', 'show', '--plain', PLAIN, '--c', '[see] the shelf is shown']);
  owner(e, ['add', '--tag', 'feature:work', 'a note of rents', '--result', 'record', '--plain', PLAIN, '--c', '[see] the rents are listed']);
  e.ok(['set', 'engine.tags', 'feature:work', ...words]);
  const offered = e.json(['next']).moves.map((x) => x.cmd);
  for (const no of [1, 2]) assert.ok(offered.some((c) => new RegExp(`dispatch ${no}$`).test(c)), offered.join('\n'));
  for (const no of ['1', '2']) assert.equal(fs.realpathSync(wtOf(e.ok(['dispatch', no]))), fs.realpathSync(e.dir));
  const out = e.ok(['report', 'B2', '-'], { input: inputOf({ 2: { state: 'done', proof: 'the rents', doc: '# Rents' } }) });
  assert.match(out, /^B2 recorded: nothing lands · 2 checking$/m);
}));

test('a review of a matter names what changed in the folder it was worked in', withEnv({}, (e) => {
  e.ok(['init', 'a shop', ...words]);
  owner(e, ['add', 'a note of prices', '--class', 'critical', '--result', 'record', '--plain', PLAIN, '--c', '[see] the prices are there']);
  const place = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(place, 'Prices.md'), 'prices\n');
  e.ok(['report', 'B1', '-'], { cwd: place, input: inputOf({ 1: { state: 'done', proof: 'Prices.md', doc: '# Prices' } }) });
  const raised = e.ok(['review', 'B1']);
  const brief = e.ok(['brief', 'V1', '--code', raised.match(/--code (\w+)/)[1]]);
  assert.match(brief, /what changed in .*matters\/1 since B1 was dispatched: Prices\.md/);
}));

// what the workflow file asks T3 for, read by running the file on stand-ins
function workspaceAsked(source, payload) {
  const any = new Proxy(function () {}, { get: () => any, apply: () => any });
  let body = null;
  let asked = null;
  const T3 = { workflow: (name, spec, fn) => { body = fn; }, agent: (name, options) => { asked = options; return { *[Symbol.iterator]() { return { value: 'ok', thread: { threadId: 't' } }; } }; } };
  new Function('T3', 'Schema', 'Effect', source)(T3, any, { fn: (g) => g });
  const it = body(payload);
  while (!it.next().done);
  return asked.workspace;
}

test('the engine asks T3 for no worktree of the product for the agent of a matter, neither as a workflow step nor as a thread', withEnv({}, async (e) => {
  const t = fakeT3(e);
  setup(e);
  presetTests(e);
  t.mode('cancelled');
  e.ok(['add', '--tag', 'feature:work', 'a note of prices', '--result', 'record', '--c', '[see] ok', '--plain', PLAIN, '--words', 'w']);
  e.ok(['_engine', '--once']);
  await settle(e);
  const [start] = t.starts();
  const source = fs.readFileSync(path.join(t.workflows, 'minions-agent.ts'), 'utf8');
  assert.deepEqual(workspaceAsked(source, start.payload), { type: 'root' });
  assert.deepEqual(workspaceAsked(source, { ...start.payload, ref: 'main' }), { type: 'worktree', baseRef: 'main' });

  const started = t.calls().length;
  const input = path.join(e.base, 'prompt');
  fs.writeFileSync(input, 'brief B1');
  const argv = PRESETS.t3.cmd.split(' ').slice(2).map((x) => ({ '{repo}': e.dir, '{ref}': '' })[x] ?? x.replace(/\{.*\}/, 'x'));
  const fd = fs.openSync(input, 'r');
  spawnSync(process.execPath, [SCRIPT_PATH, '_t3-thread', ...argv], { env: { ...e.env(), MINIONS_WORKSPACE: 'root' }, stdio: [fd, 'ignore', 'ignore'] });
  fs.closeSync(fd);
  const call = t.calls().slice(started).find((c) => c[0] === 'thread' && c[1] === 'start');
  assert.ok(call && !call.includes('--worktree'), JSON.stringify(call));
}));
