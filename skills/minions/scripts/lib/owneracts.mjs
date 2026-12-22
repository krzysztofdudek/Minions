// The one table of the acts only the owner's words sign. Every other act that once took his words is the console's:
// the session that leads the board does it without them, recorded as the lead's, and no agent of the board does it.
export const OWNER_ACTS = Object.freeze({
  init: 'starting a board',
  goal: 'the goal',
  share: 'sharing the record',
  close: 'closing the board',
  release: 'writing a release, or releasing over a change partly landed',
  setting: 'a setting of his: sync.push, engine.tags, and where and how work is pushed, delivered and merged',
  idea: 'taking in an idea of a new feature, or a finding an agent filed',
  promise: 'agreeing a change to what a requirement promises, and who may agree one in a branch',
  window: 'the hours of the day a tag holds every card under it to',
  rule: 'recording a rule, replacing one or ending one',
  prune: 'putting a pruning in force',
  lift: 'lifting a pruning',
  move: "moving another board's requirements and cards onto this one",
  rewrite: 'rewriting commits of a branch',
  owed: 'the table of what is owed outside',
  out: 'agreeing what goes out from a matter, for exactly its text',
  tick: 'his tick, or sending back what he did not tick',
  answer: 'his answer to a question or another item on his list (not yet, now and withdrawing a question among them), and the act his pick does',
  trace: "his answer to the board's first question: tracing its work from its goal, or taking it out",
  react: 'what the lead does with an event of the watch, which he agrees per board',
  form: 'marking a requirement as being about the form of the code, or taking the mark off',
});

const OWNER_KEYS = [/^sync\.push$/, /^engine\.tags$/, /^push\./, /^deliver(\.|$)/, /^merge\.by(\.|$)/];

// what any caller sets, an agent too: they only pace the work
const FREE_KEYS = new Set(['wip', 'batch.max', 'stale', 'pr.open', 'pr.visit', 'pr.visit.max', 'product']);

export function keyAct(key) {
  if (OWNER_KEYS.some((r) => r.test(key))) return 'owner';
  return FREE_KEYS.has(key) ? 'free' : 'console';
}
