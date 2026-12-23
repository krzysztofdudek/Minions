// The tests of the tool that fail on a board whose record holds only what stands now, each with one word for the reason: area, then file, then test.
// "Record trial.mjs" holds the list both ways: a test that fails and is not here is red, and one that is here and passes has to come off.
// It is empty when the new form can take the place of the old one.
export const AREAS = {
  cards: 'cards, tags and what the plan says of them',
  machine: 'one machine\'s own and what passes between clones: sync, the hub, the engine, memory',
  form: 'the old form itself, which goes with it',
};

export const REASONS = {
  asked: 'only the way it sets its question up goes with the old form: another test asks the same on a board of the new form, and ASKED names it',
  held: 'it asks what another machine is told of a batch or a run that one machine holds, and no card says yet who holds it and where',
  gone: 'it asks for what a shared board of the new form does away with: labels of a machine, sync.push and sync.keep, merged files, a batch that another machine goes on with',
  past: 'the command answers from the past entries of the board, which the new form does not hand out',
  ended: 'it asks for a question, a rule or a text after it has ended, and nothing reads the past of one thing back yet',
  setting: 'it sets a setting that the new form does not have',
  asks: 'who asks stays with a question as it was when it was asked, and the test wants the name the lead has now',
  files: 'it writes or reads the event files, damages them or counts what lies in them',
  older: 'it reads a record of event files as an older tool left it: nothing turns one into the new form yet',
  copy: 'it runs another copy of the tool, which nobody hands the module that keeps the new form',
  memory: 'it measures memory, or counts boards held in it by their entries',
};

export const LIST = {
  cards: {
    'A rule is replaced once.test.mjs': {
      'a replacement that has run out with its tag is not named as the rule that holds now': 'ended',
      'a rule that was replaced or ended is not replaced again, by his words or in a proposal': 'ended',
      'of two proposals that wait on one rule, the first yes holds and the second is refused with what holds now and whose it is': 'ended',
    },
    'Intake line dropped cards.test.mjs': {
      'owner prints no intake line on a day when the lead has dropped no card, and none once its acts are older than a day': 'past',
      'owner prints the lead\'s intake of the last day with the count of the cards it dropped and their numbers, in one line': 'past',
    },
    'behaviour/Health let in by rule.test.mjs': {
      'health counts the cards let into work without the owner\'s accept, split by the rule that let each in': 'setting',
    },
    'behaviour/change-parts.test.mjs': {
      'all parts turn in the one write that lands the last card, a retired requirement stays in the record pointing at its change, and a revert turns every part back': 'ended',
    },
    'behaviour/Settings by the owner\'s words.test.mjs': {
      'a pace setting or the product repository is set by any caller without words, and every other key is refused without the owner\'s words with nothing recorded': 'setting',
    },
    'behaviour/cold-build.test.mjs': {
      'each build after a change compares with the board as it stood at the moment, also when the moment moves': 'past',
    },
    'behaviour/decision-reach.test.mjs': {
      'a rule without the owner\'s words is refused to the lead, a session and an agent of the board with nothing recorded, and replacing one without them only proposes the change': 'ended',
    },
    'behaviour/ended-with-nothing.test.mjs': {
      'a rule ended with nothing in its place leaves no rule in force: no brief or list of rules prints its text, and its own history shows the owner\'s words that ended it': 'ended',
    },
    'behaviour/intake-day.test.mjs': {
      'a card the lead put away and the owner then dropped himself keeps no undo: the drop is his': 'past',
      'a card the lead took and the owner then changed has no undo left to offer': 'past',
      'owner prints the lead\'s intake of the last day as one line, with the sentences he wrote under it': 'past',
      'the day line carries the sentence the lead wrote with each decision, as written, and the cards with their undo': 'past',
    },
    'behaviour/outside-question.test.mjs': {
      'an answer from outside is recorded by anyone with who gave it, and against the default it prints what must be undone': 'ended',
    },
    'behaviour/owed.test.mjs': {
      'a reference holds one open duty: a newer state replaces it, a revert or a return owes the line for going back, and a state reached again owes again': 'ended',
      'the first card of a reference that enters a column owes one duty for the reference, not repeated while it is open; it lists oldest first and only a caller closes it': 'ended',
    },
    'behaviour/owner-json.test.mjs': {
      'owner --json names the lead to tell of the answer by the title of its thread that this computer keeps, null while none is known, and another title leaves every print as it was': 'asks',
    },
    'behaviour/plan-changes.test.mjs': {
      'a card brought back or done is marked only for what changes the plan': 'past',
      'the document a worker hands in with its report is no change of the plan, and an edit after its work is': 'past',
      'the plan marks each card new, reworded, moved, state changed or dropped since the start of today, with the earlier values': 'past',
    },
    'behaviour/refs.test.mjs': {
      'show of a decision names the cards it let in, also after it is taken back': 'ended',
    },
    'behaviour/requirement.test.mjs': {
      'a requirement moves from ideas to agreed; only the owner\'s words agree it, never the session, a rule or the open intake': 'setting',
    },
    'behaviour/tag-parents.test.mjs': {
      'a tag is given a parent, moved to another and taken out of the tree by the console or with the words of the owner; from anyone else nothing is recorded': 'past',
    },
    'behaviour/tag-window.test.mjs': {
      'tag with a window records it with his words, none clears it, and without his words it is refused': 'past',
    },
    'behaviour/today.test.mjs': {
      'One command prints each card and requirement that is new, reworded, moved, put away or dropped since the start of today, with the earlier value of a changed field. A card going into work or landing is no such change. The command records nothing.': 'past',
      'today lists a requirement whose text a travelling change turned or a revert turned back, and one the change retired': 'past',
    },
    'behaviour/views.test.mjs': {
      'series: progress counts, parking hides cards from Ready and proposals, an agent cannot close a declared series': 'past',
    },
    'behaviour/withdraw-standing.test.mjs': {
      'a question to the lead is withdrawn at the next round once every card it holds is done, dropped or landed': 'ended',
    },
    'board-kept.test.mjs': {
      'init, bulk add, acceptance by each rule and intake, add --done': 'setting',
    },
    'card-tick-question-withdrawn.test.mjs': {
      'a tick asked as a question about one card leaves the owner\'s list once he ticks each of the card\'s criteria of his by its number, and the refused answer promises no return': 'ended',
    },
    'cold-build-kept.test.mjs': {
      'a later build of the board state takes its owner\'s last look from the build before and folds it no second time': 'past',
    },
    'decision-reach-kept.test.mjs': {
      'a batch records the rulings and defaults it was built under; an answer against a default or an overturn holds the batches not yet out and lists those out': 'ended',
      'agents\' rulings are in no digest; list decisions and the page keep them, and the owner overturns one in one move; briefs stop carrying it': 'ended',
    },
    'gate-proof-kept.test.mjs': {
      'requirements counts the cards worked with no requirement behind them': 'setting',
      'the gate is ready with work landed with no requirement behind it on the board, and prints a line for it': 'setting',
    },
    'give-back.test.mjs': {
      'the agent that filed an owner\'s task hands it back while nobody has taken it: it waits for the owner as a matter, and his daily line says so': 'past',
    },
    'matter-kept.test.mjs': {
      'product work that went in without the owner\'s words becomes a matter only with them': 'setting',
    },
    'once-rulings.test.mjs': {
      'a ruling that answers a question stands under the card the question holds, and stays there once overturned': 'ended',
      'an answer with no scope reaches the card the question holds: it sits under the card\'s decisions, and Overturn keeps it there': 'ended',
    },
    'owner-table-kept.test.mjs': {
      'the console does each console act without his words, recorded as acts of the lead, and each act of the table of his is refused without them': 'setting',
    },
    'programs/rules-of-a-role.test.mjs': {
      'list decisions keeps a rule of a card only while that card is open': 'ended',
    },
    'programs/stop-hold.test.mjs': {
      'A worker\'s stuck report, also a second one on another question, reaches the lead thread and puts no question to the owner': 'ended',
      'after the owner accepts the proof the card lands, and no worker asks about it again': 'ended',
    },
    'tag-branch-kept.test.mjs': {
      'closing a branch lists its rules; they reach no brief afterwards, and one moved to an area still does': 'ended',
    },
    'withdraw-console.test.mjs': {
      'a withdrawal stays when the card it held is dropped and reopened': 'ended',
      'the console withdraws an open question to the owner with his words and a reason: it leaves his list, frees the card it held, and an answer is refused': 'ended',
    },
    'withdraw-standing-kept.test.mjs': {
      'the engine withdraws by itself a question it put to the owner that holds no card, and says it asks the owner nothing; a question the owner asked himself stays': 'ended',
    },
    'withdrawn-question.test.mjs': {
      'a question about one card that holds nothing leaves the owner\'s list when he ticks that card, and says why': 'ended',
      'a question whose only card is dropped leaves the owner\'s list with its reason, comes back when the card is reopened, and a question that holds another open card stays': 'ended',
    },
  },
  machine: {
    'behaviour/Keys of the people of a board.test.mjs': {
      'a shared board kept as entries sends its list only where pushing is allowed, and a key ends there with the newest entry': 'gone',
    },
    'day-memory.test.mjs': {
      'the engine and the hub, run through a day\'s worth of work on a test board, stay under a set memory ceiling': 'memory',
    },
    'hub-restart-load.test.mjs': {
      'hub: a new hub whose code does not load is reported, and the same address serves again once the code loads': 'copy',
      'hub: with reported batches always waiting to land, a hub whose code changed restarts after the landing it is in, lands the rest on the new code, and no agent is stopped or started twice': 'copy',
    },
    'hub-restart-lock.test.mjs': {
      'hub: a hub whose code changed does not restart while a landing holds its lock, and restarts once it ends': 'copy',
    },
    'hub-restart.test.mjs': {
      'hub: a stop ends the first hub process too, when the stopped hub ends with exit code 1 as Windows ends a killed process': 'copy',
      'hub: when its code changes on disk, the hub restarts on it between rounds, serves on the same port and drives its boards again': 'copy',
    },
    'landing-memory.test.mjs': {
      'the landing lane holds no board while it lands batches together': 'memory',
      'while its checks and probes run, a landing holds neither the board nor its read of the record': 'memory',
      'while the failing test a defect card names runs, a landing holds neither the board nor its read of the record': 'memory',
      'while the result that showed a finding runs, a landing holds neither the board nor its read of the record': 'memory',
    },
    'programs/Words over a defect outlast its number.test.mjs': {
      'words over an open defect still hold after the shared board gives the defect its number': 'gone',
    },
    'programs/copies.test.mjs': {
      'while an engine runs, a write from a copy of minions whose code differs is refused with the engine\'s tool, also at the same version; a copy of the same code and every read pass': 'copy',
      'with no engine running, a write from a copy whose code differs from the last writer\'s is recorded with one warning naming both copies; reads say nothing': 'copy',
    },
    'programs/hub-stop.test.mjs': {
      'hub --stop of a hub that restarted on new code returns only once the process that ran the restart is gone too': 'copy',
      'hub --stop right after the hub restarted on new code waits for the engine of a board the hub had let go before': 'copy',
    },
    'programs/lead-message.test.mjs': {
      'a message on its way to a lead while the hub starts again on new code arrives, and is not sent again': 'copy',
    },
    'programs/log-elsewhere.test.mjs': {
      'on another machine show of the card names the machine that holds the log and the day it goes': 'held',
    },
    'sync-files.test.mjs': {
      'pictures travel with sync and a run log stays on the machine that made it: the other clone shows the picture and no log, also when both clones attached a picture of one name to one card': 'held',
    },
  },
  form: {
    'Folding a long record.test.mjs': {
      'reading a long record works out the order of the requirement tree at most once for each event that changes the tree, and builds the same state': 'files',
    },
    'One reader of a long record.test.mjs': {
      'a board that takes in what comes in parts, and is asked between them, is the board read whole, also when another clone\'s entry belongs before the last': 'files',
      'a hub reads each entry of a board of 100,000 once, when it starts or after it is written, however many things ask about the board, and a look at a board with nothing new reads nothing': 'files',
      'the hub answers while it reads a board of 100,000 entries for the first time': 'files',
    },
    'Reading a large board.test.mjs': {
      'on a generated board of 8,000 things and 25,000 acts each command that only reads answers within 5 seconds': 'files',
    },
    'behaviour/Board on files.test.mjs': {
      'a long record cut anywhere, written down and gone on from gives the board that was never written down': 'files',
    },
    'behaviour/Work of one machine.test.mjs': {
      'a board planted with thousands of acts is looked at through the acts its commands made and the things those name, and a fault in one of them is found': 'files',
    },
    'behaviour/say.test.mjs': {
      'say ends in one line of JSON also when the record cannot be written, with nothing recorded': 'files',
    },
    'behaviour/tag-parents.test.mjs': {
      'two copies of the record that each set one half of a loop merge into a tree: the later half is not taken and its history says so': 'asked',
    },
    'cold-build-kept.test.mjs': {
      'damaged lines stay right while the record grows, and after a file is mended or replaced': 'files',
    },
    'events-read-once.test.mjs': {
      'a process that read the record sees what is appended after, a line only once it is whole, and a file rewritten or removed as it is now': 'files',
      'the boards a process folds from the record it keeps are equal, and folding one leaves the record as it was read': 'files',
    },
    'hub-stands.test.mjs': {
      'an engine\'s claim of a shared board fills only a record that names no machine, and never outranks the owner\'s words': 'files',
    },
    'jarl-gone.test.mjs': {
      'help lists no import of a Jarl loop and no series command, and an old record that brought a loop over loads clean': 'older',
    },
    'old-record.test.mjs': {
      'a record written before card links, consideration and documents keeps its target in a folder that is no repository, and shows no line about a missing repository or a rule cost': 'older',
      'a record written before card links, consideration and documents reads as before': 'older',
      'a record written before card links, consideration and documents shows no record line in a folder that is no repository': 'older',
      'a requirement whose agreement was taken back waits for the yes of the owner, and one he agreed after that reads agreed by him': 'older',
    },
    'programs/Two clones open one card.test.mjs': {
      'a batch opened on the card that the sync then drops as the later one does not land, and next shows the command that cancels it': 'gone',
      'two clones whose engines open a card for the same criteria before either has heard of the other hold one card after their sync': 'asked',
    },
    'programs/engine-agents-next.test.mjs': {
      'engine: cancelling a batch leaves a worker that another machine started running, and says where it still runs': 'gone',
    },
    'programs/say with no room, no push or a last try.test.mjs': {
      'an answer that goes in with the last of the tries is told as done, or as uncertain when the remote cannot be asked, and as not sent only when others were first every time': 'asked',
    },
    'programs/waits.test.mjs': {
      'a card in two open batches shows in health with how long and the cancel as its move; it goes to the lead once': 'gone',
    },
    'remote-kept.test.mjs': {
      'remote: the events a test reads skip a line that is still being written, and count it once it is whole': 'files',
    },
    'review-record.test.mjs': {
      'an append after a half-written last line keeps the new event readable': 'files',
    },
    'rules-kept.test.mjs': {
      'a damaged line of the shared copy counts once, also when this clone holds the same one': 'files',
      'a damaged line shows in health, next and the owner\'s list, and a whole record shows none': 'files',
      'doctor names a damaged line of an event file, and the fold goes on without it': 'files',
    },
    'session-start-long-record.test.mjs': {
      'When the page cannot be brought up to date in that time, the start prints the last page kept, with the time it is from and how many events came after it': 'files',
      'on a generated board of 100,000 events the session start prints its page within 2 seconds': 'files',
    },
    'standing-probe-gone.test.mjs': {
      'help lists no standing probe command, the settings are gone, and an old record with probes loads clean': 'older',
    },
    'stop-other-machine.test.mjs': {
      'stop: an agent another machine started is neither stopped nor signalled here, the stop says where it runs, and a worker started for the same card leaves it alone': 'gone',
    },
    'store.test.mjs': {
      'event files with CRLF endings are read and appended to; unknown events and fields are ignored': 'files',
      'two writers each open a review: the one that does not number takes a label, their probe folders differ and both probes stay intact after the records meet': 'gone',
      'two writers: event files merge, a number given twice while the board changed the clone that drives it, as a tool from before the hand-over of numbering wrote it, is reported and renumbered, references resolve': 'asked',
    },
    'sync-files.test.mjs': {
      'a board whose events git tracked keeps every clone\'s events when they stop being tracked: a new clone reads them all after its first sync': 'gone',
      'a card added on a clone that does not drive answers with its label, and its state is asked for by that label': 'gone',
      'a shared record whose events git still tracks is told how to stop tracking them': 'gone',
      'the line drops the pictures of finished cards once they are older than sync.keep, and keeps what is still live': 'gone',
    },
    'sync-labels.test.mjs': {
      'a duty owed on a clone that does not drive the board takes a label until the driving clone numbers it, and is closed by either': 'asked',
      'a worker on a clone that does not drive the board reports and shows its card by the label its brief gives, and its report finishes the card': 'asked',
      'an agent started on a clone that does not number the board yet keeps its log and its end under its label after the number comes': 'gone',
      'only the clone that drives a shared board gives card numbers: another files under its machine and a sequence, the label stays valid after the number comes, and no number given ever changes': 'gone',
      'the move for waiting ideas on a clone that does not drive names a labelled card by its label': 'gone',
      'two batches opened on one card in two clones show as a conflict to settle on both, which clears when one of them is cancelled': 'gone',
      'two clones on one machine that do not drive the board file their labels from ranges of their own, so a label never names two cards': 'asked',
      'what a clone that does not drive the board opens takes a label until the driving clone numbers it, so sync never renumbers anything already shown': 'asked',
      'when the machine that drove a shared board never syncs again, the session that leads it takes the numbering over on the new one: its labels get numbers there and later cards are numbered at once': 'gone',
    },
    'sync-land.test.mjs': {
      'a batch whose checkout the platform made on another machine names that machine when it is not landed here': 'held',
      'a batch worked in place on another machine stays that machine\'s to land, though this machine keeps its own checkout at the same path': 'held',
      'a reported batch whose checkout is on another machine is not offered to land here, and land says where it lands instead of calling its work gone': 'held',
      'two batches on one card that never saw each other stay a conflict after one of them landed: the other is held, not landed again': 'gone',
      'with deliver pr the driving clone lands a merged pull request of a batch another clone opened, also one it has to check again; that clone removes the checkout and branch of each at its next sync unless they hold work': 'held',
    },
    'sync.test.mjs': {
      'another session that stashes its own work rolls the clone\'s event file back: the board keeps every event, new events take fresh ids, and sync goes on': 'asked',
      'sync carries the record on a line of its own and never touches the working copy: committed and fetched always, pushed only with the owner\'s words, pushed again when another clone pushed first': 'asked',
      'sync pushes nothing through a repository that holds no commit of the record folder, as a code repository the board lands in, and goes on once a workspace commits it': 'asked',
      'two clones that wrote one file differently stop the sync loudly with the file named; the digests and the page say the record stands unsynced and since when': 'asked',
    },
    'tag-criteria-kept.test.mjs': {
      'declared, closed and put-away series of an older record read as tags in list tags, show and gate': 'older',
    },
    'tag-parents-kept.test.mjs': {
      'a record written by 0.3.0, with no parents, reads as 0.3.0 printed it': 'older',
    },
    'topic-board.test.mjs': {
      'a record in a folder under a repository\'s top works whole: add, dispatch, report, land and review, each card in its own repository': 'files',
      'a shared record in a topic folder is committed and pulled between two clones while one of them works': 'asked',
    },
  },
};

// where the question of each test under the word asked stands now: its file, its name, and the file and the name of the test that asks it on the new form
export const ASKED = {
  'behaviour/tag-parents.test.mjs': {
    'two copies of the record that each set one half of a loop merge into a tree: the later half is not taken and its history says so': ['behaviour/Acts that waited and meet others.test.mjs', 'of the acts that one machine makes without the remote, each that the board does not take after what the other machine wrote is set aside with who was first and named by next, and every other stands, whichever of the two was first'],
  },
  'programs/Two clones open one card.test.mjs': {
    'two clones whose engines open a card for the same criteria before either has heard of the other hold one card after their sync': ['programs/Engines of a shared board.test.mjs', 'two machines whose engines open a card for one criterion at the same moment hold one card, and the second engine says who filed it'],
  },
  'programs/say with no room, no push or a last try.test.mjs': {
    'an answer that goes in with the last of the tries is told as done, or as uncertain when the remote cannot be asked, and as not sent only when others were first every time': ['behaviour/shared-record-acts.test.mjs', 'shared act: when other machines always come first the act gives up after two minutes, says so and has written nothing'],
  },
  'store.test.mjs': {
    'two writers: event files merge, a number given twice while the board changed the clone that drives it, as a tool from before the hand-over of numbering wrote it, is reported and renumbered, references resolve': ['behaviour/Shared board beside other work.test.mjs', 'a number names one thing on every machine: a matter, a question, a rule and a duty that two machines write have numbers of their own, also when one of them waited, what names them follows, and either machine closes a duty'],
  },
  'sync-labels.test.mjs': {
    'a duty owed on a clone that does not drive the board takes a label until the driving clone numbers it, and is closed by either': ['behaviour/Shared board beside other work.test.mjs', 'a number names one thing on every machine: a matter, a question, a rule and a duty that two machines write have numbers of their own, also when one of them waited, what names them follows, and either machine closes a duty'],
    'two clones on one machine that do not drive the board file their labels from ranges of their own, so a label never names two cards': ['behaviour/Shared board beside other work.test.mjs', 'a number names one thing on every machine: a matter, a question, a rule and a duty that two machines write have numbers of their own, also when one of them waited, what names them follows, and either machine closes a duty'],
    'what a clone that does not drive the board opens takes a label until the driving clone numbers it, so sync never renumbers anything already shown': ['behaviour/Shared board beside other work.test.mjs', 'a number names one thing on every machine: a matter, a question, a rule and a duty that two machines write have numbers of their own, also when one of them waited, what names them follows, and either machine closes a duty'],
    'a worker on a clone that does not drive the board reports and shows its card by the label its brief gives, and its report finishes the card': ['behaviour/Shared board beside other work.test.mjs', 'while one machine works a card of a board in a topic folder to its landing and another finishes a matter by its report, each sees what the other did'],
  },
  'topic-board.test.mjs': {
    'a shared record in a topic folder is committed and pulled between two clones while one of them works': ['behaviour/Shared board beside other work.test.mjs', 'while one machine works a card of a board in a topic folder to its landing and another finishes a matter by its report, each sees what the other did'],
  },
  'sync.test.mjs': {
    'another session that stashes its own work rolls the clone\'s event file back: the board keeps every event, new events take fresh ids, and sync goes on': ['behaviour/Shared board beside other work.test.mjs', 'no act and no look of a shared board touches the files, the index or the branch of the repository around it, and what was written stands when another session stashes its work there'],
    'sync carries the record on a line of its own and never touches the working copy: committed and fetched always, pushed only with the owner\'s words, pushed again when another clone pushed first': ['behaviour/Shared board beside other work.test.mjs', 'no act and no look of a shared board touches the files, the index or the branch of the repository around it, and what was written stands when another session stashes its work there'],
    'sync pushes nothing through a repository that holds no commit of the record folder, as a code repository the board lands in, and goes on once a workspace commits it': ['behaviour/Shared board beside other work.test.mjs', 'a shared board sends nothing more through a repository from the moment it works on that repository, and next says why'],
    'two clones that wrote one file differently stop the sync loudly with the file named; the digests and the page say the record stands unsynced and since when': ['behaviour/Acts of a shared board.test.mjs', 'a sync that git cannot carry out says what git said, and the board stands unsynced until one goes through'],
  },
};
