import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GH = fileURLToPath(new URL('./gh.mjs', import.meta.url));

// a gh on a PATH of its own that answers from a world kept in dir
export function simulatedGitHub(dir, world = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'world.json');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const write = (next) => fs.writeFileSync(file, JSON.stringify(next));
  write(world);
  if (process.platform === 'win32') fs.writeFileSync(path.join(dir, 'gh.cmd'), `@node "${GH}" "${dir}" %*\r\n`);
  else fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\nexec node "${GH}" "${dir}" "$@"\n`, { mode: 0o755 });
  const lines = (name) => {
    try {
      return fs.readFileSync(path.join(dir, name), 'utf8').split('\n').filter(Boolean);
    } catch {
      return [];
    }
  };
  return {
    dir,
    read,
    write,
    change: (edit) => {
      const next = read();
      edit(next);
      write(next);
    },
    calls: () => lines('calls.txt'),
    reruns: () => lines('reruns.txt'),
    rerunsFile: path.join(dir, 'reruns.txt'),
  };
}
