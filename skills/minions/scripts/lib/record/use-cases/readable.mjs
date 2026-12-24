// The record as the tool may read it. A file that does not read is left as it stands in the store, and its last version that did read, when there is one, stands
// in for it, so everything about other things goes on. An act that would change such a file is refused.
import { thingsOfFile, unsound } from '../domain/reads.mjs';

// how far back a file is read for a version that does
const PAST = 50;

const lastGood = (store, name, tip) => (store.versions(name, PAST, tip) ?? []).find((one) => typeof one.text === 'string' && unsound(name, one.text) === null) ?? null;

export function readable(store, { files, tip }) {
  const usable = new Map(files);
  const bad = [];
  for (const [name, text] of files) {
    const why = unsound(name, text);
    if (why === null) continue;
    const good = lastGood(store, name, tip);
    if (good) usable.set(name, good.text);
    else usable.delete(name);
    bad.push({ file: name, of: thingsOfFile(name, good?.text ?? null), why, good: good && { tip: good.tip, line: good.lines.at(-1) ?? null } });
  }
  return { files: usable, bad };
}

// why these changes are not written, or null
export function touched(bad, changes) {
  const hit = (bad ?? []).find(({ file }) => changes.has(file));
  return hit ? `the file ${hit.file} of the record does not read (${hit.why}), so no act changes it (minions doctor names the last version that did)` : null;
}
