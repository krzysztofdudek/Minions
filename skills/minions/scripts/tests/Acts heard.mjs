// Each act of a board of the tests as it was given, for a test that asks what a command wrote. The tool itself keeps no such file: it tells an act to whoever
// asked to hear it (hearActs in lib/store.mjs), and a program that a test starts asks through --import of this file.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const actsFile = (root) => path.join(root, '.minions', 'local', 'acts.jsonl');
export const asLines = (acts) => acts.map((act) => `${JSON.stringify(act)}\n`).join('');
export const writeActs = (root, acts) => fs.appendFileSync(actsFile(root), asLines(acts));

const tool = process.argv[1] ?? '';
if (path.basename(tool) === 'minions.mjs') {
  try {
    const { hearActs } = await import(pathToFileURL(path.join(path.dirname(fs.realpathSync(tool)), 'lib', 'store.mjs')).href);
    hearActs(writeActs);
  } catch {
    // a copy of the tool that a test broke says itself what is wrong with it
  }
}
