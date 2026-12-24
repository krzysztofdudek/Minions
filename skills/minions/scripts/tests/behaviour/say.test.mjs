import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git } from '../board.mjs';
import { ENV, PRESENT } from '../sync-kit.mjs';
import { AT, PERSON, asked, boardOn, callOf, rulesOf, say, shared, told } from '../Say kit.mjs';

const column = (m, no) => m.json(['show', String(no)]).column;
const done = (q, pick, at = AT) => ({ person: PERSON, at, print: q.print, pick, words: null, files: [], signed: null, read: null, refused: null, taken: null, used: null, ends: true });

test('say records the option picked with who picked it and when, makes the rule, frees the card and does what the option does, and the same call again gives back the answer that stands and records nothing more', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  const first = say(m, q, 1);
  assert.deepEqual({ ...first, said: { ...first.said, done: null } }, { exit: 0, said: { ...done(q, 1), done: null } });
  assert.match(first.said.done, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(column(m, q.slow), 'dropped');
  assert.deepEqual(m.json(['owner']).waits, []);
  const rules = rulesOf(m, q);
  assert.equal(rules.length, 1);
  assert.match(rules[0].text, /Answer from Anna Nowak: Leave them out$/);
  assert.match(m.ok(['next']), new RegExp(`\\b${q.page}\\b`));

  for (const [pick, who] of [[1], [2, { person: 'Jan Kos' }]]) {
    let again;
    assert.equal(e.wrote(() => { again = say(m, q, pick, who); }), false);
    assert.match(again.said.taken, /^\d{4}-\d\d-\d\dT/, 'next has told it to whoever leads the board');
    assert.deepEqual([again.exit, again.code, { ...again.said, taken: null }], [1, 'answered', first.said]);
  }
}));

test('say without a person and a moment takes the git name of the clone and the moment of the write', withEnv({ git: true }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  const r = told(m.run(['say', q.item, '--print', q.print, '--pick', '2', '--json']));
  assert.deepEqual([r.exit, r.said.person, r.said.at, r.said.pick], [0, git(e.dir, 'config', 'user.name'), r.said.done, 2]);
  assert.notEqual(column(m, q.slow), 'dropped');
}));

test('say tells an answer given otherwise, a wording that changed, a question that is gone and a wrong call apart, on standard output, and records nothing', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const refused = (args) => {
    let r;
    assert.equal(e.wrote(() => { r = told(m.run(args)); }), false, args.join(' '));
    assert.ok(r.exit > 0 && r.why, args.join(' '));
    return r;
  };
  const q = asked(m);
  const base = ['say', q.item, '--print', q.print, '--json'];
  const who = ['--person', PERSON, '--at', AT];
  for (const args of [
    [...base, '--pick', '9'], [...base, '--pick', 'x'], [...base], [...base, '--words', '?!'], [...base, '--pick', '1', '--words', ''], [...base, '--pick', '9', '--words', 'and so on'], [...base, '--pick', '1', '--file', 'a.png'],
    [...base, '--pick', '1', '--signed', 'a.json'], [...base, '--pick', '1', '--person', PERSON], [...base, '--pick', '1', '--at', AT], [...base, '--pick', '1', '--person', PERSON, '--at', '2999-01-01T10:00:00Z'],
    [...base, '--pick', '1', '--person', PERSON, '--at', 'today'], ['say', q.item, '--pick', '1', '--json'], ['say', 'Q99', ...base.slice(2), '--pick', '1'], ['say', String(q.slow), ...base.slice(2), '--pick', '1'], [...base, '--pick'],
  ]) assert.deepEqual([refused(args).code, refused(args).said], ['bad-call', null], args.join(' '));

  const two = m.run(['say', q.item, 'Q2', '--pick', '1', '--json']);
  assert.deepEqual([told(two).code, two.err.match(/^try: minions (.*)$/m)?.[1]], ['bad-call', `say ${q.item} Q2 --pick 1 --json`], 'a person reads the refusal of any command beside it');

  m.ok(['edit', String(q.slow), '--title', 'the slow part, in one go', '--words', 'w']);
  const now = m.json(['owner']).waits[0];
  const changed = refused([...base, '--pick', '1', ...who]);
  assert.deepEqual([changed.code, changed.said, changed.waits], ['changed', null, now]);

  m.ok(['answer', q.item, '--pick', '2', '--words', 'keep them all']);
  const other = refused(callOf({ ...q, print: now.print }, 1));
  assert.deepEqual([other.code, other.said.pick, other.said.words, other.said.print], ['answered', 2, 'keep them all', now.print]);
  assert.deepEqual(['code', 'said', 'instead'].map((k) => refused(callOf(q, 1))[k]), ['gone', null, null]);

  const next = asked(m, 'Should the mail leave out old orders?');
  m.ok(['withdraw', next.item, '--why', 'nobody asks any more', '--words', 'never mind']);
  const gone = refused(callOf(next, 1));
  assert.deepEqual([gone.code, gone.said, gone.instead], ['gone', null, null]);
  assert.match(gone.why, /nobody asks any more/);
  fs.renameSync(path.join(e.dir, '.minions'), path.join(e.dir, 'elsewhere'));
  assert.equal(told(m.run(callOf(q, 1))).code, 'stopped');
}));

test('an option whose act the board refuses keeps the answer and its rule, and say tells what was refused', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  m.ok(['drop', String(q.slow), '--why', 'not needed', '--words', 'drop it']);
  const { print } = m.json(['owner']).waits[0];
  const r = say(m, { ...q, print }, 1);
  assert.deepEqual([r.exit, r.said.pick, r.said.done], [0, 1, null], JSON.stringify(r));
  assert.match(r.said.refused, /dropped already/);
  assert.equal(rulesOf(m, q).length, 1);
}));

test('say ends in one line of JSON also when the record cannot be written, with nothing recorded', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  const inTheWay = path.join(e.dir, '.minions', 'local', 'drafted');
  fs.rmSync(inTheWay, { force: true });
  fs.mkdirSync(inTheWay);
  const r = say(m, q, 1);
  assert.deepEqual([r.exit > 0, r.code, r.said], [true, 'stopped', null]);
  fs.rmdirSync(inTheWay);
  assert.deepEqual(rulesOf(m, q), []);
  assert.equal(say(m, q, 1).exit, 0);
}));

test('an answer through say on a shared board is on the remote when it is done, and one given while the remote is away or takes nothing is recorded nowhere', withEnv({ git: false }, (e) => {
  const { one, two, origin, q } = shared(e);
  fs.renameSync(origin, `${origin}.away`);
  let r;
  assert.equal(e.wrote(() => { r = say(two, q, 1); }), false);
  assert.deepEqual([r.exit > 0, r.code, r.said], [true, 'no-network', null]);
  assert.equal(two.json(['owner']).waits.length, 1);
  fs.renameSync(`${origin}.away`, origin);

  // the words that share a board of the new form are the leave to push, so there it cannot be taken back
  if (!PRESENT) {
    one.ok(['set', 'sync.push', 'false', '--words', 'not now']);
    one.ok(['sync']);
    assert.equal(say(one, q, 1).code, 'stopped');
    assert.equal(one.json(['owner']).waits.length, 1);
    one.ok(['set', 'sync.push', 'true', '--words', 'push again']);
    one.ok(['sync']);
  }

  const said = say(two, q, 1);
  assert.equal(said.exit, 0);
  assert.deepEqual(say(one, q, 2), { exit: 1, code: 'answered', said: said.said, why: 'Q1 has an answer already' });
  for (const m of [one, two]) {
    assert.equal(rulesOf(m, q).length, 1);
    assert.equal(column(m, q.slow), 'dropped');
  }
  fs.renameSync(origin, `${origin}.away`);
  assert.equal(say(one, q, 1).code, 'answered', 'what lies here is told also without the remote');
}));

test('where the record names who answered, show, next and the lead are told that name and moment, and without one they are told as before', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  m.ok(['watch', 'thread', 'thread-lead']);
  assert.equal(say(m, q, 1).exit, 0);
  assert.match(m.ok(['show', 'Q1']), new RegExp(`^answered by ${PERSON} at ${AT}: option 1 "Leave them out"$`, 'm'));
  assert.match(m.ok(['next']), new RegExp(`Q1 was answered by ${PERSON}, and the lead has not taken`));
  const other = asked(m, 'Should the mail leave out old orders?');
  m.ok(['answer', 'Q2', '--pick', '1', '--words', 'leave them']);
  assert.match(m.ok(['show', 'Q2']), /^answered by owner \("leave them"\): /m);
  assert.match(m.ok(['next']), /Q2 was answered, and the lead has not taken/);
}));

test('show of a question passed back from the one the owner answered prints the text of the answer, not an option of its own', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const card = e.matter('wash the van');
  m.ok(['ask', 'Which soap?', '--to', 'lead', '--blocks', String(card), '--option', 'green', '--option', 'blue']);
  m.ok(['ask', 'Which soap shall it be?', '--to', 'lead', '--blocks', String(card)]);
  const q = asked(m);
  m.ok(['answer', 'Q1', `asked the owner: ${q.item}`]);
  m.ok(['answer', 'Q2', `asked the owner: ${q.item}`]);
  // what waits on the passed questions is shown with this one, so its print is read again
  const { print } = m.json(['owner']).waits.find((w) => w.item === q.item);
  assert.equal(say(m, { ...q, print }, 2).exit, 0);
  for (const passed of ['Q1', 'Q2']) assert.match(m.ok(['show', passed]), new RegExp(`^answered by ${PERSON} at ${AT}: Keep them$`, 'm'));
  assert.match(m.ok(['show', q.item]), /: option 2 "Keep them"$/m);
}));

test('an answer this clone holds is told whatever keeps the shared record from travelling: no remote any more, or another sync that holds the line', withEnv({ git: false }, (e) => {
  const { one, clones, origin, q } = shared(e);
  const lock = path.join(one.dir, '.minions', 'local', 'sync.lock');
  const kept = {
    'no remote': (call) => {
      git(clones.one, 'remote', 'remove', 'origin');
      const r = call();
      git(clones.one, 'remote', 'add', 'origin', origin);
      return r;
    },
    // on the new form two commands of one computer meet only when they move the line, and git tells them apart there
    ...(PRESENT ? {} : { 'another sync': (call) => {
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, 'owner'), `${process.pid}\n${AT}\nother\n`);
      const r = call({ MINIONS_SYNC_WITHIN: '0.01' });
      fs.rmSync(lock, { recursive: true });
      return r;
    } }),
  };
  const call = (env) => told(e.run(callOf(q, 1), { cwd: one.dir, env: { ...ENV, ...env } }));
  assert.deepEqual(Object.values(kept).map((hold) => hold(call)).map((r) => [r.code, r.said]), [['stopped', null], ['no-network', null]].slice(0, Object.keys(kept).length));
  const first = say(one, q, 1);
  assert.equal(first.exit, 0);
  for (const [what, hold] of Object.entries(kept)) {
    let r;
    assert.equal(e.wrote(() => { r = hold(call); }), false, what);
    assert.deepEqual([r.exit, r.code, r.said], [1, 'answered', first.said], what);
  }
}));
