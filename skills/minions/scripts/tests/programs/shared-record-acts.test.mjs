import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { gitRemote } from '../../lib/record/adapters/remote/git.mjs';
import { gitStore, newRecord } from '../../lib/record/adapters/store/git.mjs';
import { sharedAct } from '../../lib/record/use-cases/shared-act.mjs';
import { git as toolGit } from '../../lib/git.mjs';
import { realMs } from '../../lib/clock.mjs';
import { sleepSync } from '../../lib/util.mjs';
import { PROCESS, commitByHand } from '../Git record kit.mjs';
import { cardFile, deedOf, questionFile, redo, ruleFile } from '../Record acts.mjs';
import { PATIENCE, git, tmpDir } from '../board.mjs';

const ROUNDS = 12;
const BRANCH = 'minions-board/k3f9';
const PEOPLE = ['Iga', 'Olek'];
const homes = [];
after(() => {
  for (const home of homes) fs.rmSync(home, { recursive: true, force: true });
});

// a remote with a board on it, and two machines that have seen it; limit is how long one call to the remote may take
function world(files, limit = PATIENCE) {
  const home = tmpDir('minions-shared-');
  homes.push(home);
  const place = path.join(home, 'place.git');
  git(home, 'init', '-q', '--bare', '--template=', place);
  fs.mkdirSync(path.join(place, 'hooks'));
  const machines = PEOPLE.map((person) => {
    const dir = path.join(home, `record of ${person}`);
    newRecord(dir);
    const at = { place, branch: BRANCH, limit };
    const hands = (more) => ({ store: gitStore(dir), remote: gitRemote(dir, { ...at, ...more }), redo, putAside() {}, now: realMs, pause: sleepSync, chance: Math.random });
    return {
      person, dir, at,
      does: (does, options, more, given) => sharedAct({ ...hands(more), ...given }, does && deedOf(does, person), options),
      files: () => gitStore(dir).read().files,
      tip: () => gitStore(dir).read().tip,
      lines: () => gitStore(dir).lines(),
    };
  });
  const start = sharedAct({ store: gitStore(machines[0].dir), remote: gitRemote(machines[0].dir, machines[0].at), redo, putAside() {}, now: realMs, pause: sleepSync, chance: Math.random }, {
    once: false, decide: () => ({ changes: new Map(Object.entries(files)), lines: [{ id: 'start', person: 'Iga', machine: 'attic', at: '2031-03-10T09:00:00.000Z', act: 'starts', words: null }] }),
  });
  assert.ok(start.tip);
  machines[1].does(null);
  return { home, place, machines, start: start.tip, there: () => git(place, 'rev-parse', BRANCH) };
}

const card = (files, no) => JSON.parse(files.get(cardFile(no)));
const cardsOf = (...nos) => Object.fromEntries(nos.map((no) => [cardFile(no), JSON.stringify({ no, title: 'one' })]));

// both machines do their acts in processes of their own, and meet in each round before either hands its write over
async function together({ home, machines }, deedsOf, { trouble = false, count = ROUNDS } = {}) {
  const meet = path.join(home, 'meet');
  fs.mkdirSync(meet);
  const rounds = Array.from({ length: count }, (_, i) => i + 1);
  await Promise.all(machines.map(({ dir, at, person }, m) => new Promise((resolve, reject) => {
    const job = { do: 'share', dir, ...at, by: person, other: PEOPLE[1 - m], meet, trouble, deeds: rounds.map((no) => deedsOf(no)[m]) };
    const child = spawn(process.execPath, [PROCESS, JSON.stringify(job)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (out += chunk));
    child.on('error', reject);
    child.on('close', () => (out === 'ended' ? resolve() : reject(new Error(out))));
  })));
  const [first, second] = PEOPLE.map((person) => JSON.parse(fs.readFileSync(path.join(meet, `answers ${person}`), 'utf8')));
  const lost = (when) => first.losses[when] + second.losses[when];
  return Object.assign(rounds.map((no, i) => ({ no, answers: [first.answers[i], second.answers[i]] })), { lost: [lost('before'), lost('after')] });
}

// each round: who was first, who was told, and that both met
function firstOf(answers) {
  const tries = answers.map((one) => one.tries);
  assert.equal(Math.min(...tries), 1, JSON.stringify(answers));
  assert.ok(Math.max(...tries) >= 2, `they did not meet: ${JSON.stringify(answers)}`);
  return tries.indexOf(1);
}

function sameEverywhere({ machines, there }) {
  for (const one of machines) assert.equal(one.does(null).tip, there());
  assert.deepEqual(machines[0].files(), machines[1].files());
  return machines[0].files();
}

const all = Array.from({ length: 2 * ROUNDS }, (_, i) => i + 1);
const BOTH_STAY = {
  'two new cards': {
    deeds: (no) => PEOPLE.map((person) => ({ do: 'file', title: `card ${no} of ${person}` })),
    holds(files, rounds) {
      const titles = [...files].filter(([file]) => file.startsWith('cards/')).map(([, text]) => JSON.parse(text)).filter(({ no }) => no > all.length);
      assert.deepEqual(titles.map(({ no }) => no).sort((a, b) => a - b), all.map((no) => no + all.length));
      assert.deepEqual(titles.map(({ title }) => title).sort(), rounds.flatMap(({ no }) => PEOPLE.map((person) => `card ${no} of ${person}`)).sort());
    },
  },
  'two different cards': {
    deeds: (no) => [no, no + ROUNDS].map((one, i) => ({ do: 'set', no: one, field: 'title', was: 'one', to: `by ${PEOPLE[i]}` })),
    holds: (files, rounds) => rounds.forEach(({ no }) => assert.deepEqual([no, no + ROUNDS].map((one) => card(files, one).title), PEOPLE.map((person) => `by ${person}`))),
  },
  'two fields of one card': {
    deeds: (no) => [{ do: 'set', no, field: 'title', was: 'one', to: 'new title' }, { do: 'set', no, field: 'why', to: 'new reason' }],
    holds: (files, rounds) => rounds.forEach(({ no }) => assert.deepEqual(card(files, no), { no, title: 'new title', why: 'new reason' })),
  },
  'one list': {
    deeds: (no) => PEOPLE.map((person) => ({ do: 'add', no, list: 'tags', item: person })),
    holds: (files, rounds) => rounds.forEach(({ no }) => assert.deepEqual([...card(files, no).tags].sort(), PEOPLE)),
  },
  'one card taken and its text edited': {
    deeds: (no) => [{ do: 'take', no }, { do: 'set', no, field: 'title', was: 'one', to: 'new title' }],
    holds: (files, rounds) => rounds.forEach(({ no }) => assert.deepEqual(card(files, no), { no, title: 'new title', by: 'Iga' })),
  },
};
const ONE_IS_TOLD = {
  'one field with two texts': {
    deeds: (no) => PEOPLE.map((person) => ({ do: 'set', no, field: 'title', was: 'one', to: `by ${person}` })),
    holds(files, no, first) {
      assert.equal(card(files, no).title, `by ${PEOPLE[first]}`);
      return `the title of card ${no} reads "by ${PEOPLE[first]}" now, and this act writes "by ${PEOPLE[1 - first]}"`;
    },
  },
  'one card taken twice': {
    deeds: (no) => PEOPLE.map(() => ({ do: 'take', no })),
    holds(files, no, first) {
      assert.equal(card(files, no).by, PEOPLE[first]);
      return `card ${no} is held by ${PEOPLE[first]}`;
    },
  },
  'one question answered twice': {
    deeds: (no) => PEOPLE.map((person) => ({ do: 'answer', no, words: `yes, says ${person}` })),
    holds(files, no, first) {
      assert.equal(files.has(questionFile(no)), false);
      assert.deepEqual(JSON.parse(files.get(ruleFile(no))), { no, words: `yes, says ${PEOPLE[first]}`, by: PEOPLE[first] });
      return `question ${no} was answered with "yes, says ${PEOPLE[first]}"`;
    },
  },
};

const start = () => ({ 'board.json': JSON.stringify({ next: all.length + 1 }), ...cardsOf(...all), ...Object.fromEntries(all.map((no) => [questionFile(no), '"which?"'])) });

test('two machines that at the same moment change two things, two fields of one thing or one list through one remote leave both changes on both, in each of twelve rounds', async () => {
  for (const [name, { deeds, holds }] of Object.entries(BOTH_STAY)) {
    const shared = world(start());
    const rounds = await together(shared, deeds);
    for (const { answers } of rounds) {
      firstOf(answers);
      assert.ok(answers.every((one) => one.tip && !one.waits), `${name}: ${JSON.stringify(answers)}`);
    }
    holds(sameEverywhere(shared), rounds);
    assert.equal(shared.machines[0].lines().length, 1 + 2 * ROUNDS, name);
  }
});

test('of two machines that at the same moment write one text, take one card or answer one question through one remote, the first stands and the other is told what stands, in each of twelve rounds', async () => {
  for (const [name, { deeds, holds }] of Object.entries(ONE_IS_TOLD)) {
    const shared = world(start());
    const rounds = await together(shared, deeds);
    const files = sameEverywhere(shared);
    for (const { no, answers } of rounds) {
      const first = firstOf(answers);
      assert.ok(answers[first].tip, name);
      assert.equal(answers[1 - first].refused, holds(files, no, first), name);
    }
    assert.equal(shared.machines[0].lines().length, 1 + ROUNDS, name);
  }
});

test('two machines that take one card at the same moment, each with a card that waits, with lost answers and another command of the machine at work in the pause, are told in each of twenty-four rounds what the line on the remote says', async () => {
  const shared = world(start());
  const rounds = await together(shared, (no) => PEOPLE.map(() => ({ do: 'take', no })), { trouble: true, count: 24 });
  const files = sameEverywhere(shared);
  const lines = shared.machines[0].lines();
  for (const { no, answers } of rounds) {
    const told = `card ${no}: ${JSON.stringify(answers)}`;
    const holder = card(files, no).by;
    answers.forEach((said, i) => {
      const takes = lines.filter(({ person, act }) => person === PEOPLE[i] && act === `takes ${no}`);
      if (PEOPLE[i] === holder) assert.deepEqual(takes.map(({ tip }) => tip), [said.tip], told);
      else assert.deepEqual([takes.length, said.refused], [0, `card ${no} is held by ${holder}`], told);
    });
  }
  assert.ok(rounds.lost.every((times) => times >= 3), `answers lost before and after the writes went in: ${rounds.lost}`);
  const titles = [...files].filter(([file]) => file.startsWith('cards/')).map(([, text]) => JSON.parse(text).title).filter((title) => title !== 'one');
  assert.deepEqual(titles.sort(), rounds.flatMap((_, i) => PEOPLE.map((person) => `card ${i} of ${person}`)).sort());
  assert.equal(lines.length, 1 + 24 + 48);
});

test('an act that the host turns away while the push of another machine holds the branch there is made again on the newest state and is on both machines', () => {
  const shared = world(start());
  const [mine, theirs] = shared.machines;
  const lock = path.join(shared.place, 'refs', 'heads', `${BRANCH}.lock`);
  fs.writeFileSync(lock, '');
  let paused = 0;
  const pause = () => {
    if (paused++) return;
    fs.rmSync(lock);
    assert.ok(theirs.does({ do: 'file', title: 'theirs' }).tip);
  };
  const said = mine.does({ do: 'file', title: 'mine' }, {}, {}, { pause });
  assert.deepEqual([said.tip, said.tries], [mine.tip(), 2]);
  const files = sameEverywhere(shared);
  assert.deepEqual([25, 26].map((no) => card(files, no).title), ['theirs', 'mine']);
});

test('a write made by hand in the record itself is told in a sentence that names it and the person, and a line of an act is known in whatever order its parts were given', () => {
  const { machines: [mine, theirs] } = world(start());
  const store = gitStore(mine.dir);
  const from = mine.tip();
  const to = store.make({ from, changes: new Map([['a', '1']]), lines: [{ act: 'writes', words: null, person: 'Iga', machine: 'attic', at: '2031-03-10T09:00:00.000Z', id: 'last' }] });
  assert.deepEqual(gitRemote(mine.dir, mine.at).handOver(from, to), { answer: 'taken' });
  assert.equal(theirs.does(null).tip, to);
  const write = commitByHand(theirs.dir, 'refs/heads/board', 'Zo\u00eb N.', { a: 'by hand' });
  for (const ask of [() => theirs.lines(), () => gitStore(theirs.dir).versions('a')]) assert.throws(ask, { message: `the write ${write} of the record holds no line of an act: Zo\u00eb N. made it by hand, not by a command` });
});

const DIES = 'kill -9 $PPID';
const HANGS = 'exec sleep 600';
const hook = (place, name, does) => fs.writeFileSync(path.join(place, 'hooks', name), `#!/bin/sh\n[ -e "${place}/once" ] && exit 0\n: > "${place}/once"\n${does}\n`, { mode: 0o755 });

test('a write whose answer never came, because the host broke off or hung before or after it took the write, is sent again and is on both machines once', { skip: process.platform === 'win32' && 'a hook of git on Windows does not know the process it runs for' }, () => {
  for (const [name, does, limit] of [['pre-receive', DIES], ['post-receive', DIES], ['pre-receive', HANGS, 10_000], ['post-receive', HANGS, 10_000]]) {
    const shared = world(start(), limit);
    const [mine] = shared.machines;
    hook(shared.place, name, does);
    const said = mine.does({ do: 'file', title: 'mine' });
    assert.ok(said.tip && !said.waits, `${name} ${does}: ${JSON.stringify(said)}`);
    assert.equal(said.tries, 2, 'the first answer did not come');
    const files = sameEverywhere(shared);
    assert.equal([...files.values()].filter((text) => text.includes('"title":"mine"')).length, 1, `${name} ${does}`);
    assert.equal(mine.lines().length, 2);
  }
});

test('the remote takes an answer that git itself says never came for no answer, and not for a no of the host', () => {
  const { machines: [mine] } = world(start());
  const broken = (cwd, argv, options) => {
    const r = toolGit(cwd, argv, options);
    return argv.includes('push') ? { ...r, ok: false, code: 1, out: r.out.replace(/^[ *]\t(.*)\t.*$/m, '!\t$1\t[remote failure] (remote failed to report status)') } : r;
  };
  const store = gitStore(mine.dir);
  const from = mine.tip();
  const to = store.make({ from, changes: new Map([['a', '1']]), lines: [] });
  assert.deepEqual(gitRemote(mine.dir, { ...mine.at, start: broken }).handOver(from, to), { answer: 'unanswered' });
});

test('a remote that asks for a password is away with what git says, and nothing asks the person, whatever their settings name for it', async () => {
  const { home, machines: [mine] } = world(start());
  const asked = path.join(home, 'asked');
  const asks = path.join(home, 'asks.sh');
  fs.writeFileSync(asks, `#!/bin/sh\n: > "${asked}"\necho secret\n`, { mode: 0o755 });
  const settings = path.join(home, 'settings');
  fs.writeFileSync(settings, `[core]\n\taskPass = ${asks.split(path.sep).join('/')}\n`);
  // git is waited for in this process, so the host answers from another
  const host = spawn(process.execPath, ['-e', `require('node:http').createServer((_, answer) => { answer.writeHead(401, { 'www-authenticate': 'Basic realm="board"' }); answer.end(); }).listen(0, '127.0.0.1', function () { console.log(this.address().port); })`], { stdio: ['ignore', 'pipe', 'inherit'] });
  const was = { ...process.env };
  try {
    const port = await new Promise((resolve, reject) => { host.stdout.once('data', (chunk) => resolve(String(chunk).trim())); host.once('error', reject); });
    Object.assign(process.env, { GIT_CONFIG_GLOBAL: settings, SSH_ASKPASS: asks, GIT_ASKPASS: asks });
    const place = `http://127.0.0.1:${port}/board.git`;
    for (const does of [null, { do: 'take', no: 1 }]) assert.match(mine.does(does, {}, { place }).away, /could not read Username/);
    const remote = gitRemote(mine.dir, { ...mine.at, place });
    const to = gitStore(mine.dir).make({ from: mine.tip(), changes: new Map([['a', '1']]), lines: [] });
    const said = remote.handOver(mine.tip(), to);
    assert.equal(said.answer, 'away');
    assert.match(said.words, /could not read Username/);
  } finally {
    for (const name of ['GIT_CONFIG_GLOBAL', 'SSH_ASKPASS', 'GIT_ASKPASS']) if (name in was) process.env[name] = was[name]; else delete process.env[name];
    host.kill();
  }
  assert.equal(fs.existsSync(asked), false, 'the person was asked');
});

const noTerminal = process.platform !== 'linux' || spawnSync('sh', ['-c', 'command -v script']).status !== 0;
test('what git starts to reach the remote of a record finds no terminal to ask on, also when the command runs on one', { skip: noTerminal && 'no program here gives a command a terminal' }, () => {
  const { home, machines: [mine] } = world(start());
  const seen = path.join(home, 'seen');
  const ssh = path.join(home, 'ssh.sh');
  fs.writeFileSync(ssh, `#!/bin/sh\nif (: < /dev/tty) 2>/dev/null; then echo a terminal; else echo none; fi > "${seen}"\nexit 1\n`, { mode: 0o755 });
  git(mine.dir, 'config', 'core.sshCommand', `"${ssh}"`);
  const call = path.join(home, 'call.mjs');
  const adapter = pathToFileURL(path.join(path.dirname(PROCESS), '..', 'lib', 'record', 'adapters', 'remote', 'git.mjs')).href;
  fs.writeFileSync(call, `import fs from 'node:fs';
import { gitRemote } from ${JSON.stringify(adapter)};
fs.closeSync(fs.openSync('/dev/tty', 'r'));
const said = gitRemote(${JSON.stringify(mine.dir)}, { place: 'ssh://nowhere.invalid/board.git', branch: 'b', limit: ${PATIENCE} }).bring();
fs.writeFileSync(${JSON.stringify(path.join(home, 'said'))}, said.answer);
`);
  const r = spawnSync('script', ['-qec', `"${process.execPath}" "${call}"`, '/dev/null'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.readFileSync(path.join(home, 'said'), 'utf8'), 'away');
  assert.equal(fs.readFileSync(seen, 'utf8').trim(), 'none');
});

test('the remote of a record reaches the same place inside a hook of another repository, and leaves nothing of its calls behind', () => {
  const { home, there, machines: [mine, theirs] } = world(start());
  const other = path.join(home, 'other');
  git(home, 'init', '-q', other);
  const was = { ...process.env };
  Object.assign(process.env, { GIT_DIR: path.join(other, '.git'), GIT_INDEX_FILE: path.join(other, '.git', 'index'), GIT_OBJECT_DIRECTORY: path.join(other, 'objects'), GIT_WORK_TREE: other });
  try {
    const { tip } = mine.does({ do: 'take', no: 1 });
    assert.equal(theirs.does(null).tip, tip);
  } finally {
    for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_WORK_TREE']) if (name in was) process.env[name] = was[name]; else delete process.env[name];
  }
  assert.equal(theirs.tip(), there());
  for (const { dir } of [mine, theirs]) for (const left of ['sending', 'refs/arrived']) assert.deepEqual(fs.existsSync(path.join(dir, left)) ? fs.readdirSync(path.join(dir, left)) : [], []);
});

test('an act of two writes reaches two other machines whole through one push, also when the host dies after it took it, and one that loses that push is worked out again or refused', { skip: process.platform === 'win32' && 'a hook of git on Windows does not know the process it runs for' }, () => {
  const shared = world(start());
  const [mine, theirs] = shared.machines;
  const third = path.join(shared.home, 'record of Ula');
  newRecord(third);
  const look = () => sharedAct({ store: gitStore(third), remote: gitRemote(third, mine.at), redo, putAside() {}, now: realMs, pause: sleepSync, chance: Math.random }, null);
  look();
  hook(shared.place, 'post-receive', DIES);
  const said = mine.does({ do: 'close', no: 1, words: 'yes' });
  assert.deepEqual([said.tip, said.tries], [mine.tip(), 2]);
  assert.equal(theirs.does({ do: 'close', no: 1, words: 'no' }).refused, 'question 1 is closed');
  assert.equal(look().tip, said.tip);
  assert.deepEqual(theirs.lines().slice(1).map(({ act, second }) => [act, Boolean(second)]), [['closes 1', false], ['finishes the act before: closes 1', true]]);
  assert.equal(gitStore(third).read().files.has(questionFile(1)), false);
  assert.equal(JSON.parse(gitStore(third).versions(questionFile(1))[1].text).words, 'yes');
  let met = false;
  const remote = gitRemote(theirs.dir, theirs.at);
  const handOver = (from, to) => {
    if (!met) mine.does({ do: 'file', title: 'mine' });
    met = true;
    return remote.handOver(from, to);
  };
  const lost = theirs.does({ do: 'end', no: 2, words: 'done' }, {}, {}, { remote: { ...remote, handOver } });
  assert.deepEqual([lost.tip, lost.tries], [theirs.tip(), 2]);
  const files = sameEverywhere(shared);
  assert.deepEqual([files.has(cardFile(2)), card(files, 25).title], [false, 'mine']);
  assert.equal(look().tip, lost.tip);
});
