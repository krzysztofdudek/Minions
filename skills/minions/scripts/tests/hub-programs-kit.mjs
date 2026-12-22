import fs from 'node:fs';
import path from 'node:path';
import { git, script, until } from './board.mjs';
import { PATIENCE } from './helpers.mjs';

export const TAG = ['--tag', 'feature:work'];

// a board the hub finds, whose worker commits a file and reports; its landing check passes
export function driven(e, name) {
  const dir = path.join(e.base, 'boards', name);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'start');
  const at = { cwd: dir };
  e.board(`${name} goal`, ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`], at);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const label = process.argv[2].match(/brief (B\\d+)/)[1];
fs.writeFileSync('work-' + label + '.txt', 'x\\n');
for (const args of [['add', '-A'], ['commit', '-q', '-m', 'work ' + label]]) spawnSync('git', args, { stdio: 'ignore' });
spawnSync('minions', ['report', label, '--done', 'all', '--note', 'see work-' + label + '.txt'], { stdio: 'inherit', shell: process.platform === 'win32' });
`)} {prompt}`, '--words', 'use the script'], at);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on'], at);
  e.ok(['engine', 'on', '--words', 'drive'], at);
  return { dir, at };
}

// the push of what lands on the board waits in a hook until go: its engine is in one step all that time
export function slowPush(e, { dir, at }) {
  const name = path.basename(dir);
  const origin = path.join(e.base, `pushed-${name}.git`);
  git(e.base, 'clone', '-q', '--bare', dir, origin);
  git(dir, 'remote', 'add', 'origin', origin);
  const pushing = path.join(e.base, `pushing-${name}`);
  const go = path.join(e.base, `go-${name}`);
  const hook = path.join(dir, '.git', 'hooks', 'pre-push');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  const waits = script(e, `waits-${name}.mjs`, `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(pushing)}, '');
for (const end = Date.now() + ${PATIENCE}; !fs.existsSync(${JSON.stringify(go)}) && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
`);
  fs.writeFileSync(hook, `#!/bin/sh\nexec ${waits}\n`, { mode: 0o755 });
  e.ok(['set', 'push.branch', 'next', '--words', 'push what lands'], at);
  return { begun: () => until('the engine pushes what landed', () => fs.existsSync(pushing)), go: () => fs.writeFileSync(go, '') };
}
