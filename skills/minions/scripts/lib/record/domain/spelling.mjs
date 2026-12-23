// How a part of the board is spelled as JSON and read back as the very same part. JSON has no maps, sets and undefined values, and two places that hold one object
// would come back as two objects, of which a later act changes one. So an object is spelled where it is met first, its home, and every other place names that home.
//
// What JSON cannot say stands under the key "~":
//   {"~":["map",[key,value],…]}  {"~":["set",value,…]}  {"~":["undefined"]}  {"~":["object",[key,value],…]}  an object that has a key "~" itself
//   {"~":["same","reviews","k3f9.7","verdict","findings",0]}  the object that stands at this place of the board
//
// A home is a place on the board and not in a file, so the kind that holds it may change the form of its files and no other place has to know.
// A frozen object never changes, so its copies stay alike: it is spelled out wherever it stands.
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

// The spelling of one board, whose parts are given one after another: the first place given for an object is its home.
export function speller() {
  const homes = new Map();

  function simple(value, above, key) {
    if (value === undefined) return `{"${MARK}":["undefined"]}`;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw refuse({ above, key }, String(value));
      return Object.is(value, -0) ? '-0' : String(value);
    }
    if (value === null || ['string', 'boolean'].includes(typeof value)) return JSON.stringify(value);
    throw refuse({ above, key }, `a ${typeof value}`);
  }

  function inside(value, home) {
    if (Array.isArray(value)) return `[${value.map((part, i) => spell(part, home, i)).join()}]`;
    if (value instanceof Map) {
      const entries = [...value].map(([key, part]) => {
        if (!isKey(key)) throw refuse(home, 'a map with a key that is no text and no number');
        return `[${simple(key)},${spell(part, home, key)}]`;
      });
      return `{"${MARK}":[${['"map"', ...entries].join()}]}`;
    }
    if (value instanceof Set) {
      const items = [...value].map((item) => {
        if (!isKey(item)) throw refuse(home, 'a set of something else than texts and numbers');
        return simple(item);
      });
      return `{"${MARK}":[${['"set"', ...items].join()}]}`;
    }
    if (!isPlain(value)) throw refuse(home, `a ${value.constructor?.name ?? 'thing'} that is no plain value`);
    const keys = Object.keys(value);
    if (keys.includes(MARK)) return `{"${MARK}":[${['"object"', ...keys.map((key) => `[${JSON.stringify(key)},${spell(value[key], home, key)}]`)].join()}]}`;
    return `{${keys.map((key) => `${JSON.stringify(key)}:${spell(value[key], home, key)}`).join()}}`;
  }

  function spell(value, above, key) {
    if (value === null || typeof value !== 'object') return simple(value, above, key);
    if (Object.isFrozen(value)) return inside(value, { above, key });
    const first = homes.get(value);
    if (first) return `{"${MARK}":${JSON.stringify(['same', ...pathOf(first)])}}`;
    const home = { above, key };
    homes.set(value, home);
    return inside(value, home);
  }

  const homeAt = (place) => place.reduce((above, key) => ({ above, key }), null);
  const at = (value, place) => spell(value, homeAt(place.slice(0, -1)), place.at(-1));

  return {
    // the text of what stands at this place, a list of keys from the board down
    spell: at,
    // Of a thing that has a file or a line of its own: the text of each of its fields. It is at home there and nowhere else. forms: the fields that are written
    // in a form of their own (shapes.mjs).
    fields(thing, place, forms = {}, board = null) {
      const home = homeAt(place);
      if (thing === null || typeof thing !== 'object' || Array.isArray(thing) || !isPlain(thing)) throw refuse(home, 'no thing with fields');
      if (Object.hasOwn(thing, MARK)) throw refuse(home, `a field named ${MARK}, which is the sign of the spelling`);
      if (homes.has(thing)) throw refuse(home, `a thing that was written at ${textOf(pathOf(homes.get(thing)))} already: its kind has to stand before that one in the list`);
      homes.set(thing, home);
      const own = (key) => forms[key].write(thing[key], thing, { spell: at, place: [...place, key] }, board);
      return Object.keys(thing).map((key) => [key, Object.hasOwn(forms, key) && thing[key] != null ? own(key) : spell(thing[key], home, key)]);
    },
  };
}

// The reading of one board: value() gives back a part as it was, but for the places that name another, which settle() fills once the whole board stands. What
// needs the board itself to be read is given to after(), which finish() does once the places are filled; what needs that in turn, with last.
export function reader() {
  const named = [];
  const waiting = [[], []];

  const MARKED = {
    undefined: () => undefined,
    set: (items) => new Set(items),
    map(entries) {
      const map = new Map();
      for (const [key, part] of entries) map.set(key, value(part, (found) => map.set(key, found)));
      return map;
    },
    object(entries) {
      const object = {};
      for (const [key, part] of entries) object[key] = value(part, (found) => { object[key] = found; });
      return object;
    },
  };

  // put: how the part gets into its place when it is found later
  function value(part, put) {
    if (part === null || typeof part !== 'object') return part;
    const marked = Array.isArray(part) ? undefined : part[MARK];
    if (marked) {
      const [what, ...rest] = marked;
      if (what !== 'same') return MARKED[what](rest);
      named.push({ path: rest, put });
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
    settle(board) {
      const places = named.map(({ path }) => path.reduce((at, key) => (at instanceof Map ? at.get(key) : at?.[key]), board));
      places.forEach((found, i) => {
        if (found === undefined || found === null) throw new Error(`the board cannot be read: a part names ${textOf(named[i].path)}, and nothing stands there`);
        named[i].put(found);
      });
    },
  };
}
