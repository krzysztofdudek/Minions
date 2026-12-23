import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';

test('exhibit copies the file under the card, records it and shows it; a missing file is refused', withEnv({}, (e) => {
  e.board();
  const leaf = e.leaf('pin on top', '[see] the pin is visible');
  const card = Number(e.ok(['add', '--under', `${leaf}.1`, '--area', 'ui', '--words', 'w']).match(/^(\d+) /m)[1]);
  const shot = path.join(e.base, 'pin.png');
  fs.writeFileSync(shot, 'first picture');
  assert.match(e.ok(['exhibit', `${card}`, shot, '--caption', 'the pin after Back']), new RegExp(`^exhibit ${card}/pin\\.png attached to card ${card}$`, 'm'));
  assert.ok(fs.existsSync(shot));
  const copy = path.join(e.dir, '.minions', 'local', 'exhibits', `${card}`, 'pin.png');
  assert.equal(fs.readFileSync(copy, 'utf8'), 'first picture');
  assert.match(e.ok(['show', `${card}`]), new RegExp(`^exhibit: ${card}/pin\\.png \\(the pin after Back\\) · at .*pin\\.png$`, 'm'));
  assert.doesNotMatch(e.ok(['show', `${leaf}`]), /^exhibit: /m, 'the exhibit is on the card, not on its requirement');
  fs.writeFileSync(path.join(e.dir, 'second.png'), 'second picture');
  assert.match(e.ok(['exhibit', `${card}`, 'second.png']), new RegExp(`^exhibit ${card}/second\\.png attached to card ${card}$`, 'm'));
  assert.equal(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'exhibits', `${card}`, 'second.png'), 'utf8'), 'second picture');
  assert.match(e.ok(['show', `${card}`]), new RegExp(`^exhibit: ${card}/second\\.png · at .*second\\.png$`, 'm'));
  let gone;
  assert.equal(e.wrote(() => { gone = e.run(['exhibit', `${card}`, path.join(e.base, 'missing.png')]); }), false);
  assert.equal(gone.code, 1);
  assert.match(gone.err, /^minions: no file .*missing\.png$/m);
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions', 'local', 'exhibits', `${card}`, 'missing.png')));
  assert.equal(e.ok(['show', `${card}`]).match(/^exhibit: /gm).length, 2);
}));

test('a worker brief lists the exhibits of its cards, with where each file is', withEnv({}, (e) => {
  e.board();
  const card = e.card('login');
  fs.writeFileSync(path.join(e.dir, 'how.txt'), 'how\n');
  e.ok(['exhibit', `${card}`, 'how.txt', '--caption', 'the steps']);
  e.ok(['dispatch', `${card}`]);
  const brief = e.ok(['brief', 'B1']);
  const file = path.join(e.dir, '.minions', 'local', 'exhibits', `${card}`, 'how.txt');
  assert.ok(brief.includes(`   exhibits, look at each:\n   - ${fs.realpathSync(file)} (the steps)`), brief);
}));
