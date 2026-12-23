import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, node, until } from '../board.mjs';

function board(e) {
  e.board('g');
  const filed = (args) => Number(e.ok(['add', ...args, '--result', 'record']).match(/^(\d+) /m)[1]);
  const old = filed(['--plain', 'The owner would lose time.', 'old card', '--c', '[see] ok']);
  e.ok(['decide', 'old rule', '--scope', 'worker', '--words', 'go']);
  const first = e.matter('first', ['--c', '[see] reads well', '--tag', 'rel', '--area', 'views', '--class', 'critical', '--words', 'Views must read well, in release one']);
  filed(['--plain', 'The owner would lose time.', 'meanwhile, by an agent']);
  const second = e.matter('second', ['--kind', 'defect', '--probe', node('process.exit(1)'), '--words', 'and fix the crash']);
  e.ok(['accept', String(old), '--words', 'and fix the crash']);
  e.ok(['edit', String(old), '--why', 'it hurts', '--words', 'and fix the crash']);
  e.ok(['decide', 'new rule', '--scope', 'area:views', '--replaces', 'D1', '--words', 'and fix the crash']);
  return { old, first, second };
}

test('filed prints everything recorded under the owner\'s most recent sentence', withEnv({}, (e) => {
  const { old, second } = board(e);
  const out = e.ok(['filed']);
  assert.match(out, /^"and fix the crash" · via lead · /);
  assert.match(out, new RegExp(`^ {2}${second} · second\\n {5}defect · class standard \\(default\\) · no tag · no area · ready\\n {5}probe P1 passes: \`node `, 'm'));
  assert.match(out, /^ {2}D2: new rule\n {5}scope area:views · replaces D1$/m);
  assert.match(out, new RegExp(`^ {2}${old} · old card: accepted\\n {2}${old} · old card: edited: why "it hurts"$`, 'm'));
  assert.doesNotMatch(out, /first|meanwhile|probe P1 added/);

  const [s, ...more] = e.json(['filed']).sentences;
  assert.equal(more.length, 0);
  assert.equal(s.words, 'and fix the crash');
  assert.deepEqual(s.cards.map((c) => [c.no, c.title, c.kind, c.class, c.tags, c.area, c.column, c.proof.length]), [[second, 'second', 'defect', 'standard', [], null, 'ready', 1]]);
  assert.deepEqual(s.rules.map((d) => [d.label, d.text, d.scope, d.replaces]), [['D2', 'new rule', ['area:views'], ['D1']]]);
  assert.deepEqual(s.changes.map((c) => c.no), [old, old]);
}));

test('filed picks an earlier sentence by its start, and --all prints those since seen', withEnv({}, (e) => {
  const { first } = board(e);
  const earlier = e.ok(['filed', '--words', 'views MUST']);
  assert.match(earlier, /^"Views must read well, in release one"/);
  assert.match(earlier, new RegExp(`^ {2}${first} · first\\n {5}task · class critical · tags rel · area views · ready\\n {5}\\[see\\] reads well$`, 'm'));
  assert.doesNotMatch(earlier, /second|new rule/);

  const none = e.run(['filed', '--words', 'never said']);
  assert.equal(none.code, 1);
  assert.match(none.err, /no sentence of the owner starts with "never said"/);

  const words = (r) => r.sentences.map((s) => s.words);
  assert.deepEqual(words(e.json(['filed', '--all'])), ['go', 'Views must read well, in release one', 'and fix the crash']);
}));

test('--all counts from the start of today', withEnv({}, (e) => {
  board(e);
  assert.deepEqual(e.json(['filed', '--all']).sentences.map((s) => s.words), ['go', 'Views must read well, in release one', 'and fix the crash']);
  e.matter('third', ['--words', 'one more']);
  assert.deepEqual(e.json(['filed', '--all']).sentences.map((s) => s.words), ['go', 'Views must read well, in release one', 'and fix the crash', 'one more']);
}));

test('the words that pick a sentence record nothing in the owner\'s name', withEnv({}, async (e) => {
  board(e);
  e.ok(['set', 'checks.slow.cmd', node('process.exit(0)'), '--words', 'a slow check']);
  e.ok(['run', 'slow', '--detach']);
  const ended = () => [e.thing('R1')].filter((r) => r.exit !== undefined && r.exit !== null);
  await until('the run ended', () => {
    e.ok(['filed', '--words', 'and fix']);
    return ended().length;
  });
  assert.equal(ended().length, 1);
  assert.notEqual(ended()[0].by, 'owner');
}));
