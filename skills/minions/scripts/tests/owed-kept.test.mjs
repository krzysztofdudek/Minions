import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, git, commitFile } from './helpers.mjs';
import { engineCtx, engineTick } from '../lib/engine.mjs';
import { sessionContext } from '../lib/hook.mjs';

const PLAIN = 'The ticket in the tracker would lag behind the work.';

function board(e) {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'g', '--words', 'go', '--check', `fast=${check}`]);
}

const duties = (e, all = false) => e.json(['duties', ...(all ? ['--all'] : [])]).duties;

test('open duties show apart from what waits on the owner in next, owner, board --json, the session start and the page; an accept and the engine record them too', withEnv({}, async (e) => {
  board(e);
  e.ok(['owed', 'jira', 'enter:ready', 'Select {key}', '--words', 'the table']);
  e.ok(['add', 'idea', '--plain', PLAIN, '--ref', 'jira:A-9']);
  assert.deepEqual(duties(e), [], 'an idea is not in ready');
  e.ok(['accept', '1', '--words', 'yes']);
  assert.deepEqual(e.events().filter((x) => x.do === 'duty').map((x) => x.text), ['Select A-9'], 'the accept records the duty');

  const next = e.ok(['next']);
  assert.match(next, /^owed outside: 1 duty, for a caller with access to that system {5}→ .* duties$/m);
  assert.match(next, /^- O1 jira:A-9: "Select A-9" · the first card entered ready · since \S+ · cards 1$/m);
  assert.doesNotMatch(next, /^on the owner:/m);
  const owner = e.ok(['owner']);
  assert.match(owner, /^waiting on you: nothing$/m);
  assert.match(owner, /^owed outside: 1 duty/m);
  assert.deepEqual(e.json(['owner']).owed.map((d) => d.label), ['O1']);
  const j = e.json(['board']);
  assert.deepEqual(j.owed.map((d) => [d.label, d.ref, d.text, d.state]), [['O1', 'jira:A-9', 'Select A-9', 'open']]);
  assert.deepEqual(j.waiting, []);
  assert.equal(j.board.engine.waitsOnOwner ?? 0, 0);
  assert.ok(!j.feed.some((f) => /ref\.state/.test(f.text)));
  assert.ok(j.feed.some((f) => f.text === 'O1 owed outside for jira:A-9: Select A-9'));
  assert.match(sessionContext(engineCtx(e.dir)), /^owed outside: 1 duty/m);

  e.ok(['add', 'from the engine', '--plain', PLAIN, '--ref', 'jira:B-1']);
  const ctx = engineCtx(e.dir);
  ctx.append([{ do: 'card.accept', cards: [e.events().find((x) => x.do === 'card.add' && x.title === 'from the engine').id] }], { by: 'owner', via: 'test', words: 'take it' });
  assert.equal(e.events().filter((x) => x.do === 'duty').length, 1);
  engineTick(engineCtx(e.dir));
  assert.deepEqual(e.events().filter((x) => x.do === 'duty').map((x) => x.ref), ['jira:A-9', 'jira:B-1'], 'the engine records it at its pass');
}));
