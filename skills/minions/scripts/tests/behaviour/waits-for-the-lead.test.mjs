import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, makeRepo, wtOf, codeOf } from '../board.mjs';

const ask = (e, flags) => e.ok(['ask', 'What now?', '--context', 'Only you can say.', '--option', 'this => it is so', '--option', 'that => it is otherwise', '--recommend', '1', '--because', 'it is small', ...flags]);
const listed = (e) => e.owner().waiting;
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
    ask(e, ['--blocks', String(card), '--meanwhile', '1', '--allowed-by', 'Work goes on while you ask.']);
    assert.equal(standing(), 1, moves(e).join('\n'));
    ask(e, ['--blocks', String(card)]);
    assert.deepEqual(listed(e).map((it) => it.kind), ['question', 'question']);
    assert.equal(standing(), 0, moves(e).join('\n'));
    e.ok(['answer', 'Q2', 'as I said', '--words', 'as I said']);
    assert.deepEqual(listed(e).map((it) => it.kind), ['question']);
    assert.equal(standing(), 1, moves(e).join('\n'));
  }));
}

// each item as he reads it: the name its line starts with, which must be the name its answers are read by
function heads(e) {
  const out = e.ok(['owner']).split('\n');
  const printed = [];
  out.forEach((line, i) => {
    const at = line.match(/^\d+\. ([A-Z]?\d+)\b/);
    if (!at) return;
    const says = out.slice(i + 1).find((l) => l.includes('he answers an agent with: '));
    assert.equal(says.split('he answers an agent with: ')[1].split(':')[0], at[1], line);
    printed.push(at[1]);
  });
  assert.equal(new Set(printed).size, printed.length, printed.join(' '));
  assert.deepEqual([...printed].sort(), listed(e).map((it) => it.name).sort());
  return printed.sort();
}

test('No two items that wait on the owner carry the same name: a question about a thing that itself waits on him keeps a name of its own.', withEnv({}, (e) => {
  e.board('the product');
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
  e.ok(['set', 'review.standard', 'before', '--words', 'w']);
  const demo = e.matter('a demo', ['--result', 'show', '--plain', 'You see the demo.']);
  const cwd = wtOf(e.ok(['dispatch', String(demo)]));
  e.ok(['report', 'B1', '-'], { cwd, input: JSON.stringify({ cards: { [demo]: { state: 'done', proof: 'open it' } }, links: ['https://example.com/demo'] }) });
  const opened = e.ok(['review', 'B1']);
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'V1.json'), JSON.stringify({ findings: [], covered: 'all of it' }));
  e.ok(['verdict', 'V1', '--code', codeOf(opened)]);
  e.ok(['done', String(demo), '--note', 'read', '--by', 'lead']);
  assert.deepEqual(heads(e), [String(demo)]);
  ask(e, ['--blocks', String(demo), '--meanwhile', '1', '--allowed-by', 'Work goes on while you ask.']);
  assert.deepEqual(heads(e), [String(demo), 'Q1'].sort());
  e.ok(['later', String(demo), '--words', 'later']);
  assert.deepEqual(heads(e), ['Q1'], 'the card\'s number names the shown result, not the question about it');
  e.ok(['later', String(demo), '--back', '--words', 'now']);
  const signed = e.matter('the sign', ['--c', '[owner] it reads well']);
  e.ok(['done', String(signed), '--note', 'written']);
  const tick = () => ask(e, ['--blocks', String(signed), '--act', `1 tick ${signed}`, '--act', `2 return ${signed}`]);
  tick();
  tick();
  const filed = (args) => Number(e.ok(['add', ...args, '--plain', 'You would notice it.', '--by', 'agentA']).match(/^(\d+) /m)[1]);
  const matter = filed(['tidy the shelf', '--result', 'record', '--c', '[see] ok']);
  const task = filed(['sign the paper', '--for', 'owner', '--why', 'only you']);
  ask(e, ['--blocks', String(matter)]);
  ask(e, ['--blocks', String(task)]);
  assert.deepEqual(heads(e), [String(demo), String(signed), String(matter), String(task), 'Q1', 'Q3', 'Q4', 'Q5'].sort());
}));

test('The line printed when a card is filed in Ideas names the same holder as next and show do.', withEnv({}, (e) => {
  e.board('the product');
  const leaf = e.leaf('it sends invoices');
  const filed = e.ok(['add', '--under', `${leaf}.1`, '--kind', 'idea', '--by', 'lead']);
  const card = Number(filed.match(/^(\d+) /m)[1]);
  assert.match(filed, /ideas \(waits for the session that leads the board: .* accept \d+ --note/);
  assert.match(moves(e).join('\n'), new RegExp(`accept ${card} --note`));
  assert.match(e.ok(['show', String(card)]), /^held by: the session that leads the board/m);
  const other = e.ok(['add', 'a shelf', '--result', 'record', '--c', '[see] ok', '--plain', 'A shelf.', '--by', 'agentA']);
  assert.match(other, /ideas \(waits for the owner: .* accept \d+ --words/);
}));

test('For a card in Ideas whose requirement is put away or dropped, next offers a step that is not refused.', withEnv({}, (e) => {
  e.board('the product');
  const gone = e.leaf('it sends invoices');
  const kept = e.leaf('it sends reminders');
  const card = Number(e.ok(['add', '--under', `${gone}.1`, '--kind', 'idea', '--by', 'lead']).match(/^(\d+) /m)[1]);
  e.ok(['drop', String(gone), '--why', 'no', '--words', 'no']);
  const step = moves(e).find((m) => m.includes(`card ${card} in Ideas`));
  assert.match(step, new RegExp(`edit ${card} --under <requirement>\\.<n>$`), moves(e).join('\n'));
  assert.doesNotMatch(moves(e).join('\n'), new RegExp(`accept ${card}( |$)`));
  e.ok(['edit', String(card), '--under', `${kept}.1`]);
  e.ok(['accept', String(card), '--note', 'it is ordered']);
}));
