import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LOOKS, run as ask } from './candidate.mjs';

const SCRIPT = fileURLToPath(new URL('./candidate.mjs', import.meta.url));
const onPosix = process.platform === 'win32' ? { skip: 'the fake gh is a shell script, which Windows cannot run' } : {};

// runs are one for each commit pushed to a candidate branch of origin; plan.json says how each ends, and after how many listings
const FAKE_GH = `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (name, fallback) => (fs.existsSync(path.join(here, name)) ? JSON.parse(fs.readFileSync(path.join(here, name), 'utf8')) : fallback);
const write = (name, value) => fs.writeFileSync(path.join(here, name), JSON.stringify(value));
const args = process.argv.slice(2);
const plan = read('plan.json', {});
if (plan.down) {
  process.stderr.write('error connecting to api.github.com\\n');
  process.exit(1);
}
const runs = read('runs.json', []);
if (args[0] === 'run' && args[1] === 'list') {
  const pushed = spawnSync('git', ['--git-dir', path.join(here, '..', 'origin.git'), 'for-each-ref', '--format=%(objectname) %(refname:lstrip=2)', 'refs/heads/candidate'], { encoding: 'utf8' });
  for (const line of pushed.stdout.split('\\n').filter(Boolean)) {
    const [sha, branch] = line.split(' ');
    if (!runs.some((r) => r.headSha === sha)) runs.push({ databaseId: runs.length + 1, headSha: sha, headBranch: branch, attempt: 1, asked: 0 });
  }
  for (const r of runs) {
    const ends = plan.ends?.[r.databaseId] ?? ['success'];
    r.asked += 1;
    const over = r.asked > (plan.after ?? 0);
    r.status = over ? 'completed' : 'in_progress';
    r.conclusion = over ? ends[Math.min(r.attempt, ends.length) - 1] : '';
  }
  write('runs.json', runs);
  const branch = args.indexOf('--branch') < 0 ? null : args[args.indexOf('--branch') + 1];
  process.stdout.write(JSON.stringify(runs.filter((r) => branch === null || r.headBranch === branch)));
} else if (args[0] === 'run' && args[1] === 'rerun') {
  const run = runs.find((r) => String(r.databaseId) === args[2]);
  run.attempt += 1;
  run.asked = 0;
  write('runs.json', runs);
} else if (args[0] === 'run' && args[1] === 'view') {
  process.stdout.write(JSON.stringify({ jobs: [] }));
} else if (args[0] === 'run' && args[1] === 'download') {
  const dir = args[args.indexOf('--dir') + 1];
  fs.writeFileSync(path.join(dir, 'junit.xml'), '<testsuites><testsuite name="s"><testcase name="adds up"><failure/></testcase><testcase name="holds"/></testsuite></testsuites>');
} else {
  process.exit(1);
}
`;

// refuses a tree that holds both
const FAKE_LAWCHECK = `#!/bin/sh
[ "$*" = "check --full" ] || exit 2
if [ -f law-one.txt ] && [ -f law-two.txt ]; then echo "law-two.txt:1 known-place"; exit 1; fi
`;

// the list of parts of the test's board is red in a tree that holds both
const PARTS = [
  ['skills/minions/scripts/lib/record/domain/kinds.mjs', '\n'],
  ['skills/minions/scripts/lib/state.mjs', 'export class Board {}\n'],
  ['skills/minions/scripts/lib/record/domain/board.mjs', "import fs from 'node:fs';\nexport function writeBoard() {\n  if (fs.existsSync('part-one.txt') && fs.existsSync('part-two.txt')) throw new Error('no line for twoParts');\n}\n"],
];

// this repository's layout: landings move the local main, origin has main and the branch next that main is pushed to; and a gh of the test first on PATH
function world(fn, names) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'candidate-test-'));
  try {
    const bin = path.join(base, 'bin');
    const dir = path.join(base, 'work');
    fs.mkdirSync(bin);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(bin, 'gh.mjs'), FAKE_GH);
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nexec node "${path.join(bin, 'gh.mjs')}" "$@"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'lawcheck'), FAKE_LAWCHECK, { mode: 0o755 });
    fs.mkdirSync(path.join(base, '.config'));
    if (names !== null) fs.writeFileSync(path.join(base, '.config', 'private-names'), names ?? '');
    const env = {
      ...process.env, HOME: base, PATH: `${bin}${path.delimiter}${process.env.PATH}`, CANDIDATE_POLL_MS: '10', CANDIDATE_WAIT_MS: '3000',
      GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false',
    };
    const git = (...args) => {
      const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const commit = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
      git('add', file);
      git('commit', '-qm', `${file}: ${text}`);
      return git('rev-parse', 'HEAD');
    };
    const branch = (name, file, text = name) => {
      git('checkout', '-q', '-b', name, 'main');
      const tip = commit(file, text);
      git('checkout', '-q', 'main');
      return tip;
    };
    git('init', '-q', '--bare', '-b', 'main', path.join(base, 'origin.git'));
    git('init', '-q', '-b', 'main');
    git('remote', 'add', 'origin', path.join(base, 'origin.git'));
    commit('a.txt', 'start');
    git('push', '-q', 'origin', 'main', 'main:next');
    git('fetch', '-q', 'origin');
    const run = (...args) => {
      const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, env, encoding: 'utf8' });
      return { code: r.status, out: r.stdout + r.stderr };
    };
    // the folder of the merge a landing would make, each batch on the one before it
    const merge = (...tips) => {
      git('checkout', '-q', '--detach', 'main');
      for (const tip of tips) git('merge', '-q', '--no-ff', '-m', 'landing', tip);
      return git('rev-parse', 'HEAD');
    };
    const onOrigin = () => git('ls-remote', 'origin', 'refs/heads/candidate/*').split('\n').filter(Boolean).map((l) => l.split('\t')[1].slice('refs/heads/'.length)).sort();
    const plan = (value) => fs.writeFileSync(path.join(bin, 'plan.json'), JSON.stringify(value));
    const runs = () => JSON.parse(fs.readFileSync(path.join(bin, 'runs.json'), 'utf8'));
    fn({ git, commit, branch, run, merge, onOrigin, plan, runs });
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

test('a candidate is the merge of the reported tip with the target as it stands, pushed to its own branch, and a conflict pushes nothing', onPosix, () => {
  world(({ git, commit, branch, run, onOrigin }) => {
    const tip = branch('work', 'b.txt');
    const clash = branch('clash', 'c.txt', 'one');
    const target = commit('c.txt', 'two');
    const made = run('start', 'B1', tip);
    assert.equal(made.code, 0, made.out);
    assert.deepEqual(onOrigin(), ['candidate/B1']);
    const sha = /[0-9a-f]{40}/.exec(made.out)[0];
    assert.equal(git('rev-list', '--parents', '-n', '1', sha), `${sha} ${target} ${tip}`);
    assert.equal(git('rev-parse', 'HEAD'), target);
    const refused = run('start', 'B2', clash);
    assert.equal(refused.code, 1, refused.out);
    assert.match(refused.out, /conflicts with main in c\.txt/);
    assert.deepEqual(onOrigin(), ['candidate/B1']);
  });
});

test('a landing is let in only by a green run on a candidate of each tip it merges, waited for while it goes and made where it is missing', onPosix, () => {
  world(({ commit, branch, run, merge, onOrigin, plan, runs, git }) => {
    const first = branch('first', 'b.txt');
    const second = branch('second', 'c.txt');
    assert.equal(run('start', 'B1', first).code, 0);
    commit('d.txt', 'the target moved');
    merge(first, second);
    plan({ after: 2 });
    const r = run('gate');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /waiting for the run/);
    assert.match(r.out, /gate: green/);
    assert.match(r.out, /main has moved since a candidate was made; the whole suite is not run again/);
    assert.equal(runs().length, 2);
    assert.deepEqual(onOrigin(), []);
    git('checkout', '-q', 'main');
    assert.match(run('gate').out, /green, no batch is merged here/);
  });
});

test('a red run of the candidate holds the landing and names the failing tests', onPosix, () => {
  world(({ branch, run, merge, plan, onOrigin }) => {
    const tip = branch('work', 'b.txt');
    run('start', 'B1', tip);
    merge(tip);
    plan({ ends: { 1: ['failure'] } });
    const r = run('gate');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /gate: red/);
    assert.doesNotMatch(r.out, /has moved/);
    assert.match(r.out, /failed: adds up/);
    assert.doesNotMatch(r.out, /failed: holds/);
    assert.deepEqual(onOrigin(), ['candidate/B1']);
  });
});

test('the run of another commit does not let a candidate in, however green it is', onPosix, () => {
  world(({ branch, run, merge, plan }) => {
    const tip = branch('work', 'b.txt');
    const other = branch('other', 'c.txt');
    run('start', 'B1', tip);
    run('start', 'B2', other);
    merge(tip);
    plan({ ends: { 1: ['failure'], 2: ['success'] } });
    const r = run('gate');
    assert.equal(r.code, 1, r.out);
  });
});

test('a run GitHub cancelled is started again once, and a run that says nothing or a GitHub that cannot be asked holds the landing without blaming the work', onPosix, () => {
  world(({ branch, run, merge, plan, runs }) => {
    const tip = branch('work', 'b.txt');
    run('start', 'B1', tip);
    merge(tip);
    plan({ ends: { 1: ['cancelled', 'success'] } });
    const again = run('gate');
    assert.equal(again.code, 0, again.out);
    assert.equal(runs()[0].attempt, 2);
    plan({ ends: { 1: ['cancelled'] } });
    assert.equal(run('gate').code, 126);
    plan({ after: 1_000_000 });
    const slow = run('gate');
    assert.equal(slow.code, 126, slow.out);
    plan({ down: true });
    const down = run('gate');
    assert.equal(down.code, 126, down.out);
    assert.match(down.out, /cannot ask/);
  });
});

test('tidy takes away the candidates of batches that landed or were closed, and leaves those still waiting', onPosix, () => {
  world(({ git, branch, run, onOrigin }) => {
    const landed = branch('landed', 'b.txt');
    const closed = branch('closed', 'c.txt');
    const waiting = branch('waiting', 'd.txt');
    for (const [batch, tip] of [['B1', landed], ['B2', closed], ['B3', waiting]]) run('start', batch, tip);
    git('merge', '-q', '--no-ff', '-m', 'landed', landed);
    git('branch', '-q', '-D', 'closed');
    const r = run('tidy');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(onOrigin(), ['candidate/B3']);
    git('merge', '-q', '--no-ff', '-m', 'landed', waiting);
    run('tidy');
    assert.deepEqual(onOrigin(), []);
  });
});

test('batches green each alone are looked at together on the merge that lands, and a red look holds the landing and names what it said', onPosix, () => {
  world(({ git, commit, branch, run, merge, onOrigin }) => {
    for (const [file, text] of PARTS) commit(file, text);
    commit('.lawcheck/law.yaml', 'law');
    for (const [one, two, look, said] of [
      ['part-one.txt', 'part-two.txt', 'every part of a board has its line in the list of kinds', /no line for twoParts/],
      ['law-one.txt', 'law-two.txt', 'lawcheck check --full', /law-two\.txt:1 known-place/],
    ]) {
      const first = branch(one, one);
      const second = branch(two, two);
      run('start', one.slice(0, -4), first);
      run('start', two.slice(0, -4), second);
      merge(first, second);
      const r = run('gate');
      assert.equal(r.code, 1, r.out);
      assert.ok(r.out.includes(`gate: red, the merge itself fails the look "${look}"`), r.out);
      assert.match(r.out, said);
      assert.equal(onOrigin().filter((b) => b.includes(one.slice(0, -4)) || b.includes(two.slice(0, -4))).length, 2);
      git('checkout', '-q', 'main');
    }
  });
});

test('the looks run on a merge onto a target that moved, and not on the very tree a green run judged', onPosix, () => {
  world(({ git, commit, branch, run, merge }) => {
    for (const [file, text] of PARTS) commit(file, text);
    commit('part-two.txt', 'two');
    const tip = branch('work', 'part-one.txt');
    run('start', 'B1', tip);
    merge(tip);
    const judged = run('gate');
    assert.equal(judged.code, 0, judged.out);
    git('checkout', '-q', 'main');
    run('start', 'B1', tip);
    commit('d.txt', 'the target moved');
    merge(tip);
    const r = run('gate');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /no line for twoParts/);
  });
});

test('every look finds what it needs in this repository, and the list of parts is green here', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  for (const { name, needs } of LOOKS) assert.ok(fs.existsSync(path.join(root, needs)), name);
  const parts = ask(LOOKS[0].program, LOOKS[0].args, undefined, root);
  assert.equal(parts.status, 0, parts.err);
});

// put together here, so that no line of this file is one the look refuses
const NAMED = ['Zorblat', 'Quux Holdings'];
const HOMED = `/${'home'}/marigold/notes`;
const KEYED = `${'ghp'}_${'a1B2'.repeat(9)}`;

test('no push brings a new line with a listed name, a home folder of a person or a key, and the refusal names the commit, the file and the line but never the word', onPosix, () => {
  world(({ git, commit, branch, run, onOrigin }) => {
    for (const [name, text, what, word] of [
      ['listed', 'first\nasked by zORBLAT today', 'a name of the list of private names', /zorblat/i],
      ['two-words', 'first\n(quux holdings)', 'a name of the list of private names', /quux/i],
      ['home', `first\ncd ${HOMED}`, 'a home folder of a person', /marigold/],
      ['windows', `first\nC:\\${'Users'}\\marigold\\notes`, 'a home folder of a person', /marigold/],
      ['key', `first\ntoken: ${KEYED}`, 'what looks like a key or a token', /a1B2/],
    ]) {
      const tip = branch(name, `${name}.txt`, text);
      const r = run('start', 'B1', tip);
      assert.equal(r.code, 2, r.out);
      assert.ok(r.out.includes(`${tip.slice(0, 7)} adds ${what} in ${name}.txt, line 2:`), r.out);
      assert.doesNotMatch(r.out, word);
    }
    git('checkout', '-q', '-b', 'taken-back', 'main');
    const held = commit('t.txt', 'Zorblat');
    const gone = commit('t.txt', 'nothing');
    git('checkout', '-q', 'main');
    assert.match(run('start', 'B1', gone).out, new RegExp(`${held.slice(0, 7)} adds a name`));
    assert.doesNotMatch(run('start', 'B1', branch('path', 'Zorblat.txt', 'by Zorblat')).out, /zorblat/i);
    assert.deepEqual(onOrigin(), []);
    const clean = branch('clean', 'clean.txt', `Zorblats, /${'home'}/runner/work and /${'Users'}/<name>/x`);
    const made = run('start', 'B1', clean);
    assert.equal(made.code, 0, made.out);
  }, `# names\n${NAMED.join('\n')}\n`);
});

test('a line that origin holds already is pushed again when it is moved to another file', onPosix, () => {
  world(({ git, commit, run }) => {
    commit('old.txt', `for example ${HOMED}`);
    git('push', '-q', 'origin', 'main');
    git('fetch', '-q', 'origin');
    git('checkout', '-q', '-b', 'moved');
    git('mv', 'old.txt', 'new.txt');
    git('commit', '-qm', 'moved');
    const moved = git('rev-parse', 'HEAD');
    git('checkout', '-q', 'main');
    const made = run('start', 'B1', moved);
    assert.equal(made.code, 0, made.out);
  });
});

test('a line that only a merge commit brings is looked at too', onPosix, () => {
  world(({ git, commit, branch, run }) => {
    const side = branch('side', 'b.txt');
    git('checkout', '-q', '-b', 'joined', 'main');
    git('merge', '-q', '--no-ff', '--no-commit', side);
    const tip = commit('b.txt', `side\n${HOMED}`);
    git('checkout', '-q', 'main');
    const r = run('start', 'B1', tip);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /a home folder of a person in b\.txt, line 2/);
  });
});

const refusedStart = ({ run }, batch, tip) => {
  const r = run('start', batch, tip);
  assert.equal(r.code, 2, r.out);
  assert.doesNotMatch(r.out, /zorblat|quux|marigold/i);
  return r.out;
};

test('a file that git does not compare as text is read whole', onPosix, () => {
  world((w) => {
    w.commit('.gitattributes', '*.bin binary\n*.quiet -diff\n');
    w.git('push', '-q', 'origin', 'main');
    w.git('fetch', '-q', 'origin');
    for (const [name, file, text] of [['binary', 'x.bin', 'a\nZorblat'], ['quiet', 'x.quiet', 'a\nZorblat'], ['nul', 'x.dat', 'a\0\nZorblat']]) {
      w.git('checkout', '-q', '-b', name, 'main');
      fs.writeFileSync(path.join(w.git('rev-parse', '--show-toplevel'), file), text);
      w.git('add', file);
      w.git('commit', '-qm', 'one');
      const tip = w.git('rev-parse', 'HEAD');
      w.git('checkout', '-q', 'main');
      const out = refusedStart(w, 'B1', tip);
      assert.match(out, new RegExp(`adds a name of the list of private names in ${file.replace('.', '\\.')}, line`), out);
    }
  }, NAMED[0]);
});

test('a name in a message, an author, a committer, the name of a file or of the branch is refused, and what origin holds already is not', onPosix, () => {
  world((w) => {
    const { git, branch, run } = w;
    const on = (name, ...args) => {
      git('checkout', '-q', '-b', name, 'main');
      git('commit', '-q', '--allow-empty', ...args);
      const tip = git('rev-parse', 'HEAD');
      git('checkout', '-q', 'main');
      return tip;
    };
    assert.match(refusedStart(w, 'B1', on('message', '-m', 'one', '-m', 'asked by Zorblat')), /adds a name .* in its message, line 3:/);
    assert.match(refusedStart(w, 'B1', on('author', '--author=Zorblat <z@example.com>', '-m', 'one')), /in its author:/);
    assert.match(refusedStart(w, 'B1', branch('file', 'Zorblat.txt', 'clean')), /in the name of the file ….txt:/);
    assert.match(run('start', 'zorblat', branch('batch', 'b.txt')).out, /the name of the branch holds a name/);
    const public_ = on('old-author', '--author=Zorblat <z@example.com>', '-m', 'one');
    git('push', '-q', 'origin', `${public_}:refs/heads/old`);
    git('fetch', '-q', 'origin');
    const again = on('same-author', '--author=Zorblat <z@example.com>', '-m', 'by Zorblat <z@example.com>');
    const made = run('start', 'B1', again);
    assert.equal(made.code, 0, made.out);
  }, NAMED[0]);
});

test('a name of two words is found across a hyphen, an underscore, a dot, nothing or a line break, but not when the list allows the word', onPosix, () => {
  world((w) => {
    for (const [name, text] of [['hyphen', 'Quux-Holdings'], ['under', 'quux_holdings'], ['dot', 'quux.holdings'], ['none', 'QuuxHoldings'], ['lines', '// Quux\n// Holdings']]) {
      assert.match(refusedStart(w, 'B1', w.branch(name, `${name}.txt`, text)), /adds a name of the list of private names/);
    }
  }, NAMED[1]);
  world(({ branch, run, git }) => {
    const allow = path.join(git('rev-parse', '--show-toplevel'), '..', '.config', 'git-rules');
    fs.mkdirSync(allow);
    fs.writeFileSync(path.join(allow, 'private-words.txt'), 'Zorblat\nmarigold\n');
    fs.writeFileSync(path.join(allow, 'private-words-allowed.txt'), 'zorblat\n');
    assert.equal(run('start', 'B1', branch('allowed', 'a1.txt', 'Zorblat')).code, 0);
    assert.equal(run('start', 'B2', branch('second-list', 'a2.txt', 'marigold')).code, 2);
  });
});

test('an address of a computer is refused but for the invented one of the tests', onPosix, () => {
  world((w) => {
    for (const [name, text] of [['name', `https://${'box'}.tail-1.ts.${'net'}:443/`], ['number', `100.${100}.3.4`], ['like', `an-example.ts.${'net'}`], ['deeper', `a.b.example.ts.${'net'}`]]) {
      assert.match(refusedStart(w, 'B1', w.branch(name, `${name}.txt`, text)), /adds an address of a computer in/);
    }
    const made = w.run('start', 'B1', w.branch('clean', 'clean.txt', `100.${64}.0.7 and 100.200.0.1 and <tailnet>.ts.net`));
    assert.equal(made.code, 0, made.out);
  });
});

for (const [what, host] of [['the address named for examples', `example.ts.${'net'}`], ['a name under the address named for examples', `alice.example.ts.${'net'}`]]) {
  test(`${what} goes to the public repository`, onPosix, () => {
    world(({ branch, run }) => {
      const made = run('start', 'B1', branch('example', 'example.txt', `https://${host}:443/`));
      assert.equal(made.code, 0, made.out);
    });
  });
}

test('nothing goes to an origin that holds none of the commits, because what is public cannot be told', onPosix, () => {
  world((w) => {
    const tip = w.branch('work', 'b.txt');
    w.git('update-ref', '-d', 'refs/remotes/origin/main');
    w.git('update-ref', '-d', 'refs/remotes/origin/next');
    assert.match(refusedStart(w, 'B1', tip), /origin holds none of the commits/);
    assert.deepEqual(w.onOrigin(), []);
  });
});

test('a list of names that cannot be read stops the push, and only a machine of GitHub goes without one', onPosix, () => {
  const kept = process.env.GITHUB_ACTIONS;
  try {
    for (const [github, code] of [[undefined, 126], ['true', 0]]) {
      if (github) process.env.GITHUB_ACTIONS = github;
      else delete process.env.GITHUB_ACTIONS;
      world(({ branch, run }) => {
        const r = run('start', 'B1', branch('work', 'b.txt'));
        assert.equal(r.code, code, r.out);
      }, null);
    }
  } finally {
    if (kept === undefined) delete process.env.GITHUB_ACTIONS;
    else process.env.GITHUB_ACTIONS = kept;
  }
});
