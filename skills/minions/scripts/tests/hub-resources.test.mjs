import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const SENTENCE = 'loading or running a model';

test('hub resource records a resource in the user\'s own settings, lists each with its sentence, and --drop removes it', withEnv({ git: false }, (e) => {
  const settings = () => JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'settings.json'), 'utf8'));
  assert.match(e.ok(['hub', 'resource']), /^no resources on this machine/m);
  assert.match(e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]), /^gpu · loading or running a model$/m);
  assert.equal(settings().hub.resources.gpu.what, SENTENCE);
  e.ok(['hub', 'resource', 'vpn', '--what', 'reaching the office network']);
  const listed = e.ok(['hub', 'resource']);
  assert.match(listed, /^gpu · loading or running a model$/m);
  assert.match(listed, /^vpn · reaching the office network$/m);
  assert.match(e.ok(['hub', 'resource', 'gpu']), /^gpu · loading or running a model$/m);
  assert.match(e.ok(['hub', 'resource', 'gpu', '--drop']), /^removed: gpu$/m);
  assert.deepEqual(Object.keys(settings().hub.resources), ['vpn']);
  const gone = e.run(['hub', 'resource', 'gpu', '--drop']);
  assert.notEqual(gone.code, 0);
  assert.match(gone.all, /no resource gpu on this machine/);
  assert.match(e.run(['hub', 'resource', 'a b', '--what', 'x']).all, /a resource is one word of letters, digits, \. - and _/);
  assert.match(e.run(['hub', 'resource', 'gpu', '--what', 'x', '--drop']).all, /give one of them/);
}));

test('a card that needs a resource the machine names is dispatched with no reach on its board, and a machine that names neither refuses it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'train on the shared gpu', '--needs', 'gpu', '--c', '[see] ok', '--words', 'w']);
  const refused = e.run(['dispatch', '1', '--here']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /this machine cannot reach gpu: card 1 stays in Ready/);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'a runner']);
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  assert.match(e.ok(['show', '1']), /^needs: gpu$/m);
  assert.equal(fs.existsSync(path.join(e.dir, '.minions', 'local', 'reach.json')), false, 'the board writes no reach of its own');
  const elsewhere = e.run(['dispatch', '1', '--here'], { env: { MINIONS_HOME: path.join(e.base, 'other machine') } });
  assert.equal(elsewhere.code, 1);
  assert.match(elsewhere.err, /this machine cannot reach gpu: card 1 stays in Ready/);
  assert.match(e.ok(['dispatch', '1', '--here']), /^B1 open/m);
}));

test('two boards in different folders of one machine see the same resources, and a reach on one board stays on that board', withEnv({ git: false }, (e) => {
  const second = path.join(e.base, 'second');
  fs.mkdirSync(second);
  e.ok(['init', 'first', '--words', 'go']);
  e.ok(['init', 'second', '--words', 'go'], { cwd: second });
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['reach', 'vpn']);
  assert.match(e.ok(['reach']), /^this machine reaches: gpu, vpn$/m);
  assert.match(e.ok(['reach'], { cwd: second }), /^this machine reaches: gpu$/m);
}));

test('a resource the machine names stays reached when a board drops it from its own reach, and the answer says so', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['hub', 'resource', 'gpu', '--what', SENTENCE]);
  e.ok(['reach', 'gpu']);
  const dropped = e.ok(['reach', '--drop', 'gpu']);
  assert.match(dropped, /^this machine reaches: gpu$/m);
  assert.match(dropped, /^gpu stays reached: this machine names it itself/m);
  e.ok(['hub', 'resource', 'gpu', '--drop']);
  assert.match(e.ok(['reach']), /^this machine reaches: nothing named$/m);
}));
