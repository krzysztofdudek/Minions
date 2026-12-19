import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './helpers.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const SCRIPT = 'skills/minions/scripts/minions.mjs';

const MANIFESTS = {
  claude: '.claude-plugin/plugin.json',
  codexCopilot: 'plugin.json',
  codexFallback: '.codex-plugin/plugin.json',
  cursor: '.cursor-plugin/plugin.json',
  antigravity: '.antigravity-plugin/plugin.json',
};
const MARKETPLACES = {
  claude: '.claude-plugin/marketplace.json',
  codex: '.agents/plugins/marketplace.json',
  copilot: '.github/plugin/marketplace.json',
  cursor: '.cursor-plugin/marketplace.json',
};
const COPILOT_HOOKS = 'com.github.copilot/hooks/hooks.json';
const ANTIGRAVITY_HOOKS = 'hooks.json';
const COPILOT_AGENTS = 'com.github.copilot/agents';
const ROLES = ['worker', 'reviewer'];

const ROOT_VARIABLE = {
  claude: 'CLAUDE_PLUGIN_ROOT',
  codex: 'PLUGIN_ROOT',
  copilot: null,
  cursor: null,
  antigravity: null,
};
const ENVELOPE = {
  claude: (o) => o.hookSpecificOutput?.additionalContext,
  codex: (o) => o.hookSpecificOutput?.additionalContext,
  copilot: (o) => o.additionalContext,
  cursor: (o) => o.additional_context,
  antigravity: (o) => o.injectSteps?.[0]?.systemMessage?.systemMessage,
};
const NOTHING = { antigravity: '{}\n' };

const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const json = (rel) => JSON.parse(read(rel));
const exists = (rel) => fs.existsSync(path.join(REPO, rel));

function hookFiles() {
  const claude = json(MANIFESTS.claude).hooks;
  const codex = json(MANIFESTS.codexCopilot).extensions['com.openai'].hooks;
  const cursor = json(MANIFESTS.cursor).hooks;
  return { claude, codex, copilot: COPILOT_HOOKS, cursor, antigravity: ANTIGRAVITY_HOOKS };
}

function hookCommands(platform, file) {
  if (platform === 'antigravity') return Object.values(json(file)).flatMap((g) => g.SessionStart ?? []).map((x) => ({ type: x.type, command: x.command }));
  const h = json(file).hooks;
  if (platform === 'claude' || platform === 'codex') {
    return h.SessionStart.flatMap((g) => g.hooks.map((x) => ({ type: x.type, command: x.command })));
  }
  if (platform === 'copilot') {
    return h.sessionStart.flatMap((x) => [{ type: x.type, command: x.bash, shell: 'bash' }, { type: x.type, command: x.powershell, shell: 'powershell' }]);
  }
  return h.sessionStart.map((x) => ({ type: 'command', command: x.command }));
}

function parseHookCommand(command) {
  const withRoot = /^node "\$\{([A-Z_]+)\}\/([^"]+)" (.+)$/.exec(command);
  if (withRoot) return { variable: withRoot[1], script: withRoot[2], args: withRoot[3].split(' ') };
  const relative = /^node (?:\.\/)?([^"$ ]+) (.+)$/.exec(command);
  if (relative) return { variable: null, script: relative[1], args: relative[2].split(' ') };
  return null;
}

function walkKeys(value, visit, at = '') {
  if (Array.isArray(value)) value.forEach((v, i) => walkKeys(v, visit, `${at}[${i}]`));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      visit(k, `${at}.${k}`);
      walkKeys(v, visit, `${at}.${k}`);
    }
  }
}

const allJson = () => [...Object.values(MANIFESTS), ...Object.values(MARKETPLACES), ...Object.values(hookFiles())];

test('packaging: every manifest, marketplace and hook file parses', () => {
  for (const rel of allJson()) {
    assert.ok(exists(rel), `${rel} is missing`);
    assert.doesNotThrow(() => json(rel), `${rel} does not parse`);
  }
});

test('packaging: the name, version and description are the same everywhere', () => {
  const manifests = Object.values(MANIFESTS).map((rel) => [rel, json(rel)]);
  const entries = Object.values(MARKETPLACES).map((rel) => [rel, json(rel).plugins.find((p) => p.name === 'minions')]);
  for (const [rel, m] of [...manifests, ...entries]) assert.ok(m, `${rel} has no plugin named minions`);
  const [, first] = manifests[0];
  assert.equal(first.name, 'minions');
  assert.match(first.version, /^\d+\.\d+\.\d+(-[a-z0-9.]+)?(\+[0-9A-Za-z.]+)?$/);
  assert.ok(first.description.length > 0);
  for (const [rel, m] of manifests) {
    assert.equal(m.name, first.name, rel);
    assert.equal(m.version, first.version, rel);
    assert.equal(m.description, first.description, rel);
  }
  for (const [rel, e] of entries) {
    if ('version' in e) assert.equal(e.version, first.version, rel);
    if ('description' in e) assert.equal(e.description, first.description, rel);
  }
});

test('packaging: every manifest names the MIT licence and the licence file is there', () => {
  for (const rel of Object.values(MANIFESTS)) assert.equal(json(rel).license, 'MIT', rel);
  assert.match(read('LICENSE'), /^MIT License/);
});

test('packaging: the icon at the root is the Yggdrasil icon, the page copy is identical and Cursor names it as logo', () => {
  const bytes = (rel) => fs.readFileSync(path.join(REPO, rel));
  const root = bytes('yggdrasil.svg');
  assert.equal(createHash('sha256').update(root).digest('hex'), '4ad480da8bdcbeff35b7e9d24893f42166d4edc973ca16b13a2157e34261059a');
  assert.ok(bytes('skills/minions/scripts/page/yggdrasil.svg').equals(root), 'the page copy differs');
  assert.equal(json(MANIFESTS.cursor).logo, 'yggdrasil.svg');
});

test('packaging: every path a manifest or marketplace names exists', () => {
  const named = [];
  const claude = json(MANIFESTS.claude);
  named.push([MANIFESTS.claude, claude.hooks]);
  const root = json(MANIFESTS.codexCopilot);
  named.push([MANIFESTS.codexCopilot, root.extensions['com.openai'].hooks]);
  const cursor = json(MANIFESTS.cursor);
  for (const k of ['skills', 'agents', 'hooks']) named.push([MANIFESTS.cursor, cursor[k]]);
  named.push([MANIFESTS.antigravity, json(MANIFESTS.antigravity).logo]);
  for (const rel of Object.values(MARKETPLACES)) {
    for (const p of json(rel).plugins) {
      const src = typeof p.source === 'string' ? p.source : p.source.path;
      named.push([rel, src]);
      for (const s of p.skills ?? []) named.push([rel, s]);
      if (p.hooks) named.push([rel, p.hooks]);
    }
  }
  for (const [rel, p] of named) {
    assert.equal(typeof p, 'string', `${rel} names a path that is not a string`);
    assert.ok(exists(p), `${rel} names ${p}, which does not exist`);
  }
  assert.equal(json(MARKETPLACES.copilot).plugins[0].hooks.replace(/^\.\//, ''), COPILOT_HOOKS);
  assert.ok(exists('skills/minions/SKILL.md'));
  assert.ok(!exists('hooks/hooks.json'), 'hooks/hooks.json would be read by default by Codex and Cursor with the wrong platform');
});

test('packaging: every hook command calls the tool through node with its own platform', () => {
  for (const [platform, file] of Object.entries(hookFiles())) {
    const commands = hookCommands(platform, file);
    assert.ok(commands.length > 0, `${file} has no session-start command`);
    for (const { type, command, shell } of commands) {
      assert.equal(type, 'command', file);
      assert.equal(typeof command, 'string', `${file} ${shell ?? ''} has no command`);
      const c = parseHookCommand(command);
      assert.ok(c, `${file}: ${command} is not node "\${ROOT}/<script>" <arguments> nor node <script> <arguments>`);
      assert.equal(c.variable, ROOT_VARIABLE[platform], file);
      assert.equal(c.script, SCRIPT, file);
      assert.ok(exists(c.script), `${file} names ${c.script}, which does not exist`);
      assert.deepEqual(c.args, ['hook', 'session-start', '--platform', platform], file);
      const outside = command.replace(/\$\{[A-Z_]+\}/g, '').replace(/"/g, '');
      assert.match(outside, /^[A-Za-z0-9 .,:_/-]+$/, `${file}: ${command} holds a character that needs quoting`);
    }
  }
});

test('packaging: each hook command, run as written, prints nothing without a record and its envelope with one', () => {
  const plain = tmpDir();
  const board = tmpDir();
  try {
    const init = spawnSync(process.execPath, [path.join(REPO, SCRIPT), 'init', 'packaging goal', '--words', 'packaging goal'], { cwd: board, encoding: 'utf8' });
    assert.equal(init.status, 0, init.stderr);
    for (const [platform, file] of Object.entries(hookFiles())) {
      for (const { command } of hookCommands(platform, file)) {
        const c = parseHookCommand(command);
        const input = (dir) => JSON.stringify(platform === 'cursor' ? { workspace_roots: [dir] } : { cwd: dir });
        const run = (dir) => c.variable
          ? spawnSync(process.execPath, [path.join(REPO, c.script), ...c.args], { cwd: dir, input: input(dir), encoding: 'utf8' })
          : spawnSync(process.execPath, [c.script, ...c.args], { cwd: REPO, input: input(dir), encoding: 'utf8' });
        const none = run(plain);
        assert.equal(none.status, 0, `${file} without a record`);
        assert.equal(none.stdout, NOTHING[platform] ?? '', `${file} without a record`);
        const some = run(board);
        assert.equal(some.status, 0, `${file} with a record`);
        const text = ENVELOPE[platform](JSON.parse(some.stdout));
        assert.match(text, /^The tool: .+ Minions board at /, file);
        const tool = /^The tool: (.+?)\.(?: |$)/m.exec(text)?.[1];
        assert.match(tool ?? '', /^(minions|node ".*minions\.mjs")$/, file);
        for (const long of text.match(/node "[^"]*minions\.mjs"/g) ?? []) assert.equal(long, tool, `${file}: a command names another tool than its first line`);
        assert.match(text, /Goal: packaging goal/, file);
      }
    }
  } finally {
    fs.rmSync(plain, { recursive: true, force: true });
    fs.rmSync(board, { recursive: true, force: true });
  }
});

test('packaging: the agent definitions are the same on every platform, name their role and no model', () => {
  for (const role of ROLES) {
    const shared = read(`agents/${role}.md`);
    assert.equal(read(`${COPILOT_AGENTS}/${role}.agent.md`), shared, `${role}: Copilot's copy differs`);
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(shared);
    assert.ok(fm, `${role} has no frontmatter`);
    const keys = Object.fromEntries(fm[1].split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
    assert.deepEqual(Object.keys(keys).sort(), ['description', 'name']);
    assert.equal(keys.name, role);
    assert.match(shared, new RegExp(`You are a Minions ${role}\\.`));
    assert.match(shared, /minions brief <label>/);
  }
  const bodies = ROLES.map((role) => read(`agents/${role}.md`).replace(/^---\n[\s\S]*?\n---\n/, '').replace(role, '<role>'));
  assert.equal(new Set(bodies).size, 1, 'the agents differ in more than their role');
  assert.deepEqual(fs.readdirSync(path.join(REPO, 'agents')).sort(), ROLES.map((r) => `${r}.md`).sort());
  assert.deepEqual(fs.readdirSync(path.join(REPO, COPILOT_AGENTS)).sort(), ROLES.map((r) => `${r}.agent.md`).sort());
});

test('packaging: no role definition tells an agent to stop and report stuck, and no hint of the tool sends an agent to the owner to configure a check; both name the lead', () => {
  for (const rel of [...ROLES.map((r) => `agents/${r}.md`), ...ROLES.map((r) => `${COPILOT_AGENTS}/${r}.agent.md`)]) {
    const text = read(rel);
    assert.doesNotMatch(text, /report it stuck instead|the way the brief says to report being stuck/, rel);
    assert.match(text, /leave it as it is and name it in what you hand in as waiting on the lead/, rel);
    assert.match(text, /what is not yours to decide you name in what you hand in as waiting on the lead/, rel);
  }
  const lib = path.join(REPO, 'skills/minions/scripts/lib');
  for (const f of fs.readdirSync(lib).filter((x) => x.endsWith('.mjs'))) assert.doesNotMatch(fs.readFileSync(path.join(lib, f), 'utf8'), /ask the owner to (?:configure|set checks)/, f);
  assert.match(read('skills/minions/scripts/lib/cmd-work.mjs'), /as waiting on the lead, that the lead configures \$\{name\}/);
});

const ANTIGRAVITY_KEYS = ['$schema', 'name', 'displayName', 'display_name', 'description', 'version', 'disabled', 'logo', 'suggestedPrompts', 'suggested_prompts', 'skills', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions'];

test('packaging: the Antigravity manifest keeps to its schema and the components sit where Antigravity looks for them', () => {
  const m = json(MANIFESTS.antigravity);
  assert.equal(m.$schema, 'https://antigravity.google/schemas/v1/plugin.json');
  for (const k of Object.keys(m)) assert.ok(ANTIGRAVITY_KEYS.includes(k), `${MANIFESTS.antigravity} holds ${k}, which the schema refuses`);
  assert.match(m.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  for (const k of ['displayName', 'description', 'version', 'logo', 'homepage', 'repository', 'license']) assert.equal(typeof m[k], 'string', k);
  assert.deepEqual(Object.keys(m.author).sort(), ['name', 'url']);
  assert.match(m.logo, /^(?!\/)\S.*\.svg$/);
  const hooks = json(ANTIGRAVITY_HOOKS);
  for (const [group, events] of Object.entries(hooks)) {
    assert.match(group, /^[a-z0-9-]+$/);
    assert.deepEqual(Object.keys(events), ['SessionStart'], group);
    for (const h of events.SessionStart) {
      assert.ok(!('hooks' in h) && !('matcher' in h), `${group}: SessionStart takes a flat list of handlers`);
      assert.ok(!/PLUGIN_ROOT/.test(h.command), `${group}: a plugin hook runs from the plugin root and takes a relative path`);
      assert.equal(typeof h.timeout, 'number');
    }
  }
  const skills = fs.readdirSync(path.join(REPO, 'skills'));
  for (const name of skills) {
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(read(`skills/${name}/SKILL.md`))[1];
    assert.equal(/^name: (.*)$/m.exec(fm)?.[1], name, `skills/${name}: the name differs from its folder`);
    const description = /^description: (.*)$/m.exec(fm)?.[1] ?? '';
    assert.ok(description.length >= 1 && description.length <= 1024, `skills/${name}: the description has ${description.length} characters`);
  }
  for (const role of ROLES) assert.match(read(`agents/${role}.md`), new RegExp(`^---\\nname: ${role}\\ndescription: \\S`));
});

function antigravityHook(input, cwd = REPO) {
  return spawnSync(process.execPath, [path.join(REPO, SCRIPT), 'hook', 'session-start', '--platform', 'antigravity'], { cwd, input: JSON.stringify(input), encoding: 'utf8' });
}

test('packaging: the Antigravity session start injects the board from the session\'s folder and an empty object elsewhere', () => {
  const plain = tmpDir();
  const board = tmpDir();
  try {
    const init = spawnSync(process.execPath, [path.join(REPO, SCRIPT), 'init', 'antigravity goal', '--words', 'antigravity goal'], { cwd: board, encoding: 'utf8' });
    assert.equal(init.status, 0, init.stderr);
    const inside = path.join(board, 'deeper');
    fs.mkdirSync(inside);
    for (const input of [{ hookEventName: 'SessionStart', cwd: inside, workspacePaths: [inside] }, { hookEventName: 'SessionStart', cwd: '', workspacePaths: [board] }]) {
      const r = antigravityHook(input);
      assert.equal(r.status, 0, r.stderr);
      const out = JSON.parse(r.stdout);
      assert.deepEqual(Object.keys(out), ['injectSteps']);
      assert.equal(out.injectSteps.length, 1);
      assert.deepEqual(Object.keys(out.injectSteps[0]), ['systemMessage']);
      const text = out.injectSteps[0].systemMessage.systemMessage;
      assert.ok(text.includes(`Minions board at ${board}.`), text.slice(0, 200));
      assert.match(text, /Goal: antigravity goal/);
      assert.match(text, /^cards: /m);
    }
    for (const [input, cwd] of [[{ cwd: plain, workspacePaths: [plain] }, REPO], [{ cwd: '', workspacePaths: [] }, board], [{}, board]]) {
      const r = antigravityHook(input, cwd);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, '{}\n', JSON.stringify(input));
    }
    const broken = spawnSync(process.execPath, [path.join(REPO, SCRIPT), 'hook', 'session-start', '--platform', 'antigravity'], { cwd: board, input: 'not json', encoding: 'utf8' });
    assert.equal(broken.status, 0);
    assert.equal(broken.stdout, '{}\n');
  } finally {
    fs.rmSync(plain, { recursive: true, force: true });
    fs.rmSync(board, { recursive: true, force: true });
  }
});

test('packaging: bin/minions and bin/minions.cmd name the same script', () => {
  const sh = read('bin/minions');
  const cmd = read('bin/minions.cmd');
  const fromSh = /exec node "\$here\/\.\.\/([^"]+)"/.exec(sh);
  const fromCmd = /@node "%~dp0\.\.\\([^"]+)"/.exec(cmd);
  assert.ok(fromSh, 'bin/minions does not exec node on a script');
  assert.ok(fromCmd, 'bin/minions.cmd does not run node on a script');
  assert.equal(fromSh[1], SCRIPT);
  assert.equal(fromCmd[1].replaceAll('\\', '/'), SCRIPT);
  assert.ok(exists(SCRIPT));
});

test('the changelog tells of boards shared across machines: the sync, the hub that runs it and who gives the numbers', () => {
  const lines = fs.readFileSync(path.join(REPO, 'CHANGELOG.md'), 'utf8').split('\n').filter((l) => l.startsWith('- '));
  const says = (...parts) => lines.some((l) => parts.every((p) => p.test(l)));
  assert.ok(says(/--shared/, /drives it/, /numbers/), 'which machine gives numbers on a shared board');
  assert.ok(says(/`minions sync`/, /between your machines/), 'what sync does');
  assert.ok(says(/`minions sync`/, /\bhub\b/), 'the hub runs the sync');
});

test('the 0.3.0 section of the changelog tells of card picks: the pick command and the model line that ends where the pick came from', () => {
  const text = fs.readFileSync(path.join(REPO, 'CHANGELOG.md'), 'utf8');
  const start = text.indexOf('\n## 0.3.0 ');
  assert.notEqual(start, -1, 'the changelog has a 0.3.0 section');
  const next = text.indexOf('\n## ', start + 1);
  const section = text.slice(start, next < 0 ? undefined : next);
  assert.match(section, /minions pick/, 'the new command minions pick');
  assert.match(section, /no card has a (worker|reviewer) pick|picked from the model data/, 'the model line of dispatch, takeover, review and the engine, which ends where the pick came from');
});
