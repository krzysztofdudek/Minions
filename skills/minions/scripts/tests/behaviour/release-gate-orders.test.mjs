import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, makeRepo, script } from '../board.mjs';
import { answer, kept } from '../orders.mjs';

const words = ['--words', 'tak'];

// The rule, said plainly, for a requirement with one criterion and one card whose work has landed before the first act.
// While the work is in the product two things may hold the release: the criterion, as long as it is not met, and the work itself, as long as the criterion is
// not met or the card is open. His words let out what holds when he says them. They end for both when he says a word against the work, when the work lands or
// is taken back, and when its repository is released; and for the criterion also when it is met and when its text changes.
// The criterion is met by a proof given to the text as it reads, after the last refusal or revert, and, once he returned the card, to work that landed again
// or after the card was dropped. A refusal or a revert takes back the proof of the text the card was built to: an open card follows the text of its
// requirement, and a finished or dropped one keeps the text it had.
function ruled(names) {
  let now = 0;
  const s = { text: 'A', built: 'A', textAt: 0, proof: 0, proven: false, refusedAt: 0, returned: new Set(), standing: 1, landedAt: 0, finished: true, droppedAt: 0 };
  const letOut = { criterion: false, work: false };
  const open = () => !s.finished && !s.droppedAt;
  const refused = () => s.returned.has(s.text);
  const met = () => s.proven && s.proof > Math.max(s.textAt, s.refusedAt, refused() ? s.droppedAt || s.landedAt : 0) && !(refused() && open());
  const holding = () => (s.standing ? [...(met() ? [] : ['criterion']), ...(met() && !open() ? [] : ['work'])] : []);
  const says = () => (!holding().length ? 'none' : holding().every((x) => letOut[x]) ? 'over' : 'held');
  const ends = () => Object.assign(letOut, { criterion: false, work: false });
  const reads = (text) => { if (s.text !== text) { Object.assign(s, { text, textAt: now }); letOut.criterion = false; } };
  const acts = {
    words: () => { if (says() === 'held') for (const x of holding()) letOut[x] = true; },
    'the card returned': () => { if (s.built === s.text) { s.returned.add(s.text); s.refusedAt = now; } Object.assign(s, { finished: false, droppedAt: 0 }); ends(); },
    'the requirement returned': () => { s.refusedAt = now; ends(); },
    'the card dropped by him': () => { s.droppedAt = now; ends(); },
    'the card dropped by the lead': () => { s.droppedAt = now; },
    'the card brought back': () => { s.droppedAt = 0; },
    'the card put away': () => { s.droppedAt = 0; },
    'a rule of his that names the card': ends,
    'a rule of his for the board': () => {},
    'the text changed': () => reads('B'),
    'the text changed back': () => reads('A'),
    'the card landed again': () => { Object.assign(s, { finished: true, landedAt: now }); s.standing += 1; ends(); },
    'the last landing reverted': () => { if (s.finished && s.built === s.text) s.refusedAt = now; s.finished = false; s.standing -= 1; ends(); },
    'its repository released': ends,
    'another repository released': () => {},
    proven: () => { Object.assign(s, { proven: true, proof: now }); },
    'proven red': () => { Object.assign(s, { proven: false, proof: now }); },
  };
  // what the tool refuses to do has no place in an order
  const refusedNow = {
    'the card returned': () => !s.finished,
    'the requirement returned': () => !met(),
    'the card landed again': () => s.finished || !!s.droppedAt,
    'the last landing reverted': () => !s.standing,
  };
  const done = [];
  for (const name of names) {
    if (refusedNow[name]?.()) continue;
    now += 1;
    acts[name]();
    if (open()) s.built = s.text;
    done.push(name);
    if (met()) letOut.criterion = false;
  }
  return { done, says: says() };
}

const NAMES = {
  words: 'words', returned: 'the card returned', back: 'the requirement returned', his: 'the card dropped by him', lead: 'the card dropped by the lead', open: 'the card brought back',
  away: 'the card put away', rule: 'a rule of his that names the card', wide: 'a rule of his for the board', text: 'the text changed', old: 'the text changed back',
  land: 'the card landed again', revert: 'the last landing reverted', release: 'its repository released', other: 'another repository released', proven: 'proven', red: 'proven red',
};

// The board every order starts from, and each act as the command of the tool that does it. repo: the name of the repository the work is in, null for the
// one the record lies in. by: what proves the criterion, a look or a named test.
function built(e, { repo, by }) {
  const run = by === 'run';
  e.board('a shop', run ? e.passing() : ['--check', 'fast=node -e 0']);
  const api = makeRepo(path.join(e.base, 'code', 'api'));
  // once another repository is named, a check of the record's own is run only at its gate
  if (!run) e.ok(['repo', 'add', 'api', api]);
  const dir = repo ? api : e.dir;
  const flags = repo ? ['--repo', repo] : [];
  const says = (word) => script(e, 'passed tests.mjs', `process.stdout.write('${word} invoices add up: A\\n${word} B\\n');\n`);
  const req = String(e.leaf('invoices add up', `[${by}] A`, flags));
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.ok(['engine', 'off', ...words]);
  const card = e.ok(['add', '--under', `${req}.1`, ...flags, ...words]).match(/^(\d+) /m)[1];
  let files = 0;
  let last = null;
  const land = () => {
    if (run) says('passed');
    const start = git(dir, 'rev-parse', 'HEAD');
    commitFile(dir, `work ${++files}.txt`, 'work\n', `work ${files}`);
    last = e.ok(['land', '--here', card, '--since', start]).match(/B\d+/)[0];
  };
  const release = (name) => {
    fs.writeFileSync(path.join(name ? api : e.dir, 'CHANGELOG.md'), '# Changelog\n');
    e.ok(['release', `1.0.${++files}`, ...(name ? ['--repo', name] : []), '--write', ...words]);
  };
  const result = (word) => {
    says(word);
    commitFile(e.dir, `state ${++files}.txt`, 'state\n', `state ${files}`);
    e.run(['run', 'fast']);
  };
  const reword = (text) => {
    e.ok(['edit', req, '--replace-c', `[${by}] ${text}`, ...words]);
    if (run) e.ok(['probe', req, '--test', text === 'A' ? 'invoices add up: A' : 'B', '--criterion', '1', '--why', 'the same words']);
  };
  land();
  if (run) result('failed');
  return {
    req,
    acts: {
      [NAMES.words]: () => e.run(['gate', '--over', ...words]),
      [NAMES.proven]: () => (run ? result('passed') : e.ok(['see', req, '--note', 'looked', '--by', 'tester'])),
      [NAMES.back]: () => e.ok(['return', req, '--words', 'this is not what I want']),
      [NAMES.his]: () => e.ok(['drop', card, '--words', 'I do not want this']),
      [NAMES.open]: () => e.ok(['reopen', card, '--why', 'needed']),
      [NAMES.away]: () => e.ok(['defer', card, '--why', 'later']),
      [NAMES.lead]: () => e.ok(['drop', card, '--why', 'not needed']),
      [NAMES.rule]: () => e.ok(['decide', 'The total is always round.', '--scope', `card:${card}`, ...words]),
      [NAMES.wide]: () => e.ok(['decide', 'Everything is in English.', '--scope', 'all', ...words]),
      [NAMES.text]: () => reword('B'),
      [NAMES.old]: () => reword('A'),
      [NAMES.release]: () => release(repo),
      [NAMES.returned]: () => e.ok(['return', card, '--words', 'not this']),
      [NAMES.land]: land,
      [NAMES.revert]: () => e.ok(['revert', last, '--why', 'not this way', ...words]),
      ...(run ? { [NAMES.red]: () => result('failed') } : { [NAMES.other]: () => release(repo ? null : 'api') }),
    },
  };
}

// numbers that look drawn at random and are the same each time
function drawn(seed) {
  let x = seed;
  return (below) => {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    return (x >>> 16) % below;
  };
}

const KINDS = [{ repo: null, by: 'see' }, { repo: 'api', by: 'see' }, { repo: null, by: 'run' }];

for (const kind of KINDS) {
  test(`in every order of two and of three acts, and in longer ones drawn at random, his words cover a gap as the rule says: work in ${kind.repo ? 'a named repository' : 'the repository of the record'}, proven by a ${kind.by === 'run' ? 'named test' : 'look'}`, withEnv({}, (e) => {
    const { acts } = built(e, kind);
    const made = kept(e);
    const names = [];
    // done in an order the tool takes: a card is brought back before it is put away or returned, and lands again after it was returned
    for (const [name, done] of Object.entries(acts)) {
      if (name === NAMES.returned) acts[NAMES.open]();
      made.act(name, done, { speaks: name === NAMES.words, only: (x) => x.do !== 'run' || (kind.by === 'run' && [NAMES.proven, NAMES.red].includes(name)) });
      names.push(name);
    }
    const wrong = [];
    let asked = 0;
    const ask = (at, order) => {
      asked += 1;
      const expected = ruled(order).says;
      const got = answer(at.board);
      if (got !== expected) wrong.push(`${order.join(', ')}: ${got}, and the rule says ${expected}`);
    };
    const further = (at, order, left) => {
      for (const name of names) {
        const longer = [...order, name];
        if (ruled(longer).done.length < longer.length) continue;
        const then = made.next(at, name);
        ask(then, longer);
        if (left > 1) further(then, longer, left - 1);
      }
    };
    further(made.start(), [], 3);
    const draw = drawn(7);
    for (let i = 0; i < 800; i++) {
      let at = made.start();
      const { done } = ruled([...Array(5 + draw(5))].map(() => names[draw(names.length)]));
      for (const name of done) at = made.next(at, name);
      ask(at, done);
    }
    assert.ok(asked > 1500, `${asked} orders`);
    assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} of ${asked} orders`);
  }));
}

function says(e, req) {
  const out = e.run(['gate']).all;
  if (/^not ready: .*(built and not proven|partly landed)/m.test(out)) return 'held';
  return new RegExp(`released over by .* requirement ${req} `).test(out) ? 'over' : 'none';
}

for (const [kind, ...order] of [
  [KINDS[0], NAMES.words, NAMES.his, NAMES.open],
  [KINDS[0], NAMES.words, NAMES.proven, NAMES.back, NAMES.words, NAMES.away],
  [KINDS[0], NAMES.returned, NAMES.words, NAMES.lead, NAMES.proven, NAMES.open],
  [KINDS[0], NAMES.words, NAMES.other, NAMES.lead],
  [KINDS[1], NAMES.words, NAMES.release],
  [KINDS[1], NAMES.words, NAMES.other],
  [KINDS[1], NAMES.words, NAMES.release, NAMES.words, NAMES.his, NAMES.away],
  [KINDS[2], NAMES.words, NAMES.proven, NAMES.red],
]) {
  const { done, says: expected } = ruled(order);
  test(`the gate itself after ${order.join(', then ')}, in ${kind.repo ? 'a named repository' : 'the repository of the record'}: ${expected}`, withEnv({}, (e) => {
    assert.deepEqual(done, order);
    const { req, acts } = built(e, kind);
    for (const name of order) acts[name]();
    assert.equal(says(e, req), expected);
  }));
}
