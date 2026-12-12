import { runCommand } from './runs.mjs';
import { namedOutcomes, coversNames, namedVerdict, namedText } from './outcomes.mjs';

const quoted = (names) => names.map((t) => `"${t}"`).join(', ');
export const ofCard = (card) => `${card.kind === 'requirement' ? 'requirement' : 'card'} ${card.no}`;

// the named tests of the given cards' [run] criteria, one group per check, each group with every name once
export function namedGroups(b, cards) {
  const groups = new Map();
  for (const card of cards) {
    card.criteria.forEach((c, i) => {
      const named = c.by === 'run' ? b.namedTests(card, i) : null;
      if (!named) return;
      const g = groups.get(named.check) ?? { check: named.check, names: [], items: [] };
      for (const t of named.tests) if (!g.names.includes(t)) g.names.push(t);
      g.items.push({ card, index: i, tests: named.tests });
      groups.set(named.check, g);
    });
  }
  return [...groups.values()];
}

// One thing is checked: a whole run of the check that lists the tests already speaks for them, and nothing more starts; otherwise only the named tests run,
// through the check's command for chosen tests; a check without one runs nothing, and the criteria wait for its next whole run.
export function checkGroup(ctx, g, { cwd, where, batch, group, repo, whole = [] }) {
  const b = ctx.board();
  const found = whole.map((r) => b.runs.get(r.id) ?? r).filter((r) => b.outcomeRun(r, g.check) && !r.asked && coversNames(r, g.names)).pop();
  if (found) return { run: found, started: false };
  const chk = b.config.check(g.check);
  if (!chk?.only) return { run: null, started: false, noSelection: true };
  const r = runCommand(ctx, { check: g.check, cmd: chk.only, only: g.names, cwd, where, batch, group, repo: repo ?? null, timeout: chk.timeout ?? 1800, exclusive: chk.exclusive, retries: chk.retries ?? 0 });
  return { run: ctx.board().runs.get(r.id) ?? r, started: true };
}

// how each criterion of the group stands in the run that checked it
export function groupVerdicts(ctx, g, run) {
  return g.items.map((x) => {
    const outcomes = run ? namedOutcomes(run, x.tests) : null;
    return { ...x, outcomes, verdict: namedVerdict(outcomes), text: namedText({ check: g.check, tests: x.tests, run, outcomes }) };
  });
}

export function failedNames(v) {
  return (v.outcomes ?? []).filter((y) => y.outcome === 'failed').map((y) => y.name);
}

export function redText(v) {
  return `the named tests of [run] ${v.index + 1} of ${ofCard(v.card)} fail: ${quoted(failedNames(v))}`;
}

export function waitText(g) {
  return `check ${g.check} has no command for chosen tests (checks.${g.check}.only): ${g.items.map((x) => `[run] ${x.index + 1} of ${ofCard(x.card)}`).join(', ')} wait${g.items.length > 1 ? '' : 's'} for its next whole run`;
}

export { quoted as quotedNames };
