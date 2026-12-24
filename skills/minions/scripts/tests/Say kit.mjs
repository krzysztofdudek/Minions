import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SCRIPT, track } from './board.mjs';
import { PRESENT, letPush, sameBoard, world } from './sync-kit.mjs';

export const PERSON = 'Anna Nowak';
export const AT = '2026-01-02T10:31:07Z';

const PLAIN = 'Without it you lose an afternoon.';

// m runs the tool on one board: { dir, run, ok, json }
export const boardOn = (e) => ({ dir: e.dir, run: (args) => e.run(args), ok: (args) => e.ok(args), json: (args) => e.json(args) });

const filed = (m, title) => Number(m.ok(['add', title, '--result', 'record', '--c', '[see] ok', '--plain', PLAIN, '--words', 'do it']).match(/^(\d+) /m)[1]);

// a question that holds one card and whose first option drops another
export function asked(m, text = 'Should the export leave out old orders?', parts = {}) {
  const page = filed(m, `the page: ${text}`);
  const slow = filed(m, `the slow part: ${text}`);
  fs.writeFileSync(path.join(m.dir, 'q.json'), JSON.stringify({
    short: 'Old orders', text, context: 'The export reads every order.',
    options: [{ choice: 'Leave them out', leads: 'The export is quick.', recommended: 'Nobody asked for them.' }, { choice: 'Keep them', leads: 'The export stays slow.' }], weight: 0, ...parts,
  }));
  m.ok(['ask', '--file', 'q.json', '--blocks', String(page), '--act', `1 drop ${slow}`]);
  fs.rmSync(path.join(m.dir, 'q.json'));
  const { item, print } = m.json(['owner']).waits.find((w) => w.shown.text === text);
  return { page, slow, item, print };
}

export const callOf = (q, pick, { person = PERSON, at = AT } = {}) => ['say', q.item, '--print', q.print, '--pick', String(pick), '--person', person, '--at', at, '--json'];

// what the call printed on standard output, which is one line of JSON whatever happened, and its exit code
export function told(r) {
  const lines = r.out.split('\n').filter(Boolean);
  if (lines.length !== 1) throw new Error(`say printed ${lines.length} lines on standard output\n${r.all}`);
  return { exit: r.code, ...JSON.parse(lines[0]) };
}
export const say = (m, q, pick, who) => told(m.run(callOf(q, pick, who)));

export const rulesOf = (m, q) => m.json(['list', 'decisions', '--all']).decisions.filter((d) => d.text.startsWith(q.text ?? 'Should the export'));

// clones of one shared board that may push it, a question that all of them know, and the remote's folder
export function shared(e, names = ['one', 'two']) {
  const w = world(e, names);
  const [one, ...rest] = names.map((n) => w[n].m);
  letPush(one);
  const q = asked(one);
  for (const m of [one, ...rest, one]) m.ok(['sync']);
  return { ...w, ...Object.fromEntries(names.map((n) => [n, w[n].m])), clones: Object.fromEntries(names.map((n) => [n, w[n].dir])), q };
}

export const POSIX = { skip: process.platform === 'win32' && 'a hook of git on Windows does not know the process it runs for' };
export const quoted = (args) => args.map((a) => `'${String(a).replaceAll("'", "'\\''")}'`).join(' ');
export const hook = (dir, name, lines) => fs.writeFileSync(path.join(dir, 'hooks', name), `#!/bin/sh\n${lines}\n`, { mode: 0o755 });
export const unhook = (dir, name) => fs.rmSync(path.join(dir, 'hooks', name));
export const gitOf = (dir) => path.join(dir, '.git');
// lines that run when a clone hands its writes over, before the remote takes them. A push of the new form runs no hook of the clone, so the remote runs them
const handing = (origin, dir) => (PRESENT ? [origin, 'pre-receive'] : [gitOf(dir), 'pre-push']);
export const beforeTaken = (origin, dir, lines) => hook(...handing(origin, dir), lines);
export const nothingBefore = (origin, dir) => unhook(...handing(origin, dir));
// `pid`: a file that gets the id of the process, for a hook that ends it; `room`: how many blocks of 512 bytes a file it writes may hold
export const inProcess = (e, m, args, { pid, room } = {}) => new Promise((resolve) => {
  const [program, ...rest] = [...(room ? ['sh', '-c', `trap '' XFSZ; ulimit -c 0; ulimit -f ${room}; exec "$@"`, 'sh'] : []), process.execPath, SCRIPT, ...args];
  const child = track(spawn(program, rest, { cwd: m.dir, env: e.env({ MINIONS_WORKTREES: undefined }), stdio: ['ignore', 'pipe', 'pipe'] }));
  if (pid) fs.writeFileSync(pid, String(child.pid));
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.on('close', (code, signal) => resolve({ code, signal, out, all: `${out}${child.printed()}` }));
});

// the clones agree on one answer, with its rule and what its option does
export const oneAnswer = (ms, q, pick) => {
  for (const m of ms) m.ok(['sync']);
  sameBoard(...ms);
  for (const m of ms) {
    const rules = rulesOf(m, q);
    assert.equal(rules.length, 1, JSON.stringify(rules));
    assert.match(rules[0].text, pick === 1 ? /Leave them out$/ : /Keep them$/);
    assert.equal(m.json(['show', String(q.slow)]).column === 'dropped', pick === 1);
  }
};
