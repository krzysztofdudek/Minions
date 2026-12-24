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

export function ideaSay(name, proposal = false, takeable = true) {
  return numbered(name, [
    ...(takeable ? [proposal ? 'it is agreed, and cards can be cut from it' : 'it goes into the work that is ready to start'] : []),
    'nobody works on it until you bring it back',
    'it leaves the board',
  ]);
}

export function changeSay(name) {
  return [
    one(`${name}: yes`, 'it is applied, and what it touches changes now'),
    one(`${name}: drop`, 'it is dropped and the earlier text holds'),
    one(`${name}: later`, 'it waits until you can answer'),
  ];
}

export function proposalSay(name) {
  return [
    one(`${name}: yes`, 'it is put in force, and what it puts out is held or pruned from then on'),
    one(`${name}: drop`, 'it is dropped, and nothing is pruned'),
    one(`${name}: later`, 'it waits until you can answer'),
  ];
}

export function taskSay(name, proposed) {
  return [
    ...numbered(name, [proposed ? 'it becomes your task' : 'you did it; the cards that wait for it go on', 'the card is dropped']),
    one(`${name}: later`, 'it waits until you can do it'),
  ];
}

export function textSay(name) {
  return numbered(name, ['exactly this text may go out to this place', 'it does not go out']);
}

export function mergeSay(name) {
  return [one(`${name}: later`, 'it waits until you merge it')];
}

export function lookSay(name) {
  return [
    one(`${name}: looked`, 'you have looked at it: the branch of its result goes away'),
    one(`${name}: later`, 'it waits until you can look'),
  ];
}

export function laterSay(name) {
  return one(`${name}: now`, 'it comes back now');
}

export function sayLine(say) {
  return say.map((x) => x.said).join(' · ');
}
