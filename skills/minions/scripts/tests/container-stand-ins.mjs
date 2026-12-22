// Stand-ins for docker and devcontainer, so that no test needs Docker. Both keep the containers in one file each: a container holds the
// labels and mounts it was made with, and sees only what lies in them. What runs "in" a container runs here. Every call is written to `calls`.
// Files in `state` steer them: busy-<id> (a process of the container's user), up-fails, mounts-nothing (a container that holds no folder),
// info-fails (the Docker inside does not answer), exec-skips (a text: a command that holds it is not run), no-base-image, pulls-to-fail (a number),
// things (what the Docker inside the container lists), silent-builds (a number), hold-build, silent-up, metadata (the settings an image carries)
// and setup (the command a new container runs in its workspace folder; when it fails, the container stays, as with the real command).
import fs from 'node:fs';
import path from 'node:path';
import { markRunnable } from './helpers.mjs';

const COMMON = `const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const state = STATE;
const args = process.argv.slice(2);
fs.appendFileSync(path.join(state, 'calls'), [NAME, ...args].join(' ') + '\\n');
const boxes = path.join(state, 'boxes');
const all = () => fs.readdirSync(boxes).sort().map((id) => JSON.parse(fs.readFileSync(path.join(boxes, id), 'utf8')));
const save = (box) => fs.writeFileSync(path.join(boxes, box.id), JSON.stringify(box));
const images = path.join(state, 'images');
const valuesOf = (flag) => args.flatMap((a, i) => (a === flag ? [args[i + 1]] : []));
const has = (name) => fs.existsSync(path.join(state, name));
const read = (name) => (has(name) ? fs.readFileSync(path.join(state, name), 'utf8') : '');
const run = (cmd, env) => process.exit(spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit', env: { ...process.env, ...env } }).status ?? 1);
`;

const DOCKER = `
if (args[0] === 'exec' && args[1] === '-u') args.splice(1, 2);
const things = read('things').split('\\n').filter(Boolean).map((l) => l.split(' '));
const box = all().find((b) => args.includes(b.id));
if (args[0] === 'image') {
  const name = args.at(-1);
  if (!(name.startsWith('registry.example/') && !has('no-base-image')) && !fs.existsSync(path.join(images, name))) process.exit(1);
  console.log(read('metadata'));
}
else if (args[0] === 'info') process.exit(has('info-fails') ? 1 : 0);
else if (args[0] === 'pull') {
  const left = Number(read('pulls-to-fail'));
  if (!left) process.exit(0);
  fs.writeFileSync(path.join(state, 'pulls-to-fail'), String(left - 1));
  console.error('Get https://registry.example/v2/: net/http: TLS handshake timeout');
  process.exit(1);
} else if (args[0] === 'ps' && args.some((a) => a.startsWith('label=suite-run'))) {
  const of = valuesOf('--filter')[0].split('=')[2];
  for (const [kind, id, , , made] of things) if (kind === 'container' && made && (!of || made === of)) console.log(id);
} else if (args[0] === 'images' && args.includes('-q')) {
} else if (args[0] === 'images') {
  for (const t of things) if (t[0] === 'image') console.log(t.join(' '));
} else if (args[0] === 'ps' && args.includes('--filter')) {
  const labels = valuesOf('--filter').filter((f) => f.startsWith('label=')).map((f) => f.slice(6));
  const id = valuesOf('--filter').find((f) => f.startsWith('id='))?.slice(3);
  for (const b of all()) {
    if ((id && b.id !== id) || !labels.every((l) => b.labels.includes(l)) || (!args.some((a) => a === '-a' || a === '-aq') && !b.running)) continue;
    const content = b.labels.find((l) => l.startsWith('minions.dev-box.content='))?.split('=')[1] ?? '';
    console.log(args.some((a) => a === '-q' || a === '-aq') ? b.id : [b.id, b.running ? 'running' : 'exited', content, b.labels.find((l) => l.startsWith('devcontainer.local_folder='))?.split('=')[1] ?? ''].join('\\t'));
  }
} else if (args[0] === 'ps') {
  for (const t of things) if (t[0] === 'container') console.log(t.slice(0, 4).join(' '));
} else if (args[0] === 'inspect') {
  if (box && args[2].includes('Image')) console.log(box.image);
} else if (args[0] === 'start') save({ ...box, running: true });
else if (args[0] === 'exec' && args[2] === 'rm') run(args.slice(2));
else if (args[0] === 'exec' && args[4].includes('SUITE_RUN')) run(args.slice(2));
else if (args[0] === 'exec') process.exit(args.slice(6).every((p) => fs.existsSync(p) && box.mounts.some((m) => p === m || p.startsWith(m + '/'))) ? 0 : 1);
else if (args[0] === 'rm' && box) fs.rmSync(path.join(boxes, box.id));
else if (args[0] === 'rm') fs.writeFileSync(path.join(state, 'things'), things.filter((t) => !args.includes(t[1])).map((t) => t.join(' ') + '\\n').join(''));
else if (args[0] === 'top') {
  console.log('UID PID CMD\\nroot 1 sleep 1');
  if (has('busy-' + box.id)) console.log('me 42 node --test');
}
`;

const DEVCONTAINER = `
if (args[0] === 'build') {
  const left = Number(read('silent-builds'));
  const end = () => fs.writeFileSync(path.join(images, valuesOf('--image-name')[0]), '');
  if (left > 0) {
    fs.writeFileSync(path.join(state, 'silent-builds'), String(left - 1));
    fs.appendFileSync(path.join(state, 'hanging'), process.pid + '\\n');
    setInterval(() => {}, 1000);
  } else if (has('hold-build')) {
    const t = setInterval(() => {
      if (has('hold-build')) return void process.stderr.write('building\\n');
      clearInterval(t);
      end();
    }, 50);
  } else end();
} else if (args[0] === 'up') {
  if (has('up-fails')) process.exit(1);
  // the real command leaves the client that started the container, which ends by no other signal than a kill
  const client = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { detached: true, stdio: 'ignore' });
  client.unref();
  fs.appendFileSync(path.join(state, 'clients'), client.pid + '\\n');
  const folder = fs.realpathSync(valuesOf('--workspace-folder')[0]);
  const labels = valuesOf('--id-label');
  const found = all().find((b) => labels.every((l) => b.labels.includes(l)));
  if (found) save({ ...found, running: true });
  else {
    const id = 'c' + (read('calls').match(/^devcontainer up/gm).length);
    save({ id, image: 'image-of-' + id, labels, running: true, mounts: has('mounts-nothing') ? [] : [folder, ...valuesOf('--mount').map((m) => m.split('source=')[1].split(',')[0])] });
    if (has('silent-up')) {
      fs.appendFileSync(path.join(state, 'hanging'), process.pid + '\\n');
      setInterval(() => {}, 1000);
    } else if (has('setup')) process.exit(spawnSync('sh', ['-c', read('setup')], { cwd: folder, stdio: 'inherit' }).status ?? 1);
  }
} else {
  const env = {};
  let i = 1;
  for (; args[i].startsWith('--'); i += 2) {
    if (args[i] !== '--remote-env') continue;
    const at = args[i + 1].indexOf('=');
    env[args[i + 1].slice(0, at)] = args[i + 1].slice(at + 1);
  }
  if (has('exec-skips') && args.join(' ').includes(read('exec-skips'))) process.exit(0);
  run(args.slice(i), env);
}
`;

export function containerStandIns(base) {
  const state = path.join(base, 'state');
  const bin = path.join(base, 'stand-ins');
  for (const d of [bin, path.join(state, 'boxes'), path.join(state, 'images')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(state, 'calls'), '');
  const programs = [['docker', DOCKER], ['devcontainer', DEVCONTAINER]].map(([name, code]) => [name, `#!${process.execPath}\n${COMMON.replace('STATE', JSON.stringify(state)).replace('NAME', JSON.stringify(name))}${code}`]);
  // the command in a container is bounded with timeout(1), which a Mac does not have
  programs.push(['timeout', '#!/bin/sh\nwhile [ "$1" = -k ]; do shift 2; done; shift; exec "$@"\n']);
  for (const [name, code] of programs) {
    fs.writeFileSync(path.join(bin, name), code, { mode: 0o755 });
    markRunnable(path.join(bin, name));
  }
  const set = (name, value = '') => fs.writeFileSync(path.join(state, name), String(value));
  const unset = (name) => fs.rmSync(path.join(state, name), { force: true });
  const calls = (re = /./) => fs.readFileSync(path.join(state, 'calls'), 'utf8').split('\n').filter((c) => c && re.test(c));
  const forget = () => set('calls');
  const boxes = () => fs.readdirSync(path.join(state, 'boxes')).sort();
  const box = (id) => JSON.parse(fs.readFileSync(path.join(state, 'boxes', id), 'utf8'));
  const change = (id, more) => fs.writeFileSync(path.join(state, 'boxes', id), JSON.stringify({ ...box(id), ...more }));
  return { bin, state, PATH: [bin, process.env.PATH].join(path.delimiter), set, unset, calls, forget, boxes, box, change };
}
