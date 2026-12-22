// What the record of a shared board needs from the place all its machines meet in. The place holds one line of writes, and a tip
// names the same write there and in the store of every machine. A remote stands beside the store of its machine: what it brings
// is held in that store, and what it hands over it takes from there. The store's own newest tip is moved by the store alone.
//
// bring()            -> { answer: 'brought', tip }: the newest tip there, null while nothing was written there. The store now holds
//                       that tip and all under it, as a write made at this moment, however long ago another machine made it.
//                       { answer: 'away' }: the place was not reached or gave no answer in time, and nothing was brought.
// handOver(from, to) -> hands over the writes after from up to to, all of them or none. They are taken only when from is still the
//                       newest tip there, null for a place with nothing in it. null, with nothing sent, when the store does not
//                       hold both tips or to was not made on from. The answers:
//   'taken'             to is the newest tip there now.
//   'late'              somebody was first, and nothing went in: bring what is new and make the write again.
//   'refused', words    from is still the newest tip there, and the host said no for a reason of its own, in these words.
//   'away'              the place was not reached, and nothing went in.
//   'unanswered'        the writes were sent and no answer came in time: they are there, or not, or still on their way. The next
//                       bring tells: when the ids of their lines stand in the line it brought, they went in. The same writes can be
//                       handed over again: they never go in twice, and are 'late' when they are there already.
//
// 'late' and 'refused' are told apart by the tip there, never by the words, which differ between hosts for one and the same fact.
// Each answer comes as { answer }, with words beside 'refused'. How long is in time is given to a remote when it is made.
export const REMOTE = Object.freeze(['bring', 'handOver']);
