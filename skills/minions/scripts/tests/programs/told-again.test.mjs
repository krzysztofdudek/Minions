import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeRepo, script, withEnv } from '../board.mjs';
import { libCtx, settle, setup, tick } from '../engine-kit.mjs';
import { card } from '../engine-tree-kit.mjs';
import { bareRemote } from '../push-kit.mjs';
import { watchEvents } from '../../lib/watch.mjs';
import { forgetProcessCaches } from '../../lib/util.mjs';
import { actsIn, boardOf, settledAfterEach, settledInOneGo } from '../Board on files kit.mjs';
import { holds } from '../../lib/holds.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';
import { ask, leadHub, watch } from '../Watch kit.mjs';

const FORMS = [['entries of the past', {}], ['what stands now', ON_TRIAL]];

for (const [form, on] of FORMS) {
  test(`next gives the lead each answer whole, as many as fit, and none counts as heard before it was given, on a board that holds ${form}`, withEnv(on, (e) => {
    e.board('g');
    const lead = (...args) => e.ok(args, { env: { T3CODE_THREAD_ID: 'thread-lead' } });
    const answers = Array.from({ length: 6 }, (_, i) => `Paint it ${'with care '.repeat(i ? 150 : 600)}and leave the hinges, said ${i + 1}`);
    for (const [i, words] of answers.entries()) {
      e.ok(ask('door'));
      e.ok(['answer', `Q${i + 1}`, words, '--pick', '1', ...WORDS]);
    }
    e.ok(['watch', 'thread', 'thread-lead']);
    const saidIn = (text) => [...text.matchAll(/hinges, said (\d)/g)].map((m) => Number(m[1]));
    const elsewhere = e.ok(['next']);
    assert.match(elsewhere, /was answered, and the lead has not taken the answer: .* · 6 questions/);
    const first = lead('next');
    assert.deepEqual(saidIn(first), [1], 'one that is longer than all the room is given whole all the same');
    assert.match(first, /^5 more answers wait to be heard \(Q2 Q3 Q4 Q5 Q6\): the next minions next gives what fits of them$/m);
    assert.match(e.ok(['show', 'Q6']), /hinges, said 6/, 'what did not fit is there to read, and nobody but the lead hears it for the lead');
    const second = JSON.parse(lead('next', '--json'));
    assert.deepEqual([saidIn(second.answers.join('\n')), second.answers_left], [[2, 3], ['Q4', 'Q5', 'Q6']]);
    assert.match(lead('show', 'Q5'), /hinges, said 5/);
    assert.deepEqual([saidIn(lead('next')), saidIn(lead('next'))], [[4, 6], []], 'the one the lead read with show is heard');
    assert.doesNotMatch(lead('next'), /answered/);
  }));

  test(`nine answers of 500 characters are each given whole though their cards are edited, dropped and dispatched between two runs of next, on a board with no lead thread that holds ${form}`, withEnv(on, (e) => {
    e.board('g');
    const nine = Array.from({ length: 9 }, (_, i) => i + 1);
    const cards = nine.map((n) => String(e.matter(`Paint wall ${n}`)));
    for (const n of nine) {
      e.ok(ask('door', '--blocks', cards[n - 1]));
      const words = `Paint it green. ${'Take the oil paint. '.repeat(23)}Leave the hinges, said ${n}`;
      e.ok(['answer', `Q${n}`, words, '--pick', '1', '--words', words]);
    }
    const given = () => [...new Set([...e.ok(['next']).matchAll(/hinges, said (\d)/g)].map((m) => Number(m[1])))];
    const first = given();
    assert.ok(first.length && !first.some((n) => n > 6), `the last three do not fit at first: ${first}`);
    e.ok(['edit', cards[8], '--why', 'guests see it', ...WORDS]);
    e.ok(['drop', cards[7], '--why', 'no wall', ...WORDS]);
    e.ok(['dispatch', cards[6]]);
    const rest = [1, 2, 3].flatMap(given);
    assert.deepEqual([...first, ...rest], nine, 'each once, whatever was done to its card');
  }));
}

for (const [form, on] of FORMS) {
  test(`words of his that no lead has read are given whole beside a long answer, and once they turn out to ask back they are heard no more and the watch tells the new wording once, on a board that holds ${form}`, withEnv(on, async (e) => {
    e.board('g');
    const lead = (...args) => e.ok(args, { env: { T3CODE_THREAD_ID: 'thread-lead' } });
    for (const [i, short] of ['door', 'lamp'].entries()) {
      e.ok(ask(short));
      const words = `Which ${short} is meant? ${'Say more. '.repeat(500)}`;
      e.ok(['answer', `Q${i + 1}`, words, ...(i ? [] : ['--pick', '1']), '--words', words]);
    }
    e.ok(['watch', 'thread', 'thread-lead']);
    const first = lead('next');
    assert.match(first, /^Q1 was answered, and here is the answer whole/m);
    const [, at] = first.match(/Which lamp is meant\? (?:Say more\. )+.*--instead Q2 --at (\S+)/);
    assert.match(lead('ask', 'Which colour does the lamp at the gate get?', '--instead', 'Q2', '--at', at), /^Q3 asked .* in place of Q2/);
    assert.doesNotMatch(lead('next'), /answered/);
    assert.deepEqual([await watch(e), await watch(e)], [['lamp'], []]);
  }));
}

test('a question, an idea and a tick that stopped waiting and wait again are told once more, and a thing that waited all the time is not', withEnv(ON_TRIAL, async (e) => {
  e.board('g');
  e.ok(['watch', 'thread', 'thread-lead']);
  e.ok(['tag', 'feature:house', '--title', 'The house', ...WORDS]);
  const files = (title, ...flags) => e.ok(['add', title, '--result', 'record', '--c', '[see] ok', '--plain', `${title}.`, ...flags]).match(/^(\d+) /m)[1];
  const [walls, floor, shed] = ['Paint the walls', 'Oil the floor', 'Clear the shed'].map((title) => files(title, ...WORDS));
  const idea = files('Mend the step', '--tag', 'feature:house');
  const fair = files('Hold the fair', ...WORDS, '--c', '[owner] he likes the shelf');
  e.ok(['done', fair, '--note', 'it was held', ...WORDS]);
  e.ok(ask('door', '--blocks', walls));
  e.ok(['ask', 'Which key opens the gate?', '--to', 'lead', '--blocks', walls]);
  e.ok(ask('roof', '--blocks', `${walls},${floor}`));
  e.ok(ask('lamp', '--blocks', shed));
  const hub = leadHub(e, (line) => (line.startsWith(`owner · ${idea} `) ? 'step' : line.includes(`card ${fair} waits for the owner's tick`) ? 'shelf' : null));
  const tell = async () => {
    const [seen, sent] = await Promise.all([watch(e), hub()]);
    const named = seen.map((x) => (x.includes(`card ${fair} waits for the owner's tick`) ? 'shelf' : x)).sort();
    assert.deepEqual(named, sent, 'the watch and the hub tell the same');
    return named;
  };
  const after = async (...acts) => {
    for (const act of acts) {
      e.clock.shift(5000);
      e.ok(act);
    }
    return tell();
  };
  assert.deepEqual(await tell(), ['door', 'gate', 'lamp', 'roof', 'shelf', 'step']);
  assert.deepEqual(await after(['drop', walls, '--why', 'no walls', ...WORDS], ['reopen', walls, '--why', 'they stand', ...WORDS]), ['door', 'gate'], 'the floor kept the third question waiting');
  assert.deepEqual(await after(['tag', 'feature:house', '--park', ...WORDS], ['tag', 'feature:house', '--unpark', ...WORDS]), ['step']);
  assert.deepEqual(await after(['later', 'Q4', '--until', '2099-01-01', ...WORDS], ['later', 'Q4', '--back', ...WORDS]), ['lamp']);
  assert.deepEqual(await after([...ask('door', '--blocks', fair)], ['withdraw', 'Q5', '--why', 'not yet', ...WORDS]), ['shelf']);
  assert.deepEqual(await after(['edit', walls, '--why', 'guests see them']), []);
}));

test('a machine that slept while another one dropped a card and parked a tag, and brought both back, tells what waits behind them once more', withEnv(ON_TRIAL, async (e) => {
  let walls;
  const { machines: [one, two] } = sharedBoard(e, ['one', 'two'], (m) => {
    walls = String(m.files('Paint the walls'));
    m.ok(...ask('door', '--blocks', walls));
    m.ok(...ask('lamp'));
    m.ok('tag', 'feature:house', '--title', 'The house', ...WORDS);
    m.ok('add', 'Mend the step', '--result', 'record', '--c', '[see] ok', '--plain', 'Nobody trips over it.', '--tag', 'feature:house');
  });
  assert.deepEqual(await watch(e, two.dir), ['door', 'lamp', 'step']);
  one.goesAway();
  e.clock.shift(60000);
  one.ok('drop', walls, '--why', 'no walls', ...WORDS);
  e.clock.shift(60000);
  one.ok('reopen', walls, '--why', 'they stand', ...WORDS);
  e.clock.shift(60000);
  one.ok('tag', 'feature:house', '--park', ...WORDS);
  e.clock.shift(60000);
  one.ok('tag', 'feature:house', '--unpark', ...WORDS);
  e.clock.shift(60000);
  one.ok('edit', walls, '--why', 'guests see them');
  assert.deepEqual(await watch(e, one.dir), ['door', 'lamp', 'step'], 'it tells them for the first time');
  one.comesBack();
  one.ok('sync');
  assert.deepEqual(await Promise.all([watch(e, two.dir), watch(e, one.dir)]), [['door', 'step'], []], 'acts written anew on the newest record give the same moment');
}));

test('a proposed requirement whose text was edited on a machine that was away waits for him again after his yes to the earlier text, and is told once more', withEnv(ON_TRIAL, async (e) => {
  let lamp;
  const { machines: [one, two] } = sharedBoard(e, ['one', 'two'], (m) => {
    m.ok('repo', 'add', 'shop', makeRepo(path.join(e.base, 'shop')));
    m.ok('set', 'product', 'shop', ...WORDS);
    lamp = m.ok('add', 'It lights the yard', '--kind', 'requirement', '--c', '[see] ok', '--plain', 'The lamp is lit at night.').match(/(\d+) /)[1];
  });
  assert.deepEqual(await watch(e, two.dir), ['lamp']);
  one.goesAway();
  e.clock.shift(60000);
  one.ok('edit', lamp, '--plain', 'The lamp is lit from dusk to dawn.');
  two.ok('accept', lamp, ...WORDS);
  e.clock.shift(60000);
  one.comesBack();
  one.ok('sync');
  assert.deepEqual([await watch(e, two.dir), await watch(e, two.dir)], [['lamp'], []]);
}));

test('what came back says the same moment whether its acts were taken in one by one or in one go', withEnv(ON_TRIAL, (e) => {
  e.board('g');
  const matter = (title, ...flags) => ['add', title, '--result', 'record', '--c', '[see] ok', '--plain', `${title}.`, ...flags];
  const acts = [
    ['tag', 'feature:house', '--title', 'The house', ...WORDS],
    matter('Mend the step', '--tag', 'feature:house'),
    matter('Paint the walls', ...WORDS),
    ask('door', '--blocks', '2'),
    ask('lamp'),
    ['later', 'Q2', '--until', '2099-01-01', ...WORDS],
    ['tag', 'feature:house', '--park', ...WORDS],
    ['tag', 'feature:house', '--unpark', ...WORDS],
    ['drop', '2', '--why', 'no walls', ...WORDS],
    ['reopen', '2', '--why', 'they stand', ...WORDS],
    ['later', 'Q2', '--back', ...WORDS],
    ['edit', '2', '--why', 'guests see them'],
  ];
  for (const act of acts) {
    e.clock.shift(5000);
    e.ok(act);
  }
  const waits = (files) => [...files].filter(([name]) => /^(cards|questions)\//.test(name)).map(([name, text]) => [name, JSON.parse(text).waits?.again]).filter(([, again]) => again);
  const oneByOne = waits(settledAfterEach(actsIn(e)).at(-1));
  assert.equal(new Set(oneByOne.map(([, again]) => again)).size, 3, 'an idea and two questions, each at its own moment');
  assert.deepEqual(waits(settledInOneGo(actsIn(e))), oneByOne);
}));

// lands one more piece of work, with one round of the engine after it; the keys of what stands of the delivery
async function lands(e, title) {
  e.clock.shift(60000);
  card(e, title, '[see] it works', ['--area', 'a']);
  tick(e);
  await settle(e);
  tick(e);
  tick(e);
  forgetProcessCaches();
  return watchEvents(libCtx(e)).filter((x) => x.event === 'delivery').map((x) => x.key);
}

test('a CI that cannot be followed is one matter over any number of pushes, and another one once it could be followed in between', withEnv({ env: ON_TRIAL.env }, async (e) => {
  setup(e);
  bareRemote(e);
  e.ok(['set', 'push.branch', 'next', ...WORDS]);
  const reads = (name, code) => e.ok(['set', 'push.ci', script(e, name, code), ...WORDS]);
  reads('gone.mjs', 'process.exit(127);');
  const first = await lands(e, 'one');
  assert.equal(first.length, 1);
  assert.deepEqual(await lands(e, 'two'), first);
  reads('green.mjs', "console.log(JSON.stringify({ state: 'passed' }));");
  assert.deepEqual(await lands(e, 'three'), []);
  reads('gone.mjs', 'process.exit(127);');
  const again = await lands(e, 'four');
  assert.equal(again.length, 1);
  assert.notDeepEqual(again, first);
}));

test('a push that fails over several landings is one matter', withEnv({ env: ON_TRIAL.env }, async (e) => {
  setup(e);
  e.ok(['set', 'push.branch', 'next', ...WORDS]);
  const first = await lands(e, 'one');
  assert.equal(first.length, 1);
  assert.deepEqual(await lands(e, 'two'), first);
}));

// what the watch would tell now that these acts were made, beside what it told before and what goes to the owner or comes from him
function newsOf(e) {
  const told = new Set();
  return (...acts) => {
    for (const act of acts) {
      e.clock.shift(5000);
      e.ok(act);
    }
    forgetProcessCaches();
    const fresh = watchEvents(libCtx(e)).filter((x) => !told.has(x.key));
    for (const x of fresh) told.add(x.key);
    return fresh.filter((x) => !['owner', 'answer'].includes(x.event)).map((x) => x.line);
  };
}

test('a tick of a tag is told again after each time it stopped waiting: a card more, a question to him, a card for what is missing, the tag closed; and never while it waits', withEnv(ON_TRIAL, (e) => {
  e.board('g');
  const news = newsOf(e);
  const tag = ['--tag', 'feature:fair'];
  const matter = (title, ...flags) => ['add', title, '--for', 'owner', '--plain', `${title}.`, ...tag, ...WORDS, ...flags];
  const done = (no) => ['tick', no, ...WORDS];
  const TICK = [/^tick · the tag feature:fair waits for the owner's tick/];
  const tells = (lines, expected, why) => {
    assert.equal(lines.length, expected.length, `${why}: ${lines.join(' / ')}`);
    for (const [i, x] of expected.entries()) assert.match(lines[i], x, why);
  };
  tells(news(['tag', 'feature:fair', '--title', 'The fair', '--c', '[owner] guests like it', ...WORDS], matter('Build the stall')), [], 'its card is at work');
  tells(news(done('1')), TICK, 'its card is done');
  tells(news(['tag', 'feature:fair', '--c', '[owner] guests like it', '--c', '[owner] guests come back', ...WORDS]), [], 'it waited before, with one criterion less');
  tells(news(matter('Hang the lights')), [], 'a card more is at work');
  tells(news(['drop', '2', '--why', 'it is day', ...WORDS]), TICK, 'that card is dropped');
  tells(news(ask('stall', ...tag)), [], 'he is asked');
  tells(news(['answer', 'Q1', 'the sign is missing', '--pick', '1', ...WORDS]), TICK, 'his answer did not tick it');
  tells(news(matter('Paint the sign', '--from', 'Q1')), [], 'the card for what is missing is at work');
  tells(news(done('3')), TICK, 'and done');
  tells(news(['tag', 'feature:fair', '--park', ...WORDS], ['tag', 'feature:fair', '--unpark', ...WORDS]), [], 'a parked tag waits for its tick all the same');
  tells(news(['tag', 'feature:fair', '--close', ...WORDS], ['tag', 'feature:fair', '--reopen', ...WORDS]), TICK, 'it was closed');
  const OF_CARD = [/^tick · card 4 waits for the owner's tick/];
  tells(news(['add', 'Hold the fair', '--result', 'record', '--plain', 'The fair is held.', '--c', '[owner] he likes it', ...WORDS], ['done', '4', '--note', 'it was held', ...WORDS]), OF_CARD, 'a matter with a tick of its own is done');
  tells(news(ask('stall', '--blocks', '4'), ['answer', 'Q2', 'the music is missing', '--pick', '1', ...WORDS]), OF_CARD, 'his answer did not tick it');
  tells(news(['add', 'Bring the music', '--for', 'owner', '--plain', 'There is music.', '--from', 'Q2', ...WORDS]), [], 'the card for what is missing is at work');
  tells(news(done('5')), OF_CARD, 'and done');
}));

test('a daily budget that is used up is told once, and again when it was raised and used up once more', withEnv({ env: ON_TRIAL.env }, async (e) => {
  setup(e);
  const news = newsOf(e);
  const works = async (title) => {
    card(e, title, '[see] it works', ['--area', 'a']);
    tick(e);
    await settle(e);
    tick(e);
    return news().filter((x) => /daily budget/.test(x)).length;
  };
  e.ok(['set', 'budget.agents.day', '1', ...WORDS]);
  assert.equal(await works('one'), 1);
  assert.equal(await works('two'), 0);
  e.clock.shift(5000);
  e.ok(['set', 'budget.agents.day', '2', ...WORDS]);
  assert.equal(await works('three'), 1);
}));

test('a runner that cannot start and a card stopped for one reason keep the moment they began with, whatever the next try says', () => {
  const at = (minute) => `2026-12-20T11:0${minute}:00Z`;
  const failed = (n, said) => ({ id: `m.${n}`, n, at: at(n), by: 'engine', do: 'runner.fail', role: 'worker', said });
  const runnerOf = (...acts) => holds(boardOf(acts)).filter((h) => h.kind === 'runner').map((h) => h.stands);
  assert.deepEqual(runnerOf(failed(1, 'no such file')), runnerOf(failed(1, 'no such file'), failed(2, 'not allowed')));
  const work = [
    { id: 'm.1', n: 1, at: at(1), by: 'owner', do: 'card.add', no: 1, title: 'Paint the door', kind: 'task', criteria: [{ text: 'ok', by: 'see' }] },
    { id: 'm.2', n: 2, at: at(2), by: 'lead', do: 'batch.open', no: 1, cards: ['m.1'], worker: 'w1' },
  ];
  const stopped = (n, note) => ({ id: `m.${n}`, n, at: at(n), by: 'w1', do: 'batch.report', batch: 'm.2', waiting: ['m.1'], cards: { 'm.1': { state: 'stuck', note } } });
  const since = (...acts) => boardOf([...work, ...acts]).cards.get('m.1').stuck.since;
  assert.equal(since(stopped(3, 'no paint'), stopped(4, 'no paint')), at(3));
  assert.equal(since(stopped(3, 'no paint'), stopped(4, 'no brush')), at(4));
});
