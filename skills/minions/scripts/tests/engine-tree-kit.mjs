import assert from 'node:assert/strict';
import { HEAD, S, WORKER, DIES, GO, runner, tick, settle } from './engine-kit.mjs';

export function setup(e, { worker = WORKER } = {}) {
  e.board('the goal', ['--local', ...e.passing()]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', worker), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

export const card = (e, title, criteria, flags = []) => e.card(title, criteria, ['--tag', 'feature:work', ...flags]);
export const agents = (e) => e.json(['board']).agents;
export const roles = (e) => agents(e).map((a) => a.role);
export const batches = (e) => e.json(['list', 'batches']).batches;
export const questions = (e) => e.json(['list', 'questions']).questions;
export const feed = (e) => e.json(['board']).feed.map((x) => x.text).reverse();
export const said = (e, re) => feed(e).filter((t) => re.test(t));
export const leadCalls = (e) => said(e, /^L\d+ /);
export const landings = (e) => said(e, /^B\d+ (landed at|shown|recorded|finished by its report)/);

// for a small program an agent runs: the numbers of the cards of its batch, asked of the tool, and the report it writes
export const CARDS = `const cards = () => JSON.parse(spawnSync(process.execPath, [${S}, 'show', label.replace(/^V/, 'B'), '--json'], { encoding: 'utf8' }).stdout).cards;\n`;
const inbox = (name) => `path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', ${name} + '.json')`;
const STUCK_NOTE = "{ state: 'stuck', note: 'which database, postgres or sqlite?' }";

export const STUCK = `${HEAD}${CARDS}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync(fs.existsSync(once) ? 'answered.txt' : 'work.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B1' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  const [first, second] = cards();
  fs.writeFileSync(${inbox("'B1'")}, JSON.stringify({ cards: { [first]: 'done', [second]: ${STUCK_NOTE} } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;

export const STUCK_THEN_HELD = `${HEAD}${CARDS}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
if (label !== 'B1') {
  ${GO.split('\n').join('\n  ').trimEnd()}
}
fs.writeFileSync(fs.existsSync(once) ? 'answered.txt' : 'work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
if (label === 'B1' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  const [first, second] = cards();
  fs.writeFileSync(${inbox("'B1'")}, JSON.stringify({ cards: { [first]: 'done', [second]: ${STUCK_NOTE} } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;

export async function stallReview(e) {
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'dies.mjs', DIES), '--words', 'use the script']);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  const no = card(e, 'secure it', '[see] it is safe', ['--class', 'critical', '--area', 'auth']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /V1 opened on B1\n.*A2 reviewer r1 started on V1/);
  await settle(e);
  assert.match(tick(e), /A3 reviewer r1 started on V1/);
  await settle(e);
  return no;
}
