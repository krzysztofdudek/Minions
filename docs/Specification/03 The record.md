## 3. The record

### 3.1 Files

```
.minions/
  .gitignore            local mode: "*"      shared mode: "local/" and "/events/"
  loop                  shared mode only: the board's loop id, which names its record line (7.12)
  events/<writer>.jsonl append-only event log of one clone
  probes/<folder>/      probe files; a review's folder is V<n>-<writer> (6.4)
  local/                never committed
    writer              this clone's writer id (8 lowercase base36 chars, random)
    lock/               directory lock for appends
    runs/<R>.log        full output of each run
    agents/<A>.log      output of each agent the engine started
    exhibits/<card>/    files shown to the owner
    inbox/<label>.json  where an agent writes its report or verdict before it hands it in
    repos.json          { "<name>": "<absolute path>" } for repositories other than the record's own
    server.json         { "pid", "port", "url", "started" } while a server runs
    sync.json           { "at", "since", "why", "file" }: the last sync of a shared record; "since" while it stands unsynced (7.12)
    shared/events/      the other clones' event files, as sync took them from the record's line (7.12)
    engine.round.json   { "at", "busy", "gap" }: when the engine last made a round and the last gap in its rounds (11.4)
```

`init` creates the directory in **shared** mode when `--shared` is given, or when its folder is in a git repository that has a remote and `--local` is not given; otherwise in **local** mode (out of git).
`share` (owner only) turns a local record into a shared one in place: it appends a `share` event, writes `.gitignore` and `loop`, and keeps every event and number.
The mode is read back from `.gitignore`.
A shared record's folder is committed without `events/`: the record line carries every event file (7.12).
A clone that holds the folder and no event yet has not synced; every command but `sync` refuses there with `this clone has not synced the record yet`, and nothing is recorded.
A repository may hold several records in different directories; each is its own loop.

### 3.2 Events

One JSON object per line.
Common fields:

| Field | Meaning |
|---|---|
| `id` | `"<writer>.<seq>"`, unique; `seq` counts from 1 per writer |
| `n` | logical clock: 1 + the highest `n` in any event file at the time of writing |
| `at` | UTC time, ISO 8601, seconds precision |
| `by` | who acted: `owner`, `lead`, `engine`, a worker name, a reviewer name |
| `via` | only for `by: "owner"`: who relayed it (`board`, `lead`, a name) |
| `words` | only for `by: "owner"`: the owner's exact words |
| `do` | event type |

The state of the board is the fold of all events of all files in `events/`, ordered by (`n`, `id`).
Nothing else is state.
Unknown event types and unknown fields are ignored by the fold, so a newer writer never breaks an older reader.

Appends take the directory lock `local/lock` (mkdir; retry with backoff up to 10 s; a lock older than 60 s is stale, and so is one whose process is gone (a process killed while it wrote, as Windows does when `serve --stop` ends a server or its engine) or one that names no owner for more than 10 s; a stale lock is taken over by renaming it away, so two takers cannot both win; a taker never removes a lock it did not make, and one that finds it moved a fresh lock puts it back or gives up).
The owner line goes into the lock whole (written aside, then renamed into it).
The landing lock, the engine lock and the lock of an `exclusive` check are stale when their process is gone, and also when they name no owner for more than 10 s: a process stopped between making the lock and naming itself left it, and nobody holds it.
The append computes `n` and `seq` under the lock.
When a file's last byte is not a line end, the append writes one first.
A line that does not parse is skipped by the fold and named by `doctor`; it never stops a command.

### 3.3 Entities and numbers

Every entity is identified inside events by the `id` of the event that created it.
People and agents use short labels: cards `12`, batches `B3`, runs `R7`, probes `P4`, reviews `V2`, decisions `D4`, questions `Q1`, agents `A9`, lead calls `L2`, duties owed outside `O3`, prunings `X1`.

The creating event carries the proposed number (`no`): the highest number of that kind in the fold plus one.
The CLI resolves labels to event ids when it writes, so events never reference labels.

Two clones can propose the same number.
The fold keeps the number for the entity that comes first in fold order and marks the other as a duplicate.
While a duplicate exists every command prints one warning line, a label resolves to the first entity, and `minions renumber` appends `renumber` events that give each later entity the next free number.

Numbers on a shared record (3.1), of cards and of every other numbered kind, come from one clone only, the one that drives the board: the writer of the last `engine` event that names a machine, else the writer of `init`.
When the board moves to another clone, the clone that numbered so far hands the numbering over at its next sync (`numbers.hand`); until then the new one files labels.
When that clone will not sync again, the owner takes the numbering on the new one with `minions renumber --take --words "…"` (`numbers.take`, with the machine): from then on that clone numbers, and gives its waiting labels their numbers at once.
A number the old clone gave before it saw the take can then meet one given by the new clone; the board shows it as a duplicate.
Any other clone files a card under a label of its own, its machine's name and a sequence (`gaia-3`: the name in lower case, every run of other characters one `-`, `m-` in front when it does not start with a letter).
That label is the card's `no` in `card.add`.
It files every other numbered kind the same way, with the kind's letter in lower case before the sequence: a batch `gaia-b1`, a review `gaia-v1`, a question `gaia-q1`, a decision `gaia-d1`, a run `gaia-r1`, a probe `gaia-p1`, an agent `gaia-a1`, a lead call `gaia-l1`, a duty `gaia-o1`, a pruning `gaia-x1`.
Such a label is shown with the kind's letter in front, as a number is (`Bgaia-b1`), and read with or without that letter.
It is the `no` of the creating event.
The branch, the worker's or reviewer's name, the report or verdict file and the files of a run or an agent on that machine are named by it, and keep that name after the number comes.
The driving clone gives each such thing the next free number of its kind with a `number` event (`target`, `no`) the next time it syncs or the engine makes a round; the label stays a valid alias for ever, and a thing that has a number never gets another.
Two clones of one machine file from ranges of their own: at its first sync, a clone that does not number writes a `clone` event with its machine, and the clones of one machine are counted in the order of those events.
The first files `gaia-1`, `gaia-2`, …, the second from `gaia-1001`, the third from `gaia-2001`, so two clones that have not synced since they joined never give one label twice.
A clone whose `clone` event has not travelled yet files after the ones it knows.
Wherever a card is named, by a person or in a report, an exhibit, a reviewer's finding, a link to a card of another board (`<board>#gaia-3`) or the board page, its label works as its number does; a tag that looks like a label (`phase-2`) stays a tag while no card carries that label.
A card that a report returned to Ready (missing, or stuck in a record written before a stuck card waited in its batch) and that a new batch then takes leaves the batch it came from while that batch is open: the new batch's `prior` names the old one, so the two are not a conflict, and waiting until the old batch lands or is cancelled would hold an answered card behind the other cards of that batch.
The old batch no longer lists the card: `show <B>` prints `left: card 12 went to B4 at <time>` under its cards and the board state carries it under `left`, its worker's brief has a section `Cards that left this batch` that names the card, where it went and, while they are on the branch, its commits with the `git revert` that takes them out, its report ignores the card (`card 12 not in B3: ignored`) and skips an exhibit of it, and its landing does not carry the card's work (7.7).
Two batches opened on one card, in two clones that had not seen each other, are a conflict to settle: `batch.open` keeps, for each card, the batch the opener knew the card in (`prior`), and two batches neither of which knew the other stay a conflict while one of them is open, also when the other landed before the records met.
The card follows the first, or the one that landed.
`next` shows `card 12 is in B3 and B4 at once, opened in two places: neither lands until one is cancelled → minions cancel B4 --why "…"`, or, when one landed, `…: B3 brought it to the target already, so B4 cannot land: cancel it`.
Landing the open one is refused and its report ends `B4 reported, held: …`; cancelling it settles the conflict.

### 3.4 Event types

Payload fields beyond the common ones.
Fields named `card`, `batch`, `review` and the like hold event ids.

| `do` | Payload |
|---|---|
| `init` | `goal`, `target`, `mode` (`local`/`shared`), `loop` (6 lowercase base36 chars, random: the loop's id in branch and worktree names), `commit` (HEAD of the repository at that moment), `standing` (`true` on a record started by a version that shows where its record is kept; absent on older records, which show no such line) |
| `share` | `loop` (owner only): from here the record is shared, with this loop; the writer that started the board goes on numbering |
| `goal` | `goal` (owner only) |
| `tag` | `tag`, `title`, `criteria[]`, `state` (`open`, `closed`, `parked`), `why`, `declare` (a tag is given a title or criteria, closed, reopened, put away or brought back, 6.5), `parent` (the tag it is put under, or null when it is taken out of the tree; absent when the event does not touch its parent, and on older records, read as no parent), `window` (`HH:MM-HH:MM`, the hours in which work on every card under the tag may start, or null when it is cleared; absent when the event does not touch it). A record written by an earlier version holds this event under the name `series`, with the same fields |
| `card.add` | `no`, `title`, `why`, `plain`, `criteria[]` (`{text, by, check?}`), `class`, `difficulty`, `kind`, `area`, `tags[]`, `after[]`, `caused_by[]`, `from`, `from_cards[]` (the cards it came from), `related[]` (cards linked with no direction), `far_from[]`, `far_related[]` (the same two links to a card of another board: `board` (its id), `name` (its folder), `no`; absent on older records, read as none), `repo`, `rank`, `priority` (a whole number from 1, or `0` for the fix the tool files for a red check; absent when the card has none), `window` (`HH:MM-HH:MM`: the hours of the day, in the local time of the machine whose engine runs the board, in which work on the card may start; the first time is inside, the second outside, and a first later than the second crosses midnight; absent when it has none, and `null` in an edit's `set` clears it), `doc` (the card's document, markdown), `refs[]` (`"<system>:<key>"`, 6.7; absent on older records, read as none), `remark` (`{batch, url}`: the remark on a batch's pull request the card came from, 7.7.1 item 12), `out` (the one of `refs` the card goes out under, 6.7; absent on older records), `for` (`owner`), `needs[]`, `result` (`show`, `record`; absent is `merge`), `on` (the branch a record is made from), `origin{}` (a card taken from another board, 7.10: `board`, `name`, `card` (its id there), `no`, `linked[]`, `without[]`), `imported` (where a card brought over from a Jarl loop came from, 7.11), `source` (what the loop said about that issue then, 7.11; absent on older records), `in_change` (the change a new requirement is a part of: it is agreed by the yes on that change, never at filing, 6.1; absent on older records) |
| `card.edit` | `card`, `set{}` (any `card.add` field), `change` (the change above this edit applies, 6.1), `keeps` (`true` when the session applied it as altering nothing the owner gets: the requirement stays agreed under the new text), `follows` (`{card, no, was, title}`: the card names that requirement, renamed from `was` to `title`, by its title, and `set` holds its texts that name it by the new one; its agreed text, the text cards were built to and its waiting changes follow the same words, and nothing about it turns changed, built to the earlier text or stale, 6.1) |
| `card.accept` | `cards[]`, `note` (the lead's or the owner's words for taking them, absent when none), `session` (`true` when the session agrees a requirement in a branch set to decide, 7.3), `unshown` (`true` when the lead takes a defect that no command shows into work), `line` (the lead's one sentence for the day line, 10.2; absent when the act is not the lead's intake) |
| `card.consider` | `cards[]`, `note`, `back` (`true` takes the cards out of consideration) |
| `card.mark` | `cards[]`, `state` (`dropped`, `deferred`, `open`), `why`, `line` (the lead's one sentence for the day line, 10.2; absent when the act is not the lead's intake), `settle` (`{change, way, set}`: the owner dropped a card of a change partly landed and his words chose `narrow`, with the text as it reads with what landed in `set`, or `revert`, 6.1) |
| `card.rank` | `card`, `rank` |
| `card.priority` | `card`, `priority` (a whole number from 1, or `null` when cleared), `rank` (the card's place, at the back of the cards that share the number) |
| `card.done` | `cards[]`, `note` (declared done, for work with no commits); it also ends a card's carrying |
| `card.home` | `card`, `home` (the requirement of the tree it is placed under, or `null` when the decision model read it as fitting no branch), `hand` (`true` when someone set it by hand), `p` (the decision model's probability), `sift` (the `sift` event of that answer) (6.1, 4.2) |
| `card.carry` | `card`, `carrier` (the thread or agent that carries it outside a batch), `progress` (the absolute path of its progress file), `off` (`true` ends the carrying), `why` (with `off`) (7.8) |
| `card.changelog` | `card`, `entry` (`{group, line}`, or null: the card carries no line; 7.2) |
| `release` | `version`, `date`, `cards[]` (whose lines it wrote), `batch` (the batch whose checkout it was written in), `repo`, `description` (the path of the product's description it wrote, when it wrote one) (7.2) |
| `card.see` | `cards[]`, `note` (someone other than the author accepts the `see` criteria) |
| `card.return` | `card`, `why` (the owner says "not this": the card goes back to Ready with his words) |
| `tick` | `card` or `tag`, `index` (criterion index, or null for all `owner` criteria). A record written by an earlier version names the tag in the field `series` |
| `later` | `items[]` (what is put off: `q:<question id>`, `merge:<batch id>`, `task:<card id>`), `until` (`{day}`, `{card}` or `{tag}`), 7.3 |
| `exhibit` | `card`, `file` (path under `local/exhibits/`), `caption`, `batch`; for one taken from another board `board` (its id) and `sha` (sha256 of the file) (7.10) |
| `card.sent` | `cards[]`, `file` (the name of the handover file), `back` (this board takes the cards back): the cards were sent to another board and are held here (7.10) |
| `card.origin` | `card`, `origin{board, name, card, no}`: another board sent back a card this board had given it (7.10) |
| `card.source` | `card`, `source`: what the Jarl loop says about the card's issue as of this import (7.11) |
| `card.said` | `card`, `board`, `name`, `state`, `proof`, `note`, `done_when[]`, `at_n` (that board's logical clock when it wrote the file), `digest`: what another board says about the card (7.10) |
| `probe.add` | `no`, `card`, `cmd`, `files[]` (`{path, sha256}`), `run` (null when the red-before is not proven, 6.4, and until its first run when `add` filed it in a dev container), `unproven` (true then), `at` (the commit it was shown red on, with `--at`), `replaces` and `batch` (a twin registered when its batch landed: the probe it replaces and that batch, 6.4), `green` (a twin's green run at the landing, which then counts as a run of the new probe) |
| `criterion.tests` | `card`, `criterion` (the index of a `[run]` criterion, from 0), `check`, `tests[]` (the names of the tests that prove it, read from that check's runs; naming them again replaces them, 6.1, 6.3) |
| `probe.files` | `probe`, `files[]` (`{path, sha256}`) (the files of a probe registered without them, added by `sync`) |
| `probe.retire` | `probe`, `why` (owner only; or, with `twin`, by the landing of the batch whose worker replaced it, 6.4; or by a recorded revert of that batch, 6.4) |
| `probe.exclusive` | `probe`, `on`, `why` (on: the probe runs alone, with no other probe beside it; off: it runs beside others again, 6.4) |
| `probe.move` | `probe`, `from` and `to` (the one file the command names under `probes`, before and after the move; the same text, 6.4), `cmd` (the command with the new path) |
| `probe.unretire` | `probe`, `why` (a recorded revert of the batch whose twin retired the probe puts it back on guard, unless the batch that registered that probe is reverted too, 6.4) |
| `batch.open` | `no`, `cards[]`, `prior` (for each card the batch the opener knew it in, or null, 3.3), `worker`, `model`, `repo`, `branch`, `base`, `worktree`, `here`, `bring` (the batch waits for its worker's checkout, 7.4.1), `built` (`decisions[]`: the decisions in force in its worker's brief; `defaults[]`: the open questions whose default it was built under; the fold adds to both each decision and each question with a default that comes while the batch is open or back and reaches it, and those in force when it goes back), `result` (`show`, `record`; absent is `merge`), `copy_of` (the branch a record's copy is made from, the card's `on`), `on` (the batch whose pull request it stands on, 7.7.1) |
| `batch.report` | `batch`, `tip`, `cards{<card id>: {state, note, proof, changelog}}` (`changelog` only when the report gave it: `{group, line}` or null), `not_covered`, `test_rewrites[]` (`{test, file, old, new}`: the repository tests a card changed on purpose, 8.1), `probe_twins[]` (`{probe, cmd, files[], at, why, red, green, own, unproven}`: the probes the batch replaces and their twins; `own` is the card, when the probe guards a card of the batch itself; `red` and `green` are null and `unproven` true when the red-before is not proven, 6.4: nothing runs here for such a twin), `withdrawn_twins[]` (the probes whose twin an earlier report named and this one takes back, `withdraw_twins`, 6.4), `empty` (the batch had no commit of its own at this report, 6.4), `ruling` (why the work it was sent back with by a ruling holds as it is), `notes{<area>: text}`, `links[]` (addresses to look at), `placed[]` (`{card, owner, criterion, tests[], default}`: the tests the batch adds and the criterion each stands on, `default` when the tool put them on the one [run] criterion its cards serve), `test_accounts[]` (`{test, renamed}` or `{test, gone}`: what became of each named test the branch takes out), `renames[]` (`{card, criterion, from, to}`: the renamed names the landing writes onto their criteria), `edits_named[]` (`{card, criterion, test}`: named tests of requirements the batch does not serve that its branch edits; such a batch is reviewed before it lands) |
| `batch.green` | `batch`, `commit` (the checked merge `M`), `target` (the remote target's tip it was merged into), `tip` (the reported tip), `run` (7.7.1) |
| `batch.pr` | `batch`, `url` (the address of the batch's pull request, as given, 7.7.1), `base` |
| `pr.seen` | `batch`, `gates` (`green`, `red`, `pending`), `remarks[]` (the addresses of the remarks not resolved), `mergeable` (the forge lets it be merged now), `note`, `tool` (`true` when the tool ran `pr.status` and read the answer; otherwise it is what the agent `by` said) (7.7.1 item 10) |
| `pr.blind` | `batch`, `said` (`pr.status` could not answer: its exit code and first line, or that its answer was not read, 7.7.1 item 10) |
| `visit.checkout` | `agent`, `batch`, `path`, `branch` (the checkout a platform made for a visit, removed when the visit ends, 7.7.1 item 10) |
| `pr.wake` | `batch`, `why` (a platform says something changed on the batch's pull request, 7.7.1 item 10) |
| `batch.join` | `batch`, `cards[]` (cards filed from a remark on its pull request that join it, 7.7.1 item 12) |
| `batch.fail` | `batch`, `kind` (`conflict`, `markers`, `red`, `busy`, `waits`, `probe`, `guard`, `closed`, `ruling`: a decision it was built under was overturned, or a question was answered against the default it was built under, `left`: a card that left it for another batch still has commits on its branch, `changelog`: it edits `CHANGELOG.md`, 7.7, `description`: it edits the product's description that the release writes, 7.7, `hook`: a commit hook of the repository refused the landing commit, `detail` is what it said, and the batch waits: it does not come back, `tests`: a test a criterion names failed at the report or the landing, 6.3), `detail`, `run`, `commit` (the kept merge commit for `busy`; the target's tip for `conflict`, `hook` and `waits`; the work it was sent back with for `ruling`), `card` (the defect a `waits` holds landings for), `files` (every file with markers, for `markers`; every file in conflict, for `conflict`) |
| `batch.land` | `batch`, `commit`, `checked` (with `deliver pr`: the merge `M` the landing check ran on, whose runs count as proof), `run`, `auto`, `protect[]`, `lines`, `req` (the review requirement the batch landed under, 6.6; a landing without it is judged by the rule from before every replaced probe waited for a review: only a replacement of the batch's own card's probe did), `result` and `kept` (a batch whose result is `show` or `record`: no commit, the kept branch of a show) and `tip`, `served{<card id>: {requirements[], changes[], commits[], tests[]}}` (what each card served: each requirement `{requirement, text, tense}` and change `{change, text}` with the version of its text, the commits the report named for it, and the tests named on each criterion it brought, `{card, criterion, tests[]}`; read from the record, never from commit subjects), `renames[]` (the renamed tests this write carries onto their criteria) |
| `batch.keep` | `batch` (owner only: the kept branch of a show stays when its cards are done or dropped) |
| `batch.sweep` | `batch`, `branch` (the kept branch of a show was removed because its cards are done or dropped) |
| `batch.reverting` | `batch`, `commit` (the revert, made and checked on the fetched target), `branch` (where it waits for its pull request), `why`, `run` (7.7.1, item 7) |
| `batch.revert` | `batch`, `commit`, `checked` (with `deliver pr`: the revert commit the checks ran on, when the target holds it in another commit), `why` |
| `batch.adopt` | `batch`, `worktree`, `branch`, `machine` (a shared board only: the machine that holds the checkout) (a checkout the platform made becomes the batch's, 7.4.1) |
| `batch.takeover` | `batch`, `worker`, `model`, `why` |
| `batch.cancel` | `batch`, `why` |
| `run` | `no`, `check`, `cmd`, `repo`, `where` (`batch`, `target`, `review`, `landing`, `other`), `batch`, `group` (the batches a landing together checked, 7.7), `review`, `probe`, `commit`, `dirty`, `state` (`done`, `running`), `exit`, `secs`, `tail`, `not_covered`, `pid`, `expect` (`pass`, `fail`), `flaky`, `tampered`, `asked` (the tests a run of chosen tests was asked for, 7.5), `tests` (`[{name, outcome}]`, each test's outcome as the check's reader gave it: `passed`, `failed` or `skipped`, 7.5), `tests_note` (the one line that says why a run of a check records no outcomes) |
| `run.end` | `run`, `state` (`done`, `lost`, `gap`: cut off by a gap in the engine's rounds, 11.4), `exit`, `secs`, `tail`, `tests`, `tests_note` (as on `run`) |
| `review.open` | `no`, `kind` (`batch`, `debt`), `batch`, `repo`, `from`, `to`, `area`, `reviewer`, `model`, `worktree`, `round`, `code` (sha256 of the one-time code), `borrowed` (a debt review in the caller's own checkout, which the tool does not remove), `looks[]` (the cards a debt review takes for their look outside its batches, 6.6), `flags[]` (`{ref, items[]}`: the changes to what protects the reviewer judges, with `review.clears` on, 7.6), `passed` (`{review, tip, probes, swaps}`: the earlier review the batch passed and the commit this one starts from; `probes` when it passed on its probes, `swaps` when no reviewer has approved the probes the batch replaces as they stand now, 7.6) |
| `review.code` | `review`, `code` (a new hash, when the engine starts a reviewer again) |
| `review.verdict` | `review`, `verdict` (`approve`, `changes`, `findings`), `findings[]` (`{title, why, plain, where, blocks, confirmed, probe, about, kind, difficulty, card, adds_to}`; `adds_to`: the card a finding was added to), `covered`, `not_covered`, `drift[]` (`{question, context, options[], recommend, because, meanwhile}`, 7.6; a line of text on older records), `flags[]` (`{ref, items[], clear}` or `{ref, items[], doubt}`, 7.6) |
| `decision` | `no`, `text`, `scope[]`, `replaces[]`, `accepts`, `until`, `boundary`, `answers`, `overturns` (the decision the owner overturned with it), `over[]` (the rules it holds over where they contradict each other, `decide --over`), `meets` (`card` when its scopes meet on one card, "or" within a kind and "and" between kinds, `decide` in 7.2; absent on a decision recorded before 0.4.0, whose scopes each meet on any card of a brief), `imported` (where a decision brought over from a Jarl loop came from, 7.11), `change` (the change it is a part of: it holds nothing, and ends nothing it replaces, until that change comes into force, 6.1; absent on older records) |
| `question` | `no`, `text`, `context`, `options[]` (`{choice, leads, act}`: a choice and what it leads to; a string on older records, read as a choice that says nothing of where it leads; `act`, absent on most, the owner's act the board does when he picks that option, 7.2: `do` (`accept`, `tick`, `return`, `park`, `unpark`, `drop`, `fine`, `overturn`, `engine`, `done`) with `cards[]`, `tag`, `index` (a criterion of `tick`, from 0), `ref` (the batch or probe of `fine`) or `rule` (the decision of `overturn`)), `recommend` (the option advised, counted from 1), `because`, `waits` (`option`, `held`, `nothing`: what happens meanwhile, 6.1), `meanwhile` (with `option`: the option the work goes on with), `look[]` (things to look at: `<card>/<file>` of an exhibit, an http or https address, `plan:<tag>`, a tag's cards, or `plan-changes`, what changed on the board; read as `{exhibit}`, `{url}`, `{plan}` or `{changes}`), `default` (with `meanwhile` on a question an agent or the owner asks: that option's choice; the tool's own questions have none, 6.1), `blocks[]`, `refs[]` (references it holds, 6.7; absent on older records, read as none), `to` (`owner`, `lead`, `outside`), `who` (`outside`: who is asked), `card`, `tag` (the tag whose tick the question writes up, `ask --tag`; absent on most; a record written by an earlier version names it `series`), `not_before` (`{day}`, `{card}` or `{tag}`: not shown to the owner until then, 7.2; absent on most), `review` (the review whose drift line it is, on a question of an older record; a question the lead asks about a drift entry gets it when the lead call closes), `about` and `detail` (a question the engine writes itself: the batch or review it is about, and the cause in agents' words), `remark` (`{batch, url}`: a remark on a pull request that is the owner's to answer, 7.7.1 item 12), `read` (the key a question an agent asks the owner was read under as a stranger reads it, 4.2: its card, or `asker:<agent>`; absent when no such reading answered), `refused` (with `read`: how many readings under that key refused a question before this one was filed; absent when none), `unclear` (with `read`: the parts read as not understandable three times, when the question is filed marked as hard to follow; absent on most) |
| `answer` | `question`, `text`, `scope[]`, `taken_back` (the lead took its question to the owner back, 9.1), `who` (an answer to a question to someone outside: who gave it), `rewritten` (the question that replaced it, `ask --rewrites`, 6.1; such an answer closes no lead call), `pick` (the option the owner picked, counted from 1; absent when he answered only in words), `points` (a lead's answer `asked the owner: Q<n>`: the open question to the owner it waits on; the cards it held are held by that question, and his answer to that question becomes this answer, 7.2) |
| `answer.read` | `question`, `keeps` (true: the answer keeps the default; false: it goes against it), `note` (how the words say it): the reading of an answer the tool does not read against its default (7.2) |
| `answer.act` | `question`, `pick` (the option whose act was tried; absent: no act of its options is done), `refused` (why the act was not done, in the tool's words): what became of the act of an answer (7.2) |
| `config` | `key`, `value` |
| `note` | `area`, `text` |
| `renumber` | `target`, `no` |
| `number` | `target`, `no` (the number the driving clone gives anything filed under a label, 3.3) |
| `numbers.hand` | `engine`, `to` (the clone that numbered hands the numbering to the one that drives now, 3.3) |
| `numbers.take` | `machine`, `from` (owner only: this clone gives the numbers from now on, 3.3) |
| `seen` | (an earlier page recorded that the owner looked at the board; it counts for nothing now, 4.1) |
| `fine` | `label` (the owner looked at a protection change and it is fine) |
| `engine` | `on`, `machine` (the name of the machine that turned it on, 10.1.1) |
| `agent.start` | `no`, `role` (`worker`, `reviewer`, `lead`, or `visit`: a caretaking visit of a batch's pull request, 7.7.1 item 10), `ref` (batch, review or lead call), `runner`, `model`, `pid`, `attempt` |
| `agent.end` | `agent`, `state` (`done`, `failed`, `lost`, `timeout`, `limit`, `gap`, `remote`), `exit`, `secs`, `usage` (`{input, output, cost}` when the runner reports it), `limit` (with `limit`: what the platform printed, from the match on), `gap` (with `gap`: `{from, to}`, 11.4) |
| `remote.down` | `repo`, `remote`, `said` (git's first line), `batch` (the batch whose landing it stopped) (11.4) |
| `remote.up` | `repo` (a fetch succeeded again) |
| `batch.retry` | `batch` (the engine tries a landing that the remote stopped) |
| `push` | `repo`, `remote`, `branch` (`push.branch`), `target`, `commit` (the target's tip), `state` (`pushed`; `refused`: the remote's branch holds commits the target lacks; `failed`), `said` (with `failed`: why), `theirs` (with `refused`: the remote branch's tip) (11.1, step 2b) |
| `gate` | `gate` (a check's name, or `probes` for the standing probes), `repo`, `commit` (the target's tip it ran on), `landings` (how many landings since its last run), `state` (`green`, `red`), `runs[]` (its runs at the tip), `red[]` (the check, or the probes, red at the tip), `known[]` (those of them an open card already fixes), `broke[]` (the batches whose landing turned them red, found by halving), `filed[]` (`{part, card, broke[]}`: the defect filed for each part it found red and nobody fixes yet, with the batches whose landing turned that part red; parts that broke at different landings are halved one after another) (an interval gate's run, 7.7, Gates on an interval) |
| `ci` | `repo`, `commit` (the pushed commit), `branch`, `state` (`green`: the command answered `passed`; `red`: it answered `red`; `ended`: it answered that the run ended without a result; `blind`: it cannot answer, or cannot run on this machine), `said` (with `blind`: why; with `ended`: the reason the answer gave, such as `cancelled` or `GitHub could not start 2 jobs: <their names>` from the GitHub ready script), `absent` (with `blind`: `true` when the command exited with 127, so nothing waits for that check), `runs` (`{id, name, conclusion, url}`, as the answer lists them), `jobs` and `tests` (with `red`: the failing ones), `card` (with `red`: the defect that holds it) (11.1, step 2b) |
| `lead.open` | `no`, `situation` (`stuck`, `escalated`, `stalled`, `shape`, `drift`, `doubt`, `word` (the tool's own question in `ref`, to be written in the owner's language, 6.1), `phrase` (no `ref`; the tool's sentences that what waits on the owner is told in and that have no phrase in his language yet, and `key` names their set, 6.1), `plain` (a card the tool filed without its line, in `ref`, whose line a lead writes, 6.1), `keeps` (the answered question in `ref`, whose words the tool does not read against its default, 7), and for what waits for whoever leads the board `tick`, `ideas`, `considering`, `markers`, `refs`, `away`), `ref`, `entry` (with `drift`: which entry of the review in `ref`, counted from 1; with `doubt`: which entry of its `flags`), `key` (what it was raised for when no entity names it: `ideas`, `refs`, `away:<repo>`, `tick:<tag>`), `cards` (the cards it was raised for), `sentences` (with `phrase`: the sentences it listed, as the tool tells them) |
| `lead.close` | `lead`, `note`, `outcome` (with `drift`: `{left: <decision>}`, `{card: <card>}` or `{question: <question>}`; with `phrase`: `{failed: true}` while a sentence waits for its phrase, `{phrased: false}` when a sentence it listed has none and nothing waits any more, else `{phrased: true}`; with any other call `{made: <record>}` or `{failed: true}`, and `product: true` beside `made` when a call on a defect no command shows left that question with the owner, 9.1) |
| `phrase` | `key` (a sentence of the tool, with `{1}`, `{2}`… where its values go), `text` (the same in the language of the owner's words, with the same places) (6.1) |
| `owed.line` | `system`, `moment` (`enter:<column>`, `leave:<column>`, `done`, `back`), `text` (`null` takes the line off) (owner only, 6.8) |
| `ref.state` | `ref`, `columns[]` (the columns its cards stood in), `done` (where a reference stood when the tool last compared, 6.8; the tool writes it) |
| `duty` | `no`, `system`, `moment`, `ref`, `text` (with the reference filled in), `line` (the `owed.line` it comes from), `cards[]` (the cards that carried the reference) |
| `duty.done` | `duty`, `note` (what was done outside) |
| `duty.skip` | `duty`, `why` |
| `prune` | `no`, `on` (the card it cuts, or `tag:<t>`), `branch` (true when the whole branch is out; without it only the situation `what` names is out), `what` (what is out, in words), `why`, `until` (`date:<day>`, a card, `tag:<t>`, or `words:<text>` that is only shown), `proposed` (true when it was filed without his words: it prunes nothing until a `prune.accept` puts it in force, or a `prune.drop` drops it), `change` (the change it is a part of: it prunes nothing until that change comes into force, and no `prune.accept` puts it in force, 6.1; absent on older records) |
| `prune.lift` | `pruning`, `why` (owner only) |
| `prune.accept` | `pruning`, `words` (the owner's): puts a proposed pruning in force |
| `prune.drop` | `pruning`, `why`, `words` (the owner's, when he gives them): drops a proposed pruning, so that the lines quoted onto it hold nothing |
| `source.copy` | `ref` (`<system>:<key>`), `day` (the day the text was copied), `lines[]` (the text, line by line) |
| `source.context` | `ref`, `day` and `copy` (the copy the lines are marked in), `lines[]` (the marked line numbers; empty takes the marks off), `text[]` (those lines as the copy has them): the lines of a source that ask for nothing (`quote context`); a new mark adds to the lines marked before for that source; an empty `lines` takes all of them off |
| `sift` | `task` (`finding`, `change`, `source`, `code`, `question`, `stranger`, `home`), `on` (the card, the change, `source:<ref>`, `tree` with `home`, with `question` the question to the owner it reads, or with `stranger` the key of a question to the owner it refused before it was filed: its card, or `asker:<agent>`), `unclear` (with `stranger`, or with `question` on a question filed marked as hard to follow: the parts read as not understandable, 4.2), `finding` (the title of the finding asked about), `file` and `run` (with `code`: the file read and the request it belongs to), `copy` (with `source`: the `n` of the copy asked about), `cards` (with `home`: the cards asked about), `asked` (how many questions), `answers{<id>: {choice, p}}`, `tokens` (what the call took, as the command reported it; null when it did not), `secs`, `failed` (why the call gave no answer): one call of the decision model, which changes nothing else (4.2) |
| `quote` | `on` (a card, a pruning, a change or a decision), `ref`, `day` and `copy` (the `n` of the copy it quotes), `lines[]` (line numbers), `text[]` (those lines as the copy has them); `lines` empty takes the quote off; `point` and `pointText` (the number and the words of the card's criterion the lines are quoted to, 7.2; absent for a quote of the whole card and on older records) |
| `branch.set` | `on` (a card, or `tag:<t>`), `setting` (`written`, `decide` or `ask`) (owner only) |
| `door.start` | `commit` (the target's tip then, absent when the board has no checkout): the moment the rule that work stands under an agreed requirement took hold on a board that traces its work, written once by the engine's first start or round under it (6.2.1); only the first counts. An older tool ignores it |
| `prune.outside` | `pruning`, `keys[]`, `what`: more entries of what is not in the tree join a proposed cut of the same branch (7.3, `outside`) |
| `outside.taken` | `batch`, `commit`, `repo`, `first` (the first taking: what it found counts as open before any landing), `opened[]` and `closed[]` (the keys of the entries the landing opened and closed: `line:<ref>:<words>`, `test:<name>`, `surface:<item>`, `code:<file>`), `counts` (each kind's count at that landing): the lists of what is not in the tree, taken at a landing (7.3) |
| `gate.over` | `tag` (absent without `--tag`), `changes[]` (each `key`, `C:<change id>` or `R:<requirement id>`, and `landed[]`, the ids of its cards then in the product): the owner's words releasing over the changes partly landed as `gate --over` showed them; it lifts a change only until the next release, and only while no card of it landed after it (7) |
| `outside.take` | `requirement`, `keys[]`, `repo`: a surface item or a file held by an agreed requirement (7.3) |
| `prune.knock` | `pruning`, `title`, `plain`, `why`, `kind`, `from` (the batch or review it was found in, or where a proposal came from), `card` (a standing proposal it closes, dropped with the pointer), `breaks`, `beyond`, `argues`, `named` (the finding named the pruning itself), `standing` (a proposal the pruning closed when it was recorded: counted under the pruning, not a finding again): a finding or a proposed requirement closed under a pruning, which counts it (7.6) |
| `change` | `no`, `what` (`edit`, `prune`, `lift`, `rule`, or `new` for a new requirement filed with its cards), `on` (the requirement it edits or brings, the branch it prunes or the pruning it lifts), `cards[]` (the cards it travels with: it comes into force by itself when cutting it is finished and every one of them has landed, 6.1; filed with the owner's words it is agreed at once), `set{}` and `base` (for an edit: the fields it sets, and the agreed text it was proposed on), `argv[]` (for any other: the command to run again when it is applied), `rules[]` and `scope[]` (for a rule: the rules it changes and the reach it gives), `summary`, `touched` (the counts when proposed: `requirements`, `inWork`, `checks`, `other`), `owner` (`true` when only his yes applies it): a change above that waits (6.1) |
| `change.apply` | `change`, `keeps` and `note` (the session applied it as altering nothing the owner gets, and why) |
| `change.drop` | `change`, `why` |
| `change.agree` | `change`: the owner's yes on a change that travels with cards; it is on its way, and its text holds once it comes into force (6.1) |
| `change.cut` | `change`, `open`, `note`: cutting a change that travels with cards marked finished, or open again (`open: true`); one filed with its cards counts as cut |
| `change.join` | `change`, `cards[]`: cards that join a change on its way; cutting it is open again |
| `change.part` | `change`, `part{}`: a part that joins a change on its way (6.1): `what` (`new`, `edit`, `retire`, `rule`, `narrow` or `prune`), `on` (the requirement a part on a requirement is on), `set{}` and `base` (for `edit`), `into[]` and `place{}` (for `retire`: the requirements that replace it, and card id to requirement id for the cards still to land under it; a second part retiring the same requirement adds its places), `decision` (for `rule` and `narrow`), `scope[]` and `meets` (for `narrow`), `pruning` (for `prune`); one filed by anyone but the owner on a change he agreed leaves it waiting for his yes again |
| `close` | `summary` |
