import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, git } from '../board.mjs';

const words = ['--words', 'do it'];
const TAG = 'work';
const filed = (out) => Number(out.match(/^(\d+) /m)[1]);
const STATES = {
  proposed: 'requirement',
  'changed since agreed': 'changed since',
  stale: 'stale',
  pruned: 'pruned',
};

// a shop with a good requirement, one in the state asked for, and cards filed under it while it was still in force
function shop(e, state) {
  e.board('a shop', ['--words', 'go', '--check', 'fast=node -e "process.exit(1)"']);
  e.ok(['tag', TAG, '--title', 'The work', ...words]);
  const good = e.leaf('receipts print');
  const top = good - 1;
  const under = (title, from, extra = []) => filed(e.ok(['add', title, '--kind', 'requirement', '--from', String(from), '--plain', `${title}.`, '--c', '[see] ok', ...extra]));
  let bad;
  let holder;
  if (state === 'proposed') bad = under('refunds work', top);
  else if (state === 'changed since agreed') bad = filed(e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', String(top), '--c', '[see] ok', '--doc', '-', ...words], { input: '# Rate\nOld.\n' }));
  else {
    holder = e.leaf('a holder', []);
    bad = under('under the holder', holder, words);
  }
  const early = {};
  if (state !== 'proposed') {
    for (const way of ['dispatch', 'here', 'carry', 'engine', 'reopen', 'lift']) early[way] = filed(e.ok(['add', '--under', `${bad}.1`, '--again', '--tag', TAG, ...words]));
    for (const [way, no] of Object.entries(early)) e.ok([way === 'lift' && state !== 'changed since agreed' ? 'defer' : 'drop', String(no), '--why', 'later', ...words]);
  }
  const moved = filed(e.ok(['add', '--under', `${good}.1`, '--tag', TAG, ...words]));
  if (state === 'changed since agreed') e.ok(['edit', String(bad), '--doc', '-'], { input: '# Rate\nNew.\n' });
  if (state === 'stale') e.ok(['edit', String(holder), '--plain', 'The holder says something else.', ...words]);
  if (state === 'pruned') e.ok(['prune', '--branch', String(bad), 'the whole of it', '--why', 'not wanted', ...words]);
  return { good, bad, early, moved };
}

const WAYS = {
  'accept': (e, { bad }) => {
    const no = filed(e.ok(['add', '--under', `${bad}.1`, '--again']));
    return [e.run(['accept', String(no), ...words]), no];
  },
  'add with words': (e, { bad }) => [e.run(['add', '--under', `${bad}.1`, '--again', ...words])],
  'bulk add': (e, { bad }) => [e.run(['add', '-', '--again', ...words], { input: JSON.stringify([{ under: `${bad}.1` }]) })],
  '--from a red run': (e, { bad }) => {
    e.run(['run', 'fast']);
    return [e.run(['add', '--under', `${bad}.1`, '--from', 'R1', '--again', ...words])];
  },
  '--with another change': (e, { good, bad }) => {
    const no = filed(e.ok(['add', '--under', `${bad}.1`, '--again']));
    e.run(['edit', String(good), '--add-c', '[see] more', '--with', String(no)]);
    return [e.run(['accept', String(no), ...words]), no];
  },
  'a rule that lets in': (e, { bad }) => {
    e.ok(['decide', 'every task goes in', '--scope', 'all', '--accepts', 'kind:task', ...words]);
    return [e.run(['add', '--under', `${bad}.1`, '--again'])];
  },
  'edit of a card in Ready': (e, { bad, moved }) => [e.run(['edit', String(moved), '--under', `${bad}.1`, ...words]), moved],
  'dispatch': (e, { early }) => [e.run(['dispatch', String(early.dispatch)]), early.dispatch],
  '--here': (e, { early }) => [e.run(['dispatch', String(early.here), '--here']), early.here],
  'carry': (e, { early }) => [e.run(['carry', String(early.carry), '--carrier', 'thread 1', '--progress', 'p.md']), early.carry],
  'reopen': (e, { early }) => [e.run(['reopen', String(early.reopen), ...words]), early.reopen],
  'lift of what was put away': (e, { early }) => [e.run(['reopen', String(early.lift), ...words]), early.lift],
  'the engine': (e, { early }) => {
    e.ok(['set', 'engine.tags', TAG, ...words]);
    e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
    e.ok(['engine', 'on', ...words]);
    e.round();
    return [null, early.engine];
  },
};
const EARLY = new Set(['dispatch', '--here', 'carry', 'reopen', 'lift of what was put away', 'the engine']);

// work goes on a card that is in work, or that stands in Ready with nothing holding it
function passed(e, no) {
  if (no === undefined) return e.json(['list', 'cards', '--column', 'ready']).cards.filter((c) => c.title.includes('ok')).map((c) => c.no);
  const at = e.thing(no).column;
  return at === 'doing' || (at === 'ready' && !/^blocked by: /m.test(e.ok(['show', String(no)])));
}

for (const [state, named] of Object.entries(STATES)) {
  test(`no way takes a card into Ready or into work under a requirement that is ${state}`, withEnv({}, (e) => {
    const s = shop(e, state);
    if (state === 'changed since agreed') assert.match(e.ok(['show', String(s.bad)]), /changed since agreed/, e.ok(['show', String(s.bad)]));
    for (const no of [s.early.reopen, s.early.lift]) if (no) assert.equal(e.thing(no).column === 'ready', false);
    // the cards filed early come back first, but for the two ways that bring one back themselves
    for (const way of ['dispatch', 'here', 'carry', 'engine']) if (s.early[way]) e.ok(['reopen', String(s.early[way]), ...words]);
    for (const [way, walk] of Object.entries(WAYS)) {
      // a proposed requirement never had a card in Ready, so these ways start from one that waits in Ideas
      const cards = state === 'proposed' && EARLY.has(way) ? { ...s, early: Object.fromEntries(['dispatch', 'here', 'carry', 'engine', 'reopen', 'lift'].map((k) => [k, filed(e.ok(['add', '--under', `${s.bad}.1`, '--again', '--tag', TAG]))])) } : s;
      const before = e.json(['list', 'cards', '--column', 'ready']).cards.map((c) => c.no);
      const [out, no] = walk(e, cards);
      if (no === undefined) {
        assert.deepEqual(e.json(['list', 'cards', '--column', 'ready']).cards.map((c) => c.no).filter((x) => !before.includes(x)), [], `${way}: ${out?.all}`);
      } else assert.equal(passed(e, no), false, `${way}: ${out?.all}`);
      if (['dispatch', '--here', 'carry'].includes(way)) {
        assert.equal(out.code, 1, `${way}: ${out.all}`);
        if (state !== 'proposed') assert.match(out.all, new RegExp(`requirement ${s.bad}\\b`), way);
      }
      if (['accept', 'add with words', 'bulk add', '--from a red run', '--with another change'].includes(way)) assert.match(out.all, new RegExp(`requirement ${s.bad}\\b`), `${way}: ${named}: ${out.code} ${out.all}`);
    }
  }));
}

test('his words with a change that travels answer for the requirement that yes brings new, and the card goes in', withEnv({}, (e) => {
  e.board('a shop', ['--words', 'go']);
  const top = e.leaf('receipts print') - 1;
  const req = filed(e.ok(['add', 'refunds work', '--kind', 'requirement', '--from', String(top), '--plain', 'p.', '--c', '[see] ok']));
  const card = filed(e.ok(['add', '--under', `${req}.1`]));
  e.ok(['edit', String(top - 0 + 1), '--add-c', '[see] more', '--with', String(card)]);
  const refused = e.run(['accept', String(card), ...words]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(e.ok(['accept', String(req), String(card), ...words]), /^accepted /m);
  assert.equal(e.thing(card).column, 'ready');
}));

test('a remark that names a requirement not in force is not taken into the batch of its pull request', withEnv({}, (e) => {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.board('a shop', ['--words', 'go', '--local']);
  e.ok(['set', 'deliver', 'pr', ...words]);
  const good = e.leaf('receipts print');
  const req = filed(e.ok(['add', 'refunds work', '--kind', 'requirement', '--from', String(good - 1), '--plain', 'p.', '--c', '[see] ok']));
  const first = filed(e.ok(['add', '--under', `${good}.1`, ...words]));
  e.ok(['dispatch', String(first)]);
  const out = e.run(['add', '--under', `${req}.1`, '--kind', 'defect', '--probe', 'exit 1', '--from', 'B1', '--remark', 'https://forge.example/pull/1#r1']);
  const no = filed(out.all);
  const taken = e.run(['accept', String(no), ...words]);
  assert.equal(taken.code, 1, taken.all);
  assert.match(taken.all, new RegExp(`requirement ${req}\\b`));
  assert.equal(e.thing(no).column, 'ideas');
}));
