import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { append } from '../lib/store.mjs';

const ctxOf = (e, args = [], command = 'test') => {
  const ctx = new Ctx({ args: parseArgs(args), cwd: e.dir, env: e.env(), stdin: () => '', command });
  ctx.root = e.dir;
  return ctx;
};

const readyCard = (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a task', '--plain', 'p', '--c', '[see] it is there', '--words', 'yes']);
};

test('a record that holds a card both carried and in an open batch names its two carriers in show and doctor, and gives it no further batch', withEnv({}, (e) => {
  readyCard(e);
  e.ok(['dispatch', '1']);
  const id = [...ctxOf(e).board().cards.values()].find((c) => c.no === 1).id;
  append(e.dir, { by: 'lead' }, [{ do: 'card.carry', card: id, carrier: 'a design thread', progress: 'p.md' }], e.env());
  const shown = e.json(['show', '1']);
  assert.deepEqual(shown.carriers, ['B1', 'a design thread']);
  assert.match(e.ok(['show', '1']), /^card 1 has two carriers: B1 and a design thread outside a batch: no further batch is given it; one of them lets it go: .*carry 1 --off --why "…".* or .*cancel B1 --why "…"/m);
  assert.match(e.ok(['doctor']), /^card 1 has two carriers: B1 and a design thread outside a batch: one of them lets it go/m);
  e.ok(['cancel', 'B1', '--why', 'the thread carries it']);
  assert.match(e.run(['dispatch', '1']).err, /card 1 is carried outside a batch by a design thread/);
  assert.doesNotMatch(e.ok(['doctor']), /two carriers/);
}));
