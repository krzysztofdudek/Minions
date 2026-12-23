// How a file that other machines get speaks of a thing that only one machine has: a batch, a run, a review, an agent, a call of a lead. Their numbers and ids
// mean nothing elsewhere, so such a file says what the thing was in facts everybody can read: when it was made, by which act of the board, and its commit.
//
//   batch of 2026-12-23T10:00:00Z, act 1432, commit 3fa91c2…      worker of … and reviewer of … stand for the names the tool gives its agents
//
// On the machine that has the thing the fact finds it again, by all but the commit, which comes later. Where nobody has it the fact itself stands on the board,
// and is written back as it came. A second thing of one moment and one act is told by its place among them, and so is a second worker of a batch.
const FACT = /^((?:batch|run|review|agent|lead|worker|reviewer) of [^\s,]+, act \d+(?:, \d+)?)(?:, commit \w+)?(:[^]*)?$/;
const QUOTED = /"((?:[^"\\]|\\.)*)"/g;
const TOOL_NAMED = /^[wr]\d+(-\d+)?$/;
// the fields that hold who did something
const WHO = new Set(['by', 'markBy', 'reviewer']);

const NAMED = { batches: 'batch', runs: 'run', reviews: 'review', agents: 'agent', leads: 'lead' };
const COMMIT = { batches: (x) => x.landed?.commit, runs: (x) => x.commit, reviews: (x) => x.to };

// what a result tells where its run is not: everything asked of a kept result but its output and the list of its tests, which are the log of its machine
const TOLD = {
  check: null, cmd: null, repo: null, where: 'other', probe: null, commit: null, depth: null, lacks: null, dirty: false, state: 'done', exit: null, secs: null, expect: 'pass', flaky: false,
  refused: null, detached: false, endCommit: null, failing: null, configured: false, asked: null, endN: undefined, endAt: undefined, failedLanding: undefined,
};
const UNTOLD = { batch: null, group: null, review: null, tail: '', not_covered: null, pid: null, log: null, machine: null, tests: null, tests_note: null, ciBranch: null };

// the things made from their facts: they are written back as facts
const AWAY = new WeakSet();

export const isFact = (text) => typeof text === 'string' && FACT.test(text);

// parts: the maps of the board that hold what only this machine has, by their names
export function namesOf(parts) {
  const texts = new Map();
  const things = new Map();
  const people = new Map();
  const found = new Map();
  const taken = new Map();
  const nextAt = (stem) => {
    const no = (taken.get(stem) ?? 0) + 1;
    taken.set(stem, no);
    return no > 1 ? `${stem}, ${no}` : stem;
  };
  for (const [part, map] of Object.entries(parts)) {
    for (const thing of map.values()) {
      const key = nextAt(`${NAMED[part]} of ${thing.at}, act ${thing.n}`);
      const commit = COMMIT[part]?.(thing);
      const text = commit ? `${key}, commit ${commit}` : key;
      // a moment that is no plain text of a time gives no fact that could be read back
      if (!FACT.test(text)) throw new Error(`the board cannot be written: ${thing.id} in ${part} was made at ${thing.at} by act ${thing.n}, which is no moment`);
      texts.set(thing.id, text);
      things.set(thing, text);
      found.set(key, thing);
      const names = part === 'batches' ? thing.workers.map((name) => ['worker', name]) : part === 'reviews' ? [['reviewer', thing.reviewer]] : [];
      for (const [role, name] of names) {
        const who = nextAt(`${role} of ${thing.at}, act ${thing.n}`);
        if (!TOOL_NAMED.test(name) || people.has(name)) continue;
        people.set(name, who);
        found.set(who, name);
      }
    }
  }
  const factOf = (text) => {
    const cut = text.indexOf(':');
    return texts.get(text) ?? (cut > 0 && texts.has(text.slice(0, cut)) ? texts.get(text.slice(0, cut)) + text.slice(cut) : null);
  };
  const thingOf = (fact) => found.get(fact.match(FACT)?.[1]);
  const textOf = (fact) => {
    const thing = thingOf(fact);
    return thing === undefined ? fact : typeof thing === 'string' ? thing : thing.id + (fact.match(FACT)[2] ?? '');
  };
  // a text that is JSON itself, as the key a gap of a release stands under, may name such a thing in quotes
  const within = (text, change) => text.replace(QUOTED, (whole, inner) => `"${change(inner) ?? inner}"`);
  const factWithin = (text) => {
    let names = false;
    const said = within(text, (inner) => {
      const fact = texts.get(inner) ?? (isFact(inner) && thingOf(inner) === undefined ? inner : null);
      names ||= fact !== null;
      return fact;
    });
    return names ? said : null;
  };
  return {
    // the fact that stands for a text of the board, or null when the text names nothing of this machine; field: the key it stands under
    fact: (text, field) => factOf(text) ?? (text.startsWith('{"') ? factWithin(text) : null) ?? (WHO.has(field) ? people.get(text) ?? null : null) ?? (isFact(text) && thingOf(text) === undefined ? text : null),
    // the text on this board that a fact stands for
    text: (fact) => (fact.startsWith('{"') ? within(fact, textOf) : textOf(fact)),
    // the fact of a thing that stands whole in another place, or null
    factOfThing: (thing) => things.get(thing) ?? (AWAY.has(thing) ? thing.id : null),
    thing: (fact) => thingOf(fact) ?? null,
  };
}

// what a file says beside the fact of a thing that another place holds whole
export const toldOf = (thing) => (thing.kind_ === 'run' ? Object.fromEntries(Object.entries(TOLD).filter(([key, usual]) => thing[key] !== usual && thing[key] !== undefined).map(([key]) => [key, thing[key]])) : {});

// the thing as it reads where its machine's own files are not
export function elsewhere(fact, kind, told) {
  const [, at, n] = fact.match(/ of ([^\s,]+), act (\d+)/);
  const usual = kind === 'run' ? Object.fromEntries(Object.entries({ ...TOLD, ...UNTOLD }).filter(([, value]) => value !== undefined)) : {};
  const thing = { ...usual, ...told, id: fact, kind_: kind, no: null, n: Number(n), at };
  AWAY.add(thing);
  return thing;
}
