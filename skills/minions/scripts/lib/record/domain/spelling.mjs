// How a part of the board is spelled as JSON and read back as the very same part. JSON has no maps, sets and undefined values, and two places that hold one object
// would come back as two objects, of which a later act changes one. So an object is spelled where it is met first, its home, and every other place names that home.
//
// What JSON cannot say stands under the key "~":
//   {"~":["map",[key,value],…]}  {"~":["set",value,…]}  {"~":["undefined"]}  {"~":["object",[key,value],…]}  an object that has a key "~" itself, or one that names
//                                       a thing only one machine has
//   {"~":["same","cards","k3f9.7","criteria",0]}  the object that stands at this place of the board
//
// A home is a place on the board and not in a file, so the kind that holds it may change the form of its files and no other place has to know.
// A frozen object never changes, so its copies stay alike: it is spelled out wherever it stands.
// A name is written only for an object that the board has at that place. What a form of a kind's own tells stands at no place of the board, so it is spelled out too.
//
// The files of one machine beside those that all machines get (names.mjs) need four more:
//   {"~":["own",fact]}  a text that names a thing only one machine has: its id, or the name of its agent
//   {"~":["thing",fact,kind,{…}]}  such a thing itself, with what it tells where it is not; once told in a file, the rest of the file gives the fact alone
//   {"~":["like",[place],copy]}  in a file of this machine: the object at this place of another file, as long as it reads like the copy. That file may go before
//                                this one, or another machine may change it; then the copy stands
//   {"~":["log",name,instead]}  in a file of this machine: a text that lies in the log under this name, and what stands for it once the log is gone
import { pass } from './gate.mjs';
import { elsewhere, toldOf } from './names.mjs';

const MARK = '~';

const textOf = (place) => place.map(String).join(' > ');

function pathOf(home) {
  const path = [];
  for (let at = home; at; at = at.above) path.push(at.key);
  return path.reverse();
}

const refuse = (home, what) => new Error(`the board cannot be written: ${textOf(pathOf(home))} holds ${what}`);
const isPlain = (value) => [Object.prototype, null].includes(Object.getPrototypeOf(value));
const isKey = (key) => key === null || typeof key === 'string' || Number.isFinite(key);

const isObject = (value) => value !== null && typeof value === 'object';

const standsAt = (board, path) => path.reduce((at, key) => (at instanceof Map ? at.get(key) : at?.[key]), board);

// The spelling of one board, whose parts are given one after another: the first place given for an object is its home.
// names: what this machine alone has. First come the files that every machine gets, and after own() those of this machine, so nothing that others get has its
// home there. fileOf(place): what tells the file of a place from the others. unknown(what): told of what the gate does not know, and of a home the board has not.
export function speller(names, fileOf, unknown, board) {
  const homes = new Map();
  // what a thing tells where it is not stands once in a file
  const told = new Map();
  let ours = false;
  // [place under the thing, what stands for it without the log] while a thing is spelled whose texts lie in the log
  let logged = null;

  // the field a text stands in, also as an item of its list or a key of its map
  const fieldOf = (above, key) => (typeof key === 'string' || !above ? key : fieldOf(above.above, above.key));

  function simple(value, above, key) {
    if (value === undefined) return `{"${MARK}":["undefined"]}`;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw refuse({ above, key }, String(value));
      return Object.is(value, -0) ? '-0' : String(value);
    }
    if (typeof value === 'string' && !ours) {
      const fact = names.fact(value, fieldOf(above, key));
      if (fact !== null) return `{"${MARK}":["own",${JSON.stringify(fact)}]}`;
    }
    if (value === null || ['string', 'boolean'].includes(typeof value)) return JSON.stringify(value);
    throw refuse({ above, key }, `a ${typeof value}`);
  }

  const passes = (value, home) => {
    if (!ours) pass(value, names.isHere, (what) => unknown(`${textOf(pathOf(home))} holds ${what}`));
  };

  function inside(value, home, spell = known) {
    if (Array.isArray(value)) return `[${value.map((part, i) => spell(part, home, i)).join()}]`;
    if (value instanceof Map) {
      const entries = [...value].map(([key, part]) => {
        if (!isKey(key)) throw refuse(home, 'a map with a key that is no text and no number');
        return `[${simple(key, home)},${spell(part, home, key)}]`;
      });
      return `{"${MARK}":[${['"map"', ...entries].join()}]}`;
    }
    if (value instanceof Set) {
      const items = [...value].map((item) => {
        if (!isKey(item)) throw refuse(home, 'a set of something else than texts and numbers');
        return simple(item, home);
      });
      return `{"${MARK}":[${['"set"', ...items].join()}]}`;
    }
    if (!isPlain(value)) throw refuse(home, `a ${value.constructor?.name ?? 'thing'} that is no plain value`);
    passes(value, home);
    const keys = Object.keys(value);
    if (keys.includes(MARK) || (!ours && keys.some((key) => names.fact(key, key) !== null))) return `{"${MARK}":[${['"object"', ...keys.map((key) => `[${simple(key, home)},${spell(value[key], home, key)}]`)].join()}]}`;
    return `{${keys.map((key) => `${JSON.stringify(key)}:${spell(value[key], home, key)}`).join()}}`;
  }

  // a key of a map is written there as in the map itself: by the name of the map
  const placeText = (home) => pathOf(home).map((key, i, path) => simple(key, null, path[i - 1])).join();

  function known(value, above, key) {
    if (logged) {
      const said = logged(value, above, key);
      if (said) return said;
    }
    if (!isObject(value)) return simple(value, above, key);
    if (Object.isFrozen(value)) return inside(value, { above, key });
    const fact = names.factOfThing(value);
    if (fact !== null) return thing(value, fact, { above, key });
    const first = homes.get(value);
    const home = { above, key };
    if (!first) {
      homes.set(value, home);
      return inside(value, home);
    }
    if (standsAt(board, pathOf(first)) !== value) {
      unknown(`${textOf(pathOf(home))} is the same as ${textOf(pathOf(first))}, and the board has something else there`);
      return copy(value, above, key);
    }
    if (ours && fileOf(pathOf(first)) !== fileOf(pathOf(home))) return `{"${MARK}":["like",[${placeText(first)}],${copy(value, above, key)}]}`;
    return `{"${MARK}":["same",${placeText(first)}]}`;
  }

  function thing(value, fact, home) {
    const file = fileOf(pathOf(home));
    if (!told.has(file)) told.set(file, new Set());
    const here = told.get(file);
    if (here.has(fact)) return `{"${MARK}":["thing",${JSON.stringify(fact)}]}`;
    here.add(fact);
    return `{"${MARK}":["thing",${JSON.stringify(fact)},${JSON.stringify(value.kind_)},${inside(toldOf(value), home, copy)}]}`;
  }

  // written out whole, with no home and naming none
  function copy(value, above, key) {
    if (!isObject(value)) return simple(value, above, key);
    const fact = names.factOfThing(value);
    return fact === null ? inside(value, { above, key }, copy) : thing(value, fact, { above, key });
  }

  const homeAt = (place) => place.reduce((above, key) => ({ above, key }), null);
  const at = (value, place) => known(value, homeAt(place.slice(0, -1)), place.at(-1));
  const whole = (value, place) => copy(value, homeAt(place.slice(0, -1)), place.at(-1));

  return {
    own() { ours = true; },
    // the text of what stands at this place, a list of keys from the board down
    spell: at,
    // the same for what stands at no place of the board: no other place can name it, and it names none
    whole,
    // A thing whose file tells it in fields of the record's own stands at this place all the same: whoever holds it too names it there.
    stands(thing, place) {
      if (homes.has(thing)) throw refuse(homeAt(place), `a thing that was written at ${textOf(pathOf(homes.get(thing)))} already: its kind has to stand before that one in the list`);
      homes.set(thing, homeAt(place));
    },
    // Of a thing that has a file or a line of its own: the text of each of its fields. It is at home there and nowhere else.
    // forms: the fields that are written in a form of their own (shapes.mjs), which get the board.
    // inLog(place under the thing, value): { name, instead } for a text that lies in the log, else null; toLog(name, text) gets it
    fields(thing, place, { forms = {}, board = null, inLog = null, toLog = null } = {}) {
      const home = homeAt(place);
      if (thing === null || typeof thing !== 'object' || Array.isArray(thing) || !isPlain(thing)) throw refuse(home, 'no thing with fields');
      if (Object.hasOwn(thing, MARK)) throw refuse(home, `a field named ${MARK}, which is the sign of the spelling`);
      if (homes.has(thing)) throw refuse(home, `a thing that was written at ${textOf(pathOf(homes.get(thing)))} already: its kind has to stand before that one in the list`);
      passes(thing, home);
      homes.set(thing, home);
      const under = (above, key) => pathOf({ above, key }).slice(place.length);
      logged = inLog && ((value, above, key) => {
        const said = inLog(under(above, key), value);
        if (!said) return null;
        const outer = logged;
        logged = null;
        toLog(said.name, known(value, above, key));
        logged = outer;
        return `{"${MARK}":["log",${JSON.stringify(said.name)},${JSON.stringify(said.instead)}]}`;
      });
      try {
        const formed = (key) => forms[key].write(thing[key], thing, { spell: whole, place: [...place, key] }, board);
        return Object.keys(thing).map((key) => [key, Object.hasOwn(forms, key) && thing[key] != null ? formed(key) : known(thing[key], home, key)]);
      } finally {
        logged = null;
      }
    },
  };
}

// The same through and through, where a thing that only one machine has is the same only as itself.
function alike(a, b) {
  if (Object.is(a, b)) return true;
  if (!isObject(a) || !isObject(b) || Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  const [x, y] = [a, b].map((value) => (value instanceof Map ? [...value] : value instanceof Set ? [...value].map((item) => [item]) : Object.entries(value)));
  return x.length === y.length && x.every(([key, part], i) => key === y[i][0] && alike(part, y[i][1]));
}

// The reading of one board: value() gives back a part as it was, but for the places that name another, which settle() fills once the whole board stands.
// What needs the board itself to be read is given to after(), which finish() does once the places are filled; what needs that in turn, with last.
// log: a Map from the names of the texts that lie in the log to what JSON gave for each. The names of this machine's things are set as soon as those are read.
export function reader(log) {
  const named = [];
  const copies = [];
  const told = new Map();
  const unnamed = [];
  const waiting = [[], []];
  let names = null;

  const MARKED = {
    undefined: () => undefined,
    set: (items) => new Set(items.map((item) => value(item))),
    map(entries) {
      const map = new Map();
      for (const [spelled, part] of entries) {
        const key = value(spelled);
        map.set(key, value(part, (found) => map.set(key, found)));
      }
      return map;
    },
    object(entries) {
      const object = {};
      for (const [spelled, part] of entries) {
        const key = value(spelled);
        object[key] = value(part, (found) => { object[key] = found; });
      }
      return object;
    },
    own: ([fact]) => names.text(fact),
    thing([fact, kind, facts], put) {
      if (!names) {
        unnamed.push(() => put(MARKED.thing([fact, kind, facts])));
        return null;
      }
      const here = names.thing(fact);
      if (here) return here;
      if (!told.has(fact)) {
        if (!kind) throw new Error(`the board cannot be read: nothing is told of the ${fact} before a part names it`);
        told.set(fact, elsewhere(fact, kind, value(facts)));
      }
      return told.get(fact);
    },
    log: ([name, instead], put) => (log.has(name) ? value(log.get(name), put) : instead),
    like([path, spelled], put) {
      const copy = value(spelled, () => {});
      copies.push({ path: path.map((key) => value(key)), put, copy });
      return copy;
    },
  };

  // put: how the part gets into its place when it is found later
  function value(part, put) {
    if (part === null || typeof part !== 'object') return part;
    const marked = Array.isArray(part) ? undefined : part[MARK];
    if (marked) {
      const [what, ...rest] = marked;
      if (what !== 'same') return MARKED[what](rest, put);
      named.push({ path: rest.map((key) => value(key)), put });
      return null;
    }
    for (const key of Object.keys(part)) {
      const inner = part[key];
      if (inner !== null && typeof inner === 'object') part[key] = value(inner, (found) => { part[key] = found; });
    }
    return part;
  }

  return {
    value,
    after: (read, last = false) => waiting[last ? 1 : 0].push(read),
    finish(board, find) {
      for (const read of waiting.flat()) read(board, find);
    },
    nameBy(those) {
      names = those;
      for (const find of unnamed) find();
    },
    settle(board) {
      const places = named.map(({ path }) => standsAt(board, path));
      places.forEach((found, i) => {
        if (found === undefined || found === null) throw new Error(`the board cannot be read: a part names ${textOf(named[i].path)}, and nothing stands there`);
        named[i].put(found);
      });
      for (const { path, put, copy } of copies) {
        const found = standsAt(board, path);
        if (alike(found, copy)) put(found);
      }
    },
  };
}
