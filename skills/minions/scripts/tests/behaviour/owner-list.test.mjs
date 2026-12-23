import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const PLAIN = 'Without it you lose an afternoon.';

const listed = (e) => e.json(['owner']).waiting;
const names = (e) => listed(e).map((it) => `${it.kind} ${it.name}`).sort();
const headline = (e) => e.ok(['next']).match(/^on the owner: .*$/m)?.[0] ?? '';
const filedNo = (out) => Number(out.match(/^(\d+) /m)[1]);
const agentMatter = (e, title, flags = []) => filedNo(e.ok(['add', title, '--result', 'record', '--c', '[see] ok', '--plain', PLAIN, ...flags]));
const taskFor = (e, title) => filedNo(e.ok(['add', title, '--for', 'owner', '--plain', PLAIN, '--why', 'slip', '--by', 'agentA']));

test('the list holds the questions, the leaves the lead proposes to him, the matters and texts that wait for his yes and his own tasks, the most important first, then apart what he only reads', withEnv({ git: false }, (e) => {
  e.board('g');
  const matter = agentMatter(e, 'tidy the shelf');
  const task = taskFor(e, 'sign the paper');
  const held = e.matter('announce it', ['--after', String(task), '--words', 'w']);
  e.ok(['duty', 'add', String(held), 'The release is out.', '--place', 'the channel', '--to', 'the team']);
  e.ok(['ask', 'Which colour?', '--to', 'owner', '--context', 'The page needs one.', '--option', 'Red => it is red', '--option', 'Blue => it is blue', '--recommend', '1', '--because', 'it reads', '--scope', 'all', '--nothing-waits']);
  assert.deepEqual(names(e), [`idea ${matter}`, 'question Q1', `task ${task}`, 'text O1'].sort());
  const out = e.ok(['owner']);
  assert.ok(out.indexOf(`1. ${task} sign the paper`) > 0, 'the task that holds a card stands first');
  assert.match(out, /The release is out\./);
  const read = out.indexOf('what you only read:');
  assert.ok(read > out.indexOf('a text to go out'), 'what he reads stands after the list');
  assert.ok(out.indexOf("the owner's words since the start of today:") > read);
  assert.match(headline(e), /1 question written · .*1 idea to accept or put away · 1 task of your own · 1 text to send/);
}));

test('the count of what waits for his yes holds each proposed leaf and each waiting matter once, and no proposal of a finding', withEnv({}, (e) => {
  e.board('the product');
  e.leaf('it sends invoices');
  const proposed = filedNo(e.ok(['add', 'it sends reminders', '--kind', 'requirement', '--from', '1', '--c', '[see] ok', '--plain', 'It reminds them.']));
  const found = filedNo(e.ok(['add', 'it sends receipts', '--kind', 'requirement', '--from', '1', '--c', '[see] ok', '--plain', 'It sends receipts.', '--by', 'agentA']));
  const next = e.ok(['next']);
  assert.match(next, new RegExp(`requirements waiting for the owner's yes: \\d+ proposed requirements? `));
  const counted = Number(next.match(/yes: (\d+) proposed/)[1]);
  const leaves = listed(e).filter((it) => it.kind === 'idea' && e.thing(it.card).kind === 'requirement').map((it) => it.card);
  assert.ok(leaves.includes(proposed));
  assert.equal(leaves.includes(found), false);
  assert.equal(counted, leaves.length);
  assert.doesNotMatch(headline(e), /idea/);
  const card = e.card('it keeps a log');
  e.ok(['add', 'it sends statements', '--kind', 'requirement', '--from', '1', '--c', '[see] ok', '--plain', 'It sends statements.', '--with', String(card)]);
  assert.equal(listed(e).filter((it) => it.kind === 'change').length, 1);
  assert.match(headline(e), /1 change to decide/);
  assert.equal(Number(e.ok(['next']).match(/yes: (\d+) proposed/)[1]), counted, 'the requirement the change brings is counted as the change only');
}));

test('on every board each matter an agent filed and no rule of his let in waits on his list once, and leaves with his yes, his no or a rule of his', withEnv({ git: false }, (e) => {
  e.board('g');
  const yes = agentMatter(e, 'count the boxes');
  const no = agentMatter(e, 'paint the door', ['--by', 'agentA']);
  const ruled = agentMatter(e, 'water the plants', ['--tag', 'area:office']);
  assert.deepEqual(names(e), [yes, no, ruled].map((n) => `idea ${n}`).sort());
  e.ok(['accept', String(yes), '--words', 'yes']);
  e.ok(['drop', String(no), '--why', 'no', '--words', 'no']);
  assert.deepEqual(names(e), [`idea ${ruled}`]);
  e.ok(['decide', 'office work goes in', '--scope', 'all', '--accepts', 'tag:area:office', '--words', 'office work goes in']);
  assert.deepEqual(names(e), []);
  assert.equal(e.thing(ruled).column, 'ideas');
  assert.match(e.ok(['next']), new RegExp(`accept ${ruled}$`, 'm'));
  e.ok(['accept', String(ruled)]);
  assert.equal(e.thing(ruled).column, 'ready');
  assert.doesNotMatch(e.ok(['next']), new RegExp(`accept ${ruled}( |$)`, 'm'));
  const later = agentMatter(e, 'water them again', ['--tag', 'area:office']);
  assert.equal(e.thing(later).column, 'ready');
  assert.deepEqual(names(e), []);
}));

test('a matter the lead files about work he commissioned waits on his list too', withEnv({ git: false }, (e) => {
  e.board('g');
  const ordered = e.matter('the move', ['--words', 'move it']);
  const about = agentMatter(e, 'pack the books', ['--from', String(ordered), '--by', 'lead']);
  assert.deepEqual(names(e), [`idea ${about}`]);
  assert.equal(e.wrote(() => assert.equal(e.run(['accept', String(about)]).code, 1)), false);
}));

test('a task an agent files for him waits on his list, and accepting, putting away and dropping it take his words, from the lead too', withEnv({ git: false }, (e) => {
  e.board('g');
  const task = taskFor(e, 'call the bank');
  assert.deepEqual(names(e), [`task ${task}`]);
  for (const args of [['accept', String(task)], ['defer', String(task), '--why', 'w'], ['drop', String(task), '--why', 'w'], ['drop', String(task), '--why', 'w', '--by', 'agentA']]) {
    assert.equal(e.wrote(() => assert.equal(e.run(args).code, 1, args.join(' '))), false, args.join(' '));
  }
  e.ok(['drop', String(task), '--why', 'w', '--words', 'not mine']);
  assert.deepEqual(names(e), []);
}));

test('the agent that filed a task for him hands it back until he takes or ticks it, and it waits for him as a matter; another agent is refused', withEnv({ git: false }, (e) => {
  e.board('g');
  const task = taskFor(e, 'call the bank');
  assert.match(e.run(['edit', String(task), '--for', 'agents', '--by', 'agentB']).err, /only the agent that added it hands it back/);
  e.ok(['edit', String(task), '--for', 'agents', '--by', 'agentA']);
  assert.deepEqual(names(e), [`idea ${task}`]);
  assert.equal(e.wrote(() => assert.equal(e.run(['accept', String(task)]).code, 1)), false, 'the lead does not take a matter in');

  const taken = taskFor(e, 'sign it');
  e.ok(['accept', String(taken), '--words', 'I take it']);
  for (const by of ['agentA', 'lead']) {
    const r = e.run(['edit', String(taken), '--for', 'agents', '--by', by]);
    assert.equal(r.code, 1, by);
  }
  e.ok(['edit', String(taken), '--for', 'agents', '--words', 'give it to them']);
  assert.equal(e.thing(taken).column, 'ready');
}));

test('a task handed back to the agents is a matter also on a board with a product: once taken it is worked in the matters folder and lands nothing in the product', withEnv({}, (e) => {
  e.board('the product');
  e.leaf('it sends invoices');
  const file = (title) => filedNo(e.ok(['add', title, '--for', 'owner', '--plain', PLAIN, '--why', 'slip', '--by', 'agentA', '--c', '[see] ok']));
  const before = file('read the invoice code');
  e.ok(['edit', String(before), '--for', 'agents', '--by', 'agentA']);
  e.ok(['accept', String(before), '--words', 'yes']);
  const after = file('time the invoice code');
  e.ok(['accept', String(after), '--words', 'I take it']);
  e.ok(['edit', String(after), '--for', 'agents', '--words', 'give it to them']);
  for (const no of [before, after]) {
    assert.match(e.ok(['show', String(no)]), /^result: record/m);
    assert.match(e.ok(['dispatch', String(no)]), new RegExp(`[/\\\\]matters[/\\\\]${no}`));
  }
}));

test('a task is judged as the matter its handing back makes it: a text to go out stays on it, and naming a requirement in the same edit is refused', withEnv({}, (e) => {
  e.board('the product');
  e.leaf('it sends invoices');
  const no = filedNo(e.ok(['add', 'write to Anna', '--for', 'owner', '--plain', PLAIN, '--why', 'slip', '--by', 'agentA', '--c', '[see] ok']));
  e.ok(['duty', 'add', String(no), 'Hello Anna.', '--place', 'mail', '--to', 'Anna', '--by', 'agentA']);
  const before = e.ok(['show', String(no)]);
  const named = e.run(['edit', String(no), '--for', 'agents', '--from', '1', '--by', 'agentA']);
  assert.equal(named.code, 1, named.all);
  assert.match(named.all, /a matter names no requirement/);
  assert.equal(e.ok(['show', String(no)]), before);
  e.ok(['edit', String(no), '--for', 'agents', '--by', 'agentA']);
}));

test('an agent only proposes a pruning, which prunes nothing until his words; refusing it takes them too, except from the one who proposed it', withEnv({}, (e) => {
  e.board('the product');
  const leaf = e.leaf('it sends invoices');
  assert.match(e.ok(['prune', '--branch', String(leaf), 'paper invoices', '--why', 'everyone has mail', '--by', 'agentA']), /^X1 proposed: /m);
  assert.deepEqual(e.thing(leaf).pruned, []);
  for (const by of ['lead', 'agentB']) {
    assert.equal(e.wrote(() => assert.equal(e.run(['prune', 'drop', 'X1', '--why', 'no', '--by', by]).code, 1, by)), false, by);
  }
  e.ok(['prune', 'drop', 'X1', '--why', 'my mistake', '--by', 'agentA']);
  e.ok(['prune', '--branch', String(leaf), 'gift invoices', '--why', 'gifts are free', '--by', 'agentA']);
  e.ok(['prune', 'drop', 'X2', '--why', 'no', '--words', 'keep them']);
  e.ok(['prune', '--branch', String(leaf), 'draft invoices', '--why', 'nobody drafts', '--by', 'agentA']);
  e.ok(['prune', 'X3', '--words', 'yes, cut it']);
  assert.deepEqual(e.thing(leaf).pruned, ['X3']);
}));
