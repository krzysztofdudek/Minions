import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile } from './helpers.mjs';
import { lengthenRecord } from './Long record kit.mjs';
import { readEvents } from '../lib/store.mjs';
import { Board, fold } from '../lib/state.mjs';
import { namedOutcomes } from '../lib/outcomes.mjs';
import { holdsCommit, anyBetween } from '../lib/git.mjs';

const movesTree = (e) => e.do === 'card.add' || (e.do === 'card.edit' && !!e.set && 'from_cards' in e.set) || (e.do === 'tag' && 'parent' in e);
const bringsRule = (e) => e.do === 'decision' || (e.do === 'question' && !!e.default);

// stands in for a method of the board while fn runs
function instead(name, make, fn) {
  const own = Board.prototype[name];
  Board.prototype[name] = make(own);
  try {
    return fn();
  } finally {
    Board.prototype[name] = own;
  }
}

// the same record read with nothing kept between two questions about the tree, and what each batch is built under gathered rule by rule
function readPlainly(events) {
  return instead('treeNow', () => function () { return this.growTree(); }, () => {
    const b = new Board();
    const built = new Map();
    for (const e of events) {
      b.apply(e);
      if (!bringsRule(e)) continue;
      for (const x of b.batches.values()) {
        if (!x.built || (x.state !== 'open' && x.state !== 'back')) continue;
        if (!built.has(x.id)) built.set(x.id, { decisions: new Set(), defaults: new Set() });
        const cards = b.cardsOf(x.active);
        const { boundaries, rules } = b.decisionsFor('worker', cards, e.at);
        for (const d of [...boundaries, ...rules]) built.get(x.id).decisions.add(d.id);
        for (const q of b.defaultsFor(cards)) built.get(x.id).defaults.add(q.id);
      }
    }
    return { b, built };
  });
}

test('reading a long record works out the order of the requirement tree at most once for each event that changes the tree, and builds the same state', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  // the plain reading below settles no card's repository
  e.ok(['set', 'product', 'none']);
  lengthenRecord(e.dir, 100000, { tree: true });
  const events = readEvents(e.dir);
  let grown = 0;
  let asked = 0;
  const walked = new Map();
  const b = instead('growTree', (own) => function () { grown++; return own.call(this); }, () =>
    instead('lineage', (own) => function (card) { asked++; return own.call(this, card); }, () =>
      instead('lineOf', (own) => function (card) {
        const key = `${grown} ${card.id}`;
        walked.set(key, (walked.get(key) ?? 0) + 1);
        return own.call(this, card);
      }, () => fold(events))));
  const moves = events.filter(movesTree).length;
  assert.ok(moves > 1000 && grown > 1000, `the record moves the tree ${moves} times, and it was worked out ${grown} times`);
  assert.ok(grown <= moves, `the tree was worked out ${grown} times for ${moves} events that change it`);
  assert.equal(Math.max(...walked.values()), 1, 'the place of a card was worked out twice in one tree');
  assert.ok(asked > walked.size, `the places were asked for ${asked} times and worked out ${walked.size} times`);

  const plain = readPlainly(events);
  let held = 0;
  for (const x of b.batches.values()) {
    const want = plain.built.get(x.id) ?? { decisions: new Set(), defaults: new Set() };
    assert.deepEqual(x.built, { decisions: [...want.decisions], defaults: [...want.defaults] }, `what batch ${x.no} is built under`);
    held += x.built.decisions.length;
  }
  assert.ok(held > 1000, `the batches are built under ${held} rules`);
  for (const part of ['cards', 'batches', 'decisions', 'questions', 'series', 'nos', 'dups']) assert.deepEqual(b[part], plain.b[part], part);
}));

test('the outcome of a named test is the worst of the recorded tests whose whole name or last part it is', () => {
  const tests = [
    { name: 'board > pin', outcome: 'passed' }, { name: 'list > pin', outcome: 'skipped' }, { name: 'pin', outcome: 'passed' },
    { name: 'a > b > c', outcome: 'passed' }, { name: 'x > c', outcome: 'failed' }, { name: 'c', outcome: 'passed' }, { name: 'a > > d', outcome: 'passed' },
  ];
  const plainly = (name) => {
    const hits = tests.filter((t) => t.name === name || t.name.endsWith(` > ${name}`)).map((t) => t.outcome);
    return !hits.length ? 'missing' : hits.includes('failed') ? 'failed' : hits.every((o) => o === 'passed') ? 'passed' : 'skipped';
  };
  const names = ['pin', 'board > pin', 'c', 'b > c', 'a > b > c', 'd', '> d', 'a', 'in', 'b'];
  assert.deepEqual(namedOutcomes({ tests }, names), names.map((name) => ({ name, outcome: plainly(name) })));
  assert.deepEqual(namedOutcomes({ tests }, ['pin', 'c', 'b > c', 'in']).map((x) => x.outcome), ['skipped', 'failed', 'passed', 'missing']);
});

test('whether one commit holds another, and whether a stretch of history holds one of some commits, reads as git says it', withEnv({}, (e) => {
  const { dir } = e;
  const main = git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  for (let i = 0; i < 3; i++) commitFile(dir, `a${i}.txt`, `${i}`);
  git(dir, 'checkout', '-q', '-b', 'side', 'HEAD~2');
  for (let i = 0; i < 2; i++) commitFile(dir, `b${i}.txt`, `${i}`);
  git(dir, 'checkout', '-q', main);
  git(dir, 'merge', '-q', '--no-ff', '-m', 'merge the side', 'side');
  commitFile(dir, 'c.txt', 'c');
  git(dir, 'checkout', '-q', '-b', 'apart', 'HEAD~2');
  commitFile(dir, 'd.txt', 'd');
  git(dir, 'checkout', '-q', main);
  const list = (...args) => git(dir, 'rev-list', ...args).split('\n').filter(Boolean);
  const all = list('--all');
  assert.ok(all.length >= 8);
  const behind = new Map(all.map((c) => [c, new Set(list(c))]));
  for (const from of all) {
    for (const to of all) {
      assert.equal(holdsCommit(dir, from, to, main), behind.get(to).has(from), `${to} holds ${from}`);
      const between = new Set(list(to, `^${from}`));
      for (const c of all) assert.equal(anyBetween(dir, from, to, new Set([c]), main), between.has(c), `${from}..${to} holds ${c}`);
    }
  }
  const none = 'e'.repeat(40);
  assert.equal(holdsCommit(dir, none, all[0], main), false);
  assert.equal(holdsCommit(dir, all[0], none, main), false);
  assert.equal(anyBetween(dir, all[0], none, new Set(all), main), null);
  commitFile(dir, 'e.txt', 'e');
  const later = git(dir, 'rev-parse', 'HEAD').trim();
  assert.equal(holdsCommit(dir, all.at(-1), later, main), true, 'a commit made after the history was read');
}));
