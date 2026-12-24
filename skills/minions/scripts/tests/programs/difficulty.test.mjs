import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, codeOf, until, jsonWhenWhole } from '../board.mjs';
import { PRESETS } from '../../lib/presets.mjs';
import { buildArgv, agentVars } from '../../lib/runners.mjs';
import { DIFFICULTIES, parseEntry } from '../../lib/agents.mjs';

const words = ['--words', 'go'];
const show = (e, no) => e.json(['show', String(no)]).difficulty;
const lines = (out) => out.split('\n').filter((l) => l.startsWith('model: '));

test('difficulty: add, a list and edit take it, ordinary when not given, another value is refused', withEnv({}, (e) => {
  e.board('g');
  const plain = e.card('plain card', '[see] ok', ['--tag', 'feature:work', ...words]);
  const hard = e.card('a hard card', '[see] ok', ['--tag', 'feature:work', '--difficulty', 'hard', ...words]);
  const file = path.join(e.base, 'cards.json');
  fs.writeFileSync(file, JSON.stringify({ defaults: { difficulty: 'mechanical' }, cards: [{ title: 'listed one', criteria: ['[see] ok'], result: 'record' }, { title: 'listed two', criteria: ['[see] ok'], result: 'record', difficulty: 'hardest' }] }));
  const listed = [...e.ok(['add', '--file', file, ...words]).matchAll(/^(\d+) /gm)].map((m) => Number(m[1]));
  assert.deepEqual([plain, hard, ...listed].map((n) => show(e, n)), ['ordinary', 'hard', 'mechanical', 'hardest']);
  assert.match(e.ok(['show', String(hard)]), /difficulty hard/);
  assert.doesNotMatch(e.ok(['show', String(plain)]), /difficulty/);
  e.ok(['edit', String(plain), '--difficulty', 'mechanical']);
  assert.equal(show(e, plain), 'mechanical');
  assert.match(e.run(['add', '--tag', 'feature:work', '--under', `${e.leaf('x')}.1`, '--difficulty', 'easy', ...words]).err, /difficulty is mechanical, ordinary, hard or hardest, got easy/);
  assert.match(e.run(['edit', String(plain), '--difficulty', 'easy']).err, /difficulty is mechanical/);
}));

test('difficulty: a found entry carries it; a batch takes the hardest card; a reviewer takes the step above; dispatch names the line', withEnv({}, (e) => {
  e.board('g');
  for (const d of DIFFICULTIES) {
    e.ok(['set', `agents.worker.${d}`, `w-${d} effort=low`, ...words]);
    e.ok(['set', `agents.reviewer.${d}`, `r-${d} provider=p1 effort=high`, ...words]);
  }
  const one = e.card('one', '[see] ok', ['--tag', 'feature:work', '--difficulty', 'mechanical', '--class', 'critical', ...words]);
  const two = e.card('two', '[see] ok', ['--tag', 'feature:work', '--difficulty', 'ordinary', ...words]);
  const out = e.ok(['dispatch', String(one), String(two)]);
  assert.deepEqual(lines(out), ['model: w-ordinary · effort=low · from agents.worker.ordinary, as no card has a worker pick']);
  const wt = out.match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({
    cards: { [one]: { state: 'done', proof: 'a' }, [two]: { state: 'done', proof: 'a' } },
    found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'seen on the way', plain: 'The owner would lose time.', difficulty: 'hardest' }],
  }));
  e.ok(['report', 'B1'], { cwd: wt });
  assert.equal(show(e, e.json(['list', 'cards']).cards.find((c) => c.title === 'seen on the way').no), 'hardest');
  const review = e.ok(['review', 'B1']);
  assert.ok(codeOf(review));
  assert.deepEqual(lines(review), ['model: r-hard · provider=p1 · effort=high · from agents.reviewer.hard, as no card has a reviewer pick']);
  assert.match(e.ok(['takeover', 'B1', '--why', 'again', '--model', 'mine']), /^model: mine$/m);
}));

test('difficulty: a bad found entry records nothing; a bad table entry is refused', withEnv({}, (e) => {
  e.board('g');
  const one = e.card('one', '[see] ok', ['--tag', 'feature:work', ...words]);
  const wt = e.ok(['dispatch', String(one)]).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { [one]: 'done' }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'x', plain: 'The owner would lose time.', difficulty: 'easy' }] }));
  assert.equal(e.wrote(() => assert.match(e.run(['report', 'B1'], { cwd: wt }).err, /found entry 1: difficulty is mechanical, ordinary, hard or hardest/)), false);
  assert.match(e.run(['set', 'agents.worker.hard', 'one two', ...words]).err, /names two models/);
  assert.equal(e.run(['set', 'agents.worker.hard', 'one', '--by', 'agentA']).code, 1);
}));

test('difficulty: a board with only models keys is read by class, until runner preset writes its table', withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'models.worker.critical', 'old-big', ...words]);
  const [one, two] = ['one', 'two'].map((name) => e.card(name, '[see] ok', ['--tag', 'feature:work', '--class', 'critical', '--difficulty', 'mechanical', ...words]));
  assert.deepEqual(lines(e.ok(['dispatch', String(one)])), ['model: old-big · from models.worker.critical, as no card has a worker pick']);
  const preset = e.ok(['runner', 'preset', 't3-workflow', ...words]);
  assert.doesNotMatch(preset, /kept as you set them/);
  assert.equal(e.json(['config'])['agents.worker.mechanical'], PRESETS['t3-workflow'].table.mechanical);
  assert.match(lines(e.ok(['dispatch', String(two)]))[0], / · from agents\.worker\.mechanical, as no card has a worker pick$/);
}));

test('difficulty: every preset ships a full table with the day it was looked at; a preset replaces shipped lines and keeps the user\'s own', withEnv({}, (e) => {
  for (const [name, p] of Object.entries(PRESETS)) {
    assert.match(p.looked, /^\d{4}-\d{2}-\d{2}$/, name);
    assert.deepEqual(Object.keys(p.table), DIFFICULTIES, name);
    for (const v of Object.values(p.table)) assert.equal(parseEntry(v).error, undefined, `${name}: ${v}`);
  }
  e.board('g');
  const out = e.ok(['runner', 'preset', 't3-workflow', ...words]);
  assert.match(out, new RegExp(`defaults of the t3-workflow preset, looked at ${PRESETS['t3-workflow'].looked}`));
  e.ok(['set', 'agents.worker.hard', 'mine effort=high', ...words]);
  const again = e.ok(['runner', 'preset', 't3-workflow', ...words]);
  assert.match(again, /kept as you set them: agents\.worker\.hard/);
  const config = e.json(['config']);
  assert.equal(config['agents.worker.hard'], 'mine effort=high');
  assert.equal(config['agents.worker.ordinary'], PRESETS['t3-workflow'].table.ordinary);
}));

test('difficulty: the runner templates take model, provider and options, and drop what the entry does not name', () => {
  const argv = (name, entry) => buildArgv(PRESETS[name].cmd, { prompt: 'p', dir: '/d', root: '/r', usage: '/u', repo: '/repo', ref: 'main', title: 't', ...agentVars(entry == null ? null : parseEntry(entry).entry) }).join(' ');
  assert.doesNotMatch(argv('t3-workflow', null), /--model|--option/);
  assert.match(argv('t3-workflow', 'x effort=low'), /--provider claudeAgent --model x --option effort=low --ref main/);
  assert.match(argv('t3-workflow', 'x provider=codex reasoningEffort=high fastMode=true'), /--provider codex --model x --option reasoningEffort=high --option fastMode=true --ref/);
  assert.match(argv('t3-workflow', 'x'), /--provider claudeAgent --model x --ref/);
});

test('difficulty: the engine starts what the table names for the batch and says from which line', withEnv({}, async (e) => {
  e.board('g');
  const seen = path.join(e.base, 'argv.json');
  const fake = script(e, 'fake.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)));\n`);
  e.ok(['set', 'runner.worker.cmd', `${fake} {prompt} --model {model} --effort {effort}`, ...words]);
  e.ok(['set', 'agents.worker.hard', 'big provider=p1 effort=high', ...words]);
  e.card('one', '[see] ok', ['--tag', 'feature:work', '--difficulty', 'hard', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.ok(['set', 'engine.tags', 'feature:work', ...words]);
  const out = e.round();
  assert.match(out, /A1 worker w1 started on B1 · model: big · provider=p1 · effort=high · from agents\.worker\.hard, as no card has a worker pick · the runner command takes no provider/);
  assert.deepEqual((await jsonWhenWhole(seen)).slice(1), ['--model', 'big', '--effort', 'high']);
  const result = path.join(e.dir, '.minions', 'local', 'agents', 'A1.result.json');
  await until('A1 ended', () => fs.existsSync(result) || e.thing('A1').state !== 'running');
}));

test('difficulty: a finding of a review takes it; another value is refused before anything is recorded', withEnv({}, (e) => {
  e.board('g');
  const one = e.card('one', '[see] ok', ['--tag', 'feature:work', '--class', 'critical', ...words]);
  const wt = e.ok(['dispatch', String(one)]).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const rv = e.ok(['review', 'B1']);
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json');
  fs.mkdirSync(path.dirname(inbox), { recursive: true });
  const verdict = (difficulty) => JSON.stringify({ findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', blocks: false, title: 'seen later', difficulty }], covered: 'a.txt', not_covered: 'nothing else' });
  fs.writeFileSync(inbox, verdict('easy'));
  assert.equal(e.wrote(() => assert.match(e.run(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt }).err, /finding 1 \("seen later"\): difficulty is mechanical, ordinary, hard or hardest, got easy/)), false);
  fs.writeFileSync(inbox, verdict('hard'));
  e.ok(['verdict', 'V1', '--code', codeOf(rv)], { cwd: wt });
  assert.equal(show(e, e.json(['list', 'cards']).cards.find((c) => c.title === 'seen later').no), 'hard');
  assert.equal(e.thing('V1').verdict.findings[0].difficulty, 'hard');
}));

test('difficulty: a line the owner set stays, and is named, when a preset ships the same value; a line a preset wrote is replaced', withEnv({}, (e) => {
  e.board('g');
  e.ok(['runner', 'preset', 't3-workflow', ...words]);
  const owned = { mechanical: 'haiku effort=medium', ordinary: 'haiku effort=max', hard: 'opus effort=high', hardest: 'opus effort=xhigh' };
  for (const [d, v] of Object.entries(owned)) e.ok(['set', `agents.worker.${d}`, v, ...words]);
  e.ok(['set', 'agents.reviewer.hard', 'opus effort=max', ...words]);
  const out = e.ok(['runner', 'preset', 't3-workflow', ...words]);
  assert.match(out, /^kept as you set them: agents\.worker\.mechanical, agents\.worker\.ordinary, agents\.worker\.hard, agents\.worker\.hardest, agents\.reviewer\.hard$/m);
  const config = e.json(['config']);
  for (const [d, v] of Object.entries(owned)) assert.equal(config[`agents.worker.${d}`], v);
  assert.equal(config['agents.reviewer.hard'], 'opus effort=max');
  assert.equal(config['agents.reviewer.hardest'], PRESETS['t3-workflow'].table.hardest);
}));
