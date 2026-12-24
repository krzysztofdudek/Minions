// what the owner can say to an agent for each thing that waits on him: owner and the session start show the same names
const one = (said, means) => ({ said, means });

export function questionSay(name, options) {
  return [
    ...options.map((o, i) => one(`${name}: ${i + 1}`, o)),
    one(`${name}: <your words>`, 'an answer in your own words'),
    one(`${name}: later`, 'it waits until you can answer'),
  ];
}

export function tickSay(name) {
  return [
    one(`${name}: tick`, 'the card is done'),
    one(`${name}: back <what is wrong>`, 'the card returns to a worker with your words'),
    one(`${name}: later`, 'it waits until you can look'),
  ];
}

// the answers of a thing that has options are numbered as the options are, so a number said in the chat is the option of that number
const numbered = (name, means) => means.map((m, i) => one(`${name}: ${i + 1}`, m));

export function ideaSay(name, proposal = false, takeable = true, droppable = true) {
  return numbered(name, [
    ...(takeable ? [proposal ? 'it is agreed, and cards can be cut from it' : 'it goes into the work that is ready to start'] : []),
    'nobody works on it until you bring it back',
    ...(droppable ? ['it leaves the board'] : []),
  ]);
}

const PUT_OFF = 'it waits, and comes back to your list tomorrow';

export function changeSay(name, { travels = false, droppable = true, agreeable = true } = {}) {
  return numbered(name, [
    ...(agreeable ? [travels ? 'it is agreed, all of it, and it holds once the work that brings it is in' : 'it is applied, and what it touches changes now'] : []),
    PUT_OFF,
    ...(droppable ? ['it is dropped and the earlier text holds'] : []),
  ]);
}

export function proposalSay(name) {
  return numbered(name, ['it is put in force, and what it leaves out is out from then on', PUT_OFF, 'it is dropped, and nothing is left out']);
}

export function taskSay(name, proposed, finishable = true) {
  return [
    ...numbered(name, [...(proposed ? ['it becomes your task'] : finishable ? ['you did it; the cards that wait for it go on'] : []), 'the card is dropped']),
    one(`${name}: later`, 'it waits until you can do it'),
  ];
}

export function textSay(name) {
  return numbered(name, ['exactly this text may go out to this place', 'it does not go out']);
}

export function mergeSay(name) {
  return numbered(name, [PUT_OFF]);
}

export function lookSay(name, kept) {
  return numbered(name, [kept ? 'you have looked at it, and the branch that keeps it goes away' : 'you have looked at it, and it leaves your list', PUT_OFF]);
}

export function laterSay(name) {
  return one(`${name}: now`, 'it comes back now');
}

export function sayLine(say) {
  return say.map((x) => x.said).join(' · ');
}
