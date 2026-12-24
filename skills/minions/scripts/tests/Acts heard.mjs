// Each act of a board of the tests as it was given, for a test that asks what a command wrote. The tool itself keeps no such file: it tells an act to whoever
// asked to hear it (hearActs in lib/store.mjs), and a program that a test starts asks through --import of this file.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const actsFile = (root) => path.join(root, '.minions', 'local', 'acts.jsonl');
export const asLines = (acts) => acts.map((act) => `${JSON.stringify(act)}\n`).join('');
export const writeActs = (root, acts) => fs.appendFileSync(actsFile(root), asLines(acts));

// the tool, and the threads it lands and reads in, each with the way from it to the tool's own code
const LIB = { 'minions.mjs': 'lib', 'lane-thread.mjs': '.', 'reader-thread.mjs': '.' };
const program = process.argv[1] ?? '';
const lib = LIB[path.basename(program)];
if (lib) {
  try {
    const { hearActs } = await import(pathToFileURL(path.join(path.dirname(fs.realpathSync(program)), lib, 'store.mjs')).href);
    hearActs(writeActs);
  } catch {
    // a copy of the tool that a test broke says itself what is wrong with it
  }
}
