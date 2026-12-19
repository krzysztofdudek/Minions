import fs from 'node:fs';
import path from 'node:path';

// The mix follows a board worked for two weeks: three events in four are check runs, the rest the life of cards, agents and decisions.
const TAIL = Array.from({ length: 6 }, (_, i) => `ok ${i + 1} - a test of the suite\n  ---\n  duration_ms: ${(i * 37.5).toFixed(3)}\n  ...`).join('\n');
const WHY = 'a card made for a board with a long record, so that every view reads a record of the size a board reaches after weeks of work';

// Appends generated events to the record of a board init made, until it holds `total` events, and returns the record's file. With `tree`,
// cards hang under requirements and tags that move now and then, a few batches are in work at any moment, and the decisions reach by card, tag and area.
export function lengthenRecord(dir, total = 100000, { tree = false } = {}) {
  const events = path.join(dir, '.minions', 'events');
  const file = path.join(events, fs.readdirSync(events).find((f) => f.endsWith('.jsonl')));
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const writer = lines[0].id.slice(0, lines[0].id.lastIndexOf('.'));
  let n = lines.reduce((m, e) => Math.max(m, e.n), 0);
  let seq = n;
  const day = Date.parse(lines[0].at);
  const out = [];
  const put = (by, body) => {
    n++;
    seq++;
    out.push(JSON.stringify({ id: `${writer}.${seq}`, n, at: new Date(day + n * 1000).toISOString().replace(/\.\d+Z$/, 'Z'), by, ...body }));
    return `${writer}.${seq}`;
  };
  const owner = { via: 'lead', words: 'go' };
  let card = 0;
  let run = 0;
  let decision = 0;
  let agent = 0;
  const cards = [];
  const reqs = [];
  const open = [];
  const growing = (i) => {
    const at = cards.length;
    const last = cards[at - 1];
    if (i === 6 && at % 5 === 1) {
      card++;
      reqs.push(put('owner', { ...owner, do: 'card.add', no: card, title: `Requirement ${card} of a long record`, why: WHY, criteria: [{ text: `requirement ${card} holds`, by: 'run' }], kind: 'requirement', tags: [`part:${at % 7}`], after: [], caused_by: [], from_cards: reqs.length ? [reqs[(at * 7) % reqs.length]] : [], rank: card }));
    } else if (i === 7 && reqs.length) put('lead', { do: 'card.edit', card: last, set: { from_cards: [reqs[(at * 3) % reqs.length]], tags: [`part:${at % 7}`] } });
    else if (i === 8) {
      open.push(put('lead', { do: 'batch.open', no: at, cards: [last], worker: `w${at}`, built: { decisions: [], defaults: [] } }));
      if (open.length > 4) put('lead', { do: 'batch.cancel', batch: open.shift(), why: 'a later one takes its place' });
    } else if (i === 9) {
      decision++;
      const req = reqs[(at * 5) % Math.max(1, reqs.length)];
      const scope = [['worker'], [`tag:part:${at % 3}`], [`card:${req ?? last}`], [`area:area${at % 12}`, `card:${last}`], ['reviewer']][at % 5];
      put('owner', { ...owner, do: 'decision', no: decision, text: `Decision ${decision}: it holds where it says.`, scope, meets: at % 2 ? 'card' : undefined, boundary: at % 11 === 0 || undefined, replaces: [] });
    } else if (i === 10 && at % 9 === 0) put('lead', { do: 'tag', tag: `part:${at % 7}`, parent: `part:${(at + 1) % 7}` });
    else if (i === 11 && at % 6 === 0) put('lead', { do: 'question', no: at, text: `Question ${at}?`, default: 'as it is', card: last, blocks: [], refs: [] });
    else return false;
    return true;
  };
  while (n < total) {
    const i = n % 40;
    if (tree && growing(i)) continue;
    if (i === 0) {
      card++;
      cards.push(put('owner', { ...owner, do: 'card.add', no: card, title: `Card ${card} of a long record`, why: WHY, criteria: [{ text: `card ${card} does what it says`, by: 'run' }], class: 'routine', kind: 'task', area: `area${card % 12}`, tags: [], after: [], caused_by: [], rank: card }));
    } else if (i === 1 && cards.length > 1) put('owner', { ...owner, do: 'card.accept', cards: [cards[cards.length - 2]] });
    else if (i === 2) {
      decision++;
      put('owner', { ...owner, do: 'decision', no: decision, text: `Decision ${decision}: the work goes on as the cards say.`, scope: [], replaces: [] });
    } else if (i === 3 || i === 4) {
      agent++;
      const started = put('engine', { do: 'agent.start', no: agent, role: 'worker', ref: cards[cards.length - 1], runner: 'claude -p', model: 'claude-haiku-5-5', pid: 0, attempt: 1 });
      put('engine', { do: 'agent.end', agent: started, state: 'done', exit: 0, secs: 12.5 });
    } else if (i === 5) put('lead', { do: 'card.edit', card: cards[cards.length - 1], why: `${WHY}, edited` });
    else {
      run++;
      put('lead', { do: 'run', no: run, check: 'fast', cmd: 'scripts/test.sh', repo: null, where: 'target', commit: 'f'.repeat(40), dirty: false, state: 'done', exit: 0, secs: 30.9, tail: TAIL });
    }
  }
  fs.appendFileSync(file, out.join('\n') + '\n');
  return file;
}
