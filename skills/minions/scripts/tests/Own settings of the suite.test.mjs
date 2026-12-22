import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { withEnv, track, PATIENCE } from './helpers.mjs';

const HELPERS = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'helpers.mjs')).href;

// a session of the suite on a machine whose user has a keeper: it drops every MINIONS_ variable, as an agent in a session of its own has none
const SESSION = `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const { Env, SCRIPT, git } = await import(${JSON.stringify(HELPERS)});
const e = new Env();
const env = e.env();
for (const k of Object.keys(env)) if (k.startsWith('MINIONS_')) delete env[k];
const run = (args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: e.dir, env, encoding: 'utf8', timeout: ${PATIENCE} });
  return { code: r.status, all: r.stdout + r.stderr };
};
const written = run(['hub', 'resource', 'gpu', '--what', 'declared by a test']);
const nested = run(['use', 'gpu', '--', process.execPath, SCRIPT, 'use', 'gpu', '--', process.execPath, '-e', '0']);
const shown = run(['hub', 'resource', 'gpu']);
const inside = e.run(['hub', 'resource', 'gpu']);
const origins = git(e.dir, 'config', '--list', '--show-origin', '--name-only');
fs.rmSync(e.base, { recursive: true, force: true });
fs.writeFileSync(process.argv[2], JSON.stringify({ nested, shown, written, inside, origins }));
`;

test('own settings: no command of the suite reaches the settings or the git settings of the user who runs it, also with every MINIONS_ variable gone', withEnv({ git: false }, async (e) => {
  const asked = [];
  const keeper = http.createServer((req, res) => {
    asked.push(req.url);
    res.writeHead(404).end();
  });
  await new Promise((r) => keeper.listen(0, '127.0.0.1', r));
  const address = `http://127.0.0.1:${keeper.address().port}`;
  const real = path.join(e.base, 'real home');
  const settings = JSON.stringify({ hub: { resources: { gpu: { keeper: address } } } });
  const files = {
    [path.join(real, '.config', 'minions', 'settings.json')]: settings,
    [path.join(real, 'AppData', 'Roaming', 'minions', 'settings.json')]: settings,
    [path.join(real, '.gitconfig')]: '[user]\n\tname = The User\n',
    [path.join(real, '.config', 'git', 'config')]: '[core]\n\tautocrlf = true\n',
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const result = path.join(e.base, 'session.json');
  const env = { ...process.env, HOME: real, USERPROFILE: real, XDG_CONFIG_HOME: path.join(real, '.config'), APPDATA: path.join(real, 'AppData', 'Roaming') };
  delete env.GIT_CONFIG_GLOBAL;
  delete env.NODE_TEST_CONTEXT;
  const file = path.join(e.base, 'session.mjs');
  fs.writeFileSync(file, SESSION);
  try {
    const child = track(spawn(process.execPath, [file, result], { env, stdio: ['ignore', 'inherit', 'inherit'] }));
    assert.equal(await new Promise((r) => child.once('close', r)), 0);
  } finally {
    keeper.closeAllConnections();
    await new Promise((r) => keeper.close(r));
  }
  const out = JSON.parse(fs.readFileSync(result, 'utf8'));
  for (const r of [out.nested, out.shown, out.written, out.inside]) assert.ok(!r.all.includes(address), r.all);
  assert.equal(out.nested.code, 0, out.nested.all);
  assert.equal(out.written.code, 0, out.written.all);
  assert.deepEqual(asked, []);
  for (const [file, text] of Object.entries(files)) assert.equal(fs.readFileSync(file, 'utf8'), text, file);
  assert.ok(!out.origins.includes('real home'), out.origins);
}));
