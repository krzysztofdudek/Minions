import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from '../board.mjs';

const PROGRAM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', 'scripts', 'Unused code.mjs');
const LIB = 'skills/minions/scripts/lib';

const KINDS = {
  declaration: 'every top-level declaration is used',
  export: 'every export is taken by another file',
  import: 'every import is used',
  option: 'every option a command accepts is read',
  setting: 'every setting is read',
  route: 'every route is called',
  entry: 'every kind of entry that is read is written',
  file: 'every file is imported or named',
};

// a small tool in which everything is used, some of it in the ways a search by name misses
const TREE = {
  'skills/minions/scripts/minions.mjs': "import { runCommand } from './lib/commands.mjs';\nif (process.argv[2] === '_late') {\n  const { lateMain } = await import('./lib/late.mjs');\n  lateMain();\n} else runCommand(process.argv[2]);\n",
  [`${LIB}/commands.mjs`]: `const loaded = new Map();
async function loadModule(mod) {
  if (!loaded.has(mod)) loaded.set(mod, await import(mod));
  return loaded.get(mod);
}
const lazy = (mod, fn) => (ctx) => loadModule(mod).then((m) => m[fn](ctx));
export const COMMANDS = {
  plant: { usage: 'plant <seed> [--deep] [--row <n>] [--shade <s>]', run: lazy('./work.mjs', 'cmdPlant') },
};
export const ALWAYS_FLAGS = new Set(['json']);
export const flagsOf = (name) => new Set([...ALWAYS_FLAGS, ...[...COMMANDS[name].usage.matchAll(/--([a-z]+)/g)].map((m) => m[1])]);
export const runCommand = (name) => COMMANDS[name].run({ args: null });
`,
  [`${LIB}/config.mjs`]: "export const FIXED = {\n  'soil.kind': { def: 'clay' },\n};\nexport const setting = (key) => FIXED[key].def;\n",
  [`${LIB}/work.mjs`]: `import { setting } from './config.mjs';
import { answer } from './server.mjs';
import { fold } from './state.mjs';
import { seedText as textOfSeed } from './words.mjs';

const FLAGS = ['deep', 'row'];
const given = (ctx, flag) => (ctx.args.has(flag) ? ctx.args.get(flag) : null);

export function cmdPlant(ctx) {
  const asked = FLAGS.filter((f) => ctx.args.has(f));
  fold([{ do: 'seed.sown', shade: given(ctx, 'shade'), asked }]);
  return answer({ url: \`/garden/\${textOfSeed(setting('soil.kind'))}\` });
}
`,
  [`${LIB}/words.mjs`]: "export { rawText as seedText };\n\nfunction rawText(s) {\n  return /['\"`{]/.test(s) ? `${quoted(s)}` : s;\n}\nconst quoted = (s) => `\"${s}\"`;\n",
  [`${LIB}/state.mjs`]: "const HANDLERS = {\n  'seed.sown'(b, e) {\n    b.push(e.shade);\n  },\n};\n\nexport function fold(list) {\n  const b = [];\n  for (const e of list) HANDLERS[e.do]?.(b, e);\n  return b;\n}\n",
  [`${LIB}/server.mjs`]: "export function answer(req) {\n  const p = req.url;\n  if (p === '/') return 'page';\n  if (p.startsWith('/garden/')) return 'garden';\n  return null;\n}\n",
  [`${LIB}/late.mjs`]: 'export function lateMain() {}\nexport function forShell() {}\n',
  'skills/minions/scripts/tests/kit.mjs': 'export const bed = () => 1;\n',
  'skills/minions/scripts/tests/deep/plant.test.mjs': "import { bed } from '../kit.mjs';\nbed();\n",
  'scripts/run.sh': `node --input-type=module -e "\nimport { forShell } from './${LIB}/late.mjs';\nforShell();\n"\n`,
  'scripts/surface.mjs': `import { ALWAYS_FLAGS, COMMANDS, flagsOf } from '../${LIB}/commands.mjs';\nimport { FIXED } from '../${LIB}/config.mjs';\nconsole.log(Object.keys(COMMANDS).map((name) => [...flagsOf(name)]), Object.keys(FIXED), ALWAYS_FLAGS);\n`,
  '.github/workflows/ci.yml': 'run: scripts/run.sh && node scripts/surface.mjs\n',
};

function unusedIn(changes = {}) {
  const root = tmpDir();
  for (const [file, text] of Object.entries({ ...TREE, ...changes })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const r = spawnSync(process.execPath, [PROGRAM, root], { encoding: 'utf8' });
  const lines = r.stdout.split('\n').filter(Boolean);
  const results = lines.filter((l) => /^(passed|failed) /.test(l));
  return { status: r.status, stderr: r.stderr, results, found: lines.slice(0, lines.indexOf(results[0])), rest: lines.slice(lines.indexOf(results[results.length - 1]) + 1) };
}

const with_ = (file, from, to) => {
  assert.ok(TREE[file].includes(from), `${file} holds ${from}`);
  return { [file]: TREE[file].replace(from, to) };
};

test('unused code: a repository that uses all it holds lists nothing, passes each kind and exits 0', () => {
  const r = unusedIn();
  assert.deepEqual(r.found, [], r.stderr);
  assert.deepEqual(r.results, Object.values(KINDS).map((name) => `passed ${name}`));
  assert.equal(r.rest.length, 1);
  assert.match(r.rest[0], /^not judged: /);
  assert.equal(r.status, 0);
});

const PLANTED = {
  declaration: [{ [`${LIB}/words.mjs`]: `${TREE[`${LIB}/words.mjs`]}const wilted = () => withered();\nfunction withered() {\n  return wilted;\n}\n` }, [`${LIB}/words.mjs:7 declaration wilted`, `${LIB}/words.mjs:8 declaration withered`]],
  export: [with_(`${LIB}/words.mjs`, 'const quoted', 'export const quoted'), [`${LIB}/words.mjs:6 export quoted`]],
  import: [with_(`${LIB}/state.mjs`, 'const HANDLERS', "import { answer } from './server.mjs';\nconst HANDLERS"), [`${LIB}/state.mjs:1 import answer from ./server.mjs`]],
  option: [with_(`${LIB}/commands.mjs`, '[--deep]', '[--deep] [--wet]'), [`${LIB}/commands.mjs:8 option plant --wet`]],
  setting: [with_(`${LIB}/config.mjs`, '};', "  'soil.age': {},\n};"), [`${LIB}/config.mjs:3 setting soil.age`]],
  route: [with_(`${LIB}/server.mjs`, "  return null;", "  if (p === '/orchard') return 'orchard';\n  return null;"), [`${LIB}/server.mjs:5 route /orchard`]],
  entry: [with_(`${LIB}/state.mjs`, "  'seed.sown'", "  'seed.eaten'() {},\n  'seed.sown'"), [`${LIB}/state.mjs:2 entry seed.eaten`]],
  file: [{ 'skills/minions/scripts/tests/deep/lonely-kit.mjs': 'console.log(1);\n' }, ['skills/minions/scripts/tests/deep/lonely-kit.mjs:1 file lonely-kit.mjs']],
};

for (const [kind, [changes, lines]] of Object.entries(PLANTED)) {
  test(`unused code: a planted ${kind} that nothing uses is listed with its place, fails its kind alone and exits 1`, () => {
    const r = unusedIn(changes);
    assert.deepEqual(r.found, lines, r.stderr);
    assert.deepEqual(r.results, Object.entries(KINDS).map(([k, name]) => `${k === kind ? 'failed' : 'passed'} ${name}`));
    assert.equal(r.status, 1);
  });
}

test('unused code: what only tests use is named at the end for a person to judge, and fails nothing', () => {
  const r = unusedIn({
    ...with_(`${LIB}/words.mjs`, 'const quoted', 'export const pruned = () => 1;\nconst quoted'),
    'skills/minions/scripts/tests/deep/plant.test.mjs': "import { bed } from '../kit.mjs';\nimport { pruned } from '../../lib/words.mjs';\nbed(pruned());\n",
  });
  assert.deepEqual(r.found, [], r.stderr);
  assert.equal(r.rest[0], 'used by tests alone, for a person to judge: words.mjs pruned');
  assert.equal(r.status, 0);
});

test('unused code: a folder that is no checkout of the repository is refused with exit 2, not passed', () => {
  const r = spawnSync(process.execPath, [PROGRAM, tmpDir()], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /name the root of a checkout/);
  assert.equal(r.stdout, '');
});

test('unused code: nothing in this repository is left that nothing uses', () => {
  const r = spawnSync(process.execPath, [PROGRAM], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
