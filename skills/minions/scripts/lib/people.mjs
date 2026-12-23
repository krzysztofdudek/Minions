import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { KeyRefusal, bringToShow, freshen, isCutShort, listAt, placeOf, refusePublic, showList, tipOf, writeList } from './keylist.mjs';
import { machineName, userDir } from './machine.mjs';
import { checkEnd, checkEnded, checkKey, countingOf, digitsOf, isText, standing } from './signature/door.mjs';
import { newestEntry } from './store.mjs';
import { presentKeeper } from './trial.mjs';
import { UsageError, dirLock, hasWords, nowIso, readText, short, writeJson } from './util.mjs';

// The keys of the people of a board. Another program calls these commands and goes by the one word of a refusal, so the words are those of the checker
// (signature/domain/checks.mjs) and few of their own: digits-differ, no-network, unsure, stopped.

const no = (word, why, move) => new KeyRefusal(word, `${why}; nothing is written`, move);
const badCall = (ctx, why) => new UsageError(`${why}; nothing is written`, ctx.cmd('people --help'));

const COMPARED = 1;
const comparedFile = (env) => path.join(userDir(env), 'compared-keys.json');

// what was compared on this computer; a file nobody can read is no empty one, for the next write would lose what it held
function comparedIn(env) {
  const file = comparedFile(env);
  if (!fs.existsSync(file)) return [];
  try {
    const { form, compared } = JSON.parse(readText(file));
    if (form === COMPARED && Array.isArray(compared)) return compared;
  } catch {}
  throw no('stopped', `${file}, which holds the digits compared on this computer, cannot be read`, 'do: mend that file, or take it away and compare the digits of each first key again');
}

const isCompared = (compared) => (person, digits) => compared.some((one) => one?.person === person && one.digits === digits);

function remember(env, one) {
  const release = dirLock(`${comparedFile(env)}.lock`);
  try {
    const compared = comparedIn(env);
    if (!isCompared(compared)(one.person, one.digits)) writeJson(comparedFile(env), { form: COMPARED, compared: [...compared, one] });
  } finally {
    release();
  }
}

// which keys count on this computer, asked of the people of this list or of a part of them
const judge = (ctx, { endings }, people) => standing({ people, compared: isCompared(comparedIn(ctx.env)), endings });

const WHY = {
  'waits-for-digits': 'its digits were not compared on this computer yet',
  ended: 'it has ended',
  'unknown-key': 'the key that vouched for it does not count here',
};
const whyNot = (word) => (WHY[word] ? `${word}: ${WHY[word]}` : word);

function fileOf(ctx, name) {
  const file = path.resolve(ctx.cwd, ctx.args.get(name));
  if (!fs.existsSync(file)) throw badCall(ctx, `there is no file ${file}`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw no('unreadable', `${file} holds no JSON`);
  }
}

const holdersOf = (people, id) => people.flatMap((person) => person.keys.filter((entry) => entry?.id === id).map((entry) => ({ person, entry })));

const withKeys = (people, name, change) => people.map((one) => (one.name === name ? { ...one, keys: change(one.keys) } : one));

// what a write came to, for a program and for a person: the key as the list in force holds it now, and how the change goes in
function told(ctx, place, name, id, { way, tip, commit, proposed }, act) {
  const list = listAt(place, tip);
  const entry = holdersOf(list.people, id).find(({ person }) => person.name === name)?.entry;
  const why = entry ? judge(ctx, list, list.people)(name, entry) : 'unknown-key';
  const answer = { person: name, key: id, counts: why === null, why, way, commit, remote: place.remote, branch: place.branch, proposed, waits_for: proposed ? 'merge' : null };
  const on = `${place.branch}${place.remote ? ` of ${place.remote}` : ''}`;
  if (proposed) {
    ctx.out(`${act.asked}: the change waits on the branch ${proposed} of ${place.remote}`);
    ctx.out(`do: open a pull request from ${proposed} to ${place.branch}. ${act.until} until it is taken in`);
    return answer;
  }
  ctx.out(`${act.done}, on ${on} (${short(commit)})`);
  if (why === 'waits-for-digits') ctx.out(`it waits for its digits: ${ctx.cmd(`people digits "${name}" "<the 20 digits the page shows>"`)} on each computer that is to take its signatures`);
  else if (why === null) ctx.out('it counts on this computer');
  return answer;
}

function write(ctx, place, decide) {
  if (ctx.board().mode !== 'shared') showList(ctx);
  return writeList(ctx, place, decide);
}

function newList(ctx, list, person, entry) {
  const { people } = list;
  if (people.filter(({ name }) => name === person).length > 1) throw no('unreadable', `${person} stands in the list twice`);
  // the key that vouches has to count without the entry that is written, or two keys could hold each other up
  const others = withKeys(people, person, (keys) => keys.filter((one) => one?.id !== entry?.id));
  const { word } = checkKey({ person, entry, people, counting: countingOf(others, judge(ctx, list, others)) });
  if (word !== 'good' && word !== 'not-vouched') throw no(word, `the key of ${person} is not taken`);
  if (entry.until !== null) throw no('already-ended', 'the entry is of a key that has ended');
  if (Object.hasOwn(entry, 'ended')) throw no('unreadable', 'the entry names an end and has none');
  const mine = people.find(({ name }) => name === person);
  const was = mine?.keys.find((one) => one?.id === entry.id);
  if (was && !Object.hasOwn(was, 'vouched') && entry.vouched) throw no('mismatch', 'a first key changes its address by new digits alone and is never vouched for');
  if (was && isDeepStrictEqual(was, entry)) return null;
  if (!mine) return [...people, { name: person, keys: [entry] }];
  return withKeys(people, person, (keys) => (was ? keys.map((one) => (one === was ? entry : one)) : [...keys, entry]));
}

function add(ctx, rest) {
  if (rest.length || !ctx.args.has('file')) throw badCall(ctx, 'people add takes the new key from a file: --file <file>');
  const asked = fileOf(ctx, 'file');
  if (!isDeepStrictEqual(Object.keys(asked ?? {}).sort(), ['entry', 'person']) || !isText(asked.person)) throw no('unreadable', 'the file is to hold { "person", "entry" } and nothing else');
  const { person, entry } = asked;
  const place = placeOf(ctx);
  refusePublic(place);
  const decide = (list) => {
    const people = newList(ctx, list, person, entry);
    return people && { people, subject: `Add a key of ${person}` };
  };
  return told(ctx, place, person, entry.id, write(ctx, place, decide), { done: `the key of ${person} is in the list`, asked: `the key of ${person} is checked`, until: 'As written now it does not count' });
}

function digits(ctx, [person, ...typed]) {
  const plain = typed.join('').replace(/\s/g, '');
  if (!person || !/^[0-9]{20}$/.test(plain)) throw badCall(ctx, 'people digits takes the name of a person and the 20 digits their page shows');
  const place = placeOf(ctx);
  refusePublic(place);
  freshen(ctx, place);
  const list = listAt(place, tipOf(place));
  const { people } = list;
  const shown = plain.match(/.{4}/g).join(' ');
  const wordOf = judge(ctx, list, people);
  const isFirst = (entry) => ['waits-for-digits', null].includes(wordOf(person, entry)) && !Object.hasOwn(entry, 'vouched');
  const took = people.find(({ name }) => name === person)?.keys.find((entry) => isFirst(entry) && digitsOf({ person, entry, people }).digits === shown);
  if (!took) throw no('digits-differ', `no key of ${person} that waits here has these digits`, 'do: compare them with the page again; digits that stay different mean that the list holds another key than the page');
  remember(ctx.env, { person, key: took.id, digits: shown, at: nowIso() });
  ctx.out(`the digits are those of the key ${took.id} of ${person}: it counts on this computer from now on`);
  return { person, key: took.id, counts: true, why: null };
}

// The place in the record up to which answers signed with the key count: its last commit, or the newest entry of a record that is kept as entries.
function recordNow(ctx) {
  const keeper = presentKeeper(ctx.root);
  if (!keeper) return newestEntry(ctx.root);
  if (keeper.waiting(ctx.root)) throw no('no-network', 'something recorded here has not reached the other computers yet, so the last commit of the record is not known', `do: ${ctx.cmd('sync')}, then run the command again`);
  return keeper.tip(ctx.root);
}

function wordOnEnd(people, id) {
  const holders = holdersOf(people, id);
  if (!holders.length) return 'unknown-key';
  if (holders.length > 1 || !Object.hasOwn(holders[0].entry, 'until')) return 'unreadable';
  return holders[0].entry.until === null ? 'good' : 'already-ended';
}

function wordOnSigned(ctx, list, id, end) {
  const { people } = list;
  const person = holdersOf(people, id)[0]?.person.name ?? end?.person;
  const { word } = checkEnd({ person, end, people, counting: countingOf(people, judge(ctx, list, people)) });
  return !['unknown-form', 'unreadable'].includes(word) && end.key !== id ? 'mismatch' : word;
}

function end(ctx, [id, ...rest]) {
  const bySigned = ctx.args.has('signed');
  if (!id || rest.length || bySigned === ctx.args.has('words')) throw badCall(ctx, 'people end takes the id of one key, and either --signed <file> or --words "…"');
  const words = ctx.args.get('words');
  if (!bySigned && !hasWords(words)) ctx.blankWords();
  const signed = bySigned ? fileOf(ctx, 'signed') : null;
  const place = placeOf(ctx);
  refusePublic(place);
  let name = null;
  const decide = (list) => {
    const { people } = list;
    const word = bySigned ? wordOnSigned(ctx, list, id, signed) : wordOnEnd(people, id);
    if (word !== 'good') throw no(word, `the key ${id} is not ended`, word === 'last-key' ? 'do: the last key ends only on the person\'s own words, --words "…"' : undefined);
    name = holdersOf(people, id)[0].person.name;
    const ended = signed ?? { words, at: nowIso(), on: machineName(ctx.env) };
    const until = recordNow(ctx);
    return { people: withKeys(people, name, (keys) => keys.map((one) => (one?.id === id ? { ...one, until, ended } : one))), subject: `End a key of ${name}` };
  };
  const came = write(ctx, place, decide);
  return told(ctx, place, name, id, came, { done: `the key ${id} of ${name} has ended`, asked: `the end of the key ${id} of ${name} is checked`, until: 'The key goes on counting' });
}

function whoEnded({ ended, until }, word) {
  if (word === 'good') return `ended by the finger of the key ${ended.by} at ${ended.at}`;
  if (word !== 'not-signed') return `ended at ${short(until)}; what stands about who ended it does not hold: ${word}`;
  return ended ? `ended on their words "${ended.words}" at ${ended.at}, on ${ended.on}` : `ended at ${short(until)}; nobody wrote who ended it`;
}

const UNDONE = {
  'put-back': 'somebody put it back into the list as if it had not ended, and it stays ended',
  'taken-out': 'somebody took it out of the list, and it stays ended',
};

// Whether the past that would let this key count is not there to be read: the key that vouched for it has ended, and no list from before that end holds that key,
// as in a clone cut short or after the list came from another repository or folder.
function notSeen({ endings }, people, name, entry) {
  const by = entry?.vouched?.by;
  const ended = by && holdersOf(people, by).find(({ person }) => person.name === name)?.entry.until;
  if (!ended) return false;
  const before = endings(by);
  return before.length > 0 && !before.some((then) => holdersOf(then, by).some(({ person }) => person.name === name));
}

function show(ctx) {
  const place = placeOf(ctx);
  const { failed, brought } = bringToShow(ctx, place);
  const list = listAt(place, tipOf(place));
  const { people, commit, undone } = list;
  const wordOf = judge(ctx, list, people);
  const all = people.map(({ name, keys }) => ({
    name,
    keys: keys.map((entry) => {
      const why = wordOf(name, entry);
      return { entry, counts: why === null, why, ended: why === 'ended' ? checkEnded({ person: name, entry, people }).word : null, undone: undone.get(entry?.id) ?? null };
    }),
  }));
  ctx.out(commit ? `the list of keys as of ${short(commit)}, on ${place.branch}${place.remote ? ` of ${place.remote}` : ''}` : `no list of keys yet: ${place.file} is not on ${place.branch}, so every answer stands as not signed`);
  if (failed) ctx.out(`this is the list as this computer last fetched it: no-network: ${failed}`);
  const cut = isCutShort(place);
  const unshallow = `git -C "${place.top}" fetch --unshallow`;
  if (cut && all.some(({ keys }) => keys.some(({ counts }) => counts))) ctx.out(`this clone holds only a part of the history, so it cannot tell whether a key that counts here was once ended: ${unshallow}`);
  for (const { name, keys } of all) {
    ctx.out(`${name}${keys.length ? '' : ': no key'}`);
    for (const { entry, counts, why, ended, undone: how } of keys) {
      let said = ended ? whoEnded(entry, ended) : counts ? 'counts on this computer' : `does not count here: ${whyNot(why)}`;
      if (why === 'unknown-key' && notSeen(list, people, name, entry)) {
        said += cut
          ? `; this computer could not look whether it was vouched for before that key ended, for this clone holds only a part of the history: ${unshallow}, or add a new key and compare its new digits`
          : '; this computer could not look whether it was vouched for before that key ended, for the history from before that end is not here, as after a move to another repository or folder: add a new key and compare its new digits';
      }
      ctx.out(`  ${entry?.id ?? 'a key with no id'}  ${Array.isArray(entry?.pages) ? entry.pages.join(' ') : ''}  ${said}${how ? `; ${UNDONE[how]}` : ''}`);
    }
  }
  return { form: 1, commit, people: all, fetched: !failed, why: failed ? 'no-network' : null, fetched_at: brought ? new Date(brought).toISOString() : null };
}

const ACTS = { add, digits, end };

export function cmdPeople(ctx) {
  const [act, ...rest] = ctx.args.pos;
  if (act === undefined) return show(ctx);
  if (!Object.hasOwn(ACTS, act)) throw badCall(ctx, `people knows add, digits and end, not ${act}`);
  ctx.refuseAgent(`people ${act}`);
  return ACTS[act](ctx, rest);
}
