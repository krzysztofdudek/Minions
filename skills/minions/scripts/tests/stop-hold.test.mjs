import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { HEAD, setup, tick, of, settle, matters } from './engine-kit.mjs';

const ASKS = `${HEAD}const inbox = path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json');
fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'stuck', note: 'the board refuses the proof of this card: which proof counts?' } } }));
m('report', label);
`;

const ASKS_TWICE = `${HEAD}const stops = path.join(process.env.MINIONS_ROOT, '..', 'stops-' + label);
const n = fs.existsSync(stops) ? Number(fs.readFileSync(stops, 'utf8')) : 0;
fs.writeFileSync('work-' + n + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + n);
if (n < 2) {
  fs.writeFileSync(stops, String(n + 1));
  const note = ['which database, postgres or sqlite?', 'which index, by name or by id?'][n];
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note } } }));
  m('report', label);
} else m('report', label, '--done', 'all', '--note', 'the menu works');
`;

const REFUSED = `${HEAD}const r = m('report', label, '--done', 'all', '--note', 'the menu works');
if (/still fails/.test(r.stdout + r.stderr)) {
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'the board refuses the proof of this card: its check cannot pass, which proof counts?' } } }));
  m('report', label);
}
`;

const workers = (e) => of(e, 'agent.start').filter((a) => a.role === 'worker').length;
const answerAll = (e) => {
  const answered = new Set(of(e, 'answer').map((x) => x.question));
  for (const q of of(e, 'question').filter((x) => !answered.has(x.id) && x.to === 'lead')) e.ok(['answer', `Q${q.no}`, 'the recorded red counts']);
};
const rounds = async (e, n) => {
  for (let i = 0; i < n; i++) {
    tick(e);
    await settle(e);
    answerAll(e);
  }
};

test("A worker's stuck report, also a second one on another question, reaches the lead thread and puts no question to the owner", withEnv({}, async (e) => {
  setup(e, { worker: ASKS_TWICE });
  e.ok(['add', '--tag', 'feature:work', 'the menu', '--c', 'works', '--area', 'ui', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.deepEqual(of(e, 'question').map((q) => q.to), ['lead']);
  assert.match(matters(e).find((m) => m.kind === 'stuck').line, /^Q1 to the lead, from worker w1 of B1 stopped on card 1: "which database/);
  e.ok(['answer', 'Q1', 'postgres']);
  tick(e);
  await settle(e);
  assert.deepEqual(of(e, 'question').map((q) => q.to), ['lead', 'lead'], 'the second stop went to the lead too');
  assert.match(matters(e).find((m) => m.kind === 'stuck').line, /^Q2 to the lead, from worker w1 of B1 stopped on card 1: "which index/, 'the lead sees the second stop');
  assert.equal(e.json(['show', '1']).blocked, true, 'the lead holds it until it answers, as after the first stop');
  e.ok(['answer', 'Q2', 'by id']);
  tick(e);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.deepEqual(of(e, 'question').map((q) => q.to), ['lead', 'lead'], 'no question went to the owner');
}));

test("a card whose worker stops again on the same question goes to the lead each time, and only a question of the owner's holds it", withEnv({}, async (e) => {
  setup(e, { worker: ASKS });
  e.ok(['add', '--tag', 'feature:work', 'the menu', '--c', 'works', '--area', 'ui', '--words', 'w']);
  await rounds(e, 3);
  const stops = of(e, 'question');
  assert.ok(stops.length >= 2, 'the work went on after each answer');
  assert.ok(stops.every((q) => q.to === 'lead'), 'no stop went to the owner');
  assert.doesNotMatch(e.ok(['next']), /waits for something new on card 1/, 'no stop holds the card');
  assert.equal(e.json(['show', '1']).blocked, false, 'the lead answered every stop, so nothing holds it');
  const out = e.ok(['ask', 'Which proof counts for the menu?', '--context', 'Its worker stopped again and again on it.', '--option', 'the recorded red => the work goes on', '--option', 'none => it waits', '--recommend', '1', '--because', 'it is recorded', '--blocks', '1']);
  const q = out.match(/^Q(\d+) asked/m)[1];
  const before = workers(e);
  tick(e);
  await settle(e);
  assert.equal(workers(e), before, 'his question holds it: no worker starts');
  e.ok(['answer', `Q${q}`, '--pick', '1', '--words', 'the recorded red']);
  tick(e);
  await settle(e);
  assert.equal(workers(e), before + 1, 'his answer lets the work go on');
}));

test('after the owner accepts the proof the card lands, and no worker asks about it again', withEnv({}, async (e) => {
  setup(e, { worker: REFUSED });
  e.ok(['add', '--tag', 'feature:work', 'the menu', '--c', 'works', '--area', 'ui', '--probe', 'node -e "process.exit(1)"', '--words', 'w']);
  await rounds(e, 4);
  const before = workers(e);
  assert.ok(before >= 2, 'each stop went to the lead, and the work went on after each answer');
  const out = e.ok(['ask', 'Accept the menu without the check it cannot pass?', '--context', 'The check can never pass, so the work cannot show it is red before and green after.', '--option', 'accept it => the check is retired and the work lands', '--option', 'keep it out => the menu waits', '--recommend', '1', '--because', 'the check is broken', '--blocks', '1', '--act', '1 retire P1']);
  const q = out.match(/^Q(\d+) asked/m)[1];
  tick(e);
  await settle(e);
  assert.equal(workers(e), before, 'his question holds the card: no worker starts');
  e.ok(['answer', `Q${q}`, '--pick', '1', '--words', 'accept it']);
  const asked = of(e, 'question').length;
  for (let i = 0; i < 4 && !of(e, 'batch.land').length; i++) {
    tick(e);
    await settle(e);
  }
  assert.equal(of(e, 'batch.land').length, 1, 'the card landed');
  assert.match(e.ok(['show', '1']), /\bdone\b/);
  assert.equal(of(e, 'question').length, asked, 'no worker asked again');
  assert.equal(workers(e), before + 1);
}));
