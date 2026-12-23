import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git } from './helpers.mjs';

const PLAIN = 'The owner would file the same ticket twice.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a found entry of a report carries references; a record written before references reads with none', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] looks right', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.writeFileSync(path.join(wt, 'x.txt'), 'x');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: page');
  const bad = JSON.stringify({ cards: { 1: { state: 'done', proof: 'x.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'odd', plain: PLAIN, refs: ['nosystem'] }] });
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: bad });
  assert.equal(r.code, 1);
  assert.match(r.err, /found entry 1: "nosystem" has no system/);
  const good = JSON.stringify({ cards: { 1: { state: 'done', proof: 'x.txt' } }, found: [{ criteria: ['[see] it is settled'], beyond: true, title: 'odd', plain: PLAIN, kind: 'idea', refs: ['jira:Q-1', 'meet:standup'] }] });
  e.ok(['report', 'B1', '-'], { cwd: wt, input: good });
  assert.deepEqual(e.json(['show', '2']).refs, ['jira:Q-1', 'meet:standup']);

  const file = path.join(e.dir, '.minions', 'events', fs.readdirSync(path.join(e.dir, '.minions', 'events'))[0]);
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const last = lines[lines.length - 1];
  const old = { id: `${last.id.split('.')[0]}.${Number(last.id.split('.')[1]) + 1}`, n: last.n + 1, at: last.at, by: 'owner', words: 'old', do: 'card.add', no: 3, title: 'from an older tool', criteria: [], tags: [], after: [], caused_by: [], rank: 3 };
  fs.appendFileSync(file, JSON.stringify(old) + '\n');
  assert.deepEqual(e.json(['show', '3']).refs, []);
  assert.match(e.ok(['list', 'refs']), /^jira:Q-1 · nothing accepted · 1 card: 1 ideas$/m);
  const board = e.json(['board']);
  assert.ok(board.columns.ready.every((c) => Array.isArray(c.refs)));
}));
