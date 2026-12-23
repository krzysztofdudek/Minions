// How much is left on the board and how fast work goes: the open cards in each column, and the cards done and filed in the last 3, 12 and 24 hours. The command pace and the state both read it.
import { clockMs } from './clock.mjs';

export const PACE_HOURS = [3, 12, 24];
export const PACE_COLUMNS = ['ideas', 'ready', 'owner', 'doing', 'checking', 'parked'];

// Every count of cards by column, and of cards done and filed within the hours, is read here, from what each card holds now: no list of past entries is asked.
export function countCards(b, cards, now = clockMs()) {
  const columns = {};
  const done = Object.fromEntries(PACE_HOURS.map((h) => [h, 0]));
  const filed = Object.fromEntries(PACE_HOURS.map((h) => [h, 0]));
  for (const c of cards) {
    const column = b.column(c);
    columns[column] = (columns[column] ?? 0) + 1;
    // the moment the board already shows for a done card: its landing, or its declaration when it never landed
    const doneAt = column === 'done' ? Date.parse(c.landed?.at ?? c.done?.at) : NaN;
    const filedAt = Date.parse(c.at);
    for (const h of PACE_HOURS) {
      const since = now - h * 3600000;
      if (doneAt >= since) done[h] += 1;
      if (filedAt >= since) filed[h] += 1;
    }
  }
  return { columns, done, filed };
}

// requirements are not work to be done: the board lists them under their own heading, so they are not counted here
export function paceOf(b, { tag = null, now = clockMs() } = {}) {
  const cards = (tag ? b.tagCards(tag) : [...b.cards.values()]).filter((c) => c.kind !== 'requirement');
  const { columns, done, filed } = countCards(b, cards, now);
  return { tag, open: Object.fromEntries(PACE_COLUMNS.map((k) => [k, columns[k] ?? 0])), done, filed };
}

export function paceText({ tag, open, done, filed }) {
  const columns = PACE_COLUMNS.map((k) => `${k} ${open[k]}`).join(' · ');
  const windows = PACE_HOURS.map((h) => `last ${h} h: ${done[h]} done, ${filed[h]} filed`).join(' · ');
  return `Open${tag ? ` in ${tag}` : ''}: ${columns} | ${windows}`;
}

export function paceJson(b, { tag = null, now = clockMs() } = {}) {
  const p = paceOf(b, { tag, now });
  return { ...p, text: paceText(p) };
}
