// What the record of a shared board needs from the place all its machines meet in. The place holds one line of writes, and a tip
// names the same write there and in the store of every machine. A remote stands beside the store of its machine: what it brings
// is held in that store, and what it hands over it takes from there. The store's own newest tip is moved by the store alone.
// A remote remembers for its machine the newest tip it has seen there: one it brought, or one it handed over that was taken.
//
// bring()            -> { answer: 'brought', tip }: the newest tip there, null while nothing was ever written there. The store now
//                       holds that tip and all under it, at least as long as a write made at this moment, however long ago another
//                       machine made it.
//                       { answer: 'moved', tip, known }: known, the newest tip this machine has seen there, is not in the line
//                       there any more: somebody moved the line back, wrote it anew or took it away, and then tip is null. Every
//                       bring answers so until known is in the line there again.
//                       { answer: 'foreign', write, by }: write, the oldest of those new to this machine that holds no line of an act,
//                       was made by hand, by the person by. Every bring answers so until it is gone from the line there, and what
//                       was seen counts as never seen, so taking it off the line again is no moving back.
//                       { answer: 'locked' }: this machine could not remember what it saw, because another of its commands was
//                       remembering at this moment or was killed in it. The same bring can be tried again.
//                       { answer: 'away', words }: the place was not reached, would not be read or gave no answer in time, for
//                       the reason in these words, and nothing was brought.
// handOver(from, to) -> hands over the writes after from up to to, all of them or none. They are taken only when from is still the
//                       newest tip there, null for a place with nothing in it, also when to would only add to an older tip that is
//                       the newest there now. null, with nothing sent, when the store does not hold both tips or to was not made
//                       on from. The answers:
//   'taken'             to is the newest tip there now.
//   'late'              from is not the newest tip there, and nothing went in: bring what is new and make the write again.
//   'refused', words    the host itself said no, in these words, and from was still the newest tip there right after. It says so also
//                       while another machine's writes are just going in, so one no is not yet its last word.
//   'away', words       the host was not reached or broke off before the writes were sent, for the reason in these words, and nothing
//                       went in.
//   'unanswered'        the writes were sent and no answer came in time, or this machine could not remember that they were taken:
//                       they are there, or not, or still on their way. The next
//                       bring tells: when the ids of their lines stand in the line it brought, they went in; when they do not and
//                       from is not the newest tip there any more, they never will. The same writes can be handed over again:
//                       they never go in twice, and are 'late' when they are there already.
//
// 'late' and 'refused' are told apart by the tip there, never by the words, which differ between hosts for one and the same fact.
// Each answer comes as { answer }, with words beside 'refused' and 'away': what the host or the program that asked it said, never
// empty, for a person to read. How long is in time is given to a remote when it is made.
export const REMOTE = Object.freeze(['bring', 'handOver']);
