export function kindsTable() {
  const rows = [
    ['kind', 'state', 'engine works it', 'moves between work and analysis'],
    ['task', 'ready', 'yes', 'consider <card>: into analysis'],
    ['task', 'ideas', 'no', 'accept <card> --words "…": into Ready · consider <card>: into analysis'],
    ['task', 'considering', 'no', 'accept <card> --words "…": into Ready · consider <card> --back: back where it was'],
    ['idea', 'ideas', 'no', 'accept <card> --words "…": into Ready as a task · consider <card>: into analysis'],
    ['idea', 'considering', 'no', 'accept <card> --words "…": into Ready as a task · consider <card> --back: back to ideas'],
    ['requirement', 'ideas, considering', 'no', 'accept <card> --words "…": agreed · consider <card>: into analysis'],
  ];
  const width = (i) => Math.max(...rows.map((r) => r[i].length));
  return [
    "Kinds and states (the commands follow the tool's name; <card> is a card's number):",
    ...rows.map((r) => `${r.slice(0, 3).map((x, i) => x.padEnd(width(i))).join('   ')}   ${r[3]}`),
    'a defect works and moves as a task does. Doing, checking, done, his own task, put away and dropped are not moved by consider.',
    'an idea is never in Ready: one yes agrees it with the requirement or change it brings, and it enters Ready as a task under it (From an idea to work, in Keeping the requirements)',
    "a card an agent files is a finding, whoever raised it: only his words, or the session that leads the board, take a card into work",
  ];
}
