import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const W = 'bbbbbbbb';
let seq = 0;
const ev = (fields) => {
  seq++;
  return { id: `${W}.${seq}`, n: seq, at: `2026-02-0${1 + Math.floor(seq / 10)}T0${seq % 10}:00:00Z`, ...fields };
};
const id = (k) => `${W}.${k}`;

// a record an older version wrote: its settings said when the standing probes ran, a probe of a done card was changed in place, retired and brought back, and the gate of the standing probes ran red
const OLD_EVENTS = [
  ev({ by: 'owner', via: 'cli', words: 'start it', do: 'init', goal: 'A board an older version kept', target: 'main', mode: 'local', loop: 'std123', commit: null }),
  ev({ by: 'owner', via: 'cli', words: 'probes at each landing', do: 'config', key: 'probes.when', value: 'landing' }),
  ev({ by: 'owner', via: 'cli', words: 'the last seven', do: 'config', key: 'probes.recent', value: 7 }),
  ev({ by: 'owner', via: 'cli', words: 'all of them', do: 'config', key: 'land.probes', value: 'all' }),
  ev({ by: 'owner', via: 'cli', words: 'file it', do: 'card.add', no: 1, title: 'The footer', why: 'the owner wants it', criteria: [{ text: 'it shows', by: 'see' }], kind: 'task', area: 'ui', tags: [], after: [], caused_by: [], rank: 1 }),
  ev({ by: 'owner', via: 'cli', words: 'guard it', do: 'probe.add', no: 1, card: id(5), cmd: 'node -e "process.exit(1)"', files: [{ path: 'x/footer.mjs', sha256: 'a'.repeat(64) }] }),
  ev({ by: 'owner', via: 'cli', words: 'done by hand', do: 'card.done', cards: [id(5)], note: 'done by hand' }),
  ev({ by: 'r1', do: 'card.see', cards: [id(5)], note: 'looked at it' }),
  ev({ by: 'w1', do: 'probe.repair', probe: id(6), files: [{ path: 'x/footer.mjs', before: 'a'.repeat(64), after: 'b'.repeat(64) }] }),
  ev({ by: 'owner', via: 'cli', words: 'retire it', do: 'probe.retire', probe: id(6), why: 'the footer is gone' }),
  ev({ by: 'lead', do: 'probe.unretire', probe: id(6), why: 'asked back', decision: null }),
  ev({ by: 'lead', do: 'probe.exclusive', probe: id(6), on: true, why: 'alone' }),
  ev({ by: 'engine', do: 'gate', gate: 'probes', commit: null, state: 'red', runs: [], red: [id(6)], known: [], broke: [], filed: [], landings: 5 }),
];

function writeOldRecord(dir) {
  const rec = path.join(dir, '.minions');
  fs.mkdirSync(path.join(rec, 'events'), { recursive: true });
  fs.mkdirSync(path.join(rec, 'local'), { recursive: true });
  fs.writeFileSync(path.join(rec, '.gitignore'), '*\n');
  fs.writeFileSync(path.join(rec, '.gitattributes'), '* -text\n');
  fs.writeFileSync(path.join(rec, 'local', 'writer'), `${W}\n`);
  fs.writeFileSync(path.join(rec, 'events', `${W}.jsonl`), OLD_EVENTS.map((x) => JSON.stringify(x)).join('\n') + '\n');
}

const STANDING = /standing probe|probes run|re-prove|changed in place|probes\.when|probes\.recent|land\.probes/i;

test('help lists no standing probe command, the settings are gone, and an old record with probes loads clean', withEnv({}, (e) => {
  const help = e.ok(['help']);
  assert.doesNotMatch(help, /^ {2}probes\b/m, 'no command of its own lists the standing probes');
  assert.doesNotMatch(help, /probe restore|probe retire <P> --decision/);
  assert.match(help, /list \[cards\|findings\|batches\|runs\|probes\|/, 'the probes are still listed by list');
  for (const [args, said] of [
    [['probes'], /unknown command probes/],
    [['probe', 'restore', 'P1', '--decision', 'D1', '--card', '2', '--why', 'x'], /probe has no option --decision, --card/],
    [['probe', 'retire', 'P1', '--decision', 'D1', '--why', 'x'], /probe has no option --decision/],
  ]) {
    const r = e.run(args);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.match(r.all, said, args.join(' '));
  }

  writeOldRecord(e.dir);
  const config = e.json(['config']);
  for (const key of ['probes.when', 'probes.recent', 'land.probes']) {
    assert.equal(key in config, false, `${key} is not shown though the record holds it`);
    const set = e.run(['set', key, key === 'land.probes' ? 'all' : '5', '--words', 'w']);
    assert.equal(set.code, 1, key);
    assert.match(set.all, /is not a setting any more/, key);
  }
  for (const args of [['next'], ['owner'], ['board'], ['health'], ['list', 'probes'], ['show', '1'], ['show', 'P1'], ['gate'], ['config']]) {
    const r = e.run(args);
    assert.equal(r.err.includes('TypeError') || r.err.includes('ReferenceError'), false, `${args.join(' ')}: ${r.err}`);
    assert.ok(r.code === 0 || args[0] === 'gate', `${args.join(' ')} exited ${r.code}: ${r.err}`);
    assert.doesNotMatch(r.out, STANDING, args.join(' '));
  }
  assert.match(e.ok(['list', 'probes']), /^P1 card 1 · runs alone · /m);
  assert.equal('standing' in e.json(['list', 'probes']).probes[0], false);
  assert.match(e.ok(['health']), /^probes: none run at a landing yet/m);
}));
