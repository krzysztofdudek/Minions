import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

test('exhibit copies the file under the card, records it and shows it; a missing file is refused', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'pin on top', '--c', '[see] the pin is visible', '--area', 'ui', '--words', 'w']);
  const shot = path.join(e.base, 'pin.png');
  fs.writeFileSync(shot, 'first picture');
  assert.match(e.ok(['exhibit', '1', shot, '--caption', 'the pin after Back']), /^exhibit 1\/pin\.png attached to card 1$/m);
  assert.ok(fs.existsSync(shot));
  const copy = path.join(e.dir, '.minions', 'local', 'exhibits', '1', 'pin.png');
  assert.equal(fs.readFileSync(copy, 'utf8'), 'first picture');
  const ev = e.events().find((x) => x.do === 'exhibit');
  assert.equal(ev.card, e.events().find((x) => x.do === 'card.add').id);
  assert.equal(ev.file, '1/pin.png');
  assert.equal(ev.caption, 'the pin after Back');
  assert.match(e.ok(['show', '1']), /^exhibit: 1\/pin\.png \(the pin after Back\) · at .*pin\.png$/m);
  fs.writeFileSync(path.join(e.dir, 'second.png'), 'second picture');
  assert.match(e.ok(['exhibit', '1', 'second.png']), /^exhibit 1\/second\.png attached to card 1$/m);
  assert.equal(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'exhibits', '1', 'second.png'), 'utf8'), 'second picture');
  assert.match(e.ok(['show', '1']), /^exhibit: 1\/second\.png · at .*second\.png$/m);
  const gone = e.run(['exhibit', '1', path.join(e.base, 'missing.png')]);
  assert.equal(gone.code, 1);
  assert.match(gone.err, /^minions: no file .*missing\.png$/m);
  assert.equal(e.events().filter((x) => x.do === 'exhibit').length, 2);
}));

test('a worker brief lists the exhibits of its cards, with where each file is', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'login', '--words', 'w', '--c', '[see] ok']);
  fs.writeFileSync(path.join(e.dir, 'how.txt'), 'how\n');
  e.ok(['exhibit', '1', 'how.txt', '--caption', 'the steps']);
  e.ok(['dispatch', '1']);
  const brief = e.ok(['brief', 'B1']);
  const file = path.join(e.dir, '.minions', 'local', 'exhibits', '1', 'how.txt');
  assert.ok(brief.includes(`   exhibits, look at each:\n   - ${fs.realpathSync(file)} (the steps)`), brief);
}));
