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

test('a scope the tool has to interpret is read back below the line that names the decision, which opens decide, overturn and answer and ends change apply', withEnv({}, (e) => {
  e.board('a shop');
  const first = e.card('a page', '[see] ok', ['--area', 'page']);
  const last = e.card('a menu', '[see] ok', ['--area', 'menu']);
  const scope = `card:${first}-${last}`;
  const lines = (args) => e.ok(args).trimEnd().split('\n');
  const readBack = (out) => assert.ok(out.some((l) => l.startsWith('read as: cards ')), out.join('\n'));
  e.ok(['decide', 'round the total once per invoice', '--scope', 'worker', '--words', 'his word']);
  const change = /^(C\d+) proposed/m.exec(e.ok(['decide', 'round the total once per line', '--scope', scope, '--replaces', 'D1']))[1];
  const applied = lines(['change', 'apply', change, '--words', 'yes']);
  assert.match(applied.at(-1), /^D2 recorded/);
  readBack(applied);
  const decided = lines(['decide', 'show the tax on every page', '--scope', scope, '--words', 'his word']);
  assert.match(decided[0], /^D3 recorded/);
  readBack(decided);
  e.ok(['ask', '--scope', 'once', 'which size?', '--context', 'the size of the list', '--option', 'large => the list is long', '--option', 'small => the list is short', '--recommend', '1', '--because', 'it reads better', '--nothing-waits']);
  const answered = lines(['answer', 'Q1', 'large', '--scope', scope, '--read', 'rule', '--words', 'large']);
  assert.match(answered[0], /^Q1 answered/);
  readBack(answered);
  assert.match(lines(['overturn', 'D3', 'show the tax at the till', '--words', 'no'])[0], /^D3 overturned/);
}));
