import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PROCESSES, withEnv } from '../board.mjs';
import { COMMANDS } from '../../lib/commands.mjs';

const WHY = ['--why', 'not now'];
const WORDS = ['--words', 'do that'];
const agent = { env: { MINIONS_BY: 'w9' } };

// Every act is made from the usage lines of the tool's own table, so a new command is in here by itself. What stands in a <…> there is a thing of the
// board, or one of these, which name none; a name that is neither has to be put on one side.
const THINGS = { card: /\b(cards?|matter)\b/, requirement: /\brequirement\b/, tag: /\b(tag|t)\b/, change: /\bC\b/, pruning: /\bX\b/ };
const NO_THING = ['key', 'value', 'fast|balanced|strict', 'goal', 'name', 'path', 'card>.<point', 'system', 'moment', 'n', 'D', 'P', 'Q', 'B', 'V', 'A', 'B|V', 'B|P', 'entry', 'version', 'check', 'address', 'folder', 'folder pattern', 'column', 'role', 'resource', 'command', 'file', 'new path', 'argument', 'branch', 'text', 'from', 'to', 'lines'];

const ON_OFF = new Set(Object.values(COMMANDS).flatMap((command) => command.booleans ?? []).map((name) => `--${name}`));
const PLACEHOLDER = /<((?:[^<>]|<[^<>]*>)*)>/g;
const WORD = /\[|\]|\||(?:"[^"]*"|<(?:[^<>]|<[^<>]*>)*>|[^\s[\]|"<>])+/g;
const kindsIn = (word) => (word.startsWith('"') ? [] : [...word.matchAll(PLACEHOLDER)].flatMap(([, name]) => Object.keys(THINGS).filter((kind) => THINGS[kind].test(name))));

// the ways to call a command, each as the lists of words it may start with and the lists it may take besides
function formsOf(command) {
  const usage = COMMANDS[command].usage.replace(/\((?:[^()]|\([^()]*\))*\)/g, '').replace(/…/g, '').replace(/\[(<[^\]]*>)\]/g, '$1');
  return usage.split(new RegExp(`(?:^|\\s{2,}|, )${command}(?= |$)`)).slice(1).map((said) => {
    // the words between two ways to call it are for a person
    const text = said.replace(/\s{3}or\b.*$/, '');
    const optional = [];
    const read = (words, before) => {
      const units = [];
      while (words.length) {
        const word = words.shift();
        if (word === ']') break;
        if (word === '[') {
          optional.push(...read(words, before && units.length ? [...before, ...units.at(-1).at(-1)] : []));
          continue;
        }
        if (word === 'or') continue;
        const unit = units.at(-1);
        if (word === '|') {
          const next = words.shift();
          if (!next || next === ']' || next === '[') continue;
          if (!unit) units.push([[next]]);
          else if (next.startsWith('--')) unit.push([next]);
          else unit.push([...unit.at(-1).slice(0, -1), next]);
        } else if (word.startsWith('--') || !unit?.at(-1)[0].startsWith('--') || ON_OFF.has(unit.at(-1)[0]) || unit.at(-1).length > 1) units.push([[word.replace(/[,:]$/, '')]]);
        else unit.at(-1).push(word.replace(/[,:]$/, ''));
      }
      // what stands in brackets is one thing a call may add, and each of its ways is a call
      return before ? units.flatMap((ways) => ways.map((way) => [...before, ...way])).filter((way) => way[0].startsWith('--')) : units;
    };
    const flagsOf = /the (\w+) flags/.exec(text)?.[1];
    const needed = read(text.replace(/\[the \w+ flags\]/, '').match(WORD) ?? [], null);
    if (flagsOf) optional.push(...formsOf(flagsOf).flatMap((form) => form.optional));
    return { needed, optional };
  });
}

const product = (lists) => lists.reduce((all, list) => all.flatMap((one) => list.map((x) => [...one, ...x])), [[]]);
const without = (flag, ways) => ways.filter((way) => !way.includes(flag));

// the acts of the table on one thing, with nothing or one flag beside what each needs; every act is written with the thing as {}
function templates(kind, { others, texts }) {
  const fill = (word, flag) => {
    if (texts[flag]) return texts[flag];
    if (word.startsWith('"')) return ['some words'];
    const [first] = kindsIn(word);
    if (first) return first === 'requirement' && /\.</.test(word) ? [`${others.requirement[0]}.1`] : others[first];
    return [word.replace(PLACEHOLDER, (_, name) => (name === 'n' ? '1' : 'words'))];
  };
  const out = new Map();
  for (const command of Object.keys(COMMANDS)) {
    if (COMMANDS[command].read === true) continue;
    for (const { needed, optional } of formsOf(command)) {
      const ways = needed.map((unit) => without('--words', unit)).filter((unit) => unit.length);
      const at = ways.findIndex((unit) => unit.some((way) => !way[0].startsWith('--') && kindsIn(way[0]).includes(kind)));
      if (at < 0) continue;
      const filled = (way) => product(way.map((word, i) => (word.startsWith('--') && way[i + 1] === undefined && !ON_OFF.has(word) ? [[word, texts[word]?.[0] ?? 'some words']] : fill(word, way[i - 1]).map((x) => [x]))));
      const base = product(ways.map((unit, i) => (i === at ? [['{}']] : unit.flatMap(filled))));
      for (const extra of [[], ...without('--words', optional).flatMap(filled)]) for (const act of base) out.set([command, ...act, ...extra].join('\0'), [command, ...act, ...extra]);
    }
  }
  return [...out.values()];
}

// The things of one board, each with the places the session that leads it may bring it to without the owner's words: where it is, and for a card that
// names criteria also dropped, which leaves the criteria not met. The change he agreed stands on its own: it never goes with its card.
function board(e) {
  e.board('a shop');
  const no = (args, opts) => Number(e.ok(['add', ...args], opts).match(/^(\d+) /m)[1]);
  for (const tag of ['work', 'held', 'under', 'his', 'both', 'shelf', 'spare']) e.ok(['tag', tag, '--title', tag, ...WORDS]);
  e.ok(['tag', 'under', '--parent', 'held', ...WORDS]);
  e.ok(['tag', 'shelf', '--park']);
  e.ok(['tag', 'both', '--park']);
  e.ok(['tag', 'both', '--park', ...WORDS]);
  const card = (title, flags = []) => e.card(title, '[see] it is', flags);
  const things = {
    'a card he agreed the criteria of': { kind: 'card', id: card('it is quick', ['--tag', 'work']), may: ['in', 'dropped'] },
    'a matter he ordered': { kind: 'card', id: e.matter('write to them', ['--c', '[see] ok']) },
    'a task of his': { kind: 'card', id: e.matter('sign it', ['--for', 'owner']) },
    'a matter an agent filed': { kind: 'card', id: no(['tell them', '--plain', 'The owner meets this.', '--result', 'record', '--c', '[see] ok', '--tag', 'spare'], agent) },
    'a card his words put away': { kind: 'card', id: card('it is small') },
    'a card his words dropped': { kind: 'card', id: card('it is new') },
    'a card the lead dropped before his words did': { kind: 'card', id: card('it is loud') },
    'a card in a tag his words put away': { kind: 'card', id: card('it is old', ['--tag', 'his']) },
    'a card under a tag under one his words put away': { kind: 'card', id: card('it is red', ['--tag', 'under']) },
    'a requirement he agreed': { kind: 'requirement', id: e.leaf('it is safe', '[see] nobody sees it') },
    'the one card of a change he agreed': { kind: 'card', id: card('it is blue'), may: ['in', 'dropped'] },
    'the tag of work he ordered': { kind: 'tag', id: 'work' },
    'a tag his words put away': { kind: 'tag', id: 'his' },
    'a tag the lead put away before his words did': { kind: 'tag', id: 'both' },
  };
  const id = (name) => String(things[name].id);
  things['a requirement an agent proposed'] = { kind: 'requirement', id: no(['it is warm', '--kind', 'requirement', '--from', id('a requirement he agreed'), '--plain', 'Nobody is cold.', '--c', '[see] ok'], agent) };
  e.ok(['defer', id('a card his words put away'), ...WHY, ...WORDS]);
  e.ok(['drop', id('a card his words dropped'), ...WHY, ...WORDS]);
  e.ok(['drop', id('a card the lead dropped before his words did'), ...WHY]);
  e.ok(['drop', id('a card the lead dropped before his words did'), ...WHY, ...WORDS]);
  for (const tag of ['his', 'held']) e.ok(['tag', tag, '--park', ...WORDS]);
  e.ok(['edit', id('a requirement he agreed'), '--add-c', '[see] a second promise', '--with', id('the one card of a change he agreed'), ...WORDS]);
  things['a change he agreed'] = { kind: 'change', id: 'C1' };
  things['a proposal of an agent'] = { kind: 'pruning', id: e.ok(['prune', id('a requirement he agreed'), 'on a phone', ...WHY], agent).match(/\bX\d+\b/)[0] };
  const spare = card('it is plain');
  return { things, others: { card: [String(spare)], requirement: [id('a requirement he agreed')], tag: ['shelf', 'his', 'work'], change: ['C1'], pruning: ['X1'] } };
}

function places(e) {
  const of = {};
  for (const c of e.json(['list', 'cards', '--all']).cards) of[c.no] = ['parked', 'dropped'].includes(c.column) ? c.column : 'in';
  for (const t of e.json(['tag']).tags) of[t.tag] = t.state === 'parked' ? 'parked' : 'in';
  for (const c of e.json(['list', 'changes', '--all']).changes) of[c.label] = c.dropped ? 'dropped' : 'in';
  for (const p of e.json(['list', 'prunings', '--all']).prunings) of[p.label] = p.dropped ? 'dropped' : 'in';
  return of;
}

const texts = { '--c': ['[see] some words'], '--add-c': ['[see] some words'], '--replace-c': ['[see] some words'], '--kind': ['task', 'defect', 'idea', 'requirement'], '--class': ['critical'] };
const onIt = (act, id) => act.map((word) => (word === '{}' ? String(id) : word));

// thousands of acts, each a process of its own, do not end in the time a test file has: such a run tries each command once on two cards and on a tag
const SAMPLE = ['a card he agreed the criteria of', 'a card his words put away', 'the tag of work he ordered'];
const thingsTried = (things) => (PROCESSES ? SAMPLE.map((name) => things[name]) : Object.values(things));
const actsTried = (acts) => (PROCESSES ? [...new Map(acts.map((act) => [act[0], act])).values()] : acts);

test('every name in the usage lines of the tool is a thing of the board or known to be none', () => {
  const unknown = Object.keys(COMMANDS).filter((command) => COMMANDS[command].read !== true)
    .flatMap((command) => formsOf(command).flatMap(({ needed }) => needed.flat(1).filter((way) => !way[0].startsWith('--')).flatMap((way) => way.filter((word) => !word.startsWith('"') && !kindsIn(word).length)))
      .flatMap((word) => [...word.matchAll(PLACEHOLDER)].map(([, name]) => name)).filter((name) => !NO_THING.includes(name)).map((name) => `${command} <${name}>`));
  assert.deepEqual(unknown, []);
});

test('whatever two acts the lead does without his words, nothing of his is put away, dropped or brought back', withEnv({}, (e, t) => {
  const { things, others } = board(e);
  const saved = path.join(e.base, 'the board as made');
  const record = path.join(e.dir, '.minions');
  fs.cpSync(record, saved, { recursive: true });
  const again = () => {
    fs.rmSync(record, { recursive: true });
    fs.cpSync(saved, record, { recursive: true });
  };
  const first = places(e);
  const moved = [];
  // one act: whether it wrote, and whether it moved a thing or was refused as his
  const tried = (done, args) => {
    let r;
    const act = () => { r = e.run(args); };
    // what a second act wrote is not asked: telling it reads the whole record twice
    const wrote = done.length ? (act(), r.code === 0) : e.wrote(act);
    if (r.code !== 0 || !wrote) return { wrote, closes: /(putting away|dropping|bringing back) .* is the owner's: /.test(r.err) };
    const now = places(e);
    for (const [name, { id, may = [first[id]] }] of Object.entries(things)) if (!may.includes(now[id])) moved.push(`${[...done, args].map((x) => x.join(' ')).join(', then ')}: ${name} went from ${first[id]} to ${now[id]}`);
    return { wrote: true, closes: Object.keys(first).some((id) => now[id] !== first[id]) };
  };
  const acts = Object.fromEntries(Object.keys(THINGS).map((kind) => [kind, templates(kind, { others, texts })]));
  const of = { ...acts, requirement: [...new Map([...acts.card, ...acts.requirement].map((act) => [act.join('\0'), act])).values()] };
  let pairs = 0;
  for (const { kind, id } of thingsTried(things)) {
    const began = [];
    // what he alone may do to this thing, and what the lead may: a second act is one of these, since any other changes nothing of where the thing is
    const closing = [];
    for (const act of actsTried(of[kind]).map((x) => onIt(x, id))) {
      const { wrote, closes } = tried([], act);
      if (closes) closing.push(act);
      if (!wrote) continue;
      began.push(act);
      again();
    }
    for (const one of began) {
      e.run(one);
      for (const next of closing) {
        pairs += 1;
        if (!tried([one], next).wrote) continue;
        again();
        e.run(one);
      }
      again();
    }
  }
  t.diagnostic(`${pairs} pairs of acts${PROCESSES ? ', a sample of them, as every command is a process' : ''}`);
  assert.ok(pairs > 0, 'no pair of acts was tried');
  assert.deepEqual(moved, []);
}));
