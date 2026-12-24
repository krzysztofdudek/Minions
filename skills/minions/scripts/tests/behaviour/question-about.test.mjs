import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';

const SENTENCE = 'go on with what you recommend';
const KEPT = 'keep the old form';
const OTHER = 'take the new form';

const work = (e, title, flags = []) => e.matter(title, ['--c', '[see] ok', ...flags]);
const list = (nos) => nos.join(',');
const blocked = (e, no) => !!e.thing(no).blocked;
const questionNo = (out) => out.match(/^Q(\d+) asked/m)[1];
const batchNo = (out) => out.match(/^B(\d+) open/m)[1];
const dispatched = (e, no) => batchNo(e.ok(['dispatch', String(no)]));
const briefOf = (e, no) => e.ok(['brief', `B${dispatched(e, no)}`]);
const stateOf = (e, batch) => e.thing(`B${batch}`).state;

let made = 0;
// what a question is about: its cards, the flags that name them, and a card that comes under the same tag or reference later
const SUBJECTS = {
  'a card': (e) => {
    const a = work(e, `card ${++made}`);
    return { cards: [a], flags: ['--blocks', String(a)] };
  },
  'several cards': (e) => {
    const both = [work(e, `card ${++made}`), work(e, `card ${++made}`)];
    return { cards: both, flags: ['--blocks', list(both)] };
  },
  'a card another one came from': (e) => {
    const a = work(e, `card ${++made}`);
    return { cards: [a, work(e, `cut from it ${made}`, ['--from', String(a)])], flags: ['--blocks', String(a)], later: ['--from', String(a)] };
  },
  'a tag': (e) => {
    const tag = `line${++made}`;
    return { cards: [work(e, `card ${made}`, ['--tag', tag])], flags: ['--blocks', `tag:${tag}`], later: ['--tag', tag] };
  },
  'a reference': (e) => {
    const ref = `jira:A-${++made}`;
    return { cards: [work(e, `card ${made}`, ['--ref', ref])], flags: ['--blocks', ref], later: ['--ref', ref] };
  },
  'a card and a tag': (e) => {
    const tag = `line${++made}`;
    const a = work(e, `the named card ${made}`);
    return { cards: [a, work(e, `the tagged card ${made}`, ['--tag', tag])], flags: ['--blocks', `${a} tag:${tag}`], later: ['--tag', tag] };
  },
  nothing: () => ({ cards: [], flags: ['--nothing-waits'] }),
};

const TO = {
  owner: { ask: ['--scope', 'once'], answer: (words = 'as I said') => ['--words', words] },
  lead: { ask: ['--to', 'lead'], answer: () => [] },
  outside: { ask: ['--to', 'outside', '--who', 'the bank'], answer: () => ['--who', 'the bank'] },
};

const options = (to) => (to === 'owner'
  ? ['--context', 'Two forms are possible.', '--option', `${KEPT} => nothing changes`, '--option', `${OTHER} => the page changes`, '--recommend', '1', '--because', 'it is known']
  : ['--option', KEPT, '--option', OTHER]);

// asked straight, or asked to the lead and passed on by it to the owner, who is asked about no card
function asked(e, subject, to, { goesOn = false, passed = false } = {}) {
  const about = goesOn ? [...subject.flags.filter((f) => f !== '--nothing-waits'), '--meanwhile', '1', '--allowed-by', SENTENCE] : subject.flags;
  if (!passed) return questionNo(e.ok(['ask', 'Which form?', ...TO[to].ask, ...options(to), ...about]));
  const first = questionNo(e.ok(['ask', 'Which form?', ...TO.lead.ask, ...options('lead'), ...about]));
  const second = questionNo(e.ok(['ask', 'Which form should the page take?', ...TO.owner.ask, ...options('owner'), '--nothing-waits']));
  e.ok(['answer', `Q${first}`, `asked the owner: Q${second}`, ...(goesOn ? ['--same-as', '1'] : [])]);
  return second;
}

const ENDS = {
  'an option': { answer: (to) => (to === 'owner' ? ['--pick', '2'] : [OTHER]), says: OTHER },
  'his own words': { answer: (to) => (to === 'owner' ? ['--read', 'rule'] : ['a third form']), words: 'a third form', says: 'a third form' },
};
const AFTER_DEFAULT = {
  'the option the work went on with': { answer: () => ['--pick', '1'], says: KEPT, back: false },
  'another option': { answer: () => ['--pick', '2'], says: OTHER, back: true },
  'none of these': { answer: (to) => [...(to === 'owner' ? ['--read', 'rule'] : ['a third form']), '--pick', 'none'], words: 'a third form', says: 'a third form', back: true },
};

function heldCase(e, name, to, passed, end) {
  const where = `${name}, to ${to}${passed ? ' through the lead' : ''}, ended by ${end}`;
  const subject = SUBJECTS[name](e);
  const free = work(e, `a card beside ${++made}`);
  const q = asked(e, subject, to, { passed });
  const cards = [...subject.cards, ...(subject.later ? [work(e, `filed later ${made}`, subject.later)] : [])];
  for (const no of cards) assert.equal(blocked(e, no), true, `${where}: card ${no} waits`);
  if (cards.length) assert.match(e.run(['dispatch', String(cards.at(-1))]).all, new RegExp(`is blocked by Q${q}`), where);
  assert.equal(blocked(e, free), false, `${where}: the card beside goes on`);
  const how = ENDS[end];
  if (how) e.ok(['answer', `Q${q}`, ...how.answer(to), ...TO[to].answer(how.words)]);
  else e.ok(['withdraw', `Q${q}`, '--why', 'settled elsewhere', '--words', 'drop it']);
  const reached = [...cards, ...(subject.later ? [work(e, `filed after ${made}`, subject.later)] : [])];
  for (const no of reached) {
    assert.equal(blocked(e, no), false, `${where}: card ${no} is free`);
    const brief = briefOf(e, no);
    if (how) assert.ok(brief.includes(how.says), `${where}: the brief of card ${no} prints the answer`);
    else assert.doesNotMatch(brief, /Which form/, where);
  }
  assert.doesNotMatch(briefOf(e, free), /Which form/, `${where}: the brief of the card beside says nothing of it`);
}

function goesOnCase(e, name, to, passed, end) {
  const where = `${name}, to ${to}${passed ? ' through the lead' : ''}, work went on, then ${end}`;
  const subject = SUBJECTS[name](e);
  const free = work(e, `a card beside ${++made}`);
  const q = asked(e, subject, to, { goesOn: true, passed });
  const cards = [...subject.cards, ...(subject.later ? [work(e, `filed later ${made}`, subject.later)] : [])];
  for (const no of cards) assert.equal(blocked(e, no), false, `${where}: card ${no} goes on`);
  const batches = cards.map((no) => dispatched(e, no));
  const beside = dispatched(e, free);
  for (const x of batches) assert.ok(e.ok(['brief', `B${x}`]).includes(KEPT), `${where}: B${x} knows what it goes on with`);
  const how = AFTER_DEFAULT[end];
  if (!how) {
    e.ok(['withdraw', `Q${q}`, '--why', 'settled elsewhere', '--words', 'drop it']);
    for (const x of batches) {
      assert.equal(stateOf(e, x), 'open', `${where}: B${x} goes on`);
      assert.doesNotMatch(e.ok(['brief', `B${x}`]), /Which form/, where);
    }
    return;
  }
  const unsaid = ['answer', `Q${q}`, ...(to === 'owner' ? ['--read', 'rule'] : ['as we said']), ...TO[to].answer()];
  assert.equal(e.wrote(() => assert.match(e.run(unsaid).all, /names the option picked.*in --pick; nothing is recorded/, where)), false, where);
  const out = e.ok(['answer', `Q${q}`, ...how.answer(to), ...TO[to].answer(how.words)]);
  if (how.back) assert.match(out, /file what must be undone \(minions add/, where);
  else assert.doesNotMatch(out, /must be undone/, where);
  for (const x of batches) {
    assert.equal(stateOf(e, x), how.back ? 'back' : 'open', `${where}: B${x}`);
    assert.ok(e.ok(['brief', `B${x}`]).includes(how.says), `${where}: the brief of B${x} prints the answer`);
  }
  assert.equal(stateOf(e, beside), 'open', `${where}: the batch beside goes on`);
}

// a board for each subject: every command reads the whole record, so one board for all of them costs more with each case
const start = (e, name) => {
  e.dir = path.join(e.base, name);
  fs.mkdirSync(e.dir);
  made = 0;
  e.board();
  e.ok(['set', 'wip', '500']);
};

for (const [to, passed] of [['owner', false], ['owner', true], ['lead', false], ['outside', false]]) {
  const whom = passed ? 'the lead, who passes it on to the owner' : to === 'outside' ? 'someone outside' : `the ${to}`;
  test(`a question to ${whom} holds what it is about, whatever names it, and its answer reaches the briefs of those cards and of no other`, withEnv({ git: false }, (e) => {
    for (const name of Object.keys(SUBJECTS)) {
      start(e, name);
      for (const end of [...Object.keys(ENDS), ...(to === 'owner' ? ['a withdrawal'] : [])]) heldCase(e, name, to, passed, end);
    }
  }));
  test(`work that went on while a question to ${whom} was open comes back when the answer is another option or none, and goes on when it is the same`, withEnv({ git: false }, (e) => {
    for (const name of Object.keys(SUBJECTS)) {
      start(e, name);
      for (const end of [...Object.keys(AFTER_DEFAULT), ...(to === 'owner' ? ['a withdrawal'] : [])]) goesOnCase(e, name, to, passed, end);
    }
  }));
}
