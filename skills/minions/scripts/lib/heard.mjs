// What the acts of a shared board of the new form of the record leave to say beside the answer of a command: what waits on this machine, what was set aside,
// and what took another number.
import { KINDS } from './ids.mjs';
import { takeHeard } from './store.mjs';
import { isPresent, presentKeeper } from './trial.mjs';

const asideText = ({ acts, why }) => `set aside, not on the board: ${acts.map(({ act, at }) => `${act} of ${at}`).join(', ')} · ${why}`;
export const renumberedText = (list) => list.map(({ kind, from, to }) => `${KINDS[kind].prefix}${from} → ${KINDS[kind].prefix}${to}`).join(', ');

// what the acts of a command on such a board left to say beside its own answer
export function heardLines(ctx) {
  const heard = takeHeard(ctx.root);
  const lines = heard.filter(({ renumbered }) => renumbered.length).map(({ renumbered }) => `renumbered, because another machine gave the number first: ${renumberedText(renumbered)}`);
  if (heard.some(({ aside }) => aside?.length)) lines.push(...asideLines(ctx));
  const waits = heard.findLast((one) => one.waits && !one.missing);
  if (waits) lines.push(`this waits on this machine and is sent with the next act or ${ctx.cmd('sync')}: ${waits.waits}`);
  return lines;
}

// the acts made here while the remote was away that did not fit what others had written
export function asideLines(ctx) {
  if (!isPresent(ctx.root)) return [];
  const { aside } = presentKeeper(ctx.root);
  const all = aside(ctx.root);
  if (!all.length) return [];
  return [...all.map(asideText), `do: make again what still holds, as the board reads now, then take it out of ${ctx.local('aside.json')}`];
}
