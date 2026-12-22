// What the record of a board needs from the place it is kept in. Texts go in and come out as they are: the store
// does not know what a file of the record means. A tip names one state of the record, and only the store makes tips.
//
// read(tip)              -> { tip, files }: the state at that tip, the newest without one; files is a Map from path to text.
//                           A record nothing was written to has the tip null and no files.
// write({ from, changes, lines })
//                        -> { written: true, tip }, or { written: false } when from is no longer the newest tip: then nothing
//                           is changed, and the caller reads again. changes is a Map from path to text, null for a file that
//                           goes; all of them are made or none. lines holds { id, person, machine, at, act, words } for each act.
// lines(after)           -> the lines of the writes after that tip, all of them without one, the oldest write first, each as it
//                           was given and with the tip its write made. The order is that of the writes, whatever at says.
// lastVersion(path)      -> { text, lines } of a file that is gone: its last text and the lines of the write that took it away;
//                           null for a file that stands or never was.
// changedBetween(a, b)   -> the paths whose text differs between two tips, those that came and those that went among them.
// sweep()                -> takes away what writes that were killed left lying.
export const STORE = Object.freeze(['read', 'write', 'lines', 'lastVersion', 'changedBetween', 'sweep']);
