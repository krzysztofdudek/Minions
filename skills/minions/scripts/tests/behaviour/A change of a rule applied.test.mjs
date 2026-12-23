import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const lastLine = (out) => out.trimEnd().split('\n').at(-1);

test('applying a proposed rule change ends with the line that names the decision it recorded', withEnv({}, (e) => {
  e.board('goal');
  e.ok(['decide', 'answer in full sentences', '--scope', 'worker', '--words', 'his word']);
  e.ok(['decide', 'round the total once per invoice', '--scope', 'worker', '--words', 'his word']);
  const proposed = (args) => /^(C\d+) proposed/m.exec(e.ok(args))[1];
  const replaced = e.ok(['change', 'apply', proposed(['decide', 'round the total once per line', '--scope', 'worker', '--replaces', 'D2']), '--words', 'yes']);
  assert.equal(lastLine(replaced), 'D3 recorded: reaches workers · replaces D2');
  assert.match(replaced, /^in force over the same ground:\n- D1 /m);
  const ended = e.ok(['change', 'apply', proposed(['overturn', 'D3']), '--words', 'yes']);
  assert.match(lastLine(ended), /^D3 overturned/);
}));
