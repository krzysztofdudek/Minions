import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { HEAD, setup, tick, of, settle } from './engine-kit.mjs';

const ASKS = `${HEAD}const inbox = path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json');
fs.writeFileSync(inbox, JSON.stringify({ cards: { 1: { state: 'stuck', note: 'the board refuses the proof of this card: which proof counts?' } } }));
m('report', label);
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

test('a card whose worker stopped twice on a question gets no third worker, whatever the lead answers, and shows it waits for something new on it: the owner\'s word or a change of its criteria', withEnv({}, async (e) => {
  setup(e, { worker: ASKS });
  e.ok(['add', '--tag', 'feature:work', 'the menu', '--c', 'works', '--area', 'ui', '--words', 'w']);
  await rounds(e, 4);
  assert.equal(workers(e), 2, 'the second stop holds the card');
  assert.equal(of(e, 'question').length, 2);
  assert.match(e.ok(['next']), /^\d+\. B1 waits for something new on card 1: it stopped on the same question again \(Q1 Q2\), and it waits until the owner speaks about it or its criteria or why change; its worker continues in the same checkout once it comes → minions edit 1 --add-c "<what the stops lacked>"$/m);
  assert.match(e.ok(['show', '1']), /^held by: nobody since \S+: it waits for something new on card 1: it stopped on the same question again \(Q1 Q2\), and it stays out of work until the owner speaks about it or its criteria or why change$/m);
  const [w] = e.json(['health', 'waits']).items.filter((x) => x.kind === 'stopped');
  assert.match(w.text, /^card 1 stopped 2 times on a question \(Q1 Q2\): it stays out of work until the owner speaks about it or its criteria or why change, and has waited for .* → minions edit 1 --add-c "<what the stops lacked>"$/);
  e.ok(['decide', 'any proof counts', '--scope', 'worker', '--scope', 'area:ui']);
  await rounds(e, 2);
  assert.equal(workers(e), 2, 'a rule of the lead does not free it');
  const out = e.ok(['ask', 'Which proof counts for the menu?', '--context', 'Its worker stopped twice on it.', '--option', 'the recorded red => the work goes on', '--option', 'none => it waits', '--recommend', '1', '--because', 'it is recorded', '--blocks', '1']);
  const q = out.match(/^Q(\d+) asked/m)[1];
  assert.equal(e.json(['health', 'waits']).items.filter((x) => x.kind === 'stopped').length, 0, 'his question holds it now');
  e.ok(['answer', `Q${q}`, '--pick', '1', '--words', 'the recorded red']);
  tick(e);
  await settle(e);
  assert.equal(workers(e), 3, 'his answer lets the work go on');
}));

test('after the owner accepts the proof the card lands, and no worker asks about it again', withEnv({}, async (e) => {
  setup(e, { worker: REFUSED });
  e.ok(['add', '--tag', 'feature:work', 'the menu', '--c', 'works', '--area', 'ui', '--probe', 'node -e "process.exit(1)"', '--words', 'w']);
  await rounds(e, 4);
  assert.equal(workers(e), 2, 'held after its second stop');
  const out = e.ok(['ask', 'Accept the menu without the check it cannot pass?', '--context', 'The check can never pass, so the work cannot show it is red before and green after.', '--option', 'accept it => the check is retired and the work lands', '--option', 'keep it out => the menu waits', '--recommend', '1', '--because', 'the check is broken', '--blocks', '1', '--act', '1 retire P1']);
  const q = out.match(/^Q(\d+) asked/m)[1];
  e.ok(['answer', `Q${q}`, '--pick', '1', '--words', 'accept it']);
  const asked = of(e, 'question').length;
  for (let i = 0; i < 4 && !of(e, 'batch.land').length; i++) {
    tick(e);
    await settle(e);
  }
  assert.equal(of(e, 'batch.land').length, 1, 'the card landed');
  assert.match(e.ok(['show', '1']), /\bdone\b/);
  assert.equal(of(e, 'question').length, asked, 'no worker asked again');
  assert.equal(workers(e), 3);
}));
