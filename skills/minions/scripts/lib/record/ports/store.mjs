// What the record of a board needs from the place it is kept in. Texts go in and come out as they are: the store
// does not know what a file of the record means. A tip names one state of the record, and only the store makes tips.
// The line is the newest tip and the writes under it, back to the first one.
//
// make({ from, changes, lines }) -> the tip of a write made on the tip from, which moves nothing: the record reads as before.
//                           changes is a Map from path to text, null for a file that goes. lines holds
//                           { id, person, machine, at, act, words } for each act. null when the store holds no tip from.
// move(from, to)         -> 'moved' when from was the newest tip, and to is now; the write that made to is then there whole.
//                           Also 'moved' when to went in before: it is the newest tip, or in the line and not under from. So a
//                           write that is in is never made again, whoever moved the tip to it.
//                           'late' when from is not the newest any more or to is not held: read again and make it again.
//                           'locked' when another write holds the tip at this moment: the same move can be tried again.
//                           to may be any tip held, also an earlier one: what was above it leaves the line.
// read(tip)              -> { tip, files }: the state at that tip, the newest without one; files is a Map from path to text.
//                           A record nothing was written to has the tip null and no files.
// tip()                  -> the tip that read() gives without one, null when nothing was written, at next to no cost: who holds the state
//                           of that tip already need not read it again. It may name a damaged write, which read() then tells.
// lines(after, to)       -> the lines of the writes after that tip, all of the line without one, the oldest write first, each as
//                           it was given and with the tip of its write. The order is that of the writes, whatever at says.
//                           After a tip outside the line: from where the two part. With to, a tip held or null for none, the same
//                           of the writes that to stands on and its own, in place of the line.
// versions(path, most, to) -> the writes of the line that changed that path, the newest first and no more than most, all of them
//                           without it: { tip, text, lines }, with text null where the file went, and { tip, damaged: true, lines }
//                           where the file stands and its text cannot be read. With to, a tip held or null for none, the same of
//                           that write and those it stands on, in place of the line: so how a file stood at a commit is the first
//                           of its versions there. null for a to that is not held.
// texts(places)          -> the text of each { tip, path } at that tip, in their order, null for one that is not there or cannot be read and for a tip that is not
//                           held: many at the cost of one.
// changedBetween(a, b)   -> the paths whose text differs between two tips, those that came and those that went among them.
// sweep()                -> takes away what belongs to nobody alive: a lock older than the age it is given for locks, and a write
//                           outside the line that was made, and left the line, longer ago than the age it is given for writes. A
//                           lock dated ahead by more than that age was left before the clock was set back, and is as old.
//
// A write outside the line, made and not moved to or taken off by a move, is held until a sweep takes it: read, lines, versions
// and changedBetween answer for its tip as for any other. For a tip that is not held they answer null.
// A record whose tip or newest write is damaged is not an empty one: read, lines, versions and sweep throw then, and change nothing.
// lines and versions also throw, with its tip and the person who made it, for a write that somebody made without the store.
export const STORE = Object.freeze(['make', 'move', 'read', 'tip', 'lines', 'versions', 'texts', 'changedBetween', 'sweep']);
