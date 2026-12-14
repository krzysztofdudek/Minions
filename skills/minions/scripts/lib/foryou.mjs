// what the owner can say to an agent for each thing that waits on him: the page, the hub, owner and the session start show the same names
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

export function ideaSay(name, proposal = false, takeable = true) {
  return [
    ...(takeable ? [one(`${name}: accept`, proposal ? 'it is agreed, and cards can be cut from it' : 'it goes into the work that is ready to start')] : []),
    one(`${name}: put away`, 'nobody works on it until you bring it back'),
    one(`${name}: drop`, 'it leaves the board'),
  ];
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
    proposed ? one(`${name}: accept`, 'it becomes your task') : one(`${name}: done`, 'you did it; the cards that wait for it go on'),
    one(`${name}: not mine`, 'the card is dropped'),
    one(`${name}: later`, 'it waits until you can do it'),
  ];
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

export function reproveSay(name, { tick }) {
  return [
    tick ? one(`${name}: tick`, 'it still holds: it is proven again') : one(`${name}: looked`, 'you looked at it again and it still holds: it is proven again'),
    one(`${name}: back <what is wrong>`, 'it is no longer delivered, and goes back with your words'),
  ];
}

export function traceSay(name) {
  return [
    one(`${name}: start`, 'the board starts its list of promises from its goal, and new work enters only under a promise you agreed'),
    one(`${name}: out`, 'the board goes on as it does now, and does not ask again'),
  ];
}

export function laterSay(name) {
  return one(`${name}: now`, 'it comes back now');
}

export function sayLine(say) {
  return say.map((x) => x.said).join(' · ');
}
