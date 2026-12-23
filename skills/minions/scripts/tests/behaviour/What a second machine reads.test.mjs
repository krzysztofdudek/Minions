import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { codeOf, commitFile, inlineScript, withEnv, wtOf } from '../board.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { check, twoShops } from '../Two shops kit.mjs';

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
