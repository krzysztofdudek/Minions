import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';
import { worktreePath, removeWorktree, targetOf } from './batches.mjs';
import { checkGroup } from './named.mjs';
import { namedOutcomes } from './outcomes.mjs';
import { notRunOf, notRunReason } from './runs.mjs';
import { checkOfTest } from './bring.mjs';
import { isTestFile, servedCriteria } from './served.mjs';
import { cut, hasWords, short } from './util.mjs';
import { breaksAt } from './proofs.mjs';

// A fix of a defect shown by a command brings a result of a check that fails before the fix and passes on it, or says why there can be none.

const WHY_WORDS = 3;

// the defect's cards a report hands in as done whose command shows them
export const shownByCommand = (b, batch, cards) => b.cardsOf(batch.active)
  .filter((c) => cards[c.id]?.state === 'done' && c.kind === 'defect' && b.liveProbes(c).some((p) => p.card === c.id));

function namesGiven(tests) {
  const lists = Array.isArray(tests) ? [tests] : tests && typeof tests === 'object' ? Object.values(tests) : [];
  return [...new Set(lists.flat().map((t) => (typeof t === 'string' ? t : t?.test)).filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()))];
}

const rawOf = (b, data, card) => Object.entries(data.cards ?? {}).find(([k]) => b.cardOf(k)?.id === card.id)?.[1];

// the [run] criteria of agreed requirements the card says it breaks; a defect filed under two has both
function broken(b, card) {
  const said = [
    ...breaksAt(b, card).map(({ req, index }) => ({ ref: req.id, criteria: [index + 1] })),
    ...(card.brings ?? []),
  ];
  const out = [];
  for (const x of said) {
    const req = b.cards.get(x.ref);
    for (const n of x.criteria ?? []) {
      if (req?.criteria[n - 1]?.by === 'run' && !out.some((y) => y.req.id === req.id && y.index === n - 1)) out.push({ req, index: n - 1 });
    }
  }
  return out;
}

// the check that lists the result: the one the criterion it stands on names, else the board's
function checkFor(b, card, name, tree) {
  const placed = tree?.naming.find((e) => e.tests?.includes(name));
  if (placed) return placed.check;
  const served = servedCriteria(b, card);
  const before = served.map((x) => b.namedTests(x.owner, x.index)).find((n) => n?.tests.includes(name));
  return before?.check ?? checkOfTest(b, served.map((x) => x.owner.criteria[x.index]));
}

// the run of these results at the commit before the fix, with the test files of the fix in place
function runBefore(ctx, batch, wt, tip, from, check, names) {
  const repoDir = ctx.repoDir(batch.repo ?? null);
  const twt = worktreePath(ctx, repoDir, `${ctx.board().loop}-before-B${batch.no}`);
  if (fs.existsSync(twt)) removeWorktree(ctx, repoDir, twt);
  fs.mkdirSync(path.dirname(twt), { recursive: true });
  git(repoDir, ['worktree', 'add', '-q', '--detach', twt, from]);
  try {
    const files = git(wt, ['diff', '--no-renames', '--diff-filter=d', '--name-only', from, tip], { allowFail: true }).out.split('\n').filter((f) => f && isTestFile(f));
    if (files.length) git(twt, ['checkout', '-q', tip, '--', ...files]);
    return checkGroup(ctx, { check, names }, { cwd: twt, where: 'other', batch: batch.id, repo: batch.repo ?? null, always: true }).run;
  } finally {
    removeWorktree(ctx, repoDir, twt);
  }
}

const WENT = { passed: 'passes', skipped: 'was skipped', missing: 'is not listed' };

// One result of these that fails before the fix and passes on it: one run for each check that lists some of them, until one holds; the line that says so, or how each ended.
function oneThatHolds(ctx, batch, card, { names, wt, tip, from, tree }) {
  const tried = [];
  const byCheck = new Map();
  for (const name of names) {
    const check = checkFor(ctx.board(), card, name, tree);
    if (check) byCheck.set(check, [...(byCheck.get(check) ?? []), name]);
    else tried.push(`no check of this board says how "${cut(name, 80)}" went`);
  }
  for (const [check, mine] of byCheck) {
    const run = runBefore(ctx, batch, wt, tip, from, check, mine);
    if (!run || notRunOf(run)) {
      tried.push(run ? `${check} did not run at ${short(from)}, ${notRunReason(run)} (R${run.no})` : `check ${check} runs no chosen test, so nothing ran at ${short(from)}`);
      continue;
    }
    const before = namedOutcomes(run, mine);
    tried.push(...before.filter((x) => x.outcome !== 'failed').map((x) => `"${cut(x.name, 80)}" ${WENT[x.outcome] ?? x.outcome} at ${short(from)}, the commit before the fix (R${run.no})`));
    const red = before.filter((x) => x.outcome === 'failed').map((x) => x.name);
    if (!red.length) continue;
    const whole = ctx.board().runsOfCheck(check).filter((r) => r.batch === batch.id && r.commit === tip);
    const now = checkGroup(ctx, { check, names: red }, { cwd: wt, where: 'batch', batch: batch.id, repo: batch.repo ?? null, whole, always: true }).run;
    const after = now && !notRunOf(now) ? namedOutcomes(now, red) : [];
    const held = after.find((x) => x.outcome === 'passed');
    if (held) return { line: `"${cut(held.name, 80)}" fails at ${short(from)} (R${run.no}, ${run.secs ?? 0} s) and passes on your tip (R${now.no}): it shows the fix of card ${card.no}` };
    tried.push(...red.map((n) => `"${cut(n, 80)}" fails before the fix and does not pass on your tip${now ? ` (R${now.no})` : ''}`));
  }
  return { tried };
}

// what a report of such a fix must bring: refuses, or answers the lines it says
export function proveRedBefore(ctx, batch, { data, cards, wt, tip, tree, refuse }) {
  const lines = [];
  for (const card of shownByCommand(ctx.board(), batch, cards)) {
    const b = ctx.board();
    const raw = rawOf(b, data, card);
    const why = typeof raw?.no_test === 'string' ? raw.no_test.trim() : '';
    if (why.split(/\s+/).filter(hasWords).length >= WHY_WORDS) continue;
    const names = namesGiven(raw?.tests);
    const ways = `under "cards" put ${JSON.stringify({ [card.no]: { state: 'done', tests: ['<test name>'] } })} with a test that fails at the commit before the fix and passes on it, or ${JSON.stringify({ [card.no]: { state: 'done', no_test: '<one sentence why no test can show it>' } })}`;
    const no = (what) => refuse(`card ${card.no} mends a defect shown by a command, and ${what}: ${ways}`);
    if (!names.length) no('its report names no result that shows the fix and no reason why there can be none');
    const at = tree ? broken(b, card) : [];
    const stands = (name) => at.some(({ req, index }) => tree.placed.some((p) => p.owner === req.id && p.criterion === index && p.tests.includes(name)) || b.namedTests(req, index)?.tests.includes(name));
    const mine = at.length ? names.filter(stands) : names;
    const where = at.map(({ req, index }) => `[run] ${index + 1} of requirement ${req.no}`).join(' or ');
    if (!mine.length) no(`none of ${names.map((n) => `"${cut(n, 80)}"`).join(', ')} is named on ${where}, which the defect breaks (name it under "tests": {"${at[0].req.no}.${at[0].index + 1}": ["<test name>"]})`);
    const from = batch.here ? batch.base : git(wt, ['merge-base', batch.base ?? targetOf(b, batch.repo ?? null).ref, tip], { allowFail: true }).out.trim();
    if (!from) continue;
    const got = oneThatHolds(ctx, batch, card, { names: mine, wt, tip, from, tree });
    if (!got.line) no(`no result it names shows the fix: ${got.tried.join('; ')}`);
    lines.push(got.line);
  }
  return lines;
}
