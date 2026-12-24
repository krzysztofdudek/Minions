// How a file that other machines get speaks of a thing that only one machine has: a batch, a run, a review, an agent, a call of a lead. Their numbers and ids
// mean nothing elsewhere, so such a file says what the thing was in facts everybody can read: when it was made, by which act of the board, and its commit.
//
//   batch of 2026-12-23T10:00:00Z, act 1432, commit 3fa91c2…      worker of … and reviewer of … stand for the names the tool gives its agents
//
// On the machine that has the thing the fact finds it again, by all but the commit, which comes later. Where nobody has it the fact itself stands on the board,
// and is written back as it came. A second thing of one moment and one act is told by its place among them, and so is a second worker of a batch.
const ROLES = 'batch|run|review|agent|lead|worker|reviewer|agent name|lead name';
const ONE = `((?:${ROLES}) of [^\\s,"]+, act \\d+(?:, \\d+)?)(?:, commit \\w+)?`;
const FACT = new RegExp(`^${ONE}$`);
const FACTS = new RegExp(ONE, 'g');
const TOOL_NAMED = /^[wr]\d+(-\d+)?$/;

// An id names one thing and nobody makes one up, so it is found under whatever field it stands, also as a key, alone or in a text the tool put together, as
// merge:<id>. In a sentence it stays, for the words are somebody's; a test whose
// board holds one there fails, so the tool puts none into a sentence of its own (tests/Every act written kit.mjs).
//
// A name such as w12 may also be somebody's word, a tag w1 or a version r2, so it is an agent only where the tool itself writes one:
//
// AGENT_AT   the fields that say who did something
// TERMS      a text with who did something in one part of it: the rule by:w12 of what a decision accepts, and whom a question was read for
//
// Whoever adds a field with such a name adds it here. A test whose board holds the name of an agent in any other field fails too.
const AGENT_AT = new Set(['by', 'markBy', 'parkedBy', 'worker', 'reviewer', 'carrier']);
const TERMS = { accepts: /(?<=(?:^|\s)by:)\S+(?=\s|$)/g, read: /(?<=^asker:).+$/g };
export const AGENTS_AT = Object.freeze([...AGENT_AT, ...Object.keys(TERMS)]);

const isJson = (text) => {
  try {
    return typeof JSON.parse(text) === 'object';
  } catch {
    return false;
  }
};
// A text the tool puts together, a key as merge:<id> or a list as JSON, names a thing in any place of it. A sentence is not such a text.
export const isMade = (text) => !/\s/.test(text) || text.includes('\0') || (/^[[{]/.test(text) && isJson(text));
const MAY_NAME = /\.\d/;
const WORD = /[^\s"':;,|\\/()[\]{}<>=@#&\0]+/g;
const NAMED = { batches: 'batch', runs: 'run', reviews: 'review', agents: 'agent', leads: 'lead' };
// the names the tool gives to those who work: a name that somebody chose is no number of this machine
const toolNamed = (name) => (TOOL_NAMED.test(name) ? name : null);
const PEOPLE = {
  batches: (x) => x.workers.map((name) => ['worker', toolNamed(name)]),
  reviews: (x) => [['reviewer', toolNamed(x.reviewer)]],
  agents: (x) => [['agent name', `A${x.no}`]],
  leads: (x) => [['lead name', `L${x.no}`]],
};
const COMMIT = { batches: (x) => x.landed?.commit, runs: (x) => x.commit, reviews: (x) => x.to };

// what a result tells where its run is not: everything asked of a kept result but its output and the list of its tests, which are the log of its machine
const TOLD = {
  check: null, cmd: null, repo: null, where: 'other', probe: null, commit: null, depth: null, lacks: null, dirty: false, state: 'done', exit: null, secs: null, expect: 'pass', flaky: false,
  refused: null, detached: false, endCommit: null, failing: null, configured: false, asked: null, endN: undefined, endAt: undefined, failedLanding: undefined,
};
const UNTOLD = { batch: null, group: null, review: null, tail: '', not_covered: null, pid: null, log: null, machine: null, tests: null, tests_note: null, ciBranch: null };

// the things made from their facts: they are written back as facts
const AWAY = new WeakSet();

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
      for (const [role, name] of PEOPLE[part]?.(thing) ?? []) {
        const who = nextAt(`${role} of ${thing.at}, act ${thing.n}`);
        if (!name || people.has(name)) continue;
        people.set(name, who);
        found.set(who, name);
      }
    }
  }
  const thingOf = (fact) => found.get(fact.match(FACT)?.[1]);
  const textOf = (said) => said.replace(FACTS, (fact, key) => {
    const thing = found.get(key);
    return thing === undefined ? fact : typeof thing === 'string' ? thing : thing.id;
  });
  // whether a text says facts, and only of things that this machine does not have
  const isAway = (text, field) => {
    let away = false;
    let here = false;
    const rest = text.replace(FACTS, (_, key) => {
      if (found.has(key)) here = true;
      else away = true;
      return 'x';
    });
    return away && !here && (Object.hasOwn(TERMS, field) || isMade(rest));
  };
  const nameOf = (name) => people.get(name) ?? name;
  function saidOf(text, field) {
    if (AGENT_AT.has(field) && people.has(text)) return nameOf(text);
    const said = Object.hasOwn(TERMS, field) ? text.replace(TERMS[field], nameOf) : text;
    if (!MAY_NAME.test(text)) return said;
    const named = said.replace(WORD, (word) => texts.get(word) ?? word);
    return named !== said && isMade(text) ? named : said;
  }
  return {
    // what a file of every machine says for a text of the board, or null when the text names nothing of one machine; field: the name of the field it stands in
    fact(text, field) {
      const said = saidOf(text, field);
      if (said === text) return text.includes(', act ') && isAway(text, field) ? text : null;
      // what would come back as another text goes out as it stands
      return textOf(said) === text ? said : null;
    },
    // the text on this board that such a text stands for
    text: textOf,
    // the fact of a thing that stands whole in another place, or null
    factOfThing: (thing) => things.get(thing) ?? (AWAY.has(thing) ? thing.id : null),
    thing: (fact) => thingOf(fact) ?? null,
    isHere: (id) => texts.has(id),
    size: texts.size + people.size,
    isAgent: (name) => people.has(name),
  };
}

// what a file says beside the fact of a thing that another place holds whole
export const toldOf = (thing) => (thing.kind_ === 'run' ? Object.fromEntries(Object.entries(TOLD).filter(([key, usual]) => thing[key] !== usual && thing[key] !== undefined).map(([key]) => [key, thing[key]])) : {});

// the moment and the number of the act a fact names
export function actIn(fact) {
  const [, at, n] = fact.match(/ of ([^\s,]+), act (\d+)/) ?? [];
  return { at, n: Number(n) };
}

// the thing as it reads where its machine's own files are not
export function elsewhere(fact, kind, told) {
  const { at, n } = actIn(fact);
  const usual = kind === 'run' ? Object.fromEntries(Object.entries({ ...TOLD, ...UNTOLD }).filter(([, value]) => value !== undefined)) : {};
  const thing = { ...usual, ...(kind === 'run' ? { began: Number(n) } : {}), ...told, id: fact, kind_: kind, no: null, n: Number(n), at };
  AWAY.add(thing);
  return thing;
}
