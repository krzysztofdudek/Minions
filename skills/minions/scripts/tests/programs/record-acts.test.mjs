import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { gitStore, newRecord } from '../../lib/record/adapters/store/git.mjs';
import { act } from '../../lib/record/use-cases/act.mjs';
import { PROCESS, cutOff, recordOnDisk } from '../Git record kit.mjs';
import { cardFile, fileCard } from '../Record acts.mjs';
import { git, tmpDir } from '../board.mjs';

const OLD = { lock: 10_000, write: 600_000 };
const NEAR = 5_000;
const make = recordOnDisk({ gitStore, newRecord });
const line = (did, more = {}) => ({ id: did, person: 'Iga', machine: 'attic', at: '2031-03-10T09:00:00.000Z', act: did, words: null, ...more });
const atOnce = (record) => ({ store: record.open(), now: () => 0, pause: () => {}, chance: () => 0 });
const cardsOf = (files) => [...files].filter(([file]) => file.startsWith('cards/')).map(([file, text]) => ({ file, ...JSON.parse(text) }));

function put(store, changes, ...lines) {
  const { tip: from } = store.read();
  const tip = store.make({ from, changes: new Map(Object.entries(changes)), lines: lines.length ? lines : [line('writes')] });
  assert.equal(store.move(from, tip), 'moved');
  return tip;
}

test('eight processes that each file ten cards at once on one board leave eighty cards with eighty numbers', async () => {
  const record = make(OLD);
  const go = path.join(tmpDir('minions-go-'), 'go');
  const writers = Array.from({ length: 8 }, (_, i) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [PROCESS, JSON.stringify({ do: 'file', dir: record.dir, by: `writer ${i + 1}`, cards: 10, go })], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (out += chunk));
    child.on('error', reject);
    child.on('close', () => resolve(out));
  }));
  fs.writeFileSync(go, '');
  assert.deepEqual(await Promise.all(writers), Array(8).fill('ended'));
  fs.rmSync(path.dirname(go), { recursive: true });
  const store = record.open();
  const { files } = store.read();
  const cards = cardsOf(files);
  assert.deepEqual(cards.map(({ no }) => no).sort((a, b) => a - b), Array.from({ length: 80 }, (_, i) => i + 1));
  assert.ok(cards.every(({ file, no }) => file === cardFile(no)));
  assert.deepEqual(cards.map(({ title }) => title).sort(), Array.from({ length: 80 }, (_, i) => `card ${(i % 10) + 1} of writer ${Math.floor(i / 10) + 1}`).sort());
  assert.equal(files.get('board.json'), '{"next":81}');
  assert.deepEqual(store.lines().map((one) => one.act), Array.from({ length: 80 }, (_, i) => `files ${i + 1}`));
});

test('an act that changes three things, cut off at any step by a kill, leaves all of them changed or none, and the next act goes through, also when a lock of git was left behind', () => {
  const before = { 'board.json': '{"next":1}', 'questions/0/7.json': 'which?' };
  const after = { 'board.json': '{"next":1,"rule":2}', 'rules/0/1.json': 'this one' };
  const seen = { before: 0, after: 0, locks: 0 };
  for (let step = 1; ; step++) {
    const record = make(OLD);
    const from = put(record.open(), before);
    const changes = [['questions/0/7.json', null], ...Object.entries(after)];
    if (!cutOff({ do: 'act', dir: record.dir, old: OLD, step, changes, lines: [line('answers Q7')] })) break;
    const { tip, files } = record.open().read();
    const state = tip === from ? 'before' : 'after';
    assert.deepEqual(Object.fromEntries(files), state === 'before' ? before : after, `cut off at step ${step}`);
    seen[state] += 1;
    const locked = fs.existsSync(path.join(record.dir, 'refs', 'heads', 'board.lock'));
    if (locked) seen.locks += 1;
    // each pause of the next act makes the record four seconds older
    let waited = 0;
    const hands = { ...atOnce(record), now: () => waited, pause: () => { waited += 4_000; record.pass(4_000); } };
    assert.equal(act(hands, fileCard('the next one', 'Olek')).tries, 1, `after a stop at step ${step}`);
    assert.ok(locked ? waited > OLD.lock - NEAR : waited === 0, `after a stop at step ${step} the next act waited ${waited} ms`);
    assert.deepEqual(cardsOf(record.open().read().files).map(({ title }) => title), ['the next one']);
  }
  assert.ok(seen.before >= 5 && seen.after >= 1 && seen.locks === 1, JSON.stringify(seen));
});

test('an act on the record starts git three times with its reading, and five times for each time another write came first', () => {
  const record = make(OLD);
  act(atOnce(record), fileCard('one', 'Iga'));
  let before = record.starts();
  act(atOnce(record), fileCard('two', 'Iga'));
  assert.equal(record.starts() - before, 3);
  const store = record.open(() => act(atOnce(record), fileCard('theirs', 'Olek')));
  before = record.starts();
  assert.equal(act({ ...atOnce(record), store }, fileCard('three', 'Iga')).tries, 2);
  assert.equal(record.starts() - before, 5 + 3 + 3);
});

test('the record reads and writes the same under any settings of the person, and inside a hook of another repository', () => {
  const record = make(OLD);
  const other = tmpDir('minions-other-');
  git(other, 'init', '-q');
  const hooks = path.join(other, 'hooks');
  fs.mkdirSync(hooks);
  fs.writeFileSync(path.join(hooks, 'reference-transaction'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const settings = path.join(other, 'settings');
  fs.writeFileSync(settings, `[core]\n\tautocrlf = true\n\thooksPath = ${hooks.split(path.sep).join('/')}\n[log]\n\tshowSignature = true\n[i18n]\n\tlogOutputEncoding = ISO-8859-2\n[transfer]\n\tfsckObjects = true\n`);
  // where git before 2.32 looks, whatever GIT_CONFIG_GLOBAL says
  fs.copyFileSync(settings, path.join(other, '.gitconfig'));
  const was = { ...process.env };
  let given = null;
  const seen = (argv, options) => {
    given = options.env;
    return spawnSync('git', argv, options);
  };
  Object.assign(process.env, { HOME: other, XDG_CONFIG_HOME: other, EMAIL: 'person@example.com', GIT_DIR: path.join(other, '.git'), GIT_INDEX_FILE: path.join(other, '.git', 'index'), GIT_OBJECT_DIRECTORY: path.join(other, 'objects'), GIT_CONFIG_GLOBAL: settings });
  try {
    const text = 'one\ntwo\r\n';
    const said = line('answers Q7', { person: 'Zo\u00eb <N.>\n', words: '\u017b\u00f3\u0142w' });
    const tip = put(record.open(), { 'a.txt': text }, said);
    const store = record.open();
    assert.deepEqual(store.read(), { tip, files: new Map([['a.txt', text]]) });
    assert.deepEqual(store.lines(), [{ ...said, tip }]);
    assert.deepEqual(store.versions('a.txt'), [{ tip, text, lines: [said] }]);
    store.sweep();
    gitStore(record.dir, { start: seen }).read();
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in was)) delete process.env[name];
    Object.assign(process.env, was);
  }
  assert.equal(fs.existsSync(path.join(other, 'objects')), false);
  // git that is not told who writes makes an address up, and asks the network for the name of the machine while it holds the lock
  assert.match(fs.readFileSync(path.join(record.dir, 'logs', 'refs', 'heads', 'board'), 'utf8'), /^0{40} [0-9a-f]{40} record <record@localhost> \d+ \+0000\tmove\n$/);
  const { GIT_CONFIG_GLOBAL: _, ...older } = given;
  assert.equal(spawnSync('git', ['config', '--list'], { cwd: record.dir, env: older, encoding: 'utf8' }).stdout.includes('showsignature'), false);
  fs.rmSync(other, { recursive: true });
});

test('the record keeps long names, names with quotes and texts of any length, and a person reads its history as one sentence for each act', () => {
  const record = make(OLD);
  const store = record.open();
  const names = [`${'long '.repeat(18)}/${'name '.repeat(18)}.json`, `${'\u017c'.repeat(80)}.json`, `${'d'.repeat(120)}/${'e'.repeat(120)}`, 'the "left" \\ one', "it's *.json", 'cards/00/1.json'];
  const texts = Object.fromEntries(names.map((name, i) => [name, `${i}`.repeat(511 + i)]));
  put(store, texts, line('files 1', { words: 'do it,\n\nplease' }), line('files 2'));
  assert.deepEqual(Object.fromEntries(store.read().files), texts);
  for (const name of names) assert.deepEqual(store.versions(name).map((one) => one.text), [texts[name]], name);
  assert.equal(git(record.dir, 'log', '-1', '--format=%an: %s', 'board'), 'Iga: Iga on attic: files 1: "do it, please" [files 1] Iga on attic: files 2 [files 2]');
  assert.throws(() => put(store, { 'two\nlines': 'x' }), /holds no line break/);
});

test('a write that was packed and then left the line goes with a later sweep, and a write of more files than git leaves loose is read back whole', () => {
  const record = make(OLD);
  const store = record.open();
  const first = put(store, Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [cardFile(i), `card ${i}`])));
  assert.equal(store.read().files.size, 1200);
  assert.equal(store.make({ from: 'a'.repeat(40), changes: new Map([['long', 'x'.repeat(5_000_000)]]), lines: [line('writes')] }), null, 'git refuses it before it has read all of it');
  const second = put(store, { 'board.json': '2' });
  store.sweep();
  record.pass(2 * OLD.write);
  assert.equal(store.move(second, first), 'moved');
  for (let i = 0; i < 2; i++) {
    store.sweep();
    assert.equal(store.read(second)?.tip, second, 'it left the line a moment ago');
    record.pass(OLD.write / 2 - NEAR);
  }
  for (let i = 0; i < 2; i++) {
    record.pass(OLD.write + NEAR);
    store.sweep();
  }
  assert.equal(store.read(second), null);
  assert.equal(record.left(), 0);
  assert.equal(store.read().files.size, 1200);
});

test('an act goes through within its two minutes when a killed command left a lock on the branch whose time lies an hour ahead of the clock', () => {
  const record = make(OLD);
  put(record.open(), { 'board.json': '{"next":1}' });
  record.hold();
  record.back(3_600_000);
  let waited = 0;
  const hands = { ...atOnce(record), now: () => waited, pause: () => { waited += 1_000; } };
  assert.equal(act(hands, fileCard('the next one', 'Olek')).tries, 1);
  assert.ok(waited < 120_000, `it waited ${waited} ms`);
  assert.deepEqual(cardsOf(record.open().read().files).map(({ title }) => title), ['the next one']);
});

test('the objects of a write are flushed to the disk before the branch moves to it, also by a git that knows only the setting from before 2.36', (t) => {
  const [major, minor] = git(tmpdir(), '--version').match(/(\d+)\.(\d+)/).slice(1).map(Number);
  if (major === 2 && minor < 36) return t.skip('git tells what it flushes from 2.36 on');
  const record = make(OLD);
  const trace = path.join(tmpDir('minions-flush-'), 'trace');
  const flushed = (setting) => {
    fs.rmSync(trace, { force: true });
    const start = (argv, options) => spawnSync('git', setting(argv), { ...options, env: { ...options.env, GIT_TRACE2_EVENT: trace } });
    const store = gitStore(record.dir, { start });
    const tip = store.make({ from: store.read().tip, changes: new Map([[`${setting.name}.json`, setting.name]]), lines: [line('writes')] });
    const flushes = fs.readFileSync(trace, 'utf8').split('\n').filter((one) => one.includes('hardware-flush')).map((one) => JSON.parse(one));
    assert.equal(store.move(store.read().tip, tip), 'moved');
    return flushes.reduce((sum, one) => sum + Number(one.value ?? one.count), 0);
  };
  const asGiven = (argv) => argv;
  // an older git takes no notice of the two settings it does not know, and flushes no loose object by itself
  const older = (argv) => argv.map((one) => one.replace(/^core\.fsync=.*/, 'core.fsync=none').replace(/^core\.fsyncMethod=.*/, 'core.fsyncMethod=fsync'));
  assert.ok(flushed(asGiven) >= 1);
  assert.ok(flushed(older) >= 3, 'the text, its folder and the write');
  fs.rmSync(path.dirname(trace), { recursive: true });
});

test('a record that cannot be read or written says so, and is not taken for an empty one or a late write', () => {
  const empty = tmpDir('minions-nowhere-');
  const nowhere = gitStore(path.join(empty, 'record'), { old: OLD });
  assert.throws(() => nowhere.read(), /the record in .* cannot be read: fatal: not a git repository/);
  assert.throws(() => nowhere.lines(), /cannot be read/);
  fs.rmSync(empty, { recursive: true });
  const record = make(OLD);
  const store = record.open();
  const tip = put(store, { 'a.json': 'the only text' });
  const blob = git(record.dir, 'rev-parse', `${tip}:a.json`);
  fs.rmSync(path.join(record.dir, 'objects', blob.slice(0, 2), blob.slice(2)), { force: true });
  assert.throws(() => store.read(), /the record in .* cannot be read: /);
});

test('an act of two writes, cut off at any step by a kill, leaves both or neither, and the next act goes through', () => {
  const before = { 'questions/0/7.json': 'which?' };
  const seen = { neither: 0, both: 0 };
  for (let step = 1; ; step++) {
    const record = make(OLD);
    const from = put(record.open(), before);
    if (!cutOff({ do: 'act', dir: record.dir, old: OLD, step, changes: [['questions/0/7.json', 'this one']], after: [['questions/0/7.json', null]], lines: [line('answers Q7')] })) break;
    const store = record.open();
    const { tip, files } = store.read();
    const state = tip === from ? 'neither' : 'both';
    assert.deepEqual([...files.keys()], state === 'neither' ? Object.keys(before) : [], `cut off at step ${step}`);
    assert.deepEqual(store.versions('questions/0/7.json').map((one) => one.text), state === 'neither' ? ['which?'] : [null, 'this one', 'which?']);
    seen[state] += 1;
    let waited = 0;
    const hands = { ...atOnce(record), now: () => waited, pause: () => { waited += 4_000; record.pass(4_000); } };
    assert.equal(act(hands, fileCard('the next one', 'Olek')).tries, 1, `after a stop at step ${step}`);
  }
  assert.ok(seen.neither >= 8 && seen.both >= 1, JSON.stringify(seen));
});
