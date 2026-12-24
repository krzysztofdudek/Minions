import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cli, reading } from '../../lib/cli.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { COMMANDS, droppedFlags, flagsOf } from '../../lib/commands.mjs';
import { codeOf, commitFile, git, script, withEnv, wtOf } from '../board.mjs';
import { PRESENT } from '../sync-kit.mjs';
import { ON_TRIAL, sharedBoard } from '../Shared present kit.mjs';
import '../present.mjs';

// options every command hands to the tool itself, which reads them for all of them
const OF_THE_TOOL = new Set(['root', 'record', 'by', 'json', 'help', 'version']);
const words = (line) => (line.match(/"[^"]*"|\S+/g) ?? []).map((w) => w.replace(/^"(.*)"$/, '$1'));

// the command run inside this process, so that what it asked of its options can be seen, also of one that ends only later
async function inside(args, cwd, env, input) {
  const was = { cwd: process.cwd(), env: { ...process.env }, out: process.stdout.write, err: process.stderr.write };
  let all = '';
  const take = (chunk, enc, cb) => {
    all += String(chunk);
    (typeof enc === 'function' ? enc : cb)?.();
    return true;
  };
  const set = (next) => {
    for (const k of Object.keys(process.env)) if (!(k in next)) delete process.env[k];
    Object.assign(process.env, next);
  };
  process.chdir(cwd);
  set(env);
  process.stdout.write = take;
  process.stderr.write = take;
  try {
    const code = await cli(args, { cwd: process.cwd(), env: process.env, stdin: () => input ?? '' });
    return { code, all };
  } finally {
    process.stdout.write = was.out;
    process.stderr.write = was.err;
    set(was.env);
    process.chdir(was.cwd);
  }
}

function seed(e) {
  const check = script(e, 'passes.mjs', '');
  e.board('g', ['--mode', 'strict', ...e.passing(check)]);
  const list = path.join(e.base, 'list.json');
  fs.writeFileSync(list, JSON.stringify([{ title: 'from a list', result: 'record' }]));
  const note = path.join(e.base, 'note.txt');
  fs.writeFileSync(note, 'the tax is shown\n');
  const leaf = e.leaf('till', ['[run] adds up', '[see] is blue'], ['--tag', 'work']);
  const card = e.card('door', '[see] shut');
  const other = e.card('window', '[see] open');
  const matter = e.matter('a letter', ['--c', '[see] sent']);
  return { leaf, card, other, matter, list, note, check, ref: '{ref}' };
}

// one setup for one list of lines, so that rows that ask for the same one share its board
const said = new Map();
const ok = (...lines) => {
  const key = lines.join('\n');
  if (!said.has(key)) said.set(key, (e, n, m) => { for (const l of lines) e.ok(words(l.replace(/\{(\w+)\}/g, (_, k) => m[k] ?? n[k]))); });
  return said.get(key);
};
const copy = (from, to) => {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, preserveTimestamps: true });
};
// a setup that others begin with is made once, and each of them starts from a copy of its board; it must be the first thing they do
const stages = new Map();
function from(stage, e, n, m) {
  // a setup that has changed the board already cannot start from the kept one
  if (m.own) return stage(e, n, m);
  let kept = stages.get(stage);
  if (!kept) {
    const cwd = stage(e, n, m);
    const at = `${e.base} stage ${stages.size}`;
    copy(e.base, at);
    stages.set(stage, kept = { at, more: { ...m }, cwd });
  }
  copy(kept.at, e.base);
  Object.assign(m, kept.more);
  return kept.cwd;
}
// the card in an open batch with its work committed; {batch} and its checkout
function open(e, n, m) {
  const out = e.ok(['dispatch', String(m.use ?? n.card)]);
  m.wt = wtOf(out);
  m.batch = out.match(/^(B\d+) open/m)[1];
  m.tip = commitFile(m.wt, 'door.txt', 'shut\n', 'the door');
  return m.wt;
}
function reported(e, n, m) {
  from(open, e, n, m);
  e.ok(['report', m.batch, '--done', 'all'], { cwd: m.wt });
}
function reviewed(e, n, m) {
  from(reported, e, n, m);
  m.code = codeOf(e.ok(['review', m.batch]));
}
const report = (data) => (e, n, m) => {
  open(e, n, m);
  m.file = path.join(e.base, 'report.json');
  fs.writeFileSync(m.file, JSON.stringify({ cards: { [n.card]: data } }));
  return m.wt;
};
const question = ok('ask "Which colour?" --context "The page has none yet." --option "red => warm" --option "blue => cold" --recommend 1 --because "warm" --blocks {card}');
const asked = ok('ask "Which colour?" --to lead --default "red"');
const shown = (e, n, m) => {
  question(e, n, m);
  m.print = e.json(['owner']).waits.find((w) => w.item === 'Q1').print;
};
const registered = ok('probe {card} "node -e \'process.exit(1)\'"');
const own = (e, name) => {
  const dir = path.join(e.base, name);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  commitFile(dir, 'a.txt', 'a\n', 'a');
  e.ok(['init', 'g', '--words', 'w'], { cwd: dir });
  return dir;
};
const empty = (e) => own(e, 'empty');
const shareable = (e) => {
  const repo = path.join(e.base, 'ws');
  const dir = path.join(repo, 'Topics', 'A topic');
  fs.mkdirSync(dir, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  commitFile(repo, 'a.txt', 'a\n', 'a');
  e.ok(['init', 'g', '--words', 'w'], { cwd: dir });
  const origin = path.join(e.base, 'ws.git');
  git(e.base, 'init', '-q', '--bare', origin);
  git(repo, 'remote', 'add', 'origin', origin);
  git(repo, 'push', '-q', 'origin', 'main');
  return dir;
};
const shared = (e) => {
  const dir = shareable(e);
  e.ok(['share', '--words', 'w'], { cwd: dir });
  return dir;
};
// {held}: a card that another machine of a shared board carries
const elsewhere = (e, n, m) => {
  const onTrial = (how) => (args, opts) => e[how](args, { ...opts, env: { ...opts.env, ...ON_TRIAL.env } });
  const { machines: [one, two] } = sharedBoard({ ...e, run: onTrial('run'), ok: onTrial('ok'), json: onTrial('json') });
  m.held = String(one.files('sweep the floor'));
  two.ok('sync');
  two.ok('carry', m.held, '--carrier', 'x', '--progress', 'progress.md');
  one.ok('sync');
  return one.dir;
};
const committed = (e) => {
  const dir = shared(e);
  const repo = path.join(e.base, 'ws');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'the record');
  // a board of the new form is on the remote already, so this computer goes one act back for a sync to have something to bring
  if (PRESENT) {
    e.ok(['set', 'wip', '4', '--words', 'w'], { cwd: dir });
    git(path.join(dir, '.minions', 'record'), 'update-ref', 'refs/heads/board', 'refs/heads/board~1');
  }
  return dir;
};
// two cards of one change to a requirement, of which one has landed: only then does --narrow choose something
const partly = (e, n) => {
  e.ok(['mode', 'fast', '--words', 'w']);
  e.ok(['edit', String(n.leaf), '--add-c', '[see] has a bell', '--add-c', '[see] has a horn', '--with', String(n.card), '--with', String(n.other), '--words', 'w']);
  e.ok(['edit', String(n.card), '--under', `${n.leaf}.3`]);
  e.ok(['edit', String(n.other), '--under', `${n.leaf}.4`]);
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'bell.txt', 'bell\n', 'the bell');
  e.ok(['land', '--here', String(n.card), '--since', start]);
};
const runner = (e) => { e.ok(['set', 'runner.worker.cmd', 'x {prompt}', '--words', 'w']); };
const sifting = (e) => { e.ok(['set', 'sift.cmd', script(e, 'model.mjs', 'process.exit(0);\n'), '--words', 'w']); };
const change = ok('edit {leaf} --add-c "[see] has a bell" --with {other}');
const dropped = ok('drop {other} --why w');
const source = (e, n, m) => { ok('source jira:A-1 --file {note}')(e, n, m); ok('source jira:A-2 --file {note}')(e, n, m); };
const item = ok('duty add {matter} "Dear client" --place mail --to them');
const agreed = (e, n, m) => {
  item(e, n, m);
  const mark = e.run(['duty', 'done', '1', '--where', 'w']).all.match(/--read (\S+)/)[1];
  e.ok(['duty', 'agree', '1', '--read', mark, '--words', 'w']);
};
const unagreed = (e, n, m) => {
  item(e, n, m);
  m.mark = e.run(['duty', 'done', '1', '--where', 'w']).all.match(/--read (\S+)/)[1];
};
const inForce = (e, n, m) => { pruned(e, n, m); ok('prune X1 --words w')(e, n, m); };
const unclaimed = (e) => { commitFile(e.dir, 'lib/x.mjs', 'export const x = 1;\n', 'x'); };
const pruned = ok('prune {leaf} "the dark mode" --why w');

const exported = (e, n, m) => { base(e, n, m); ok('requirements export {base}/out')(e, n, m); };
const fresh = (e, n, m) => { m.fresh = path.join(e.base, 'fresh'); fs.mkdirSync(m.fresh); };
const dir = (e, n, m) => { m.dir = path.join(e.base, 'other'); fs.mkdirSync(m.dir); git(m.dir, 'init', '-q'); };
const base = (e, n, m) => { m.base = e.base; };
const idea = (e, n, m) => { m.idea = e.ok(['add', 'later perhaps', '--kind', 'idea', '--result', 'record', '--plain', 'You would see it.']).match(/^(\d+) /m)[1]; };
const owned = (e, n, m) => { m.owned = String(e.matter('call them', ['--for', 'owner'])); };
const judging = (e, n, m) => { m.fee = e.leaf('fee', ['[owner] I like it']); m.tip = String(e.leaf('tip', ['[owner] I like it too'])); };
const retiring = (e, n, m) => { change(e, n, m); m.fee = e.leaf('fee', ['[see] is paid']); };
const here = (e) => { commitFile(e.dir, 'door.txt', 'shut\n', 'the door'); };
function landed(e, n, m) {
  from(reviewed, e, n, m);
  approve(e, m);
}
const approve = (e, m) => e.ok(['verdict', 'V1', '--code', m.code, '-'], { input: '{"findings":[]}' });
const pred = (e, n, m) => {
  from(reviewed, e, n, m);
  m.own = true;
  git(e.base, 'clone', '-q', '--bare', e.dir, path.join(e.base, 'origin.git'));
  git(e.dir, 'remote', 'add', 'origin', path.join(e.base, 'origin.git'));
  e.ok(['set', 'deliver', 'pr', '--words', 'w']);
  approve(e, m);
};
const opened = (e, n, m) => { from(pred, e, n, m); e.ok(['pr', m.batch, 'https://forge.example/pull/1']); };
const waiting = (e, n, m) => { from(reviewed, e, n, m); m.own = true; e.ok(['set', 'land.auto', 'false', '--words', 'w']); approve(e, m); };
const unreviewed = (e, n, m) => {
  from(open, e, n, m);
  m.own = true;
  e.ok(['mode', 'fast', '--words', 'w']);
  e.ok(['report', m.batch, '--done', 'all'], { cwd: m.wt });
};
// a batch that took lines out of a test, which its reviewer may doubt
function trimmed(e, n, m) {
  commitFile(e.dir, 'tests/a.test.mjs', 'one\ntwo\nthree\nfour\n', 'tests');
  e.ok(['set', 'review.clears', 'true', '--words', 'w']);
  open(e, n, m);
  commitFile(m.wt, 'tests/a.test.mjs', 'one\n', 'trim the test');
  e.ok(['report', m.batch, '--done', 'all'], { cwd: m.wt });
}
const verdict = (data) => (e, n, m) => {
  from(reviewed, e, n, m);
  m.file = path.join(e.base, 'verdict.json');
  fs.writeFileSync(m.file, JSON.stringify(data));
};
const gives = (data) => (e, n, m) => {
  verdict(data)(e, n, m);
  e.ok(['verdict', 'V1', '--code', m.code, '--file', m.file]);
};
const judged = verdict({ findings: [] });
const found = (e, n, m) => {
  m.own = true;
  m.use = e.card('gate', '[see] shut tight', ['--class', 'critical', '--area', 'gate']);
  gives({ findings: [{ title: 'the hinge', plain: 'It creaks.', why: 'anyone hears it', blocks: true, about: m.use, breaks: { card: m.use, quote: 'shut tight' }, done: ['[see] quiet'] }] })(e, n, m);
};
const drifted = gives({ findings: [], drift: [{ question: 'A page changed: keep it?', context: 'The work needs this settled.', options: ['leave it => it stays', 'undo it => it goes back'], recommend: 1, because: 'nothing broke' }] });
const doubted = (e, n, m) => {
  trimmed(e, n, m);
  const d = e.ok(['review', m.batch]);
  e.ok(['verdict', 'V1', '--code', codeOf(d), '-'], { input: JSON.stringify({ findings: [], flags: [{ flag: m.batch, doubt: 'A test lost lines.' }] }) });
};
const CALLS = {
  "init": [["g --words w --root {fresh}", fresh]],
  "set": [["wip 3 --words w", null]],
  "mode": [["fast --words w", null]],
  "config": [["", null]],
  "goal": [["h --words w", null]],
  "tag": [["", null], ["work", null], ["work --title Work", null], ["work --window 07:00-09:00 --words w", null], ["idle --close", ok('tag idle --title Idle')], ["work --park --words w", null]],
  "repo": [["list", null], ["add other {dir}", dir]],
  "reach": [["staging", null]],
  "engine": [["off --words w", null], ["on --words w", runner]],
  "add": [["\"a note\" --result record --words w", null], ["--under {leaf}.1 --words w --again", null], ["--file {list} --words w", null], ["\"done thing\" --done seen --result record --words w", null], ["\"a page\" --kind requirement --plain \"A page.\" --c \"[see] ok\" --from 1", null]],
  "edit": [["{matter} --title x", null], ["{card} --priority 2", null], ["{leaf} --add-c \"[see] has a bell\" --with {other}", null]],
  "pick": [["{card} --worker \"m effort=low, because w\" --data 2026-12-01", null], ["{card} --clear", null]],
  "accept": [["{idea} --words w", idea]],
  "mark": [["{other} dropped --why w", null], ["{other} dropped --narrow --why w --words w --replace-c \"[see] has a bell\" --plain p --title t", partly], ["{other} dropped --narrow --why w --words w --doc {note}", partly]],
  "drop": [["{other} --why w", null], ["{other} --narrow --why w --words w --replace-c \"[see] has a bell\" --plain p --title t", partly], ["{other} --narrow --why w --words w --doc {note}", partly]],
  "defer": [["{other} --why w --words w", null]],
  "reopen": [["{other} --why w", dropped]],
  "move": [["{other} --top", null], ["{other} --priority 1", null]],
  "probe": [["{card} \"node -e 'process.exit(1)'\"", null], ["{leaf} --test t --criterion 1", null], ["retire P1 --why w", registered]],
  "exhibit": [["{card} {note}", null]],
  "decide": [["\"no red\" --scope all --words w", null]],
  "prune": [["{leaf} \"the dark mode\" --why w", null], ["X1 --words w", pruned], ["drop X1 --why w --words w", pruned], ["lift X1 --words w", inForce]],
  "change": [["apply C1 --words w", change, true], ["list", null], ["show C1", change], ["drop C1 --why w", change], ["account C1 {card} --as untouched --why w", change, true]],
  "requirements": [["", null], ["export {base}/out", base], ["import {base}/out --dry", exported], ["import {base}/out --words w", exported, true]],
  "source": [["jira:A-1 --file {note}", null], ["jira:A-1 --under jira:A-2", source], ["words --file {note}", null]],
  "outside": [["take code:lib/x.mjs --by {leaf}", unclaimed], ["", null], ["cut code:lib/x.mjs --why w --on {leaf} --words w", unclaimed]],
  "impact": [["{leaf}", null]],
  "sift": [["{leaf}", sifting, true]],
  "quote": [["{leaf} jira:A-1#1", source], ["context jira:A-1#1", source]],
  "overturn": [["D1 --words w", ok('decide "no red" --scope all --words w')]],
  "ask": [["\"Which colour?\" --context \"The page has none yet.\" --option \"red => warm\" --option \"blue => cold\" --recommend 1 --because warm --blocks {card}", null], ["\"Which colour?\" --to lead --default red", null]],
  "owner": [["", question]],
  "answer": [["Q1 red --words w", question], ["Q1 red --pick 1", asked]],
  "say": [["Q1 --print {print} --pick 1 --person Anna --at 2026-01-01T10:00:00Z --json", shown]],
  "people": [["", null], ["add --file {note}", null, true], ["digits Alice 1", null, true], ["end k1 --signed {note}", null, true]],
  "withdraw": [["Q1 --why w --words w", question]],
  "later": [["Q1 --words w", question]],
  "done": [["{matter} --note w", null]],
  "carry": [["{card} --carrier x --progress {note}", null], ["{card} --off --why w", ok('carry {card} --carrier x --progress {note}')]],
  "see": [["{matter} --note w", null]],
  "form": [["{leaf} --words w", null]],
  "retire": [["{fee} --in C1", retiring]],
  "tick": [["{owned} --words w", owned], ["{fee},{tip} --words w", judging], ["--select \"kind:requirement\" --words w", judging]],
  "return": [["{matter} --words w", ok('done {matter} --note w')]],
  "renumber": [["", null]],
  "sync": [["", committed]],
  "share": [["--words w", shareable]],
  "owed": [["", null], ["jira done \"close {ref}\" --words w", null], ["jira done --off --words w", ok('owed jira done "close {ref}" --words w')]],
  "duties": [["", null]],
  "duty": [["add {matter} \"Dear client\" --place mail --to them", null], ["edit 1 \"Dear Sir\"", item], ["done 1 --where w --at \"2026-01-01 10:00\"", agreed], ["done 1 --note w", item, true], ["agree 1 --read {mark} --words w", unagreed], ["skip 1 --why w", item]],
  "fine": [["B1", doubted]],
  "stop": [["", null]],
  "start": [["", ok('stop')]],
  "next": [["", null]],
  "show": [["{card}", null], ["tag:work", null], ["ref jira:A-1", null], ["source jira:A-1", source]],
  "rules": [["{card}", null], ["lead", null], ["worker", null], ["reviewer", null]],
  "list": [["", null], ["decisions", null], ["tags", null]],
  "today": [["", null]],
  "watch": [["events", null], ["thread t1", null], ["--for 1", question]],
  "filed": [["", null], ["--words w", ok('decide "w rule" --scope all --words "w is it"')]],
  "health": [["", null]],
  "stats": [["", null]],
  "pace": [["", null]],
  "release": [["0.1.0", null], ["0.1.0 --write --words w", null]],
  "gate": [["", empty], ["--tag work --over --words w", null, true]],
  "dispatch": [["{card}", null]],
  "brief": [["B1", open]],
  "ended": [["B1 --said x", open]],
  "takeover": [["B1 --why w", open]],
  "cancel": [["B1 --why w", open], ["{held} --why w", elsewhere, true], ["{held} --why w --words w", elsewhere]],
  "tidy": [["", null], ["--dry", null]],
  "run": [["fast", null], ["other --cmd \"{check}\"", null]],
  "runs": [["", null]],
  "log": [["R1", ok('run fast')]],
  "report": [["B1 --file {file}", report({ state: 'done', proof: 'seen' })], ["B1 --done all", open]],
  "land": [["B1", waiting], ["B1 --commit {tip}", reviewed, true], ["--here {card}", here]],
  "keep": [["B1", reported, true]],
  "pr": [["B1 https://forge.example/pull/1", pred], ["B1 --seen --gates green --mergeable yes --note w --remark https://forge.example/r/1", opened], ["B1 --closed --why w", opened], ["B1 --wake --why w", opened]],
  "visit": [["B1", opened]],
  "revert": [["B1 --why w", landed]],
  "review": [["B1", reported], ["--debt", unreviewed], ["B1 --finding V1.1 --why w", found, true]],
  "verdict": [["V1 --code {code} --file {file}", judged]],
  "finding": [["V1.1 --end --note w --words w", found]],
  "drift": [["V1 1 --words \"kept\" --note w", drifted]],
  "doubt": [["V1 1 --keep --note w", doubted]],
  "close": [["--words w", null], ["--summary w --words w", shared]],
  "doctor": [["", null]],
  "hub": [["--door 127.0.0.1 --door-port x", null, true], ["--status", null], ["find list", null], ["agents", null], ["suites", null], ["resource", null], ["key --new", null], ["--stop", null]],
  "runner": [["test worker", runner, true], ["", null], ["preset t3-workflow --role worker --words w", null]],
  "_engine": [["--once", null]],
  "use": [],
  "hook": [["session-start --platform claude", null], ["summary --platform claude", null]],
  "help": [["", null]],
};

test('every option of every command is read by the call that takes it, or the call is refused', withEnv({}, async (e) => {
  const names = seed(e);
  const seeded = `${e.base} seeded`;
  const prepared = `${e.base} prepared`;
  stages.clear();
  copy(e.base, seeded);
  const fill = (line, more) => line.replace(/\{(\w+)\}/g, (_, k) => more[k] ?? names[k] ?? assert.fail(`no {${k}}`));
  const read = new Map();
  const wrong = [];
  // one board for the calls that change nothing, made once: each setup runs once, and its board is kept beside the seed to be put back
  const made = new Map();
  const set = (prepare) => {
    let row = made.get(prepare ?? null);
    if (!row) {
      copy(seeded, e.base);
      const more = {};
      const cwd = prepare?.(e, names, more) ?? e.dir;
      const kept = prepare ? `${prepared} ${made.size}` : seeded;
      if (prepare) copy(e.base, kept);
      made.set(prepare ?? null, row = { more, cwd: prepare ? cwd : e.dir, kept });
    }
    copy(row.kept, e.base);
    return { ...row, dirty: false };
  };
  // the board is named to each call, as the engine names it to its agents: found from the folder, it would cost a start of git every time
  const board = (row) => e.env({ MINIONS_ROOT: fs.existsSync(path.join(row.cwd, '.minions')) ? row.cwd : e.dir });
  const call = async (row, args) => {
    if (row.dirty) copy(row.kept, e.base);
    const given = args.map((x) => fill(x, row.more));
    reading.last = null;
    let r;
    const wrote = await e.wrote(async () => { r = await inside(given, row.cwd, board(row), row.more.input); });
    row.dirty = r.code === 0 || wrote;
    return { r, wrote, asked: new Set(reading.last?.asked), given };
  };
  for (const [command, spec] of Object.entries(COMMANDS)) {
    const rows = CALLS[command];
    if (!rows) {
      wrong.push(`${command}: no call of it here`);
      continue;
    }
    const options = [...flagsOf(command)].filter((f) => !OF_THE_TOOL.has(f));
    const got = new Set();
    for (const [line, prepare, refused] of rows) {
      const base = words(line);
      let row;
      let first;
      try {
        row = set(prepare);
        first = await call(row, [command, ...base]);
      } catch (err) {
        wrong.push(`${command} ${line}: not set up: ${err.message.slice(0, 600)}`);
        continue;
      }
      if (refused) {
        for (const option of first.asked) got.add(option);
        continue;
      }
      if (first.r.code !== 0) {
        wrong.push(`${command} ${line}: not taken\n${first.r.all}`);
        continue;
      }
      for (const option of options) {
        const has = base.includes(`--${option}`);
        const value = (spec.booleans ?? []).includes(option) ? [] : ['w'];
        // the command refuses these before it runs anything, so there is nothing to see in a call
        if (!has && droppedFlags(command, parseArgs([...base, `--${option}`, ...value], new Set(spec.booleans ?? []))).some((x) => x.name === option)) continue;
        const { r, wrote, asked, given } = has ? first : await call(row, [command, ...base, `--${option}`, ...value]);
        if (asked.has(option) || (option === 'words' && wrote)) got.add(option);
        if (r.code !== 0) continue;
        if (option === 'words' && !wrote && !asked.has('words') && command !== 'filed') wrong.push(`${given.join(' ')}: --words taken and nothing recorded`);
        else if (option !== 'words' && !asked.has(option)) wrong.push(`${given.join(' ')}: --${option} is never read`);
      }
    }
    const taken = new Set(rows.map(([line]) => words(line)[0]));
    for (const form of spec.usage.split('   or   ')) {
      const [name, sub] = form.trim().split(' ');
      if (name !== command || !/^[a-z][a-z|-]*$/.test(sub ?? '')) continue;
      for (const s of sub.split('|')) if (!taken.has(s)) wrong.push(`${command} ${s}: no call of this form here`);
    }
    const named = [...spec.usage.matchAll(/--([a-z][a-z-]*)/g)].map((m) => m[1]).filter((f) => !OF_THE_TOOL.has(f));
    for (const f of new Set(named)) if (!got.has(f)) read.set(command, [...(read.get(command) ?? []), f]);
  }
  for (const [command, left] of read) wrong.push(`${command}: no call here reads --${left.join(' --')}`);
  for (const dir of [seeded, ...[...made.values()].map((x) => x.kept), ...[...stages.values()].map((x) => x.at)]) fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(wrong.length, 0, wrong.join('\n'));
}));
