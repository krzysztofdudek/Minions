// Pairs of acts that two machines make on one state of a shared board, for the tests that play them in both orders (behaviour/Acts that waited and meet others,
// programs/Acts made at one moment). In each pair that does not stand, the state that the first act left takes the second one not at all, or only in part, or as
// something its writer did not mean.
import fs from 'node:fs';
import path from 'node:path';
import { makeRepo } from './board.mjs';
import { WORDS, playedApart, sharedBoard } from './Shared present kit.mjs';

const TO = ['--place', 'e-mail', '--to', 'Anna'];
const BY_TWO = 'since you read it, by two on \\S+ at \\d{4}-\\S+';
const numberOf = (said) => said.match(/^(\d+) /m)[1];
const labelOf = (letter, said) => said.match(new RegExp(`${letter}\\d+`))[0];

// a board with each thing that two acts below meet on, once for each pair that changes it
function start(e, one) {
  const at = { cwd: one.dir };
  const his = (...args) => one.ok(...args, ...WORDS);
  one.ok('repo', 'add', 'shop', makeRepo(path.join(e.base, 'code')));
  his('set', 'product', 'shop');
  his('set', 'checks.fast.cmd', 'node -e 0');
  his('set', 'checks.fast.outcomes', 'junit out/junit.xml');
  for (const tag of ['spring', 'summer', 'north', 'south', 'east', 'garden', 'yard', 'pond']) his('tag', tag, '--title', tag);
  his('tag', 'east', '--parent', 'south');
  his('tag', 'gate', '--title', 'gate', '--c', '[see] it opens', '--c', '[see] it shuts');
  const matter = (title) => String(e.matter(title, [], at));
  const news = matter('send the news');
  const item = (text) => labelOf('O', one.ok('duty', 'add', news, text, ...TO));
  const door = String(e.leaf('The door shuts', ['[see] it shuts', '[see] it is quiet', '[see] it is light'], [], at));
  const lock = String(e.leaf('The lock turns', '[run] it turns', [], at));
  const bell = String(e.leaf('The bell rings', '[run] it rings', [], at));
  const pane = String(e.leaf('The window opens', ['[see] it opens', '[see] it stays open'], [], at));
  const roof = String(e.leaf('The roof holds', '[see] it holds', [], at));
  const cardFor = (what, n) => numberOf(his('add', '--under', `${what}.${n}`));
  const change = (n, text, what = door) => labelOf('C', one.ok('edit', what, '--add-c', text, '--with', cardFor(what, n)));
  const sold = (what, words = []) => labelOf('X', one.ok('prune', '--branch', bell, what, '--why', 'none is sold', ...words));
  const done = matter('sweep the yard');
  his('done', done, '--note', 'it is swept');
  const page = path.join(one.dir, 'page.txt');
  fs.writeFileSync(page, 'The door is red.\nThe lock is gold.\n');
  for (const name of ['doc:first', 'doc:second']) one.ok('source', name, '--file', page);
  const names = {
    news, door, lock, bell, done, item: item('It is out.'), wait: matter('oil the lock'), many: matter('paint the door'),
    paper: sold('paper'), wood: sold('wood'), gold: sold('gold', WORDS), left: change(1, '[see] it locks'), told: change(2, '[see] it shines'), more: change(3, '[see] it is green'),
    pane, wide: change(1, '[see] it opens wide', pane), beside: cardFor(pane, 2), dry: change(1, '[see] it is dry', roof),
  };
  his('decide', 'doors are red', '--scope', `card:${door}`);
  const rule = labelOf('D', one.ok('list', 'decisions'));
  return { ...names, read: e.thing(names.item, at).read, rule, old: labelOf('D', his('decide', 'locks are brass', '--scope', 'all')) };
}

// Two acts that meet, a and b: what b meets when a was first and a when b was, null when it stands. both: they stand in either order, and what the first item shows
// of each. once: b is refused without the remote.
// itself: what the command says when it looks at the thing again before it writes, and so never comes to the clash.
const PAIRS = {
  'two tags, each put under the other': () => ({
    a: ['tag', 'spring', '--parent', 'summer', ...WORDS], b: ['tag', 'summer', '--parent', 'spring', ...WORDS],
    b_after: /the tag spring was put under summer BY, so summer cannot go under spring: it would stand under itself/, a_after: /the tag summer was put under spring BY, so spring cannot go under summer/,
  }),
  'two tags, each put under the other with one between them': () => ({
    a: ['tag', 'south', '--parent', 'north', ...WORDS], b: ['tag', 'north', '--parent', 'east', ...WORDS],
    b_after: /the tag south was put under north BY, so north cannot go under east/, a_after: /the tag north was put under east BY, so south cannot go under north/,
  }),
  'two sources, each put under the other': () => ({
    a: ['source', 'doc:first', '--under', 'doc:second'], b: ['source', 'doc:second', '--under', 'doc:first'],
    b_after: /the source doc:first was put under doc:second BY, so doc:second cannot go under doc:first/, a_after: /the source doc:second was put under doc:first BY/,
  }),
  'a criterion of a tag reworded and ticked': () => ({
    a: ['tag', 'gate', '--c', '[see] it opens wide', '--c', '[see] it shuts', ...WORDS], b: ['tick', 'gate', '1', ...WORDS],
    b_after: /the tag gate reads otherwise BY: it was "it opens" and is "it opens wide"/, a_after: null,
  }),
  'the title of a tag, and the tag put away': () => ({
    a: ['tag', 'garden', '--title', 'The garden', ...WORDS], b: ['tag', 'garden', '--park', '--why', 'it is winter', ...WORDS], both: ['tag:garden', /The garden/, /put away|parked/],
  }),
  'a tag put under two others': () => ({
    a: ['tag', 'yard', '--parent', 'summer', ...WORDS], b: ['tag', 'yard', '--parent', 'south', ...WORDS],
    b_after: /the tag yard reads otherwise BY: it was nothing and is "summer"; this act writes "south"/, a_after: /it was nothing and is "south"; this act writes "summer"/,
  }),
  'a text that goes out changed, and agreed as it read': ({ item, read }) => ({
    a: ['duty', 'edit', item, 'It is out now.'], b: ['duty', 'agree', item, '--read', read, ...WORDS],
    b_after: /the text of O\d+ \(It is out now\.\) reads otherwise BY: it was "It is out\." and is "It is out now\."/, a_after: /the yes of O\d+ \(It is out\.\) reads otherwise BY: it was nothing and is "do it"; this act writes nothing/,
    itself: /O\d+ changed while this was being recorded; nothing is recorded/,
  }),
  'a proposed cut put in force and dropped': ({ paper }) => ({
    a: ['prune', paper, ...WORDS], b: ['prune', 'drop', paper, '--why', 'it is sold', ...WORDS],
    b_after: /the proposal of X\d+ reads otherwise BY: it was true and is false, so the board does not take what this act writes to the end of X\d+/, a_after: /X\d+ is dropped BY/,
  }),
  'a proposed cut dropped twice': ({ wood }) => ({
    a: ['prune', 'drop', wood, '--why', 'it is sold', ...WORDS], b: ['prune', 'drop', wood, '--why', 'it will be sold', ...WORDS], b_after: /X\d+ is dropped BY/, a_after: /X\d+ is dropped BY/,
  }),
  'a cut lifted twice': ({ gold }) => ({
    a: ['prune', 'lift', gold, '--why', 'it is sold', ...WORDS], b: ['prune', 'lift', gold, '--why', 'it will be sold', ...WORDS], b_after: /X\d+ is lifted BY/, a_after: /X\d+ is lifted BY/,
  }),
  'a change dropped, and given an answer to what it touches': ({ left, rule }) => ({
    a: ['change', 'drop', left, '--why', 'it stays', ...WORDS], b: ['change', 'account', left, rule, '--as', 'untouched', '--why', 'a colour'], b_after: /C\d+ is dropped BY/, a_after: null,
  }),
  'two answers to one thing that a change touches': ({ told, rule }) => ({
    a: ['change', 'account', told, rule, '--as', 'untouched', '--why', 'a colour'], b: ['change', 'account', told, rule, '--as', 'untouched', '--why', 'a lock'],
    b_after: /the account of C\d+ reads otherwise BY: .*"why":"a colour".*; this act writes .*"why":"a lock"/, a_after: /; this act writes .*"why":"a colour"/,
  }),
  'a change dropped, and given a part': ({ more, lock }) => ({
    a: ['change', 'drop', more, '--why', 'it stays', ...WORDS], b: ['edit', lock, '--title', 'The key turns', '--in', more], b_after: /C\d+ is dropped BY/, a_after: null,
  }),
  'a change given another card, and dropped': ({ pane, wide, beside }) => ({
    a: ['edit', pane, '--with', beside], b: ['change', 'drop', wide, '--why', 'it stays', ...WORDS], b_after: /card \d+ \(The window opens .*\) reads otherwise BY: .*it opens wide/, a_after: /C\d+ is dropped BY/,
  }),
  'a change agreed, and dropped': ({ dry }) => ({
    a: ['change', 'agree', dry, ...WORDS], b: ['change', 'drop', dry, '--why', 'it stays', ...WORDS], b_after: null, a_after: /C\d+ is dropped BY/,
  }),
  'one act made twice': () => ({ a: ['tag', 'pond', '--parent', 'garden', ...WORDS], b: ['tag', 'pond', '--parent', 'garden', ...WORDS], both: ['tag:pond', /garden/] }),
  'a done matter given back twice': ({ done }) => ({
    a: ['return', done, '--words', 'the yard is wet'], b: ['return', done, '--words', 'the yard is cold'], b_after: /card \d+ \(sweep the yard\) is not done any more BY/, a_after: /card \d+ \(sweep the yard\) is not done any more BY/,
  }),
  'the tests of one criterion named twice': ({ bell }) => ({
    a: ['probe', bell, '--test', 'rings once'], b: ['probe', bell, '--test', 'rings twice'],
    b_after: /the tests of card \d+ \(The bell rings\) reads otherwise BY: .*rings once.*; this act writes .*rings twice/, a_after: /; this act writes .*rings once/,
  }),
  'a criterion reworded, and tests named on it': ({ lock }) => ({
    a: ['edit', lock, '--replace-c', '[run] it turns twice', ...WORDS], b: ['probe', lock, '--test', 'turns'],
    b_after: /the criteria of card \d+ \(The lock turns\) reads otherwise BY: it was "it turns" and is "it turns twice"/, a_after: /the tests of card \d+ \(The lock turns\) reads otherwise BY/,
  }),
  'a text that goes out changed, and settled as not to go': ({ item }) => ({
    once: true, a: ['duty', 'edit', item, '--place', 'the post'], b: ['duty', 'skip', item, '--why', 'it is old', ...WORDS], b_after: /O\d+/, a_after: /O\d+/, itself: /O\d+ changed while this was being recorded; nothing is recorded/,
  }),
  'a rule that two others take the place of': ({ old }) => ({
    a: ['decide', 'locks are gold', '--scope', 'all', '--replaces', old, ...WORDS], b: ['decide', 'locks are grey', '--scope', 'all', '--replaces', old, ...WORDS],
    b_after: /D\d+ \(locks are brass\) is ended BY/, a_after: /D\d+ \(locks are brass\) is ended BY/,
  }),
  'two entries for the tags of one card': ({ many }) => ({ a: ['edit', many, '--tag', 'spring', ...WORDS], b: ['edit', many, '--tag', 'summer', ...WORDS], both: [many, /· tags .*spring/, /· tags .*summer/] }),
  'two criteria for one card': ({ many }) => ({ a: ['edit', many, '--add-c', '[see] it is dry', ...WORDS], b: ['edit', many, '--add-c', '[see] it is red', ...WORDS], both: [many, /it is dry$/m, /it is red$/m] }),
  'two references of one card': ({ many }) => ({ a: ['edit', many, '--ref', 'doc:first', ...WORDS], b: ['edit', many, '--ref', 'doc:second', ...WORDS], both: [many, /^refs: .*doc:first/m, /^refs: .*doc:second/m] }),
  'two links of one card': ({ many, news, wait }) => ({ a: ['edit', many, '--related', news, ...WORDS], b: ['edit', many, '--related', wait, ...WORDS], both: [many, /^related: .*send the news/m, /^related: .*oil the lock/m] }),
};

const told = (says) => says && new RegExp(says.source.replaceAll('BY', BY_TWO), says.flags);

// The board of two machines, once; apart(play) gives it to one play, and pairs(swapped) the acts with who is first: { name, first, second, says, both, once, itself },
// says being what the second one meets, or null.
export function meetings(e) {
  let names = null;
  const shared = sharedBoard(e, undefined, (one) => { names = start(e, one); });
  return {
    apart: (play) => playedApart(shared, e, play),
    pairs: (swapped) => Object.entries(PAIRS).map(([name, pair]) => {
      const { a, b, a_after = null, b_after = null, both = null, once = false, itself = null } = pair(names);
      return { name, both, once, itself, ...(swapped ? { first: b, second: a, says: told(a_after) } : { first: a, second: b, says: told(b_after) }) };
    }),
  };
}

export const holdsBoth = (m, pairs) => pairs.flatMap(({ name, both }) => {
  if (!both) return [];
  const [what, ...texts] = both;
  const shown = m.ok('show', what);
  return texts.filter((text) => !text.test(shown)).map((text) => `${m.name}: ${name}: ${text} in\n${shown}`);
});
