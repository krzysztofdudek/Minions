import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from '../../lib/args.mjs';
import { COMMANDS, FORMS, droppedFlags, flagsOf } from '../../lib/commands.mjs';
import { codeOf, commitFile, withEnv, wtOf } from '../board.mjs';

const WORDS = ['--words', 'w'];
const NOTHING = ['', '  ', '[run]', '[see]  ', 'undefined', ' NULL ', '[run] undefined', '[owner]null', '[run:fast] Undefined'];

function refused(e, args, said, opts) {
  let r;
  assert.equal(e.wrote(() => { r = e.run(args, opts); }), false, `${args.join(' ')} recorded something`);
  assert.notEqual(r.code, 0, `${args.join(' ')} was taken`);
  assert.match(r.all, said, `${args.join(" ")}\n${r.all}`);
  return r;
}

const says = (n, text) => new RegExp(`criterion ${n}, ${JSON.stringify(text).replace(/[[\]|]/g, '\\$&')}, says nothing`);

test('Filing or changing a requirement or a matter with a criterion that is empty, or whose whole text is undefined or null, is refused with nothing recorded, and the refusal names that criterion.', withEnv({}, (e) => {
  e.board('g', ['--mode', 'strict']);
  const leaf = e.leaf('till', '[see] one');
  const matter = e.matter('a letter', ['--c', '[see] sent']);
  const card = e.card('door', '[see] shut');
  for (const text of NOTHING) {
    refused(e, ['add', 'a note', '--result', 'record', '--c', '[see] ok', '--c', text, ...WORDS], says(2, text));
    refused(e, ['edit', String(leaf), '--add-c', text, ...WORDS], says(1, text));
  }
  refused(e, ['edit', String(leaf), '--replace-c', 'null', ...WORDS], says(1, 'null'));
  refused(e, ['edit', String(matter), '--replace-c', '[see] ok', '--replace-c', '', ...WORDS], says(2, ''));
  refused(e, ['edit', String(leaf), '--add-c', '[see] undefined', '--with', String(card), ...WORDS], says(1, '[see] undefined'));
  refused(e, ['tag', 'x', '--c', '[run] null'], says(1, '[run] null'));

  const list = path.join(e.base, 'list.json');
  fs.writeFileSync(list, JSON.stringify([{ title: 'one', result: 'record', criteria: ['[see] ok'] }, { title: 'two', result: 'record', criteria: ['[see] ok', null] }]));
  refused(e, ['add', '--file', list, ...WORDS], /card 2 of the list: criterion 2, null, says nothing/);
  fs.writeFileSync(list, JSON.stringify([{ title: 'one', result: 'record', criteria: [{ text: 'undefined' }] }]));
  refused(e, ['add', '--file', list, ...WORDS], /card 1 of the list: criterion 1, \{"text":"undefined"\}, says nothing/);

  const out = path.join(e.base, 'exported');
  e.ok(['requirements', 'export', out]);
  const name = fs.readdirSync(out, { recursive: true }).map(String).find((f) => f.endsWith('.md') && fs.readFileSync(path.join(out, f), 'utf8').includes('- [see] one'));
  const file = path.join(out, name);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('- [see] one', '- [see] one\n- [run] undefined'));
  refused(e, ['requirements', 'import', out], /criterion 2, "\[run\] undefined", says nothing/);

  const opened = e.ok(['dispatch', String(card)]);
  const wt = wtOf(opened);
  commitFile(wt, 'door.txt', 'shut\n', 'the door');
  const report = path.join(e.base, 'report.json');
  const data = { cards: { [card]: { state: 'done', proof: 'seen' } } };
  fs.writeFileSync(report, JSON.stringify({ ...data, found: [{ title: 'the hinge', plain: 'It creaks.', criteria: ['[see] null'] }] }));
  refused(e, ['report', 'B1', '--file', report], /criterion 1, "\[see\] null", says nothing/, { cwd: wt });
  fs.writeFileSync(report, JSON.stringify(data));
  e.ok(['report', 'B1', '--file', report], { cwd: wt });
  const code = codeOf(e.ok(['review', 'B1']));
  const verdict = path.join(e.base, 'verdict.json');
  fs.writeFileSync(verdict, JSON.stringify({ findings: [{ title: 'the hinge', plain: 'It creaks.', blocks: false, beyond: true, difficulty: 'ordinary', done: ['[see]'] }] }));
  refused(e, ['verdict', 'V1', '--code', code, '--file', verdict], /criterion 1, "\[see\]", says nothing/);
}));

test('An option a command does not use is refused, and the refusal names it; no command takes an option and drops it.', withEnv({}, (e) => {
  e.board('g');
  const leaf = e.leaf('till', '[see] one');
  const all = Object.keys(COMMANDS).filter((c) => !COMMANDS[c].hidden && c !== 'use');
  for (const command of all) {
    refused(e, [command, '--nothing-of-the-kind', 'x'], /has no option --nothing-of-the-kind/);
    refused(e, [command, '--version'], /takes --version only for a call with no command/);
    if (!/--file\b/.test(COMMANDS[command].usage)) refused(e, [command, '--file', 'x'], /takes --file only for a command that reads a file/);
    if (COMMANDS[command].read === true && command !== 'filed') refused(e, [command, ...WORDS], /takes --words only for an act that is recorded/);
  }
  for (const [command, rows] of Object.entries(FORMS)) {
    for (const [names] of rows) for (const name of names.split(' ')) assert.ok(flagsOf(command).has(name), `${command} takes no --${name}, and the table of forms names it`);
  }
  for (const [args, named] of [
    [['add', '--file', 'x.json', '--plain', 'p'], 'plain'],
    [['add', 'a note', '--note', 'n'], 'note'],
    [['tag', '--title', 't'], 'title'],
    [['tag', 'x', '--window', '07:00-09:00', '--why', 'w'], 'why'],
    [['tag', 'x', '--close', '--why', 'w'], 'why'],
    [['edit', String(leaf), '--onto', 'C1'], 'onto'],
    [['drop', String(leaf), '--why', 'w', '--plain', 'p'], 'plain'],
    [['move', String(leaf), '--top', '--after', '1'], 'after'],
    [['probe', 'retire', 'P1', '--at', 'x'], 'at'],
    [['change', 'list', '--why', 'w'], 'why'],
    [['requirements', 'export', 'x', '--dry'], 'dry'],
    [['carry', String(leaf), '--off', '--why', 'w', '--progress', 'p'], 'progress'],
    [['owner', '--wait', '--period', 'day'], 'period'],
    [['report', 'B1', '--done', 'all', '--file', 'x'], 'file'],
    [['land', 'B1', '--since', 'x'], 'since'],
    [['revert', 'B1', '--closed', '--why', 'w', '--message', 'm'], 'message'],
    [['review', 'B1', '--area', 'a'], 'area'],
    [['stop', 'A1', '--hard'], 'hard'],
    [['runner', 'test', 'worker', '--role', 'worker'], 'role'],
    [['duty', 'skip', '1', '--note', 'n'], 'note'],
  ]) {
    const r = refused(e, args, new RegExp(`takes --${named} only for .*it would be dropped here; nothing is recorded`));
    assert.doesNotMatch(r.err.split('\n').find((l) => l.startsWith('try: ')), new RegExp(`--${named}\\b`));
  }
}));

test('the call a refusal offers keeps every argument of the call but the refused option', withEnv({}, (e) => {
  e.board('g');
  const offered = (argv) => e.run(argv).all.match(/^try: minions (.*)$/m)?.[1];
  assert.equal(offered(['stop', '--hard', 'A1']), 'stop A1');
  // use runs on until it is stopped, so no in-process call of it ends
  for (const [command, spec] of Object.entries(COMMANDS).filter(([c]) => c !== 'use')) {
    for (const option of new Set([...(spec.booleans ?? []), 'json'])) {
      const flag = `--${option}`;
      for (const args of [[flag, 'p1', 'p2'], ['p1', flag, 'p2'], ['p1', 'p2', flag]]) {
        const argv = [...args, '--version'];
        const refused = droppedFlags(command, parseArgs(argv, new Set(spec.booleans ?? []))).map((x) => `--${x.name}`);
        assert.equal(offered([command, ...argv]), [command, ...argv.filter((a) => !refused.includes(a))].join(' '));
      }
    }
  }
}));

test('engine on takes no line of why: it is refused and named with nothing recorded, and engine off takes it', withEnv({}, (e) => {
  e.board('g');
  e.ok(['set', 'runner.worker.cmd', 'x {prompt}', ...WORDS]);
  assert.equal(e.wrote(() => {
    const r = e.run(['engine', 'on', '--why', 'the night run', ...WORDS]);
    assert.equal(r.code, 2, r.all);
    assert.match(r.err, /engine takes --why only for engine off/);
  }), false);
  e.ok(['engine', 'on', ...WORDS]);
  e.ok(['engine', 'off', '--why', 'the night is over', ...WORDS]);
}));
