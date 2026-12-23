import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, makeRepo, wtOf } from '../board.mjs';

const PLAIN = 'The prices of three suppliers stand side by side.';
const RECORDED = /^result: record$/m;
const REQUIREMENT = ['add', 'the till opens', '--kind', 'requirement', '--plain', 'The till opens.', '--c', '[see] it opens', '--words', 'w'];

function refused(e, args, what, opts) {
  let r;
  assert.equal(e.wrote(() => { r = e.run(args, opts); }, opts), false, `${args.join(' ')} records nothing`);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, what);
  return r.err;
}

const reported = (e, batch, cards, opts) => e.ok(['report', batch, '-'], { ...opts, input: JSON.stringify({ cards }) });

test('on a board that names no product a card with words of its own is a matter and stays one once a product is named, and a requirement or a card that names a repository is refused with the command that names the product', withEnv({ git: false }, (e) => {
  assert.match(e.board('my notes'), /this board names no product repository, so it holds matters, work that changes no product/);
  const api = makeRepo(path.join(e.base, 'api'));
  e.ok(['repo', 'add', 'api', api]);
  const till = Number(e.ok(['add', 'compare the prices', '--c', '[see] each has its source', '--words', 'w']).match(/^(\d+) ready/m)[1]);
  const listed = path.join(e.base, 'list.json');
  fs.writeFileSync(listed, JSON.stringify([{ title: 'ask the bank', plain: PLAIN }, { title: 'a wrong total', kind: 'defect', plain: PLAIN }]));
  e.ok(['add', '--file', listed]);
  const matters = [till, till + 1, till + 2];
  for (const no of matters) assert.match(e.ok(['show', String(no)]), RECORDED);

  const names = /this board names no product repository.*; nothing is recorded\ndo: name the product, .* set product api, then .* add /;
  refused(e, REQUIREMENT, names);
  refused(e, ['add', 'a page', '--repo', 'api', '--words', 'w'], names);
  refused(e, ['add', 'a page', '--result', 'merge', '--words', 'w'], names);
  refused(e, ['edit', String(till), '--repo', 'api', '--words', 'w'], /do: name the product, .* set product api, then .* edit /);
  refused(e, ['edit', String(till), '--result', 'merge', '--words', 'w'], /do: name the product, .* set product api, then .* edit /);
  refused(e, ['requirements', 'import', path.join(e.base, 'nowhere')], /do: name the product, .* set product api, then .* import /);
  fs.writeFileSync(listed, JSON.stringify([{ title: 'one more', plain: PLAIN }, { title: 'a page', plain: PLAIN, repo: 'web' }]));
  refused(e, ['add', '--file', listed], /card 2 of the list: this board names no product repository.* set product web, then /s);

  e.ok(['set', 'product', 'api', '--words', 'w']);
  for (const no of matters) assert.match(e.ok(['show', String(no)]), RECORDED);
  assert.equal(fs.realpathSync(wtOf(e.ok(['dispatch', String(till)]))), fs.realpathSync(e.dir), 'it is worked in the folder of the board, not in the product');
  e.ok(REQUIREMENT);
  refused(e, ['add', 'a page', '--words', 'w'], /a card that changes the product holds no text of its own/);
}));

test('an own task handed back to the agents on a board that names no product is a matter still', withEnv({ git: false }, (e) => {
  e.board();
  const no = e.matter('call the bank', ['--for', 'owner']);
  e.ok(['edit', String(no), '--for', 'agents', '--words', 'w']);
  assert.match(e.ok(['show', String(no)]), RECORDED);
}));

test('init at the top of a repository names that repository as the product, and init in a plain folder or below the top names none', withEnv({}, (e) => {
  assert.match(e.board('a shop'), /^product repo: the repository this board lies in, /m);
  assert.match(e.ok(['config']), /^product = repo$/m);
  assert.match(e.ok(['repo']), /^repo at /m);
  const plain = path.join(e.base, 'notes');
  const below = path.join(makeRepo(path.join(e.base, 'my shop')), 'Topics');
  for (const cwd of [plain, below]) {
    fs.mkdirSync(cwd);
    assert.doesNotMatch(e.board('g', [], { cwd }), /^product /m);
    assert.match(e.ok(['config'], { cwd }), /^product = \(none\)$/m);
  }
  const top = { cwd: path.dirname(below) };
  assert.match(e.board('g', [], top), /^product my-shop: /m);
}));

const gitState = (dir) => [git(dir, 'for-each-ref', '--format=%(refname)', 'refs/heads'), git(dir, 'worktree', 'list', '--porcelain'), git(dir, 'rev-parse', 'HEAD')];

const finishedByItsReport = (e, withProduct) => {
  e.board('g', ['--check', 'fast=node -e "process.exit(1)"']);
  const before = withProduct ? gitState(e.dir) : null;
  const met = e.matter('compare the prices', ['--c', '[run] the note holds each price']);
  const bare = e.matter('ask the three banks');

  const first = wtOf(e.ok(['dispatch', String(met)]));
  fs.writeFileSync(path.join(first, 'Prices.md'), 'prices\n');
  assert.match(reported(e, 'B1', { [met]: { state: 'done', proof: 'Prices.md' } }, { cwd: first }), new RegExp(`^B1 recorded: .* · cards ${met} done$`, 'm'));
  assert.equal(e.thing(met).column, 'done');

  const second = wtOf(e.ok(['dispatch', String(bare)]));
  const nothing = e.run(['report', 'B2', '-'], { cwd: second, input: JSON.stringify({ cards: { [bare]: 'done' } }) });
  assert.match(nothing.err, /its report records nothing: .*or write the result in /);
  fs.writeFileSync(path.join(second, 'Banks.md'), 'rates\n');
  reported(e, 'B2', { [bare]: { state: 'done', proof: 'Banks.md' } }, { cwd: second });
  assert.equal(e.thing(bare).column, 'checking', 'no criterion says when it is done');
  assert.match(e.ok(['show', String(bare)]), /held by: the session that leads the board, which reads its report and closes it/);
  const next = e.ok(['next']);
  assert.match(next, new RegExp(`card ${bare} is reported and names no criterion: read its report and close it\\s+→ .*done ${bare} --note`));
  assert.match(next, /debt \d cards?, 0 lines/);
  const moves = e.json(['next']).moves.map((x) => `${x.text} ${x.cmd}`).join('\n');
  assert.doesNotMatch(moves, /\btarget\b|\bland\b|main|reference/);
  assert.match(e.run(['done', String(bare), '--note', 'read', '--by', 'w2']).err, new RegExp(`closing card ${bare}, a matter with no criterion is the console's`));
  e.ok(['done', String(bare), '--note', 'read']);
  assert.equal(e.thing(bare).column, 'done');

  for (const batch of ['B1', 'B2']) {
    const x = e.thing(batch);
    assert.equal(x.branch ?? null, null);
    assert.equal(x.landed?.commit ?? null, null);
    assert.equal(x.landed?.lines ?? 0, 0);
  }
  if (withProduct) {
    assert.deepEqual(gitState(e.dir), before, 'no branch, no worktree and no commit');
    assert.doesNotMatch(e.ok(['release', '0.1.0']), /prices|banks/i);
  }
};

test('on a board with a product a matter is done by the report that meets its criteria, one with no criterion waits for the lead to close it, and neither has a branch, a worktree, a landing, a release note line or debt in lines', withEnv({}, (e) => finishedByItsReport(e, true)));
test('on a board with no product a matter is done by the report that meets its criteria, one with no criterion waits for the lead to close it, and next names no move about a target branch', withEnv({ git: false }, (e) => finishedByItsReport(e, false)));

test('work done before the board named its product still proves its requirements, and stands in one debt with the work done after', withEnv({}, (e) => {
  e.board('a shop', e.passing());
  const till = e.card('a till', '[run] it opens');
  const [sign, lamp] = ['a sign', 'a lamp'].map((title) => e.card(title));
  const leafOf = (card) => e.thing(card).brings[0].requirement;
  const land = (card, batch) => {
    const wt = wtOf(e.ok(['dispatch', String(card)]));
    commitFile(wt, `${card}.txt`, 'x\n', 'the work');
    assert.match(e.ok(['report', batch, '--done', 'all'], { cwd: wt }), new RegExp(`${batch} landed at`));
  };
  e.ok(['set', 'product', 'none', '--words', 'w']);
  land(till, 'B1');
  land(sign, 'B2');
  assert.equal(e.thing('B1').repo ?? null, null);
  assert.equal(e.thing(leafOf(till)).stage, 'delivered');

  e.ok(['set', 'product', 'repo', '--words', 'w']);
  assert.equal(e.thing(leafOf(till)).stage, 'delivered', 'a run and a landing that name no repository belong to the product');
  assert.equal(e.thing(till).column, 'done');
  const door = e.card('a door', '[run] it opens');
  land(door, 'B3');
  e.ok(['run', 'fast']);
  assert.deepEqual([till, door].map((card) => e.thing(leafOf(card)).stage), ['delivered', 'delivered']);
  land(lamp, 'B4');
  assert.match(e.run(['gate']).all, /^debt: 4 cards, 4 lines/m, 'the debt is one, not one for each way its repository is named');
}));

test('a board at the top of a repository goes on working its cards there when the product is named on a machine that never recorded its folder', withEnv({}, (e) => {
  e.board('a shop', e.passing());
  const till = e.card('a till', '[run] it opens');
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'repos.json'));
  const wt = wtOf(e.ok(['dispatch', String(till)]));
  commitFile(wt, 'a.txt', 'a\n', 'the work');
  assert.match(e.ok(['run', 'fast'], { cwd: wt }), /green/);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at/);
  assert.equal(e.thing(till).column, 'done');
}));

const takenOut = (e, opts = {}) => {
  e.board('a plan', ['--local'], opts);
  e.ok(['trace', 'out', '--words', 'this board builds no product'], opts);
};

test('on a board that names no product and was taken out of tracing, a card found in a report and one found in a verdict are matters, get no branch and stay matters once a product is named, and the worker is asked for no requirement', withEnv({ git: false }, (e) => {
  const work = makeRepo(path.join(e.base, 'work'));
  const at = { cwd: path.join(work, 'Topics', 'Plan') };
  fs.mkdirSync(at.cwd, { recursive: true });
  takenOut(e, at);
  const matter = e.matter('ask the bank', ['--class', 'critical', '--c', '[see] ok'], at);
  const place = { cwd: wtOf(e.ok(['dispatch', String(matter)], at)) };
  assert.doesNotMatch(e.ok(['brief', 'B1'], place), /requirement/);
  const finding = { title: 'ask the second bank', plain: PLAIN, why: 'it was named', beyond: true };
  e.ok(['report', 'B1', '-'], { ...place, input: JSON.stringify({ cards: { [matter]: { state: 'done', proof: 'asked', doc: '# Rates' } }, found: [{ ...finding, kind: 'task', criteria: ['[see] it is asked'] }] }) });
  const code = e.ok(['review', 'B1'], at).match(/--code (\w+)/)[1];
  assert.doesNotMatch(e.ok(['brief', 'V1', '--code', code], at), /proposed requirement/);
  e.ok(['verdict', 'V1', '-', '--code', code], { ...at, input: JSON.stringify({ findings: [{ ...finding, title: 'ask the third bank', kind: 'task', blocks: false, difficulty: 'ordinary', done: ['[see] it is asked'] }], covered: 'the note', not_covered: 'nothing' }) });
  const found = [matter + 1, matter + 2];
  for (const no of found) {
    e.ok(['accept', String(no), '--words', 'w'], at);
    assert.match(e.ok(['show', String(no)], at), RECORDED);
  }
  e.ok(['dispatch', String(found[0])], at);
  assert.equal(e.thing('B2', at).branch ?? null, null);
  e.ok(['repo', 'add', 'api', makeRepo(path.join(e.base, 'api'))], at);
  e.ok(['set', 'product', 'api'], at);
  for (const no of found) {
    const shown = e.ok(['show', String(no)], at);
    assert.match(shown, RECORDED);
    assert.doesNotMatch(shown, /repo api/);
  }
}));

test('a report on a board that names no product is refused when an entry it found is about a requirement', withEnv({ git: false }, (e) => {
  e.board();
  const matter = e.matter('ask the bank');
  const place = wtOf(e.ok(['dispatch', String(matter)]));
  for (const entry of [{ under: '1.1', test: 'it opens' }, { kind: 'requirement', title: 'it opens', plain: PLAIN, criteria: ['[see] ok'] }]) {
    const input = JSON.stringify({ cards: { [matter]: { state: 'done', doc: '# Rates' } }, found: [entry] });
    refused(e, ['report', 'B1', '-'], /is about a requirement, a promise of a product, and this board names no product/, { cwd: place, input });
  }
}));

test('trace start on a board that names no product is refused with the command that names it and records nothing, also after trace out', withEnv({ git: false }, (e) => {
  const start = ['trace', 'start', '--words', 'w'];
  const names = /this board names no product repository.*nothing is recorded\ndo: name the product, .* set product <repository name>, then .* trace start/;
  e.board();
  refused(e, start, names);
  const out = path.join(e.base, 'out');
  fs.mkdirSync(out);
  takenOut(e, { cwd: out });
  refused(e, start, names, { cwd: out });
}));

test('a matter worked in a folder too big to compare is reported by the file its proof names there, and a proof that names none is refused', withEnv({ git: false }, (e) => {
  const many = path.join(e.dir, 'many');
  fs.mkdirSync(many);
  for (let i = 0; i < 2001; i++) fs.writeFileSync(path.join(many, `${i}.txt`), '');
  e.board();
  const matter = e.matter('ask the bank', ['--c', '[run] the note holds the rates']);
  const place = wtOf(e.ok(['dispatch', String(matter)]));
  const hand = (proof) => ['report', 'B1', '-', { cwd: place, input: JSON.stringify({ cards: { [matter]: { state: 'done', proof } } }) }];
  for (const proof of ['the rates are asked', 'Bank rates.md holds the rates', '../repo.txt holds them']) {
    const args = hand(proof);
    refused(e, args.slice(0, 3), /its report records nothing: .*or write the result in .* and name the file in "proof"/, args[3]);
  }
  fs.writeFileSync(path.join(place, 'Bank rates.md'), 'rates\n');
  assert.match(reported(e, 'B1', { [matter]: { state: 'done', proof: 'Bank rates.md holds the rates.' } }, { cwd: place }), new RegExp(`cards ${matter} done`));
}));

test('work done before the board named its product keeps its places in the code, and a release after the naming follows the one before it', withEnv({}, (e) => {
  e.board('a shop', e.passing());
  const land = (card, title, batch) => {
    const wt = wtOf(e.ok(['dispatch', String(card)]));
    commitFile(wt, `${title}.txt`, 'x\n', 'the work');
    e.ok(['report', batch, '--done', 'all'], { cwd: wt });
    e.ok(['run', 'fast']);
    return e.thing(card).brings[0].requirement;
  };
  const product = (name) => e.ok(['set', 'product', name, '--words', 'w']);
  const built = (version) => e.json(['release', version]).leaves.map((x) => x.no);
  const first = e.card('till', '[run] it opens');
  product('none');
  const till = land(first, 'till', 'B1');
  assert.deepEqual(built('0.1.0'), [till]);
  e.ok(['release', '0.1.0', '--write', '--words', 'w']);
  git(e.dir, 'add', 'CHANGELOG.md');
  git(e.dir, 'commit', '-q', '-m', 'the version');

  product('repo');
  const top = e.thing(till).links.from;
  const served = (file) => e.json(['impact', `file:${file}`]).served.map((x) => x.requirement).filter((no) => !top.includes(no));
  assert.deepEqual(served('till.txt'), [till]);
  const door = land(e.card('door', '[run] it opens'), 'door', 'B2');
  assert.deepEqual([served('till.txt'), served('door.txt')], [[till], [door]]);
  assert.deepEqual(built('0.2.0'), [door]);
}));
