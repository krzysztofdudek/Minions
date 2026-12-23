// Two acts of two writers made on one state, and what the domain of the record says of the second on the state the first left.
import fs from 'node:fs';
import path from 'node:path';
import { actsOf } from './record.mjs';
import { fold } from '../lib/state.mjs';
import { clashes, firstOf, madeAgain, saidOf } from '../lib/record/domain/clash.mjs';
import { writeBoard } from '../lib/record/domain/board.mjs';

const copied = (acts) => structuredClone(acts);
const files = (...acts) => writeBoard(fold(copied(acts.flat()))).shared;

// met(first, second) runs both lists of commands on the board of e as it stands now, each by a writer of another name, and gives { said, onNewest }: what the
// clashes of the second say, and what is left of them when it is made on the state it meets
export function twoWriters(e) {
  const kept = `${e.base} kept`;
  fs.cpSync(e.dir, kept, { recursive: true });
  const seen = actsOf(e.dir);
  const written = (writer, calls, from) => {
    fs.rmSync(e.dir, { recursive: true });
    fs.cpSync(kept, e.dir, { recursive: true });
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'writer'), `${writer}\n`);
    for (const args of calls) e.ok(args);
    return actsOf(e.dir).filter(({ id }) => id.startsWith(`${writer}.`)).map((act, i) => ({ ...act, n: from + i + 1, ...(Number.isInteger(act.no) ? { no: act.no + (writer === 'secondin' ? 100 : 0) } : {}) }));
  };
  return {
    met(first, second) {
      const others = written('firstone', first, seen.length);
      const given = written('secondin', second, seen.length + others.length);
      const mine = madeAgain(given, fold(copied(seen)), fold(copied([...seen, ...others])));
      const [was, meant, now, after] = [files(seen), files(seen, given), files(seen, others), files(seen, others, mine)];
      const line = (tip) => ({ tip, person: tip === 'new' ? 'one' : 'nobody', machine: 'attic', at: 'noon' });
      const versions = (file) => [now, was].map((state, i) => ({ text: state.get(file) ?? null, lines: [line(['new', 'old'][i])] }));
      return {
        said: clashes({ seen: was, meant, now, after, events: mine }).map((clash) => saidOf(clash, firstOf(clash, versions(clash.path)))),
        onNewest: clashes({ seen: now, meant: after, now, after, events: mine }),
      };
    },
    end: () => fs.rmSync(kept, { recursive: true }),
  };
}
