// Which keys of people.json count on one computer. A first key counts once its digits were compared there, any other through the key that vouched for it, and none
// that has ended. A key that vouched and ended later takes with it only what it vouched for after that, which the history of the list tells and no date does.
import { canonicalText } from './canonical.mjs';
import { checkKey } from './checks.mjs';
import { digitsOf } from './digits.mjs';
import { isObject, text as isText } from './forms.mjs';

export const LIST_FORM = 1;

// The people of a list as it stands in the file, or null for anything that is not a list of people, each with a list of keys. What a key holds is judged key by key.
export function peopleIn(text) {
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return null;
  }
  const isPerson = (one) => isObject(one) && isText(one.name) && Array.isArray(one.keys);
  return isObject(list) && list.form === LIST_FORM && Array.isArray(list.people) && list.people.every(isPerson) ? list.people : null;
}

const keyOf = (people, person, id) => people.find(({ name }) => name === person)?.keys.find((one) => one?.id === id);

function isSame(a, b) {
  try {
    return canonicalText(a) === canonicalText(b);
  } catch {
    return false;
  }
}

// compared(person, digits) says whether these digits of the person were compared on this computer; endings(id) gives, for each write of the list that ended this key,
// the people as they stood before that write. The answer, (person, entry) -> null for a key that counts, else the word that says why it does not.
export function standing({ people, compared, endings }, crypto) {
  // through: the keys this question came by, since two that vouch for each other have nobody behind them
  function wordOf(person, entry, among, through) {
    if (isObject(entry) && Object.hasOwn(entry, 'until') && entry.until !== null) return 'ended';
    if (among.filter(({ name }) => name === person).length > 1) return 'unreadable';
    const { word } = checkKey({ person, entry, people: among }, crypto);
    if (word === 'not-vouched') return compared(person, digitsOf({ person, entry, people: among }, crypto).digits) ? null : 'waits-for-digits';
    if (word !== 'good') return word;
    return holdsUp(person, entry, among, [...through, entry.id]) ? null : 'unknown-key';
  }

  function holdsUp(person, entry, among, through) {
    const { by } = entry.vouched;
    if (through.includes(by)) return false;
    const counted = (then) => wordOf(person, keyOf(then, person, by), then, through) === null;
    if (keyOf(among, person, by).until === null) return counted(among);
    const before = endings(by);
    return before.length > 0 && before.every((then) => isSame(keyOf(then, person, entry.id), entry) && counted(then));
  }

  return (person, entry) => wordOf(person, entry, people, []);
}

// An ended key never comes back, whatever a later list says of it. ended: a map of the keys that had ended by then, id -> { name, entry }. The answer is the list with
// each of them ended in it as it was, and undone, a map of those the list says otherwise of: 'put-back' for one that stands there without its end, 'taken-out' for
// one that is gone.
export function endedBefore(people, ended) {
  const undone = new Map();
  const again = people.map((one) => ({
    ...one,
    keys: one.keys.map((key) => {
      const was = ended.get(key?.id)?.entry;
      if (!was || (Object.hasOwn(key, 'until') && key.until !== null)) return key;
      undone.set(key.id, 'put-back');
      const { ended: said, ...rest } = key;
      return { ...rest, until: was.until, ...(Object.hasOwn(was, 'ended') ? { ended: was.ended } : {}) };
    }),
  }));
  for (const [id, { name, entry }] of ended) {
    if (again.some(({ keys }) => keys.some((key) => key?.id === id))) continue;
    undone.set(id, 'taken-out');
    const person = again.find((one) => one.name === name);
    if (person) person.keys.push(entry);
    else again.push({ name, keys: [entry] });
  }
  return { people: again, undone };
}

export const countingOf = (people, wordOf) => people.map((one) => ({ ...one, keys: one.keys.filter((entry) => wordOf(one.name, entry) === null) }));
