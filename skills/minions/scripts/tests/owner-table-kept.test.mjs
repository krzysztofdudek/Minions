import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, parts } from './helpers.mjs';
import { OWNER_ACTS, keyAct } from '../lib/owneracts.mjs';

// 1 and 2 are accepted, 3 is a task and 4 an idea filed without his words, D1 is his rule, Q1 his question
function board(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'menu', '--c', '[see] the menu shows', '--area', 'a', '--words', 'the menu']);
  e.ok(['add', 'footer', '--c', '[see] the footer shows', '--area', 'b', '--words', 'the footer']);
  e.ok(['add', 'header', '--c', '[see] the header shows', '--plain', 'The page has no header, so a reader does not know where he is.']);
  e.ok(['add', 'a dark mode', '--kind', 'idea', '--plain', 'You would read the page at night without glare.']);
  e.ok(['decide', 'answers stay short', '--scope', 'all', '--words', 'krótko']);
  e.ok(['ask', 'Which colour does the menu take?', ...parts({ blocks: 1 })]);
}

// the console's acts: each once took his words, and the session that leads the board now does it without them
const CONSOLE = [
  [['set', 'wip', '2'], 'config'],
  [['engine', 'on'], 'engine'],
  [['tag', 'rel', '--title', 'Release'], 'tag'],
  [['tag', 'rel', '--park'], 'tag'],
  [['edit', '1', '--needs', 'vpn'], 'card.edit'],
  [['accept', '3'], 'card.accept'],
  [['drop', '3', '--why', 'not needed now'], 'card.mark'],
];

// his acts: only his words sign them
const OWNER = [
  [['goal', 'a new goal'], 'goal'],
  [['set', 'mode', 'strict'], 'setting'],
  [['set', 'runner.worker.cmd', 'node -e 0'], 'setting'],
  [['set', 'checks.fast.cmd', 'node -e 0'], 'setting'],
  [['set', 'sync.push', 'true'], 'setting'],
  [['set', 'engine.tags', 'rel'], 'setting'],
  [['set', 'push.branch', 'next'], 'setting'],
  [['set', 'deliver.remote', 'origin'], 'setting'],
  [['share'], 'share'],
  [['accept', '4'], 'idea'],
  [['tick', '1'], 'tick'],
  [['return', '1'], 'tick'],
  [['answer', 'Q1', 'red'], 'answer'],
  [['later', 'Q1'], 'answer'],
  [['decide', 'never push on a Friday', '--scope', 'all', '--boundary'], 'rule'],
  [['trace', 'out'], 'trace'],
  [['owed', 'jira', 'enter:doing', 'Move {key}'], 'owed'],
  [['close'], 'close'],
];

test('the console does each console act without his words, recorded as acts of the lead, and each act of the table of his is refused without them', withEnv({}, (e) => {
  board(e);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'start them so']);
  for (const [args, act] of OWNER) {
    assert.ok(act in OWNER_ACTS, `${act} is a row of the table`);
    const before = e.events().length;
    const r = e.run(args);
    assert.equal(r.code, 1, `${args.join(' ')}: ${r.all}`);
    assert.match(r.err, /is the owner's: it needs his exact words\ntry: .*--words "<the owner's exact words>"/, args.join(' '));
    assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
  }
  for (const [args, kind] of CONSOLE) {
    const before = e.events().length;
    e.ok(args);
    const written = e.events().slice(before).filter((x) => x.do === kind);
    assert.ok(written.length, `${args.join(' ')} records a ${kind}`);
    assert.deepEqual([...new Set(written.map((x) => x.by))], ['lead'], args.join(' '));
    assert.ok(written.every((x) => x.words === undefined), `${args.join(' ')} carries no words`);
  }
  const req = e.ok(['add', 'invoices add up', '--kind', 'requirement', '--c', '[owner] a total is the sum of its lines', '--plain', 'An invoice would show a wrong total.']).match(/^(\d+)\b/m)[1];
  const agreeing = e.run(['accept', req]);
  assert.equal(agreeing.code, 1, agreeing.all);
  assert.match(agreeing.err, new RegExp(`only proposes a requirement: agreeing requirement ${req} takes the owner's words; nothing is recorded`), 'agreeing what a requirement promises stays his');
  assert.deepEqual(['sync.push', 'engine.tags', 'push.branch', 'push.ci', 'deliver', 'deliver.remote', 'deliver.api', 'merge.by', 'merge.by.api', 'mode', 'checks.fast.cmd', 'pr.status', 'protect.paths', 'wip'].map(keyAct), ['owner', 'owner', 'owner', 'owner', 'owner', 'owner', 'owner', 'owner', 'owner', 'owner', 'owner', 'owner', 'owner', 'free']);
}));
