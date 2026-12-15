import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

test('a lead call decides only for its own cards and cannot replace, overturn or narrow a rule of the lead or the owner', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'menu', '--c', '[see] the menu shows', '--area', 'a', '--words', 'the menu']);
  e.ok(['add', 'footer', '--c', '[see] the footer shows', '--area', 'b', '--words', 'the footer']);
  e.ok(['decide', 'answers stay short', '--scope', 'all', '--words', 'krótko']);
  e.ok(['decide', 'the menu stays on the left', '--scope', 'area:a']);
  const ctx = libCtx(e);
  const card = [...ctx.board().cards.values()].find((c) => c.no === 1);
  ctx.append([{ do: 'lead.open', no: 1, situation: 'wait', ref: card.id, key: `unheld:${card.id}`, cards: [card.id] }]);
  const writer = e.events()[0].id.split('.')[0];
  const call = { env: { MINIONS_AGENT: `${writer}-L1`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } };

  const refused = (args, why) => {
    const before = e.events().length;
    const r = e.run(args, call);
    assert.equal(r.code, 1, `${args.join(' ')}: ${r.all}`);
    assert.match(r.err, why, args.join(' '));
    assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
  };
  refused(['decide', 'the menu is blue', '--scope', 'all'], /L1 decides one thing: a ruling of it reaches only its own card \(1\), and --scope all reaches beyond it; a wider rule is the lead's; nothing is recorded\ntry: .*decide "the menu is blue" --scope card:1$/m);
  refused(['decide', 'the menu is blue', '--scope', 'area:a'], /reaches only its own card \(1\), and --scope area:a reaches beyond it/);
  refused(['decide', 'the menu is blue', '--scope', 'card:1,2'], /reaches only its own card \(1\)/);
  refused(['decide', 'answers stay long', '--scope', 'card:1', '--replaces', 'D1'], /L1 decides one thing: replacing or ruling over D1, a rule of the owner, is not its to change; it waits for the lead; nothing is recorded\ntry: .*lead L1 --waits --note/);
  refused(['decide', 'the menu goes right', '--scope', 'card:1', '--replaces', 'D2'], /replacing or ruling over D2, a rule of the lead, is not its to change/);
  refused(['decide', 'the menu goes right', '--scope', 'card:1', '--over', 'D2'], /replacing or ruling over D2, a rule of the lead, is not its to change/);
  refused(['overturn', 'D2'], /L1 decides one thing: overturning D2, a rule of the lead, is not its to change/);
  refused(['narrow', 'D1', '--scope', 'card:1'], /L1 decides one thing: narrowing D1, a rule of the owner, is not its to change/);

  assert.match(e.ok(['decide', 'the menu is blue', '--scope', 'card:1'], call), /^D3 recorded: /m);
  const d = e.events().at(-1);
  assert.deepEqual([d.do, d.by, d.agent], ['decision', 'lead', 'L1']);
  e.ok(['decide', 'answers stay long', '--scope', 'all', '--replaces', 'D1']);
  assert.equal(e.events().at(-1).by, 'lead', 'the console replaces his rule in its own name');
}));

test('an answer from a lead call reaches only the cards of the call: one with a wider scope is refused with nothing recorded, one with no scope or on its cards records', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'menu', '--c', '[see] the menu shows', '--words', 'the menu']);
  e.ok(['add', 'footer', '--c', '[see] the footer shows', '--words', 'the footer']);
  for (let i = 0; i < 3; i++) e.ok(['ask', 'Which colour does the menu take?', '--to', 'lead', '--default', 'the colour it has', '--blocks', '1']);
  const ctx = libCtx(e);
  const b = ctx.board();
  const card = [...b.cards.values()].find((c) => c.no === 1);
  const q1 = [...b.questions.values()].find((x) => x.no === 1);
  ctx.append([{ do: 'lead.open', no: 1, situation: 'stuck', ref: q1.id, cards: [card.id] }]);
  const writer = e.events()[0].id.split('.')[0];
  const call = { env: { MINIONS_AGENT: `${writer}-L1`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } };

  for (const scope of ['all', 'card:1,2']) {
    const before = e.events().length;
    const r = e.run(['answer', 'Q1', 'red, and every menu and footer is red from now on', '--scope', scope], call);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, new RegExp(`L1 decides one thing: a ruling of it reaches only its own card \\(1\\), and --scope ${scope} reaches beyond it; a wider rule is the lead's; nothing is recorded`));
    assert.equal(e.events().length, before);
  }
  const scopeOf = (no) => e.events().find((x) => x.do === 'decision' && x.answers === [...libCtx(e).board().questions.values()].find((q) => q.no === no).id).scope;
  e.ok(['answer', 'Q1', 'red'], call);
  assert.deepEqual(scopeOf(1), [`card:${card.id}`]);
  e.ok(['answer', 'Q2', 'red', '--scope', 'card:1'], call);
  assert.deepEqual(scopeOf(2), [`card:${card.id}`]);
  e.ok(['answer', 'Q3', 'red everywhere', '--scope', 'all']);
  assert.deepEqual(scopeOf(3), ['all'], 'the session that leads the board answers for the whole board');
}));
