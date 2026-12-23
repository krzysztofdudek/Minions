import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { codeOf, commitFile, git, inlineScript, makeRepo, script, withEnv, wtOf } from '../board.mjs';
import { cloneRepo } from '../helpers.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';

// two machines of one board, each with a clone of the repository its cards land in, and a check that says whether the door opens and whether it shuts
function twoShops(e) {
  const { machines: [one, two], there } = sharedBoard(e);
  const code = makeRepo(path.join(e.base, 'code'));
  for (const m of [one, two]) {
    m.shop = cloneRepo(code, path.join(e.base, `shop of ${m.name}`));
    m.ok('repo', 'add', 'shop', m.shop);
  }
  const lists = script(e, 'lists.mjs', "import fs from 'node:fs';\nfor (const what of ['opens', 'shuts']) console.log(`${fs.existsSync(`${what}.txt`) ? 'passed' : 'failed'} the door ${what}`);\n");
  one.ok('set', 'product', 'shop', ...WORDS);
  one.ok('set', 'checks.fast.cmd', script(e, 'fast.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('opens.txt') ? 0 : 1);\n"), ...WORDS);
  one.ok('set', 'checks.fast.outcomes', `command ${lists}`, ...WORDS);
  return { one, two, there };
}

// the card built, reported and landed on this machine, on the code of the shop as it stands there
function lands(e, m, no, file) {
  const wt = wtOf(m.ok('dispatch', String(no)));
  commitFile(wt, file, 'it does\n', file);
  assert.match(e.ok(['report', `B${/-B(\d+)/.exec(path.basename(wt))[1]}`, '--done', 'all'], { cwd: wt }), new RegExp(`landed at .*cards ${no} done`));
}

const check = (e, m) => e.run(['run', 'fast'], { cwd: m.shop, env: { MINIONS_ROOT: m.dir } });
const columns = (m) => Object.fromEntries(m.json('list', 'cards').cards.map((c) => [c.no, c.column]));
const doneWhen = (m, no) => m.ok('show', String(no)).split('\n').filter((line) => /^ +\d\. /.test(line)).map((line) => line.trim());

test('a machine reads the board after a check and a landing of another one, and goes on with a check and a landing of its own', withEnv(ON_TRIAL, (e) => {
  const { one, two, there } = twoShops(e);
  const door = e.leaf('The door works', ['[run:fast] it opens', '[run:fast] it shuts'], [], { cwd: one.dir });
  one.ok('probe', String(door), '--test', 'the door opens', '--criterion', '1');

  assert.match(check(e, one).all, /filed card 3 for "the door opens"/);
  two.ok('sync');
  assert.deepEqual(columns(two), columns(one));
  assert.match(doneWhen(two, door)[0], /^1\. failed: .*"the door opens" failed in a run of \d{4}-\d\d-\d\d on the target at [0-9a-f]{7} · not met while defect 3 is open on it$/);

  lands(e, one, 3, 'opens.txt');
  git(two.shop, 'pull', '-q', one.shop, 'main');
  two.ok('sync');
  assert.match(doneWhen(two, door)[0], /^1\. seen: .*"the door opens" of fast passed in a run of \d{4}-\d\d-\d\d on the target at [0-9a-f]{7}$/);
  assert.match(two.ok('show', '3'), /^batch of \S+, act \d+, commit [0-9a-f]{40}: it lies on the machine that made it$/m);
  for (const said of [two.ok('next'), two.ok('show', '3'), two.ok('show', String(door))]) assert.doesNotMatch(said, /null|undefined/);

  assert.match(check(e, two).all, /^R1 fast green/m);
  assert.equal(columns(two)[3], 'done');
  two.ok('probe', String(door), '--test', 'the door shuts', '--criterion', '2');
  two.ok('add', '--under', `${door}.2`, ...WORDS);
  lands(e, two, 4, 'shuts.txt');
  assert.deepEqual(columns(two), { 1: 'delivered', [door]: 'delivered', 3: 'done', 4: 'done' });

  git(one.shop, 'pull', '-q', two.shop, 'main');
  one.ok('sync');
  assert.deepEqual(doneWhen(one, door).map((line) => line.slice(0, 7)), ['1. seen', '2. seen']);
  assert.match(check(e, one).all, /^R\d+ fast green/m);
  assert.deepEqual(columns(one), columns(two));
  two.ok('sync');
  assert.equal(one.tip(), there());
  assert.equal(two.tip(), there());
}));

test('a result that a machine keeps for a test no criterion names stays the result of its own run, whatever another machine ran since', withEnv(ON_TRIAL, (e) => {
  const { one, two } = twoShops(e);
  const door = e.leaf('The door works', '[run:fast] it opens', [], { cwd: one.dir });
  commitFile(one.shop, 'opens.txt', 'it does\n', 'opens');
  git(two.shop, 'pull', '-q', one.shop, 'main');
  two.ok('sync');
  two.ok('probe', String(door), '--test', 'the door opens', '--criterion', '1');
  assert.match(check(e, two).all, /^R1 fast green/m);
  two.ok('edit', String(door), '--replace-c', '[run:fast] it opens wide', ...WORDS);

  git(one.shop, 'rm', '-q', 'opens.txt');
  git(one.shop, 'commit', '-qm', 'gone');
  git(two.shop, 'pull', '-q', one.shop, 'main');
  assert.match(check(e, one).all, /^R1 fast RED/m);
  two.ok('sync');
  two.ok('probe', String(door), '--test', 'the door opens', '--criterion', '1', '--why', 'it says the same');
  assert.doesNotMatch(doneWhen(two, door)[0], /^1\. seen/);
  assert.notEqual(columns(two)[door], 'delivered');
}));

test('a machine calls a check red on the target no longer once another machine saw it green on newer code', withEnv(ON_TRIAL, (e) => {
  const { one, two } = twoShops(e);
  e.leaf('The door works', '[run:fast] it opens', [], { cwd: one.dir });
  two.ok('sync');
  assert.match(check(e, two).all, /^R1 fast RED/m);
  assert.match(two.ok('next'), /fast is red on main/);
  commitFile(one.shop, 'opens.txt', 'it does\n', 'opens');
  assert.match(check(e, one).all, /^R1 fast green/m);
  two.ok('sync');
  assert.doesNotMatch(two.ok('next'), /fast is red on main/);
}));

const KINDS = ['cards', 'findings', 'batches', 'runs', 'probes', 'reviews', 'decisions', 'prunings', 'changes', 'questions', 'agents', 'tags', 'areas', 'refs', 'sources'];

// a card that a review sent back over a command, its second review and its landing, and a defect that a command shows, with its mend
function workedThrough(e, m) {
  m.ok('set', 'land.auto', 'false', ...WORDS);
  const door = e.leaf('The door works', ['[see] it opens', '[see] it shuts'], ['--area', 'doors'], { cwd: m.dir });
  const [card] = m.ok('add', '--under', `${door}.1`, '--class', 'critical', '--area', 'doors', '--tag', 'v1', '--ref', 'jira:DOOR-1', ...WORDS).match(/^\d+/m);
  const wt = wtOf(m.ok('dispatch', card));
  const inbox = path.join(m.dir, '.minions', 'local', 'inbox');
  const said = (label, args, held) => {
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, `${label}.json`), JSON.stringify(held));
    return e.ok(args, { cwd: wt, env: { MINIONS_ROOT: m.dir } });
  };
  const look = (label, findings) => {
    const out = m.ok('review', 'B1');
    m.ok('brief', label, '--code', codeOf(out));
    return said(label, ['verdict', label, '--code', codeOf(out)], { findings, covered: 'all' });
  };
  commitFile(wt, 'door.txt', 'open\n', 'the door');
  said('B1', ['report', 'B1', '--done', 'all'], {});
  const locked = inlineScript("process.exit(require('node:fs').readFileSync('door.txt', 'utf8').startsWith('locked') ? 0 : 1)");
  assert.match(look('V1', [{ title: 'the door has no lock', plain: 'Anyone walks in.', why: 'it is the front door', blocks: true, about: Number(card), breaks: { card: Number(card), quote: 'it opens' }, done: ['[see] it locks'], probe: locked }]), /^V1 changes/m);
  commitFile(wt, 'door.txt', 'locked\n', 'the lock');
  said('B1', ['report', 'B1', '--done', 'all'], {});
  look('V2', []);
  assert.match(m.ok('land', 'B1'), /landed at/);
  m.ok('set', 'land.auto', 'true', ...WORDS);

  const [defect] = m.ok('add', '--under', `${door}.2`, '--kind', 'defect', '--probe', 'test -f shuts.txt', ...WORDS).match(/^\d+/m);
  const mended = wtOf(m.ok('dispatch', defect));
  commitFile(mended, 'shuts.txt', 'it does\n', 'shuts');
  const file = path.join(e.base, 'mended.json');
  fs.writeFileSync(file, JSON.stringify({ cards: { [defect]: { state: 'done', no_test: 'a door has no test' } } }));
  assert.match(e.ok(['report', 'B2', '--file', file], { cwd: mended }), /landed at/);
  return door;
}

test('every command that reads the board works on a machine that did none of the work', withEnv(ON_TRIAL, (e) => {
  const { one, two } = twoShops(e);
  const door = workedThrough(e, one);
  one.ok('ask', 'Which colour?', '--to', 'lead', '--option', 'red', '--option', 'blue', '--default', 'red');
  one.ok('decide', 'Doors open outwards.', '--scope', 'area:doors', ...WORDS);
  one.ok('prune', String(door), 'A door for a cat', '--why', 'no cat', ...WORDS);
  fs.writeFileSync(path.join(e.base, 'ticket.txt'), 'The door has to open.\n');
  one.ok('source', 'jira:DOOR-1', '--file', path.join(e.base, 'ticket.txt'));
  const [rest] = one.ok('add', '--under', `${door}.2`, '--again', ...WORDS).match(/^\d+/m);
  one.ok('edit', String(door), '--add-c', '[see] it locks', '--with', rest, ...WORDS);
  one.ok('dispatch', rest);
  assert.match(check(e, one).all, /^R\d+ fast RED/m);
  two.ok('sync');

  const broken = [];
  // it reads, in words with every part filled in; a gate that holds and a doctor that found something exit 1
  const reads = (...args) => {
    const mayFail = ['gate', 'doctor'].includes(args[0]) ? 1 : 0;
    for (const call of [args, [...args, '--json']]) {
      const r = two.run(...call);
      if (r.code > mayFail || /internal error/.test(r.all) || (call === args && /undefined|\bnull\b/.test(r.all))) broken.push(`${call.join(' ')}: ${r.all}`);
      if (call !== args) return r.out;
    }
  };
  const shown = [];
  for (const kind of KINDS) {
    const rows = Object.values(JSON.parse(reads('list', kind))).filter(Array.isArray).flat();
    if (kind !== 'areas') for (const row of rows) reads('show', ...(kind === 'tags' ? [`tag:${row.tag}`] : kind === 'sources' ? ['source', row.ref] : kind === 'refs' ? ['ref', row.ref] : [String(row.no ?? row.label)]));
    if (rows.length) shown.push(kind);
  }
  assert.deepEqual(shown, ['cards', 'probes', 'decisions', 'prunings', 'changes', 'questions', 'tags', 'areas', 'refs', 'sources']);
  for (const args of [['next'], ['owner'], ['health'], ['stats'], ['pace'], ['today'], ['requirements'], ['requirements', String(door)], ['rules', 'worker'], ['config'], ['filed'], ['duties'], ['impact', String(door)], ['change'], ['tag'], ['outside'], ['release', '0.1.0'], ['gate'], ['gate', 'v1'], ['runs'], ['log', 'R1'], ['show', 'R1'], ['doctor']]) reads(...args);
  assert.deepEqual(broken, []);
  assert.match(two.ok('show', 'P2'), /is mended \(batch of \S+, act \d+, commit [0-9a-f]{40}\)/);
  assert.match(one.ok('show', 'P2'), /is mended \(B2\)/);
}));
