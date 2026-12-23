import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, makeRepo, wtOf } from '../board.mjs';

const ask = (e, flags) => e.ok(['ask', 'What now?', '--context', 'Only you can say.', '--option', 'this => it is so', '--option', 'that => it is otherwise', '--recommend', '1', '--because', 'it is small', ...flags]);
const listed = (e) => e.json(['owner']).waiting;
const moves = (e) => e.json(['next']).moves.map((m) => `${m.text} → ${m.cmd}`);

const KINDS = {
  'a tick': (e) => {
    const card = e.matter('the sign', ['--c', '[owner] it reads well']);
    e.ok(['done', String(card), '--note', 'written']);
    return { card, move: new RegExp(`^card ${card} waits for the owner's tick`) };
  },
  'a card that names agreed leaves': (e) => {
    const leaf = e.leaf('it sends invoices');
    const card = Number(e.ok(['add', '--under', `${leaf}.1`, '--kind', 'idea', '--by', 'lead']).match(/^(\d+) /m)[1]);
    return { card, move: new RegExp(`in Ideas wait.* → .* accept ${card} --note`) };
  },
  'conflict markers': (e) => {
    const card = e.card('the page', '[see] ok');
    const wt = wtOf(e.ok(['dispatch', String(card)]));
    commitFile(wt, 'page.txt', '<<<<<<< HEAD\none\n=======\ntwo\n>>>>>>> main\n', 'the page');
    e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
    return { card, move: /^B1 came back for conflict markers in page\.txt/ };
  },
  'a missing checkout': (e) => {
    const shop = makeRepo(path.join(e.base, 'shop'));
    e.ok(['repo', 'add', 'shop', shop]);
    const card = e.card('the shop', '[see] ok', ['--repo', 'shop']);
    fs.rmSync(shop, { recursive: true });
    return { card, move: new RegExp(`^card ${card} stays in Ready: no checkout of shop here`) };
  },
  'a stalled review': (e) => {
    e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
    const card = e.card('the banner');
    const start = git(e.dir, 'rev-parse', 'HEAD');
    commitFile(e.dir, 'banner.txt', 'banner\n', 'banner');
    e.ok(['land', '--here', String(card), '--since', start]);
    e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'w']);
    e.ok(['set', 'runner.reviewer.cmd', 'node -e 0', '--words', 'w']);
    e.ok(['set', 'attempts', '0', '--words', 'w']);
    e.ok(['engine', 'on', '--words', 'drive']);
    e.ok(['review', '--debt', '--by', 'second']);
    return { card, move: /^V1 of the debt is stalled/ };
  },
};

for (const [kind, setup] of Object.entries(KINDS)) {
  test(`${kind} is never an item of what waits on the owner, and stays a move of the console until a question to him takes it`, withEnv({}, (e) => {
    e.board('the product');
    const { card, move } = setup(e);
    const standing = () => moves(e).filter((m) => move.test(m)).length;
    assert.deepEqual(listed(e), []);
    assert.equal(standing(), 1, moves(e).join('\n'));
    ask(e, ['--blocks', String(card)]);
    assert.deepEqual(listed(e).map((it) => it.kind), ['question']);
    assert.equal(standing(), 0, moves(e).join('\n'));
    e.ok(['answer', 'Q1', 'as I said', '--words', 'as I said']);
    assert.deepEqual(listed(e), []);
    assert.equal(standing(), 1, moves(e).join('\n'));
  }));
}

test('No two items that wait on the owner carry the same name: a question about a thing that itself waits on him keeps a name of its own.', withEnv({ git: false }, (e) => {
  e.board('g');
  const filed = (args) => Number(e.ok(['add', ...args, '--plain', 'You would notice it.', '--by', 'agentA']).match(/^(\d+) /m)[1]);
  const matter = filed(['tidy the shelf', '--result', 'record', '--c', '[see] ok']);
  const task = filed(['sign the paper', '--for', 'owner', '--why', 'only you']);
  const signed = e.matter('the sign', ['--c', '[owner] it reads well']);
  e.ok(['done', String(signed), '--note', 'written']);
  const names = () => listed(e).map((it) => it.name).sort();
  ask(e, ['--blocks', String(matter)]);
  ask(e, ['--blocks', String(task)]);
  assert.deepEqual(names(), [String(matter), String(task), 'Q1', 'Q2'].sort());
  assert.match(e.ok(['owner']), /he answers an agent with: Q1: 1 · Q1: 2/);
  const tick = () => ask(e, ['--blocks', String(signed), '--act', `1 tick ${signed}`, '--act', `2 return ${signed}`]);
  tick();
  assert.deepEqual(names(), [String(matter), String(task), 'Q1', 'Q2', String(signed)].sort());
  tick();
  assert.deepEqual(names(), [String(matter), String(task), 'Q1', 'Q2', 'Q4', String(signed)].sort(), 'the name he was given first stays');
}));
