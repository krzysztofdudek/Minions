// The door of an area is lib/<area>/door.mjs. What lies in a folder of lib/ is a part of an area, so a door names files beside it, below it, and the plain
// modules right in lib/, and nothing in the folder of another area.
import path from 'node:path';
import { sourcesOf, textIn } from '../lib/tree.mjs';

const LIB = 'skills/minions/scripts/lib/';

export async function check({ files: [file] }) {
  const { root } = await file.tree();
  if (root === null) return [];
  const home = path.posix.dirname(file.path);
  const findings = [];
  for (const { line, name } of sourcesOf(root, textIn(file))) {
    if (name === null) findings.push({ line, message: 'imports a file it does not name, so nobody can tell whose it is' });
    if (!name?.startsWith('.')) continue;
    const at = path.posix.join(home, name);
    if (at.startsWith(LIB) && at.slice(LIB.length).includes('/') && !at.startsWith(`${home}/`)) findings.push({ line, message: `reaches into another area, ${at}; a door uses the parts of its own area and the plain modules of the tool` });
  }
  return findings;
}
