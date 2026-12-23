import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const words = ['--words', 'do it'];
const TAG = 'work';
const column = (e, no) => e.thing(no).column;
const filed = (out) => Number(out.match(/^(\d+) /m)[1]);
const names = (no) => new RegExp(`requirement ${no}\\b`);

// a requirement under the board's one top, proposed until the owner's words are given
const proposed = (e, top, title) => filed(e.ok(['add', title, '--kind', 'requirement', '--from', String(top), '--plain', `${title}.`, '--c', '[see] ok']));

test('accept, add with words, dispatch and the engine refuse a card while a requirement it names is not agreed, changed since it was agreed, stale or pruned, and each names the requirement', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  e.ok(['tag', TAG, '--title', 'The work', '--words', 'w']);
  const good = e.leaf('receipts print');
  const top = good - 1;
  const open = proposed(e, top, 'refunds work');
  const changed = filed(e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', String(top), '--c', '[see] ok', '--doc', '-', ...words], { input: '# Rate\nOld.\n' }));
  const holder = e.leaf('a holder', []);
  const stale = filed(e.ok(['add', 'under the holder', '--kind', 'requirement', '--from', String(holder), '--plain', 'p.', '--c', '[see] ok', ...words]));
  const gone = e.leaf('pruned away');

  const bad = { [open]: 'is proposed, not agreed', [changed]: 'changed since it was agreed', [stale]: 'is stale', [gone]: 'is pruned' };
  const ready = {};
  for (const no of [stale, gone]) ready[no] = filed(e.ok(['add', '--under', `${no}.1`, '--tag', TAG, ...words]));
  e.ok(['edit', String(changed), '--doc', '-'], { input: '# Rate\nNew.\n' });
  e.ok(['edit', String(holder), '--plain', 'The holder says something else.', ...words]);
  e.ok(['prune', '--branch', String(gone), 'the whole of it', '--why', 'not wanted', ...words]);

  for (const [no, why] of Object.entries(bad)) {
    const add = e.run(['add', '--under', `${no}.1`, '--again', ...words]);
    assert.notEqual(add.code, 0, `add under ${why}: ${add.all}`);
    assert.match(add.all, names(no));
  }
  for (const [no, why] of Object.entries(bad)) {
    const waiting = filed(e.ok(['add', '--under', `${no}.1`, '--again']));
    const accept = e.run(['accept', String(waiting), ...words]);
    assert.notEqual(accept.code, 0, `accept under ${why}: ${accept.all}`);
    assert.match(accept.all, names(no));
    assert.equal(column(e, waiting), 'ideas');
  }
  for (const [no, card] of Object.entries(ready)) {
    const out = e.run(['dispatch', String(card), '--here']);
    assert.notEqual(out.code, 0, `dispatch under ${bad[no]}: ${out.all}`);
    assert.match(out.all, names(no));
  }
  e.ok(['set', 'engine.tags', TAG, ...words]);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.round();
  for (const card of Object.values(ready)) assert.equal(column(e, card), 'ready', 'the engine hands none of them out');
}));

test('one yes of the owner takes in a card filed with the requirement it builds', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  const top = e.leaf('receipts print') - 1;
  const req = proposed(e, top, 'refunds work');
  const card = filed(e.ok(['add', '--under', `${req}.1`]));
  assert.equal(column(e, card), 'ideas');
  const out = e.ok(['accept', String(req), String(card), ...words]);
  assert.match(out, new RegExp(`accepted ${req} ${card}|accepted ${card} ${req}`));
  assert.equal(column(e, card), 'ready');
}));

test('On a new board a card that names a criterion of the first requirement the owner agreed enters Ready, though no other requirement hangs above or under that one.', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  const req = filed(e.ok(['add', 'the shop sells', '--kind', 'requirement', '--plain', 'It sells.', '--c', '[see] a sale is taken', ...words]));
  const card = filed(e.ok(['add', '--under', `${req}.1`, ...words]));
  assert.equal(column(e, card), 'ready');
  e.ok(['dispatch', String(card), '--here']);
  assert.equal(column(e, card), 'doing');
}));

test('Once a board holds an agreed requirement, another product, or none, takes the owner\'s words', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  assert.equal(e.run(['set', 'product', 'other']).code, 0, 'the first product of a board stays free to name');
  e.leaf('receipts print');
  for (const value of ['none', 'repo']) {
    const out = e.run(['set', 'product', value]);
    assert.equal(out.code, 1, out.all);
    assert.match(out.err, /setting product is the owner's: it needs his exact words/);
  }
  assert.equal(e.run(['set', 'product', 'none', ...words]).code, 0);
}));

const PLAIN = 'You would notice it at the till.';

test('A card that names criteria of an agreed requirement enters Ready when it is filed, whether the owner, the lead or the engine files it; one with no agreed requirement behind it enters for nobody, the owner\'s words included; a matter the owner files enters at once; a finding, and a matter the lead or an agent files, waits; a later edit lets nothing in.', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  const good = e.leaf('receipts print', '[run] a receipt prints');
  const open = proposed(e, good - 1, 'refunds work');
  const under = (...flags) => filed(e.ok(['add', '--under', `${good}.1`, '--again', ...flags]));

  assert.equal(column(e, under(...words)), 'ready', 'the owner files it');
  const lead = under();
  assert.equal(column(e, lead), 'ready', 'the lead files it');
  assert.match(e.ok(['show', String(lead)]), /^accepted: under \(lead\)$/m);
  assert.equal(column(e, under('--by', 'agentA')), 'ideas', 'a finding');

  assert.equal(column(e, filed(e.ok(['add', '--under', `${open}.1`]))), 'ideas');
  assert.notEqual(e.run(['add', '--under', `${open}.1`, '--again', ...words]).code, 0, 'the owner\'s words included');

  const matter = (title, ...flags) => filed(e.ok(['add', title, '--result', 'record', '--c', '[see] written', '--plain', PLAIN, ...flags]));
  assert.equal(column(e, matter('a note of prices', ...words)), 'ready');
  const leads = matter('a note of rents');
  assert.equal(column(e, leads), 'ideas');
  assert.equal(column(e, matter('a note of hours', '--by', 'agentA')), 'ideas');
  e.ok(['edit', String(leads), '--kind', 'defect']);
  assert.equal(column(e, leads), 'ideas', 'a later edit lets nothing in');

  const paid = matter('a note of fees', ...words);
  for (const [no, filedBy] of [[leads, 'the lead'], [matter('a note of bills', '--by', 'agentA'), 'an agent'], [paid, 'the owner']]) {
    const was = column(e, no);
    for (const place of [[], ['--from', String(good)]]) {
      const turned = e.run(['edit', String(no), '--result', 'merge', ...place, ...words]);
      assert.equal(turned.code, 1, `a matter ${filedBy} filed turned into work on the product with words of its own: ${turned.all}`);
      assert.match(turned.all, /would hold no text of its own/);
    }
    assert.match(e.ok(['show', String(no)]), /^result: record$/m);
    assert.equal(column(e, no), was);
  }
  const moved = matter('a note of stock');
  e.ok(['edit', String(moved), '--result', 'merge', '--under', `${good}.1`]);
  assert.equal(column(e, moved), 'ideas', 'named under a criterion, it is work on the product, and the edit lets nothing in');
  assert.doesNotMatch(e.ok(['show', String(moved)]), /a note of stock/);

  const idea = (title, ...flags) => filed(e.ok(['add', title, '--kind', 'idea', '--c', '[see] ok', '--plain', PLAIN, ...flags]));
  const turned = idea('an idea of a note', '--result', 'record');
  e.ok(['edit', String(turned), '--result', 'merge', '--from', String(good)]);
  const placed = idea('an idea placed under it', '--result', 'record');
  e.ok(['edit', String(placed), '--result', 'merge', '--from', String(good)]);
  for (const no of [turned, placed]) {
    const taken = e.run(['accept', String(no), ...words]);
    assert.equal(taken.code, 1, `an idea with words of its own taken into work: ${taken.all}`);
    assert.equal(column(e, no), 'ideas');
    const task = e.run(['edit', String(no), '--kind', 'task', ...words]);
    assert.equal(task.code, 1, task.all);
    assert.match(task.all, /would hold no text of its own/);
  }
  const demoted = e.run(['edit', String(open), '--kind', 'task', ...words]);
  assert.equal(demoted.code, 1, `a requirement turned into a task with words of its own: ${demoted.all}`);
  assert.match(demoted.all, /would hold no text of its own/);

  const cut = e.leaf('totals add up', '[run] totals add up');
  e.ok(['tag', TAG, '--title', 'The work', ...words]);
  e.ok(['edit', String(cut), '--tag', TAG, ...words]);
  e.ok(['set', 'engine.tags', TAG, ...words]);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.round();
  const opened = e.json(['list', 'cards']).cards.filter((c) => c.brings?.length && c.title.startsWith('totals add up'));
  assert.ok(opened.length && opened.every((c) => c.column !== 'ideas'), `the engine files it: ${JSON.stringify(opened)}`);
}));

test('An agent\'s finding waits in Ideas on the list of findings, and enters Ready only by the owner\'s words or a rule of his that selects it.', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  const good = e.leaf('receipts print');
  const found = (by) => filed(e.ok(['add', '--under', `${good}.1`, '--again', '--by', by]));
  const findings = () => e.json(['list', 'findings']).findings.map((c) => c.no);

  const waiting = found('agentA');
  const after = found('agentA');
  assert.deepEqual([waiting, after].map((n) => column(e, n)), ['ideas', 'ideas'], 'nothing of the lead selects one');
  assert.deepEqual(findings(), [waiting, after]);
  const refused = e.run(['accept', String(waiting), '--note', 'a buyer meets it']);
  assert.equal(refused.code, 1, refused.all);
  assert.equal(column(e, waiting), 'ideas');

  e.ok(['accept', String(waiting), ...words]);
  assert.equal(column(e, waiting), 'ready', 'his words');
  e.ok(['decide', 'what agentB finds goes in', '--scope', 'all', '--accepts', 'by:agentB', ...words]);
  assert.equal(column(e, found('agentB')), 'ready', 'a rule of his that selects it');
  assert.deepEqual(findings(), [after]);
}));
