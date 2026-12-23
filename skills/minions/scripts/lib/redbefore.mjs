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

// the [run] criterion of an agreed requirement the card says it breaks, when it says one
function broken(b, card) {
  const req = card.breaks?.ref ? b.cards.get(card.breaks.ref) : null;
  const index = Number.isInteger(card.breaks?.criterion) ? card.breaks.criterion - 1 : null;
  return req && index != null && req.criteria[index]?.by === 'run' ? { req, index } : null;
}

// the check that lists the result: the one the criterion it stands on names, else the board's
function checkFor(b, card, name, tree) {
  const placed = tree?.naming.find((e) => e.tests?.includes(name));
  if (placed) return placed.check;
  const served = servedCriteria(b, card);
  const before = served.map((x) => b.namedTests(x.owner, x.index)).find((n) => n?.tests.includes(name));
  return before?.check ?? checkOfTest(b, served.map((x) => x.owner.criteria[x.index]));
}

// the run of one result at the commit before the fix, with the test files of the fix in place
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

// what a report of such a fix must bring: refuses, or answers the lines it says
export function proveRedBefore(ctx, batch, { data, cards, wt, tip, tree, refuse }) {
  const lines = [];
  for (const card of shownByCommand(ctx.board(), batch, cards)) {
    const b = ctx.board();
    const raw = rawOf(b, data, card);
    const names = namesGiven(raw?.tests);
    const why = typeof raw?.no_test === 'string' ? raw.no_test.trim() : '';
    const ways = `under "cards" put ${JSON.stringify({ [card.no]: { state: 'done', tests: ['<test name>'] } })} with a test that fails at the commit before the fix and passes on it, or ${JSON.stringify({ [card.no]: { state: 'done', no_test: '<one sentence why no test can show it>' } })}`;
    const no = (what) => refuse(`card ${card.no} mends a defect shown by a command, and ${what}: ${ways}`);
    if (!names.length) {
      if (why.split(/\s+/).filter(hasWords).length < WHY_WORDS) no('its report names no result that shows the fix and no reason why there can be none');
      continue;
    }
    const at = broken(b, card);
    if (at && tree) {
      const stands = (name) => tree.placed.some((p) => p.owner === at.req.id && p.criterion === at.index && p.tests.includes(name)) || b.namedTests(at.req, at.index)?.tests.includes(name);
      const loose = names.find((n) => !stands(n));
      if (loose) no(`the result "${cut(loose, 80)}" is not named on [run] ${at.index + 1} of requirement ${at.req.no}, the criterion the defect breaks (name it under "tests": {"${at.req.no}.${at.index + 1}": ["<test name>"]})`);
    }
    const from = batch.here ? batch.base : git(wt, ['merge-base', batch.base ?? targetOf(b, batch.repo ?? null).ref, tip], { allowFail: true }).out.trim();
    if (!from) continue;
    for (const name of names) {
      const check = checkFor(ctx.board(), card, name, tree);
      if (!check) no(`no check of this board says how each test went, so the result "${cut(name, 80)}" can be read nowhere`);
      const run = runBefore(ctx, batch, wt, tip, from, check, [name]);
      if (!run) no(`check ${check} runs no chosen test, so "${cut(name, 80)}" was not run at ${short(from)}`);
      if (notRunOf(run)) no(`${check} did not run at ${short(from)}, ${notRunReason(run)} (R${run.no})`);
      const went = namedOutcomes(run, [name])[0].outcome;
      if (went !== 'failed') no(`the result "${cut(name, 80)}" ${went === 'passed' ? 'passes' : went === 'skipped' ? 'was skipped' : 'is not listed'} at ${short(from)}, the commit before the fix (R${run.no}), so it shows nothing of the defect`);
      const now = checkGroup(ctx, { check, names: [name] }, { cwd: wt, where: 'batch', batch: batch.id, repo: batch.repo ?? null, whole: ctx.board().runsOfCheck(check).filter((r) => r.batch === batch.id && r.commit === tip), always: true }).run;
      const after = now && !notRunOf(now) ? namedOutcomes(now, [name])[0].outcome : 'missing';
      if (after !== 'passed') no(`the result "${cut(name, 80)}" does not pass on your tip${now ? ` (R${now.no})` : ''}`);
      lines.push(`"${cut(name, 80)}" fails at ${short(from)} (R${run.no}, ${run.secs ?? 0} s) and passes on your tip (R${now.no}): it shows the fix of card ${card.no}`);
    }
  }
  return lines;
}
