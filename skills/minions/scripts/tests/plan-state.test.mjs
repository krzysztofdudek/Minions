import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

const plan = (e) => e.json(['board']).plan;
const row = (e, no) => plan(e).cards.find((c) => c.no === no);

// The command refuses to close a tag with an unfinished card under it, so the closed state is written to the record here.
function closedOnRecord(e, tag) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  ctx.append([{ do: 'tag', tag, state: 'closed' }]);
}

test('the board state carries the plan: every tag with its family, title, state and criteria, and every card in the order work would be taken', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'Print the invoice', '--plain', 'The invoice can be printed.', '--c', '[see] it prints', '--tag', 'release:0.1', '--area', 'print', '--ref', 'jira:A-1', '--words', 'w']);
  e.ok(['add', 'Mail the invoice', '--c', '[see] it arrives', '--tag', 'release:0.1', '--tag', 'release:0.2', '--after', '1', '--words', 'w']);
  e.ok(['add', 'Agree the invoice', '--plain', 'We agree what an invoice says.', '--kind', 'requirement', '--c', '[see] it is agreed', '--tag', 'release:0.2', '--words', 'w']);
  e.ok(['add', 'Cut from the agreement', '--c', '[see] ok', '--from', '3', '--tag', 'release:0.2', '--words', 'w']);
  e.ok(['tag', 'ux', '--title', 'Looks', '--words', 'w']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.', '--tag', 'ux']);
  e.ok(['add', 'Already shipped', '--tag', 'release:0.1', '--done', '--note', 'register', '--words', 'w']);
  e.ok(['add', 'Worked first', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'Not needed', '--c', '[see] ok', '--words', 'w']);
  e.ok(['drop', '8', '--why', 'no', '--words', 'no']);
  e.ok(['tag', 'release:0.1', '--title', 'The first release', '--c', '[owner] it reads well', '--c', '[owner] it prints well', '--words', 'w']);
  e.ok(['tick', 'release:0.1', '--words', 'it reads well']);
  closedOnRecord(e, 'release:0.2');
  e.ok(['dispatch', '7', '--here']);
  e.ok(['ask', 'Which printer?', ...parts({ blocks: '1' }), '--words', 'w']);
  const p = plan(e);
  const tag = (t) => p.tags.find((x) => x.tag === t);
  assert.deepEqual(tag('release:0.1'), { tag: 'release:0.1', family: 'release', title: 'The first release', state: 'open', criteria: 2, hold: 2 });
  assert.deepEqual(tag('release:0.2'), { tag: 'release:0.2', family: 'release', title: null, state: 'closed', criteria: 0, hold: 0 });
  assert.deepEqual(tag('ux'), { tag: 'ux', family: null, title: 'Looks', state: 'open', criteria: 0, hold: 0 });
  assert.deepEqual(p.cards.map((c) => c.no), [7, 1, 2, 3, 4, 5, 6, 8], 'work in hand first, then the whole order, then what is finished');
  assert.deepEqual(row(e, 7), { no: 7, column: 'doing', word: 'in work', levels: ['pending'] });
  assert.deepEqual(row(e, 1), { no: 1, plain: 'The invoice can be printed.', column: 'ready', word: 'ready', tags: ['release:0.1'], refs: ['jira:A-1'], area: 'print', waits: [{ text: 'the answer to Q1' }], levels: ['pending'] });
  assert.deepEqual(row(e, 2), { no: 2, column: 'ready', word: 'ready', tags: ['release:0.1', 'release:0.2'], after: [1], waits: [{ card: 1 }], levels: ['pending'] });
  assert.deepEqual(row(e, 3), { no: 3, plain: 'We agree what an invoice says.', kind: 'requirement', column: 'agreed', word: 'agreed', tags: ['release:0.2'], to: [4], levels: ['pending'] });
  assert.deepEqual(row(e, 4), { no: 4, column: 'ready', word: 'ready', tags: ['release:0.2'], from: [3], levels: ['pending'] });
  assert.deepEqual(row(e, 5), { no: 5, plain: 'The page glares at night.', kind: 'idea', column: 'ideas', word: 'idea', tags: ['ux'] });
  assert.equal(row(e, 6).word, 'done');
  assert.equal(row(e, 8).word, 'dropped');
  assert.ok(!('title' in row(e, 1)), 'a row takes its title from the titles of the state');
}));

test('a card in Checking says what it waits for, and a requirement changed since agreed says so', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'Print', '--c', '[owner] it prints', '--words', 'w']);
  e.ok(['done', '1', '--note', 'printed']);
  e.ok(['add', 'Agree it', '--plain', 'We agree it.', '--kind', 'requirement', '--c', '[see] agreed', '--words', 'w']);
  e.ok(['edit', '2', '--title', 'Agree it otherwise']);
  assert.deepEqual(row(e, 1).waits, [{ text: 'your tick' }]);
  assert.equal(row(e, 1).word, 'checking');
  assert.equal(row(e, 2).word, 'changed since agreed');
  assert.deepEqual(row(e, 2).waits, [{ text: 'your agreement again' }]);
}));
