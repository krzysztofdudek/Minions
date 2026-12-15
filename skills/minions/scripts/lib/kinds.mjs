export function kindsTable() {
  const rows = [
    ['kind', 'state', 'engine works it', 'how it moves into work'],
    ['task', 'ready', 'yes', 'a batch takes it'],
    ['task', 'ideas', 'no', 'accept <card> --words "…": into Ready'],
    ['idea', 'ideas', 'no', 'accept <card> --words "…": into Ready as a task'],
    ['requirement', 'ideas', 'no', 'accept <card> --words "…": agreed'],
  ];
  const width = (i) => Math.max(...rows.map((r) => r[i].length));
  return [
    "Kinds and states (the commands follow the tool's name; <card> is a card's number):",
    ...rows.map((r) => `${r.slice(0, 3).map((x, i) => x.padEnd(width(i))).join('   ')}   ${r[3]}`),
    'a defect works and moves as a task does.',
    'an idea is never in Ready: one yes agrees it with the requirement or change it brings, and it enters Ready as a task under it (From an idea to work, in Keeping the requirements)',
    "a card an agent files is a finding, whoever raised it: only his words, or the session that leads the board, take a card into work",
  ];
}
