import assert from 'node:assert/strict';
import path from 'node:path';
import { git, commitFile, script } from './board.mjs';
import { asking } from './Random orders kit.mjs';
import { leafEntries, firstWorked } from '../lib/shipping.mjs';

export const owner = (e, ...args) => e.ok([...args, '--words', 'yes']);

// a suite with one passed test for each file of work in its folder: export.txt and export-2.txt are both the test "export"
export const SUITE = `import fs from 'node:fs';
export const cases = ['other', ...new Set(fs.readdirSync('.').filter((f) => f.endsWith('.txt')).map((f) => f.replace(/(-\\d+)?\\.txt$/, '')))];
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((n) => '<testcase classname="s" name="' + n + '"/>').join('') + '</testsuite>');
`;

// slow runs only when a test asks for it, so no landing proves a criterion by the way
export function board(e) {
  owner(e, 'init', 'a shop', '--check', `fast=${script(e, 'ok.mjs', '')}`, '--check', `slow=${script(e, 'suite.mjs', SUITE)}`);
  owner(e, 'set', 'checks.slow.outcomes', 'junit out/junit.xml');
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  owner(e, 'add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.');
}

export const numberOf = (out) => Number(out.match(/^(?:card |requirement )?(\d+)\b/m)[1]);
export const leaf = (e, title, ...criteria) => numberOf(owner(e, 'add', title, '--kind', 'requirement', '--from', '1', '--plain', `${title}.`, ...criteria.flatMap((c) => ['--c', c])));
export const card = (e, ...under) => numberOf(owner(e, 'add', ...under.flatMap((x) => ['--under', x]), '--again'));

export function commit(e, file, message = `work of ${file}`) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `${file} after ${start}\n`, message);
  return start;
}

export const land = (e, no, file, message) => e.ok(['land', '--here', String(no), '--since', commit(e, file, message)]);
export function takeOut(e, file) {
  git(e.dir, 'rm', '-q', file);
  git(e.dir, 'commit', '-qm', `${file} goes`);
}

export const met = (e, no) => (e.ok(['show', String(no)]).match(/^met on the target: (.*)$/m)?.[1] ?? '').split(' · ').slice(1).map((x) => x.endsWith(' met') && !x.endsWith('not met'));
export const wayOf = (e) => e.json(['show', 'C1']).state;
export const see = (e, no) => e.ok(['see', String(no), '--note', 'a file comes out', '--by', 'tester']);
export const prove = (e) => e.ok(['run', 'slow']);

// the board as it stands, with every past entry, run, judged review and ended batch thrown away, and with nobody to ask what git holds
export function forgetful(e) {
  const b = asking(e);
  b.events.length = 0;
  b.byId.clear();
  b.runs.clear();
  for (const index of Object.values(b.runIdx)) index.clear();
  for (const [id, r] of b.reviews) if (r.verdict) b.reviews.delete(id);
  for (const [id, x] of b.batches) if (['landed', 'reverted', 'cancelled'].includes(x.state)) b.batches.delete(id);
  b.targetMoves.clear();
  b.oracle = () => assert.fail('git was asked');
  return b;
}

export const moment = (x) => (x ? { n: x.n, day: x.at.slice(0, 10), commit: x.commit ?? x.tip ?? null } : null);

export function answers(b) {
  const criteria = {};
  for (const r of [...b.cards.values()].filter((c) => c.kind === 'requirement' && c.criteria.length)) {
    const { items } = b.ownProof(r);
    criteria[r.no] = b.criteriaMet(r).map((x, i) => ({ met: x.met, since: moment(x.since), result: items[i].run?.no ?? items[i].see?.by ?? null, broken: items[i].named?.broken?.run.no ?? null, metAt: x.metAt?.n ?? null, lostAt: x.lostAt?.do ?? null }));
  }
  const lists = { added: [], changed: [], fixed: [], removed: [] };
  for (const x of leafEntries(b, { version: '0.2.0' })) lists[x.group].push(x.leaf.no);
  const worked = Object.fromEntries([...b.cards.values()].filter((c) => c.kind === 'requirement').map((c) => [c.no, firstWorked(b, c) ?? null]));
  return { criteria, lists, worked };
}

// one export proven by a named result, and one by a look, both brought by one card
export function twoProofs(e) {
  board(e);
  const run = leaf(e, 'the list exports', '[run:slow] the export passes');
  const look = leaf(e, 'the export is seen', '[see] a file comes out');
  e.ok(['probe', String(run), '--test', 'export', '--criterion', '1']);
  const no = card(e, `${run}.1`, `${look}.1`);
  land(e, no, 'export.txt');
  const both = () => {
    prove(e);
    see(e, look);
  };
  const reads = () => [...met(e, run), ...met(e, look)];
  both();
  assert.deepEqual(reads(), [true, true]);
  return { run, look, no, both, reads };
}

// writes the version and gives what it lists
export function release(e, version) {
  const { leaves } = e.json(['release', version]);
  owner(e, 'release', version, '--write');
  git(e.dir, 'add', '-A');
  git(e.dir, 'commit', '-qm', `version ${version}`);
  return leaves.map((x) => `${x.group} ${x.no}`);
}
