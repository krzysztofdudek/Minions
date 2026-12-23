import { runCommand } from './runs.mjs';
import { outcomesFor, speaksFor, namedVerdict, namedText, namesCheck, coversNames } from './outcomes.mjs';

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
      g.items.push({ card, index: i, tests: named.tests, every: !!named.every });
      groups.set(named.check, g);
    });
  }
  return [...groups.values()];
}

// One thing is checked: a whole run of the check that lists the tests already speaks for them, and nothing more starts; otherwise only the named tests run,
// through the check's command for chosen tests; a check without one runs nothing, and the criteria wait for its next whole run, as one measured over a whole scope always does.
// A group that names the check itself needs the whole check, as does a caller that cannot wait (always).
export function checkGroup(ctx, g, { cwd, where, batch, group, review, repo, whole = [], always = false }) {
  const { found, how } = groupPlan(ctx.board(), g, whole, always);
  if (found) return { run: found, started: false };
  if (!how) return { run: null, started: false, noSelection: true };
  const r = runCommand(ctx, { check: g.check, ...how, cwd, where, batch, group, review, repo: repo ?? null });
  return { run: ctx.board().runs.get(r.id) ?? r, started: true };
}

// the board is read in a call of its own, so no frame holds it while the check runs
function groupPlan(b, g, whole, always) {
  const found = whole.map((r) => b.runs.get(r.id) ?? r).filter((r) => b.outcomeRun(r, g.check) && !r.asked && coversNames(r, g.names)).pop();
  if (found) return { found };
  const chk = b.config.check(g.check);
  const entire = !!chk && (namesCheck(g.check, g.names) || (always && !chk.only));
  if (!entire && (!chk?.only || !g.names.length)) return {};
  return { how: { cmd: entire ? chk.cmd : chk.only, only: entire ? undefined : g.names, timeout: chk.timeout ?? 1800, exclusive: chk.exclusive, retries: chk.retries ?? 0 } };
}

// how each criterion of the group stands in the run that checked it
export function groupVerdicts(ctx, g, run) {
  return g.items.map((x) => {
    const said = run && speaksFor(run, x) ? run : null;
    const outcomes = said ? outcomesFor(said, x) : null;
    return { ...x, outcomes, verdict: namedVerdict(outcomes), text: namedText({ check: g.check, tests: x.tests, every: x.every, run: said, outcomes }) };
  });
}

export function failedNames(v) {
  return (v.outcomes ?? []).filter((y) => y.outcome === 'failed').map((y) => y.name);
}

export function redText(v) {
  return `the named tests of [run] ${v.index + 1} of ${ofCard(v.card)} fail: ${quoted(failedNames(v))}`;
}

const waiting = (g) => `${g.items.map((x) => `[run] ${x.index + 1} of ${ofCard(x.card)}`).join(', ')} wait${g.items.length > 1 ? '' : 's'} for`;

export function waitText(g) {
  if (namesCheck(g.check, g.names)) return `${waiting(g)} the next whole run of check ${g.check}`;
  if (!g.names.length) return `check ${g.check} measures every item of a scope: ${waiting(g)} its next whole run`;
  return `check ${g.check} has no command for chosen tests (checks.${g.check}.only): ${waiting(g)} its next whole run`;
}

export { quoted as quotedNames };
