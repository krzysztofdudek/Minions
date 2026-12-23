import test from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, ruledByLead } from './helpers.mjs';

const PLAIN = 'You would find things sooner.';

function ask(e, text, extra) {
  e.ok(['ask', text, '--context', 'The invoice page is plain grey today.',
    '--option', 'gold => the page matches the logo', '--option', 'bone => the page is easy to print',
    '--recommend', '1', '--because', 'customers know the colour from the logo', ...extra]);
}

function setup(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoice page', '--c', '[see] it has a colour', '--words', 'w']);
  e.ok(['add', 'receipt page', '--c', '[see] it has a colour', '--words', 'w']);
  e.ok(['add', 'search box', '--kind', 'idea', '--plain', PLAIN]);
  e.ok(['add', 'deploy to production', '--for', 'owner', '--words', 'I deploy it myself']);
  ask(e, 'Which colour should the receipt use?', ['--scope', 'once', '--nothing-waits']);
  ask(e, 'Which colour should the invoice use?', ['--blocks', '1']);
  e.ok(['ask', 'may the template change?', '--to', 'outside', '--who', 'Anna', '--default', 'keep it']);
  ruledByLead(e, 'dates stay as written', ['card:1']);
}

test('owner prints the written questions whole in the order of the page, then what is to be written up, then what is read-only', withEnv({ git: false }, (e) => {
  setup(e);
  const out = e.ok(['owner']);
  const at = (re) => {
    const m = out.match(re);
    assert.ok(m, `${re} in\n${out}`);
    return m.index;
  };
  const order = [
    /^waiting on you$/m,
    /^1\. Q2: Which colour should the invoice use\? .*→ minions answer Q2 /m,
    /^ {3}context: The invoice page is plain grey today\.$/m,
    /^ {3}option 1: gold => the page matches the logo\n {3}option 2: bone => the page is easy to print\n {3}recommended: option 1, because customers know the colour from the logo\n {3}meanwhile card 1 waits$/m,
    /^2\. Q1: Which colour should the receipt use\?/m,
    /^3\. 3 {3}→ minions accept 3 --words "…"\n {3}A new idea, not agreed yet: You would find things sooner\.\n {3}Nobody works on it until you take it\.\n {3}If you say "accept", it goes into the work that is ready to start\.\n {3}If you say "put away", nobody works on it until you bring it back\.\n {3}If you say "drop", it leaves the board\.\n {3}or put it away: minions drop 3 --why "…" --words "…"\n {3}he answers an agent with: 3: accept · 3: put away · 3: drop$/m,
    /^\d+\. 4 deploy to production /m,
    /^what you only read:$/m,
    /^waiting outside: 1 question/m,
  ].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.doesNotMatch(out, /decided without asking|recorded in your name|landed since|^health:|I have seen these|dates stay as written/m);
}));

test('next and the session start print one line with the written questions and the things to write up', withEnv({ git: false }, (e) => {
  setup(e);
  const line = /^on the owner: 2 questions written · 0 things to write up · 1 idea to accept or put away · 1 task of your own {5}→ minions owner$/m;
  assert.match(e.ok(['next']), line);
  const out = e.ok(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }) });
  const context = JSON.parse(out).hookSpecificOutput.additionalContext;
  assert.match(context, /^on the owner: 2 questions written · 0 things to write up · 1 idea to accept or put away · 1 task of your own {5}→ .*owner$/m);
  assert.equal(context.split('\n').filter((l) => l.startsWith('on the owner:')).length, 1);
  assert.doesNotMatch(context, /decided without asking/);
}));

test('owner --json splits what waits, what is to be written up and what is put off', withEnv({ git: false }, (e) => {
  setup(e);
  const j = e.json(['owner']);
  assert.deepEqual(j.waiting.map((w) => [w.kind, w.label]), [['question', 'Q2'], ['question', 'Q1'], ['idea', '3'], ['task', '4']]);
  assert.deepEqual(j.to_write_up, []);
  assert.deepEqual(j.later, []);
}));

test('owner prints each sentence of his once, with what was done with it and the cards it covered', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'search box', '--kind', 'idea', '--plain', PLAIN]);
  e.ok(['accept', '1', '--words', 'Take the search box.']);
  e.ok(['decide', 'First ruling', '--scope', 'once', '--words', 'Repeated owner sentence']);
  e.ok(['decide', 'Second ruling', '--scope', 'once', '--words', 'Other owner sentence']);
  e.ok(['decide', 'Third ruling', '--scope', 'once', '--words', 'Repeated owner sentence']);
  const out = e.ok(['owner']);
  assert.equal(out.split('\n').filter((l) => l.includes('Repeated owner sentence')).length, 1, out);
  assert.match(out, /^- "Repeated owner sentence" · 2 rules · via \S+ · \S+$/m);
  assert.match(out, /^- "Take the search box\." · acceptance on 1 · via \S+ · \S+$/m);
}));
