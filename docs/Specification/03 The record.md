## 3. The record

### 3.1 Files

```
.minions/
  .gitignore            local mode: "*" and "!people.json"      shared mode: "local/" and "/events/"
  people.json           the people of the board and their keys (14.9): a file of the repository around the board and no part of the record, there once a key was added
  loop                  shared mode only: the board's loop id, which names its record line (7.11)
  events/<writer>.jsonl append-only event log of one clone
  local/                never committed
    writer              this clone's writer id (8 lowercase base36 chars, random)
    lock/               directory lock for appends
    runs/<R>.log        full output of each run
    agents/<A>.log      output of each agent the engine started
    exhibits/<card>/    files shown to the owner
    inbox/<label>.json  where an agent writes its report or verdict before it hands it in
    repos.json          { "<name>": "<absolute path>" } for repositories other than the record's own
    sync.json           { "at", "seen", "since", "why", "file" }: the last sync of a shared record; "seen" when this machine last saw it, "since" while it stands unsynced (7.11)
    drafted             the highest number an entry of this clone took in an act of `say` handed to the remote, so that no other entry takes its id while nobody knows whether it arrived (7.2)
    shared/events/      the other clones' event files, as sync took them from the record's line (7.11)
    engine.round.json   { "at", "busy", "gap" }: when the engine last made a round and the last gap in its rounds (11.4)
    steps/              a file for each thread of an engine that is in a slow step, with the step's name, there only while the step runs (10.1)
    push-tries.json     { "tried", "said" }: when a push was last tried and which waits were said, kept between the hub's passes with the engine off (11, step 2)
    pages/<key>.json    the session start's page of a long record, kept with what it was made from (12)
```

`init` creates the directory in **shared** mode when `--shared` is given, or when its folder lies below the top of a git repository that has a remote and `--local` is not given; otherwise in **local** mode (out of git). A board at the top of a repository works on that repository, and a board never becomes shared inside a code repository: there `init` makes a local record, writes nothing the repository tracks, and says that a shared board lies in the Workspace topic of its product; `init --shared` there is refused when the repository has a remote, and `sync` never carries a record that sits at the top of a repository.
`share` (owner only) turns a local record into a shared one in place: it appends a `share` event, writes `.gitignore` and `loop`, and keeps every event and number, and the board's id with them.
The mode is read back from `.gitignore`.
A shared record's folder is committed without `events/`: the record line carries every event file (7.11).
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
| `words_at` | only in a record an earlier release wrote, for `by: "owner"`: the moment he said those words, UTC; nothing writes it now and nothing reads it (4.1) |
| `do` | event type |

The state of the board is the fold of all events of all files in `events/`, ordered by (`n`, `id`).
Nothing else is state.
Unknown event types and unknown fields are ignored by the fold, so a newer writer never breaks an older reader.

Appends take the directory lock `local/lock` (mkdir; retry with backoff for as long as a live process holds it, which the command says once, on standard error, after 5 s: a landing, a report or a verdict that has done its work never loses it to a busy record; a lock older than 10 minutes is stale, and so is one whose process is gone (a process killed while it wrote, as Windows does when a hub is ended) or one that names no owner for more than 10 s; a stale lock is taken over by renaming it away, so two takers cannot both win; a taker never removes a lock it did not make, and one that finds it moved a fresh lock puts it back or gives up).
The owner line goes into the lock whole (written aside, then renamed into it).
The landing lock, the engine lock and the lock under which checks run one at a time are stale when their process is gone, and also when they name no owner for more than 10 s: a process stopped between making the lock and naming itself left it, and nobody holds it.
The append computes `n` and `seq` under the lock.
When a file's last byte is not a line end, the append writes one first.
A line that does not parse is skipped by the fold and named by `doctor`; it never stops a command.

### 3.3 Entities and numbers

Every entity is identified inside events by the `id` of the event that created it.
People and agents use short labels: cards `12`, batches `B3`, runs `R7`, probes `P4`, reviews `V2`, decisions `D4`, questions `Q1`, agents `A9`, duties owed outside `O3`, prunings `X1`.

The creating event carries the proposed number (`no`): the highest number of that kind in the fold plus one.
The CLI resolves labels to event ids when it writes, so events never reference labels.

Two clones can propose the same number.
The fold keeps the number for the entity that comes first in fold order and marks the other as a duplicate.
While a duplicate exists every command prints one warning line, a label resolves to the first entity, and `minions renumber` appends `renumber` events that give each later entity the next free number.

Numbers on a shared record (3.1), of cards and of every other numbered kind, come from one clone only, the one that drives the board: the writer of the last `engine` event that names a machine (`engine on` on a shared record of entries), else the writer of `init`.
When the board moves to another clone, the clone that numbered so far hands the numbering over at its next sync (`numbers.hand`); until then the new one files labels.
When that clone will not sync again, the session that leads the board takes the numbering on the new one with `minions renumber --take` (`numbers.take`, with the machine): from then on that clone numbers, and gives its waiting labels their numbers at once.
A number the old clone gave before it saw the take can then meet one given by the new clone; the board shows it as a duplicate.
Any other clone files a card under a label of its own, its machine's name and a sequence (`gaia-3`: the name in lower case, every run of other characters one `-`, `m-` in front when it does not start with a letter).
That label is the card's `no` in `card.add`.
It files every other numbered kind the same way, with the kind's letter in lower case before the sequence: a batch `gaia-b1`, a review `gaia-v1`, a question `gaia-q1`, a decision `gaia-d1`, a run `gaia-r1`, a probe `gaia-p1`, an agent `gaia-a1`, a duty `gaia-o1`, a pruning `gaia-x1`.
Such a label is shown with the kind's letter in front, as a number is (`Bgaia-b1`), and read with or without that letter.
It is the `no` of the creating event.
The branch, the worker's or reviewer's name, the report or verdict file and the files of a run or an agent on that machine are named by it, and keep that name after the number comes.
The driving clone gives each such thing the next free number of its kind with a `number` event (`target`, `no`) the next time it syncs or the engine makes a round; the label stays a valid alias for ever, and a thing that has a number never gets another.
Two clones of one machine file from ranges of their own: at its first sync, a clone that does not number writes a `clone` event with its machine, and the clones of one machine are counted in the order of those events.
The first files `gaia-1`, `gaia-2`, …, the second from `gaia-1001`, the third from `gaia-2001`, so two clones that have not synced since they joined never give one label twice.
A clone whose `clone` event has not travelled yet files after the ones it knows.
Wherever a card is named, by a person or in a report, an exhibit, a reviewer's finding, or a link to a card of another board (`<board>#gaia-3`), its label works as its number does; a tag that looks like a label (`phase-2`) stays a tag while no card carries that label.
A card that a report returned to Ready (missing, or stuck in a record written before a stuck card waited in its batch) and that a new batch then takes leaves the batch it came from while that batch is open: waiting until the old batch lands or is cancelled would hold an answered card behind the other cards of that batch.
The old batch no longer lists the card: `show <B>` prints `left: card 12 went to B4 at <time>` under its cards, its worker's brief has a section `Cards that left this batch` that names the card, where it went and, while they are on the branch, its commits with the `git revert` that takes them out, its report ignores the card (`card 12 not in B3: ignored`) and skips an exhibit of it, and its landing does not carry the card's work (7.7).
When the engines of two clones file a card each for the same criteria (11.1, step 2e), a batch opened on the card that is then dropped as the later one does not land, `next` shows `cards 7 and 1008 name the same criteria, filed in two places: …, so B1001 cannot land: cancel it`, and when that batch had landed already, a batch open on the first card is held instead.

### 3.4 Event types

Payload fields beyond the common ones.
Fields named `card`, `batch`, `review` and the like hold event ids.

| `do` | Payload |
|---|---|
| `init` | `goal`, `target`, `mode` (`local`/`shared`), `loop` (6 lowercase base36 chars, random: the loop's id in branch and worktree names), `commit` (HEAD of the repository at that moment), `standing` (`true` on a record started by a version that shows where its record is kept and where its cards are worked when it names no code repository; absent on older records, which show none of those lines and keep their target in the summary) |
| `share` | `loop` (owner only): from here the record is shared, with this loop; the writer that started the board goes on numbering |
| `goal` | `goal` (owner only) |
| `tag` | `tag`, `title`, `criteria[]`, `state` (`open`, `closed`, `parked`), `why`, `declare` (a tag is given a title or criteria, closed, reopened, put away or brought back, 6.5), `parent` (the tag it is put under, or null when it is taken out of the tree; absent when the event does not touch its parent, and on older records, read as no parent), `window` (`HH:MM-HH:MM`, the hours in which work on every card under the tag may start, or null when it is cleared; absent when the event does not touch it). A record written by an earlier version holds this event under the name `series`, with the same fields |
| `card.add` | `no`, `cut` (`true` on a card the engine filed for criteria the target does not meet, 11.1 step 2e), `title`, `why`, `plain`, `criteria[]` (`{text, by, check?}`), `brings[]` (`{ref, criteria[]}`: the requirements a card that changes the product brings the code to, each with the numbers of its criteria, none when it names the requirement alone; such an event holds no `title`, `why`, `plain`, `criteria` or `doc`, and the card reads as 6.1 says; absent on older records, whose cards hold their text), `red_test` (`{test, check}`: the failing test that shows a defect broken), `about[]` (the items of a measured criterion's scope the card is about, by the names its check gives them, 6.1; absent when it names none), `class`, `difficulty`, `kind`, `area`, `tags[]`, `after[]`, `caused_by[]`, `from`, `from_cards[]` (the cards it came from), `related[]` (cards linked with no direction), `far_from[]`, `far_related[]` (the same two links to a card of another board: `board` (its id), `name` (its folder), `no`; absent on older records, read as none), `repo`, `rank`, `priority` (a whole number from 1, or `0` for the fix the tool files for a red check; absent when the card has none), `window` (`HH:MM-HH:MM`: the hours of the day, in the local time of the machine whose engine runs the board, in which work on the card may start; the first time is inside, the second outside, and a first later than the second crosses midnight; absent when it has none, and `null` in an edit's `set` clears it), `doc` (the card's document, markdown), `refs[]` (`"<system>:<key>"`, 6.7; absent on older records, read as none), `remark` (`{batch, url}`: the remark on a batch's pull request the card came from, 7.7.1 item 12), `out` (the one of `refs` the card goes out under, 6.7; absent on older records), `for` (`owner`), `needs[]`, `result` (`show`, `record`; absent is `merge`), `on` (the branch a record is made from), `imported` (where a card an earlier version brought over from another tool's issues came from; read on older records only), `source` (what that issue said then; absent on older records), `matter` (`true` on a matter, 6.1: one that the owner's words did not file waits for his yes or a rule of his; absent on older records, whose matters keep the acceptance they had), `in_change` (the change a new requirement is a part of: it is agreed by the yes on that change, never at filing, 6.1; absent on older records), `self_named` (`true` when the caller filed under a name of the board's agents that the engine and the tool did not give it, `--by` or `MINIONS_BY`: no rule's `by:` matches the card, 6.2; absent otherwise) |
| `card.edit` | `card`, `set{}` (any `card.add` field), `change` (the change above this edit applies, 6.1), an edit not by the owner that makes an accepted card a requirement lays its acceptance aside, so that it waits for his yes; `keeps` (`true` on an older record, when the session applied it as altering nothing the owner gets: the requirement stays agreed under the new text; nothing writes it now), `follows` (`{card, no, was, title}`: the card names that requirement, renamed from `was` to `title`, by its title, and `set` holds its texts that name it by the new one; its agreed text and its waiting changes follow the same words, and nothing about it turns changed or stale, 6.1) |
| `card.accept` | `cards[]`, `note` (the lead's or the owner's words for taking them, absent when none), `session` (`true` on an older record, when the session agreed a requirement in a branch the owner had set for it; nothing writes it now, and only his words agree a requirement, 7.3), `unshown` (`true` when the lead takes a defect that no command shows into work), `let_in` (`{<card>: <decision>}`: the rule of the owner's own words by which the lead takes a matter in, 6.2; absent when there is none) |
| `card.mark` | `cards[]`, `state` (`dropped`, `deferred`, `open`), `why`, `settle` (`{change, way, set}`: the owner dropped a card of a change partly landed and his words chose `narrow`, with the text as it reads with what landed in `set`, or `revert`, 6.1) |
| `card.rank` | `card`, `rank` |
| `card.priority` | `card`, `priority` (a whole number from 1, or `null` when cleared), `rank` (the card's place, at the back of the cards that share the number) |
| `card.done` | `cards[]`, `note` (declared done, for work with no commits); it also ends a card's carrying |
| `card.form` | `card` (a requirement), `form` (`true` when the owner marks it as about the form of the code, `false` when he takes the mark off; owner only, 6.1) |
| `card.carry` | `card`, `carrier` (the thread or agent that carries it outside a batch), `progress` (the absolute path of its progress file), `off` (`true` ends the carrying), `why` (with `off`) (7.8) |
| `card.changelog` | `card`, `entries` (a list of `{group, line}`, or null). Only an earlier version wrote it: it changes nothing on the card and shows in the feed |
| `release` | `version`, `date`, `cards[]` (those that landed or were declared done since the version before), `leaves[]` (the requirements whose lines it wrote), `batch` (the batch whose checkout it was written in), `repo`, `description` (the path of the product's description it wrote, when it wrote one) (7.2) |
| `card.see` | `cards[]`, `note` (someone other than the author accepts the `see` criteria) |
| `card.return` | `card`, `why` (the owner says "not this": the card goes back to Ready with his words) |
| `tick` | `card` or `tag`, `index` (criterion index, or null for all `owner` criteria). A record written by an earlier version names the tag in the field `series` |
| `later` | `items[]` (what is put off: `q:<question id>`, `merge:<batch id>`, `task:<card id>`), `until` (`{day}`, `{card}` or `{tag}`), 7.3 |
| `exhibit` | `card`, `file` (path under `local/exhibits/`), `caption`, `batch`; `sha` (sha256 of the file), `bytes` (its size; absent on older records) |
| `probe.add` | `no`, `card`, `cmd` (the whole command, as text), `run` (null until its first run when `add` filed it in a dev container), `at` (the commit it was shown red on, with `--at`), `replaces` and `batch` (a twin registered when its batch landed: the probe it replaces and that batch, 6.4), `green` (a twin's green run at the landing, which then counts as a run of the new probe) |
| `criterion.tests` | `card`, `criterion` (the index of a `[run]` criterion, from 0), `check`, `tests[]` (the names of the results that prove it, read from that check's runs, the check's own name among them; naming them again replaces them, 6.1, 6.3), `probes[]` (on an older record only: tests by command that stand on the criterion again), `why` (why a result named on the earlier text still covers it, 6.1), `change` (the change on its way that adds or rewords the criterion: `criterion` is then its index in the text the change leaves, and the tests go to the requirement when the change comes into force, 6.1), `every` (`true` when the check measures the criterion over a whole scope: `tests` is empty, and each result of a whole run is one item, 6.1) |
| `probe.retire` | `probe`, `why` (owner only; or, with `mended` (the batch), by the tool once the probe's card has landed and the probe passed there, 6.4; or, with `twin`, by the landing of the batch whose worker replaced it, 6.4; or by a recorded revert of that batch, 6.4) |
| `probe.unretire` | `probe`, `why` (a recorded revert of the batch whose twin retired the probe puts it back on guard, unless the batch that registered that probe is reverted too, 6.4) |
| `batch.open` | `no`, `cards[]`, `worker`, `model`, `repo`, `branch`, `base`, `worktree`, `here`, `bring` (the batch waits for its worker's checkout, 7.4.1), `built` (`decisions[]`: the decisions in force in its worker's brief; `defaults[]`: the open questions whose default it was built under; the fold adds to both each decision and each question with a default that comes while the batch is open or back and reaches it, and those in force when it goes back), `result` (`show`, `record`; absent is `merge`), `copy_of` (the branch a record's copy is made from, the card's `on`), `on` (the batch whose pull request it stands on, 7.7.1) |
| `batch.report` | `batch`, `tip`, `cards{<card id>: {state, note, proof, no_test}}` (`no_test`: why no result can show the fix of a defect a probe shows, 6.4) (a record of an earlier version may hold `changelog` there, which nothing reads), `not_covered`, `test_rewrites[]` (`{test, file, old, new}`: the repository tests a card changed on purpose, 8.1), `probe_twins[]` (`{probe, cmd, files[], at, why, red, green, own}`: the probes the batch replaces and their twins; `own` is the card, when the probe guards a card of the batch itself), `withdrawn_twins[]` (the probes whose twin an earlier report named and this one takes back, `withdraw_twins`, 6.4), `empty` (the batch had no commit of its own at this report, 6.4), `carries` (the tip an approval or what showed each finding covers, when since then the branch only merged the target with no conflict resolved by hand: this report's tip is covered too, 7.6), `disputes[]` (`{key, why}`: the findings its worker says are wrong, 7.6), `ruling` (why the work it was sent back with by a ruling holds as it is), `links[]` (addresses to look at), `placed[]` (`{card, owner, criterion, tests[], default}`: the tests the batch adds and the criterion each stands on, `default` when the tool put them on the one [run] criterion its cards serve), `test_accounts[]` (`{test, renamed}` or `{test, gone}`: what became of each named test the branch takes out), `renames[]` (`{card, criterion, from, to}`: the renamed names the landing writes onto their criteria), `edits_named[]` (`{card, criterion, test}`: named tests of requirements the batch does not serve that its branch edits; such a batch is reviewed before it lands) |
| `finding.end` | `finding` (its key), `how` (`review`, `lead`, `list`), `says` (`wrong`, `mended`), `review`, `card` (its entry on the list of findings, for `list`), `why`, `words` (the owner's, when it breaks what he said or agreed): the finding holds no work any longer (7.6) |
| `batch.unshown` | `batch`, `run` (what shows a finding did not run at the report: the reported tip has no pass on it, 7.6) |
| `batch.green` | `batch`, `commit` (the checked merge `M`), `target` (the remote target's tip it was merged into), `tip` (the reported tip), `run` (7.7.1) |
| `batch.pr` | `batch`, `url` (the address of the batch's pull request, as given, 7.7.1), `base` |
| `pr.seen` | `batch`, `gates` (`green`, `red`, `pending`), `remarks[]` (the addresses of the remarks not resolved), `mergeable` (the forge lets it be merged now), `note`, `tool` (`true` when the tool ran `pr.status` and read the answer; otherwise it is what the agent `by` said) (7.7.1 item 10) |
| `pr.blind` | `batch`, `said` (`pr.status` could not answer: its exit code and first line, or that its answer was not read, 7.7.1 item 10) |
| `visit.checkout` | `agent`, `batch`, `path`, `branch` (the checkout a platform made for a visit, removed when the visit ends, 7.7.1 item 10) |
| `pr.wake` | `batch`, `why` (a platform says something changed on the batch's pull request, 7.7.1 item 10) |
| `batch.join` | `batch`, `cards[]` (cards filed from a remark on its pull request that join it, 7.7.1 item 12) |
| `batch.fail` | `batch`, `kind` (`conflict`, `markers`, `red`, `busy`, `waits`, `probe`, `guard`, `closed`, `ruling`: a decision it was built under was overturned, or a question was answered against the default it was built under, `left`: a card that left it for another batch still has commits on its branch, `changelog`: it edits `CHANGELOG.md`, 7.7, `description`: it edits the product's description that the release writes, 7.7, `foreign`: its landing would push commits that are not its work, `detail` names them and what to do, 7.7.2, `hook`: a commit hook of the repository refused the landing commit, `detail` is what it said, and the batch waits: it does not come back, `refused`: git stopped the landing merge with no file in conflict (a signature or an identity git could not make, a checkout it refused), `detail` is the last lines git and the repository's hooks printed, and the batch waits as for `hook`: it does not come back and its worker is told of no conflict, `tests`: a test a criterion names failed at the report or the landing, 6.3, or a named result that showed a finding failed there or was not listed, 7.6), `unmended[]` (the findings, `<review id>:<place in its verdict>`, whose look at the report or the landing sent the batch back, 7.6), `detail`, `run`, `commit` (the kept merge commit for `busy`; the target's tip for `conflict`, `hook`, `refused` and `waits`; the work it was sent back with for `ruling`; the newest of those commits for `foreign`), `card` (the defect a `waits` holds landings for), `files` (every file with markers, for `markers`; every file in conflict, for `conflict`) |
| `batch.land` | `batch`, `commit`, `checked` (with `deliver pr`: the merge `M` the landing check ran on, whose runs count as proof), `depth` (as on `run`), `run`, `auto`, `protect[]`, `lines`, `req` (the review requirement the batch landed under, 6.6; a landing without it is judged by the rule from before every replaced probe waited for a review: only a replacement of the batch's own card's probe did), `result` and `kept` (a batch whose result is `show` or `record`: no commit, the kept branch of a show) and `tip`, `served{<card id>: {requirements[], changes[], commits[], tests[]}}` (what each card served: each requirement `{requirement, text, tense}` and change `{change, text}` with the version of its text, its commits on the target, and the tests named on each criterion it brought, `{card, criterion, tests[]}`; read from the record, never from commit subjects), `commits{<card id>: [commit]}` and `stood{…}` (the commits of its cards the landing brought, as the target holds them, and those the target held before it), `untold{<card id>: <reason>}` (the cards whose commits git could not all tell), `unnamed[]` (the commits on the branch's own line that no record names for a card, 6.1), `renames[]` (the renamed tests this write carries onto their criteria) |
| `batch.keep` | `batch` (owner only: the kept branch of a show stays when its cards are done or dropped) |
| `batch.sweep` | `batch`, `branch` (the kept branch of a show was removed because its cards are done or dropped) |
| `batch.reverting` | `batch`, `commit` (the revert, made and checked on the fetched target), `branch` (where it waits for its pull request; none with `deliver push`, where it is recorded before the push), `why`, `run` (7.7, 7.7.1, item 7) |
| `batch.revert` | `batch`, `commit`, `checked` (with `deliver pr`: the revert commit the checks ran on, when the target holds it in another commit), `depth` (as on `run`), `why` |
| `batch.adopt` | `batch`, `worktree`, `branch`, `machine` (a shared board only: the machine that holds the checkout) (a checkout the platform made becomes the batch's, 7.4.1) |
| `batch.takeover` | `batch`, `worker`, `model`, `why` |
| `batch.cancel` | `batch`, `why` |
| `run` | `no`, `check`, `cmd`, `repo`, `where` (`batch`, `target`, `review`, `landing`, `other`), `batch`, `group` (the batches a landing together checked, 7.7), `review`, `probe`, `commit`, `depth` (on the target or at a landing: how many commits that commit holds, itself among them; of two commits of the target the one that holds more came later; absent in a shallow clone, where only the order of the record tells), `lacks` (the last revert the board knew of, when the commit does not hold it: a checkout that is behind, however many commits of its own it has), `dirty`, `state` (`done`, `running`), `exit`, `secs`, `tail`, `not_covered`, `pid`, `expect` (`pass`, `fail`), `flaky`, `refused` (the command of the tool that a probe tried to record with on its own board, 6.4), `asked` (the tests a run of chosen tests was asked for, 7.5), `began` (the number of the last entry the board held when the run started, so that what was recorded while it ran is told from what came before; a detached run's own entry is its start), `tests` (`[{name, outcome}]`, each test's outcome as the check's reader gave it: `passed`, `failed` or `skipped`, 7.5), `tests_note` (the one line that says why a run of a check records no outcomes; the check's own result is read from `exit`, 7.5), `ci_branch` (the branch whose CI result the run was made after, 11.1) |
| `run.end` | `run`, `state` (`done`, `lost`, `gap`: cut off by a gap in the engine's rounds, 11.4), `exit`, `secs`, `tail`, `tests`, `tests_note` (as on `run`) |
| `review.open` | `no`, `kind` (`batch`, `debt`), `batch`, `repo`, `from`, `to`, `area`, `reviewer`, `model`, `worktree`, `round`, `code` (sha256 of the one-time code), `borrowed` (a debt review in the caller's own checkout, which the tool does not remove), `looks[]` (the cards a debt review takes for their look outside its batches, 6.6), `flags[]` (`{ref, items[]}`: the changes to what protects the reviewer judges, with `review.clears` on, 7.6), `passed` (`{review, tip, probes, swaps}`: the earlier review the batch passed and the commit this one starts from; `probes` when it passed on what showed each finding, `swaps` when no reviewer has approved the probes the batch replaces as they stand now, 7.6), `finding` and `why` (a review of one finding alone: its key and what may be wrong with it, 7.6) |
| `review.code` | `review`, `code` (a new hash, when the engine starts a reviewer again) |
| `review.verdict` | `review`, `verdict` (`approve`, `changes`, `findings`; `judged` for a review of one finding, with `says` and `because`, 7.6), `findings[]` (`{title, why, plain, where, blocks, confirmed, probe, about, kind, difficulty, card, shown, adds_to}`; `shown`: the named result that shows it, `{test, check, run}`, and for a finding about no card its command, `{cmd, cmdRun}`; `adds_to`: the card a finding was added to), `covered`, `not_covered`, `drift[]` (`{question, context, options[], recommend, because}`, 7.6; a line of text on older records), `flags[]` (`{ref, items[], clear}` or `{ref, items[], doubt}`, 7.6), `entries` (true: each drift entry and each doubt is an entry of the review that the lead settles with `review.settle`, 11.5; an older verdict without it left them to the lead calls opened after it, or asked a drift entry of the owner at once) |
| `decision` | `no`, `text`, `scope[]`, `replaces[]`, `accepts`, `until`, `boundary`, `answers`, `overturns` (the decision the owner overturned with it), `over[]` (the rules it holds over where they contradict each other, `decide --over`), `meets` (`card` when its scopes meet on one card, "or" within a kind and "and" between kinds, `decide` in 7.2; absent on a decision recorded before 0.4.0, whose scopes each meet on any card of a brief), `imported` (where a decision an earlier version brought over from another tool's rulings came from; such a decision also ends while its card is dropped or put away, or while it is a requirement that is done; read on older records only), `change` (the change it is a part of: it holds nothing, and ends nothing it replaces, until that change comes into force, 6.1; absent on older records) |
| `question` | `no`, `text`, `context`, `options[]` (`{choice, leads, act, preview}`: a choice and what it leads to; a string on older records, read as a choice that says nothing of where it leads; `act`, absent on most, the owner's act the board does when he picks that option, 7.2: `do` (`accept`, `tick`, `return`, `park`, `unpark`, `drop`, `fine`, `overturn`, `done`; an `engine` of an older record is read as no act) with `cards[]`, `tag`, `index` (a criterion of `tick`, from 0), `ref` (the batch or probe of `fine`) or `rule` (the decision of `overturn`)), `recommend` (the option advised, counted from 1), `because`, `asked` (absent on most: the other parts of a question given in a file, 6.1: `short`, `details`, `weight`, `stands`, `stands_short`, `meanwhile`, `without`, `by`, `permanent`), `waits` (`option`, `held`, `nothing`: what happens meanwhile, 6.1), `meanwhile` (with `option`: the option the work goes on with), `allowed` (with `meanwhile`: the owner's sentence that lets such work go on), `look[]` (things to look at: `<card>/<file>` of an exhibit, an http or https address, `plan:<tag>`, a tag's cards, or `plan-changes`, what changed on the board; read as `{exhibit}`, `{url}`, `{plan}` or `{changes}`), `default` (with `meanwhile` on a question an agent or the owner asks: that option's choice; the tool's own questions have none, 6.1), `blocks[]`, `refs[]` (references it holds, 6.7; absent on older records, read as none), `tags[]` (the tags in `--blocks`; absent on most), `finished` (everything it names was finished before it was asked, so that does not withdraw it; absent on most), `to` (`owner`, `lead`, `outside`), `who` (`outside`: who is asked), `card`, `tag` (the tag whose tick the question writes up, `ask --tag`; absent on most; a record written by an earlier version names it `series`), `not_before` (`{day}`, `{card}` or `{tag}`: not shown to the owner until then, 7.2; absent on most), `review` (the review whose drift line it is, on a question of an older record; a question the lead asks about a drift entry gets it when the entry is settled), `about` and `detail` (a question the engine writes itself: the batch or review it is about, and the cause in agents' words), `remark` (`{batch, url}`: a remark on a pull request that is the owner's to answer, 7.7.1 item 12), `read` (the key a question an agent asks the owner was read under as a stranger reads it, 4.2: its card, or `asker:<agent>`; absent when no such reading answered), `refused` (with `read`: how many readings under that key refused a question before this one was filed; absent when none), `unclear` (with `read`: the parts read as not understandable three times, when the question is filed marked as hard to follow; absent on most) |
| `answer` | `question`, `text`, `scope[]`, `take` (the owner's answer that the lead has to be told of, absent when the lead's own thread recorded it, 7.3), `acting` (the option picked has an act, and the `answer.act` that says what became of it comes after the answer; until then the act counts as not done), `undo` (he picked against what the work went on with, so something may have to be undone, 7.2), `who` (an answer to a question to someone outside: who gave it), `rewritten` (an older board's mark: the question that replaced this one; nothing writes it now, and it is not an answer), `pick` (the option he picked, or the one a lead read his words as, counted from 1; absent when his words became a rule), `of` (the `answer.words` entry this answer reads; an answer that does not name the words that stand is not taken), `read` (how the lead read his words: the number of the option, or `rule`; absent when he picked and said nothing more), `said` (an answer another program sent with `say`, 7.2: `person`, `at` when he gave it, absent when it is the moment of the entry, and `print`, what he was shown when he did), `points` (a lead's answer `asked the owner: Q<n>`: the open question to the owner it waits on; that question then stands for both, for what waits, for the work that went on and for the cards the answer reaches, and his answer to it becomes this answer, 7.2), `same` (with `points`: the option of that question which is the choice this one's work went on with, counted from 1, as whoever passed it said; absent when none is, or when no work went on) |
| `answer.words` | `on` (a question, a text that goes out, a matter, a proposed requirement or a task of the owner's own), `pick` (the option he picked beside them, absent when none), `said` and `take` (as on `answer`): what he answered in his own words, which no lead has read yet. It makes no rule, runs no act and frees no card. The first words on a thing stand until they are read; an entry that comes later is not taken |
| `answer.read` | `on` (a text that goes out, a matter, a proposed requirement or a task of the owner's own), `of` (the `answer.words` entry), `read` (the number of the option, whose act is written beside it, or `anew`: the thing reads otherwise now and is shown to him again): how a lead read his words there. Words on a question are read by its `answer`, or by the question that asks it anew |
| `answer.taken` | `question`, `answer` (the id of the `answer` entry, or of the `answer.words` entry), `thread`: that answer of the owner has arrived in the lead's thread (7.3), or, without `thread` on a board that has no lead thread, whoever leads it has heard it; when that is, 3.6 says. A later answer to the question is not taken with it |
| `answer.act` | `question`, `pick` (the option whose act was tried; absent: no act of its options is done), `refused` (why the act was not done, in the tool's words): what became of the act of an answer (7.2). With `nothing` it says instead that nothing is left to do about an answer: nothing is missing for the tick, nothing has to be undone |
| `config` | `key`, `value` |
| `renumber` | `target`, `no` |
| `number` | `target`, `no` (the number the driving clone gives anything filed under a label, 3.3) |
| `numbers.hand` | `engine`, `to` (the clone that numbered hands the numbering to the one that drives now, 3.3) |
| `numbers.take` | `machine`, `from` (owner only: this clone gives the numbers from now on, 3.3) |
| `fine` | `label` (the owner looked at a protection change and it is fine) |
| `engine` | `on`; off: `why` (one line); an off entry on an engine already off changes nothing of since when, who or why. On a record that holds only what stands it is written beside the record and is never sent (10.1.1); on a shared record of entries it carries `machine`, the name of the machine that takes over the numbering (3.3) |
| `agent.start` | `no`, `role` (`worker`, `reviewer`, or `visit`: a caretaking visit of a batch's pull request, 7.7.1 item 10), `ref` (batch or review), `runner`, `model`, `pid`, `attempt` |
| `agent.end` | `agent`, `state` (`done`, `failed`, `lost`, `timeout`, `limit`, `gap`, `remote`), `exit`, `secs`, `usage` (`{input, output, cost}` when the runner reports it), `limit` (with `limit`: what the platform printed, from the match on), `gap` (with `gap`: `{from, to}`, 11.4) |
| `remote.down` | `repo`, `remote`, `said` (git's first line), `batch` (the batch whose landing it stopped) (11.4) |
| `remote.up` | `repo` (a fetch succeeded again) |
| `batch.retry` | `batch` (the engine tries a landing that the remote stopped) |
| `push` | `repo`, `remote`, `branch` (`push.branch`; with `deliver push` the target's branch, which a landing went onto), `target`, `commit` (the target's tip), `state` (`pushed`; `refused`: the remote's branch holds commits the target lacks; `failed`), `said` (with `failed`: why), `theirs` (with `refused`: the remote branch's tip) (11.1, step 2b) |
| `gate` | `gate` (a check's name; `probes` in a record from before, when the standing probes ran as one gate, is read as before), `repo`, `commit` (the target's tip it ran on), `landings` (how many landings since its last run), `state` (`green`, `red`), `runs[]` (its runs at the tip), `red[]` (the check, or the probes, red at the tip), `known[]` (those of them an open card already fixes), `broke[]` (the batches whose landing turned them red, found by halving), `filed[]` (`{part, card, broke[]}`: the defect filed for each part it found red and nobody fixes yet, with the batches whose landing turned that part red; parts that broke at different landings are halved one after another) (an interval gate's run, 7.7, Gates on an interval) |
| `ci` | `repo`, `commit` (the pushed commit), `branch`, `state` (`green`: the command answered `passed`; `red`: it answered `red`; `going`: a run of the commit is seen going, or goes on again after an `ended` record, or the command answers again after a `blind` one; `ended`: it answered that the run ended without a result, or, with `none`, that no CI run came; `blind`: it cannot answer, or cannot run on this machine), `said` (with `blind`: why; with `going` after an ask: what the tool asked, such as `<their names> did not run: GitHub asked to run again (1 of 3)`; with `ended`: the reason the answer gave, such as `cancelled`, `not run: <their names>`, `<their names> did not run: GitHub refused to run again (1 of 3)` after a refused ask, or `waiting for a runner: <their names> (asked 3 times)`, from the GitHub ready script), `none` (with `ended`: `true` when no run of the commit was ever seen, so no CI run came for it), `unseen` (with `going`: `true` when no run of the commit was ever seen), `first` (with `going`: `true` when the record before it is `blind` or no run of the commit had been seen, so the run reads as not concluded yet, not as running again), `asks` (with `going` or `ended` after an ask: how many asks the tool has made for the commit's jobs that never ran, at most three; a refused ask counts), `absent` (with `blind`: `true` when the command exited with 127, so nothing waits for that check), `runs` (`{id, name, conclusion, url}`, as the answer lists them), `jobs` and `tests` (with `red`: the failing ones), `card` (with `red`: the defect that holds it, absent when the run files no card yet) (11.1, step 2b) |
| `ci.seen` | `repo`, `commit`, `branch`: an answer of the CI command showed a run of the pushed commit. Written once a commit; it is not shown in the feed. A commit with a `green` or `red` record counts as seen without it |
| `review.settle` | `review`, `kind` (`drift` or `doubt`), `entry` (counted from 1: with `drift` in the verdict's `drift`, with `doubt` in its `flags`), `note`, `outcome` (`{criterion: {ref, n}}`, `{words}`, `{kept: true}`, `{card: <card>}` or `{question: <question to the owner>}`): the lead settled a drift entry or a doubt of a review (7.6, 11.5) |
| `phrase` | written in an older record; it loads with the rest, and nothing of it is read or told (6.1) |
| `runner.fail` | `role`, `ref` (the batch or review it was to start on), `said` (what the system said): the runner of that role could not start; once for each cause, and the wait it names ends at the next `agent.start` of that role or a change of a `runner.<role>` setting (11.4) |
| `owed.line` | `system`, `moment` (`enter:<column>`, `leave:<column>`, `done`, `back`), `text` (`null` takes the line off) (owner only, 6.8) |
| `ref.state` | `ref`, `columns[]` (the columns its cards stood in), `done` (where a reference stood when the tool last compared, 6.8; the tool writes it) |
| `duty` | `no`, `system`, `moment`, `ref`, `text` (with the reference filled in), `line` (the `owed.line` it comes from), `cards[]` (the cards that carried the reference). An item that goes out from a matter (6.8) holds `no`, `card` (the matter), `text` (the exact text), `place` and `to` instead |
| `duty.edit` | `duty`, `text`, `place`, `to` (those that change): a change of an item; the owner's yes to it ends with it |
| `duty.agree` | `duty`, `text`, `place`, `to` (what he agreed, whole; a yes to anything but the item as it stands agrees nothing) (owner only, 6.8) |
| `duty.done` | `duty`, `note` (what was done outside); on an item `where` and `when` (absent: the moment of the event) instead. The last item of a matter out also closes the matter, with no `card.done` |
| `duty.skip` | `duty`, `why` |
| `prune` | `no`, `on` (the card it cuts, or `tag:<t>`), `branch` (true when the whole branch is out; without it only the situation `what` names is out), `what` (what is out, in words), `why`, `until` (`date:<day>`, a card, `tag:<t>`, or `words:<text>` that is only shown), `proposed` (true when it was filed without his words: it prunes nothing until a `prune.accept` puts it in force, or a `prune.drop` drops it), `change` (the change it is a part of: it prunes nothing until that change comes into force, and no `prune.accept` puts it in force, 6.1; absent on older records) |
| `prune.lift` | `pruning`, `why` (owner only) |
| `prune.accept` | `pruning`, `words` (the owner's): puts a proposed pruning in force |
| `prune.drop` | `pruning`, `why`, `words` (the owner's, when he gives them): drops a proposed pruning, so that the lines quoted onto it hold nothing |
| `source.copy` | `ref` (`<system>:<key>`), `day` (the day the text was copied), `lines[]` (the text, line by line) |
| `source.context` | `ref`, `day` and `copy` (the copy the lines are marked in), `lines[]` (the marked line numbers; empty takes the marks off), `text[]` (those lines as the copy has them): the lines of a source that ask for nothing (`quote context`); a new mark adds to the lines marked before for that source; an empty `lines` takes all of them off |
| `sift` | `task` (`finding`, `change`, `source`, `code`, `stranger`, `within`), `on` (the card, the change, `source:<ref>`, with `stranger` the key of a question to the owner it refused before it was filed: its card, or `asker:<agent>`, and for a question that was filed, that question), `unclear` (with `stranger`: the parts read as not understandable, 4.2), `finding` (the title of the finding asked about), `file` and `run` (with `code`: the file read and the request it belongs to), `copy` (with `source`: the `n` of the copy asked about), `key` and `reqs` (with `within`: the digest of the card's parts and the texts it was read against, and the requirements it was read against), `asked` (how many questions), `answers{<id>: {choice, p}}`, `tokens` (what the call took, as the command reported it; null when it did not), `secs`, `failed` (why the call gave no answer): one call of the decision model, which changes nothing else; a `within` reading holds the card it reads beyond its requirement at the door (4.2) |
| `quote` | `on` (a card, a pruning, a change or a decision), `ref`, `day` and `copy` (the `n` of the copy it quotes), `lines[]` (line numbers), `text[]` (those lines as the copy has them); `lines` empty takes the quote off; `point` and `pointText` (the number and the words of the card's criterion the lines are quoted to, 7.2; absent for a quote of the whole card and on older records) |
| `branch.set` | `on` (a card, or `tag:<t>`), `setting` (`written`, `decide` or `ask`): an older record's setting of who agreed requirements in a branch; nothing writes one now, and the fold skips it |
| `door.start` | `commit` (the target's tip then, absent when the board has no checkout): the moment the rule that work stands under an agreed requirement took hold on a board that changes a product, written once by the engine's first start or round under it (6.2.1); only the first counts. An older tool ignores it |
| `prune.outside` | `pruning`, `keys[]`, `what`: more entries of what is not in the tree join a proposed cut of the same branch (7.3, `outside`) |
| `gate.over` | `tag` (absent without `--tag`), `changes[]` (each `key`, `C:<change id>` or `R:<requirement id>`, and `gaps[]`, each gap as it was shown: `kind` `work` with `card` and the `batch` whose landing brought it (null when it was finished with none), `card` with the `card` still open, `proof` with `req`, `text`, `check`, `tests`, `probes` and `why` for a criterion not proven, `unnamed` with the same but `why` for a criterion of a change that no card names), `commits[]` (absent when none: the commits no card brought): the owner's words releasing over what `gate --over` showed them; it lifts a change or a requirement while each gap of it stands on this list exactly as recorded; the write that closes a gap takes it off, and a landing or a revert of a card of it, a later word of the owner against it and the release of the repository its work is in end the whole list (7); it lifts the commits it names until the record's own repository is released |
| `outside.take` | `requirement`, `keys[]`, `repo`: a surface item or a file held by an agreed requirement (7.3) |
| `prune.knock` | `pruning`, `title`, `plain`, `why`, `kind`, `from` (the batch or review it was found in, or where a proposal came from), `card` (a standing proposal it closes, dropped with the pointer), `breaks`, `beyond`, `argues`, `named` (the finding named the pruning itself), `standing` (a proposal the pruning closed when it was recorded: counted under the pruning, not a finding again): a finding or a proposed requirement closed under a pruning, which counts it (7.6) |
| `change` | `no`, `what` (`edit`, `prune`, `lift`, `rule`, or `new` for a new requirement filed with its cards), `on` (the requirement it edits or brings, the branch it prunes or the pruning it lifts), `cards[]` (the cards it travels with: it comes into force by itself, 6.1; filed with the owner's words it is agreed at once), `held` (`true` when those words wait until its account is read, for a change that adds and rewords no criterion and so comes into force with his yes), `set{}` and `base` (for an edit: the fields it sets, and the agreed text it was proposed on), `argv[]` (for any other: the command to run again when it is applied), `rules[]` and `scope[]` (for a rule: the rules it changes and the reach it gives), `summary`, `touched` (the counts when proposed: `requirements`, `inWork`, `checks`, `other`), `owner` (`true` when only his yes applies it): a change above that waits (6.1) |
| `change.apply` | `change` |
| `change.drop` | `change`, `why` |
| `change.agree` | `change`: the owner's yes on a change that travels with cards; it is on its way, and its text holds once it comes into force (6.1) |
| `change.join` | `change`, `cards[]`: cards that join a change on its way |
| `change.part` | `change`, `part{}`: a part that joins a change on its way (6.1): `what` (`new`, `edit`, `retire`, `rule` or `prune`), `on` (the requirement a part on a requirement is on), `set{}` and `base` (for `edit`), `into[]` and `place{}` (for `retire`: the requirements that replace it, and card id to requirement id for the cards still to land under it; a second part retiring the same requirement adds its places), `decision` (for `rule`), `pruning` (for `prune`); one filed by anyone but the owner on a change he agreed leaves it waiting for his yes again |
| `close` | `summary` |

### 3.5 The signature of an answer

An answer given on a page outside the tool can stand with a signature that the person's phone or computer made with a passkey. `lib/signature/` checks one, and its exact form is section 14. The commands of `people` (7.2) ask it about the keys. No command takes a signed answer yet, and nothing asks a person for a signature.

- **What is signed** is one object written as canonical JSON (RFC 8785, with whole numbers from 0 to 9007199254740991 only): the answer, `minions says 1`, holds the board, the item, its kind, the print of what he was shown, the option, the words, the files, the person, the key and the moment. So a signature fits one answer to one thing as it was shown. An answer with no option, no words and no file says nothing and is `unreadable`.
- **Two strengths.** With `finger` the passkey signed the answer itself. With `session` it signed the opening of a session of at most two hours, `minions opens 1`, and the key of that session signed the answer.
- **A new key** counts when a key of the same person that counts signed for it, `minions key 1`, always with the finger. A first key has nobody to do so: it answers `not-vouched`, and twenty digits made from the person, the key, its site and its pages are compared by eye.
- **The end of a key** is signed by a key of the same person that counts, `minions end 1`, always with the finger, and the last key that counts does not end so. An entry that has ended keeps who ended it in `ended`. That is asked apart: `until` alone ends a key.
- **An id stands in one entry only.** A new key whose id stands in another entry is `id-taken`: under the same person, under another, or in an entry that has ended. The same entry written anew, with the same person and public key and ended as it was, is no other entry.
- **The answer of a check** is one word, and for `good` also the strength and the page. The checks go in a set order and the first that fails gives the word: `unknown-form`, `unreadable`, `mismatch`, `unknown-key`, `refused-algorithm`, `wrong-kind`, `other-text`, `wrong-page`, `wrong-site`, `not-verified`, `wrong-signature`; for a session also `session-too-long`, `outside-session` and `wrong-session-signature`; for a new key also `id-taken`, `not-vouched` and `finger-needed`; for the end of a key `already-ended`, `finger-needed` and `last-key`; for what `ended` holds `not-signed`.
- **`unknown-form`** is said only of a form with the right name and a number this program does not know, and before anything else is looked at, so a page that is newer than the board can send the answer again without a signature. A field nobody knows is `unreadable`, except in what the browser itself wrote.
- **The keys** are P-256 and RSA of 2048 bits or more. A key names no algorithm: its bytes say what it is. Any other kind is `refused-algorithm`; bytes that are no key, and a key that is not spelled as a browser gives it, are `unreadable`, and so are a site or a page no browser would write.
- **A name or the id of a key that stands twice** among the keys handed over is `unreadable`, also one id under two people: nobody can tell which one is meant.
- **What it does not know:** the time, the network, the files, and which keys count. For an answer it is handed the keys that do. For a new key and for the digits it is handed the whole list, ended entries included, since in a shorter one it cannot see that an id is taken; the key that vouches is looked up among those that count, which it is handed beside it. For the end of a key it is handed both lists.
- **What falls to the command that writes `.minions/people.json`,** since the checker sees no history. An entry that has ended is never overwritten and never taken out, or the key of a lost phone could come back. A new address is the same entry written again in its place, never a second one beside it. A first key changes its address only by new digits and never gets `vouched`.

### 3.6 What a person is asked, what holds, and the board itself

This is the form of the record that holds only what stands now. Only the tests can make such a board so far (13). Each thing is one file, and a file holds the fields below and no others.
Things are named as a person names them: `12` a card, `Q12` a question, `D12` a rule, `C12` a change, `O12` a text. A field that has nothing to say is left out, except where the table says `null`.
A field the tool's list does not name is kept under `more` and told to whoever writes the board; the tests take that as an error.

**What ends leaves its file with a second write.** The first write holds the thing whole, with what ended it. The second one, on top of it and in the same move of the tip, takes the file away, and its line says what went and with what: `gone: Q12; D7 with 5 tag:web`. Whatever else it hangs on comes after that, since it may end while the thing is away: the other cards and tags of a rule, and the cards a question about a tag or a reference ended with, as in `D7 with 5 beside tag:web`. `show` tells only what it ended with (7.3). The last text of the file stays in the history.

- **A question** that was answered stays exactly as long as somebody can be told what is left to do about it. The reason to stay and the move that `next` prints for it come from one place (`leftToDo` in `about.mjs`), so no answered question stays without a move, and no move names a question that has gone. There is one move for each of these:
  - he answered in his own words and no lead has recorded how they read; until then nothing else is left to do about it;
  - whoever leads the board has not heard the answer;
  - what the picked option does was not done (on an older record also: he answered in his own words and nobody said which option they mean);
  - his words did not tick what he was asked about, his tick is still waited for, and no card is filed for what he says is missing;
  - he picked against what the work went on with, and no card is filed from the answer for what must be undone;
  - the question came from a remark on a pull request, and that pull request is open.

  An act that holds by now is nothing left to do, whoever did it: a card he wanted dropped was dropped later, a tag was ticked through another question. Neither is a tick that nobody waits for any more, because its criterion is gone or is not the owner's any more, its tag is closed, its card was sent back, or he was asked anew. The question goes with the act after which that is so, and nothing that happens later brings it back.
  A card filed from an answer (`--from <Q>`) carries what was left to do from then on. Several cards may be filed from one answer. Each keeps which tick was asked for, and that tick waits until the last of them has ended.
  Whoever leads the board ends the fourth and the fifth by saying that nothing is left (`answer <Q> --pick none`, 7.2).
  Only the machine that has the batch sees whether a pull request is open. Any other machine leaves the question of a remark as it stands, until a card of it has landed with that batch.
  **His words count as heard only when somebody was given them whole.** `next` and `show <Q>`, run by whoever leads the board, give them, and so does a message in the lead's thread. An answer that whoever leads the board wrote down with `answer` they heard from him: the lead's thread is not told it again, and on a board with no lead thread `next` prints it once more, unless they act on what it is about first. After `next` has named it as one that did not fit, no act counts any more. An answer that came with `say`, or that another machine wrote down, is heard by no act. Words of his own that no lead has read are heard in the same way; `next` gives them among its moves, so those behind the moves it leaves out are not heard yet. Being heard is no reading: `next` and the watch go on naming them until a lead records how they read, and the lead that records it has heard the answer it makes.
  The thread that asked is the one to hear the answer. `clones.json` keeps the title of the lead's thread of each machine that has one. When no other machine has one, `next` tells the answer to whoever leads the board, and it is heard there.
  Three kinds of answered questions stay for another reason. One that somebody other than the owner answered makes no rule, so it stays while something it was about is open: the briefs of its cards tell the answer. One that was passed on to another question stays until that one is answered. One marked `permanent` stays.
  A question that was withdrawn goes at once, unless it came from a remark on a pull request that is open.
- **A rule** goes when it is ended or replaced, when its day, its tag or its card is over, when the requirement it lasts until is met, and when it reaches only cards and the last of them has ended. A rule that waits as a part of a change stays.
- **A text that goes out** goes once it went out or was turned down. One of a matter stands with that matter.
- **Coming back:** when a card, a tag, a reference or a change named in that line is open again, what went with it is put back as it was, before the act that opened it is applied. A requirement is open again for this when it was met and is not any more: its landing was reverted, its card came back, or its text changed. So is a question or a rule that an act names by itself, as `--from Q12` and `--replaces D7` do.
- **Reading it back:** whatever has gone is read by its number, from the history: `show` prints it as it stood last, and who ended it (7.3). So does every command that is given the number of one thing: it says what became of it, not that there is none. Of the lists only `list decisions --all` and `filed --all` read what has gone; every other list prints what stands.

**The start of every thing**, first in its file:

| Field | What it holds |
|---|---|
| `id` | its id, which never changes |
| `no` | its number |
| `first` | the number it was filed with, when that is another one |
| `n` | which act of the board made it |
| `at` | when; a question says it as `waits.since` and a rule as `said.at` |
| `by` | who recorded it |
| `words` | the words it was recorded with; a rule says them in `said` |
| `via` | who passed the words on |
| `alias` | the label it had before it got a number |
| `dup` | that another thing has the same number |
| `numbered` | when it got its number, for one that waited for it |

**A question**, `questions/<hundred>/<number>.json`:

| Field | What it holds |
|---|---|
| `waits.kind` | `question` |
| `waits.since` | since when it waits |
| `waits.asks` | the title of the lead's thread at the moment of asking; `null` when no thread led the board. It is the same on every computer |
| `waits.rests` | that it is on the board and waits for nobody now, because every card it holds is dropped, parked or done |
| `waits.again` | when it last began to wait again: what it holds came back, or a person brought back what they had put off |
| `waits.for` | the person it waits for; `null` until a board has several |
| `waits.instead` | the question it was asked anew from |
| `waits.asked` | what its asker wrote, while there is no answer. Beside `shown`, only what `shown` does not say |
| `waits.shown` | everything the person was shown, from the answer on; the fields are those `owner --json` prints (7.3) |
| `said.person` | who answered |
| `said.at` | when they answered |
| `said.print` | the print of what they were shown |
| `said.pick` | the option they picked, counted from 1 |
| `said.words` | their words |
| `said.files` | the files they sent |
| `said.signed` | the signature; `null` until a card writes it |
| `said.read` | how a lead read the words: the number of an option, the rules made of them, or the question that asks it anew; `null` until one has, and where there are no words to read |
| `said.heard` | the act that wrote his own words down, before a lead read them: `id`, `n`, `at`, `by`, `via`, `take`, and `chat` when a lead heard them |
| `said.refused` | why the act of the option did not go through |
| `said.taken` | when the lead was told |
| `said.used` | when something that cannot be taken back was begun; `null` until a card writes it |
| `said.done` | when it was carried out; `null` while an act is open or was refused, and for a question marked `permanent` |
| `said.doubt` | what speaks against the signature; `null` until a card writes it |
| `said.held_for` | what the answer waits for; `null` until a card writes it |
| `answer.id` | the id of the answer |
| `answer.n` | which act of the board it was |
| `answer.at` | when it was recorded |
| `answer.by` | who recorded it |
| `answer.via` | who passed it on |
| `answer.who` | who gave an answer from outside |
| `answer.text` | the answer as the rule says it |
| `answer.option` | the option his own words were read as |
| `answer.words` | his words, once more, on an answer that read them |
| `answer.carried` | that the lead was told of this answer too, not only of his words |
| `answer.reach` | whom and what it holds for |
| `answer.act` | what became of the act of the option: `done`, `refused`, `open` or `none` |
| `answer.in_place` | that the options had an act that changes a thing in place, and none was picked |
| `answer.over` | that an act which was refused or still open held at some moment since, so nothing is left to do about it. `answer.act` and `said.refused` go on saying what became of the act itself |
| `answer.take` | that the lead has to be told |
| `answer.owes` | what the answer left to do beside its act: `tick`, `undo`. Empty once nobody waits for the tick, or once somebody said that nothing is left. After a card was filed from it, it stays as it was then |
| `answer.filed` | that a card was filed from it: the cards filed from it do what it left, and the tick waits until each of them is done |
| `answer.ruled` | that a rule was made of it, also when that rule has ended since |
| `answer.settled` | that somebody settled it by saying the change is fine |
| `answer.elsewhere` | that it came with `say` |
| `answer.rewritten` | the question that took its place |
| `answer.points` | the question to the owner it was passed on to |
| `answer.relayed` | the question whose answer this is |
| `holds.cards` | the cards that wait for the answer |
| `holds.refs` | the references that wait |
| `holds.tags` | the tags whose cards wait |
| `holds.card` | the one card it is about |
| `holds.tick_of` | the tag whose tick it writes up |
| `goes_on.how` | what happens meanwhile: `option`, `held` or `nothing` |
| `goes_on.option` | the option the work goes on with |
| `goes_on.text` | the text of that option |
| `goes_on.words` | the owner's sentence that lets the work go on |
| `joined` | the questions passed on to this one, each `question` and `same`, the option of this one that is what its work went on with |
| `later` | until when it was put off, as below |
| `to` | whom it asks, when that is not the owner: `lead` or `outside` |
| `who` | the person outside |
| `finished` | that everything it names was finished before it was asked |
| `lead` | the call of a lead it answers |
| `review` | the review whose finding it settles |
| `about` | the batch or review a question of the engine is about |
| `detail` | the cause, in agents' words |
| `remark` | the remark on a pull request it answers |
| `read` | the key a stranger's reading of it was made under |
| `refused` | how many readings refused it before it was filed |
| `unclear` | what a reading did not understand |
| `withdrawn` | why, by whom and when it was withdrawn |

The fields of `waits.asked`: `text`, `context`, `short`, `details`, `weight`, `stands`, `stands_short`, `meanwhile`, `without`, `permanent`, `by`, `options` (each `choice`, `leads`, `act`, `preview` and, on the recommended one, `recommended` with the reason), `look`, `scope`; `recommend` and `because` for a recommendation that names no option; and `parts`, beside `shown`, the names of the parts its asker wrote.

**A rule**, `rules/<hundred>/<number>.json`:

| Field | What it holds |
|---|---|
| `text` | the rule |
| `reach` | whom and what it holds for, cards by their numbers |
| `until` | the day, the tag or the card it ends with |
| `said.person` | whose words are behind it, when the answer named a person |
| `said.words` | the words |
| `said.at` | when |
| `said.answer` | the question it answers and the print that was answered, `["Q12", "1:9f2c…"]`; `null` when it answers none |
| `replaces` | the rules it took the place of |
| `over` | the rules it holds over |
| `about` | the thing it was made about |
| `overturns` | the rule it overturned |
| `change` | the change it came with |
| `pending` | that change, while it is not in force |
| `accepts` | which filed cards it lets into work |
| `boundary` | that it is a boundary |
| `meets` | `card` when its scopes meet on one card |
| `imported` | where a rule of another tool came from |
| `inForceN` | the act that brought it into force with its change |
| `quotes` | the lines of sources it quotes |
| `ended` | what ended it, only in the write before it goes |

**A text that goes out**, in `texts` of its matter, or in `duties/<hundred>/<number>.json` when it is owed to another system:

| Field | What it holds |
|---|---|
| `text` | the text |
| `cards` | the cards it is owed for |
| `system` | the system it is owed to |
| `moment` | the moment that owes it |
| `ref` | the reference in that system |
| `line` | the standing line it comes from |
| `state` | `done` or `skipped` |
| `closed` | who closed it, when and why |
| `card` | its matter |
| `place` | where it goes |
| `to` | to whom |
| `agreed` | the person's yes to exactly this text: `person`, `words`, `at`, `answer`, `by`, `n`; `null` without one |
| `out` | when and where it went out; `null` while it has not |
| `edited` | when it was last changed |
| `anew` | when a lead read his words on it as a wish to see it anew |
| `waits` | that it waits for a person: `kind`, `since`, `asks`, `again`, `for` |
| `said` | his own words on it, as below |

**A tag**, `tags/<name>.json`:

| Field | What it holds |
|---|---|
| `title` | its title |
| `criteria` | its criteria |
| `ticks` | which of them are ticked |
| `state` | `open`, `parked` or `closed` |
| `stateAt` | since when |
| `why` | why it was put away or closed |
| `parkedBy` | who put it away |
| `reopened` | when it was last opened again after it had been closed |
| `owedAt` | when it last got a criterion that waits for his tick while none did |
| `askedUntil` | when he last stopped being asked for its tick: his answer, the question withdrawn, or the end of a card filed for what he said is missing |
| `declared` | that somebody made it on purpose |
| `parent` | the tag above it |
| `window` | the hours in which its cards may start |
| `n` | which act of the board made it |
| `at` | when |
| `by` | who |
| `words` | the words it was made with |

**The board**, `board.json`:

| Field | What it holds |
|---|---|
| `form` | the form of these files, 1. Another one is not read |
| `key` | the key of the board, given at the start; it is in every print |
| `start` | how it was started: `target`, `mode`, `commit`, `standing`, `n`, `at` |
| `shared` | when it was shared: `n`, `at` |
| `goal` | the goal |
| `acts` | the number of the last act |
| `at` | its moment |
| `closed` | that the board was closed: `summary`, `n`, `at` |
| `paused` | that its work is paused: `by`, `soft`, `n`, `at` |
| `doorStart` | since when work has to stand under a requirement: `commit`, `n`, `at`, and `outsideOld`, how many places lay outside the tree then |
| `last card` | the last number given to a card |
| `last probe` | to a standing command |
| `last rule` | to a rule |
| `last question` | to a question |
| `last text` | to a text that goes out |
| `last pruning` | to a pruning |
| `last change` | to a change |

A last number holds also when what it was given to has gone, so no number is given twice.

**The settings.** `settings.json` holds each setting of the board by its key, under `settings`, with `value`, `by`, `words`, `n`, `at` and `preset`. What says how one computer runs its agents and commands is that computer's own, lies in its own `settings.json` and is never sent: every key under `runner.`, `agents.`, `models.` and `budget.`, and `engine.tags`, `engine.gap`, `wip`, `credit.pause`, `agent.silent`, `lead.silent`, `shell`, `worktrees`, `dispatch.bring`, `probes.container`, `sift.cmd`, `sift.timeout`, `surface.cmd`, `remote.pause`, `remote.timeout`, `sync.timeout` and `log.days`. `intake`, `sync.push` and `sync.keep` do not exist in this form.

**What waits and what was put off on a card, a change or a pruning** stands in the file of that thing:

| Field | What it holds |
|---|---|
| `waits` | `kind`, `since`, `asks`, `again`, `for`, as on a question. What the person is shown is worked out from the thing itself |
| `said` | what a person answered to it in their own words, until a lead has recorded how it reads: the fields of `said` on a question, `heard` among them |
| `later` | until when a person put it off: `person`, `words`, `until`, `n`, `at`, `by`, `put` |
| `later_merge` | the same of the pull request of a batch, on the card of it with the lowest number; `of` names the batch by facts |

A put-off of a thing the board does not have stands in `later.json`.
A wait for his look or for his merge is worked out from the batch, and a machine that does not have the batch leaves it as it stands.

### 3.7 Cards, requirements, changes and prunings

This is the form of these kinds in the record that holds only what stands now. Only the tests can make such a board so far (13).

| File | What it holds |
|---|---|
| `cards/<hundred>/<number>.json` | a card that has not ended, a matter too |
| `requirements/<hundred>/<number>.json` | a requirement, also a dropped one while a card that brings the code to it has not ended, or a change that is about it is on its way |
| `finished/<hundred>.jsonl` | a line for each card and requirement that ended |
| `changes/<number>.json` | a change that has not ended |
| `finished/changes/<hundred>.jsonl` | a line for each change that ended |
| `prunings/<number>.json` | a pruning |

- **A field is told only where somebody made it different.** What reads as on a new thing of its kind is left out. A field the lists of the tool do not name is written all the same and told to whoever writes the board; the tests take that as an error.
- **Every thing** may also hold `no`, `id`, `n` (which act of the board made it), `at`, `by`, `words`, `via`, `alias`, `dup`, `numbered`, and `first`, the number it was filed with when that is another one.
- **The words of a person** are one block wherever they stand: `person`, `words`, `at` and `answer`, the question they answer. Where no person stands behind something, the block says `by` and has no words. The tables call this a block of words, and name what else it holds.
- **What one machine alone knows** is not here: the report on a card, why its worker is stuck and the verdicts on it lie in that machine's `work/cards.json`. A batch is named by facts, as 13 says.

**What ends leaves only its line.** A card ends when it landed or was declared done with every criterion met, or when it was dropped. A result shown to a person ends after that person looked at it. A matter stays while a text of it is still to go out. A change ends when it is in force, applied or dropped. A pruning keeps its file.
The act is two writes, and the tip moves over both at once. The first holds the thing whole. The second takes its file away and writes its line. What 3.6 has stand beside the fields of a card, a change or a pruning (`waits`, `said`, `later`, `later_merge`, `texts`) goes with that file.
A command that names an ended card or change reads it whole from the history. An act on one, such as `return`, a tick or a revert, brings it back whole first, and it ends anew with the write of that act.

**A card and a requirement**:

| Field | What it holds |
|---|---|
| `title` | its title |
| `kind` | `task` when it is not said |
| `why` | why it is wanted |
| `plain` | the same for the owner, in plain words |
| `criteria` | its criteria |
| `doc` | its document |
| `docN` | the act that wrote the document last, when that is not the one that filed the card |
| `class` | its class; `standard` when it is not said |
| `classGiven` | that somebody gave the class, so nothing works it out |
| `difficulty` | `ordinary` when it is not said |
| `area` | its area |
| `tags` | its tags |
| `repo` | its repository |
| `repoGiven` | the repository somebody named, when the one it has was worked out; `null` when nobody named one |
| `for` | `owner`, when it is a task of the owner |
| `needs` | what its work needs of a machine |
| `result` | `show` or `record`, when its work does not merge |
| `on` | the branch a record is made from |
| `out` | the reference it goes out under |
| `pick` | which provider, model and effort each role takes for it |
| `window` | the hours in which its work may start |
| `rank` | its place in the order |
| `priority` | its priority |
| `from` | the review or the batch whose finding it is, by facts |
| `from_cards` | the cards and requirements it came from |
| `caused_by` | the cards whose work caused it |
| `related` | cards linked with no direction |
| `far_from` | a card of another board it came from |
| `far_related` | a card of another board it is linked to |
| `after` | the cards it waits for |
| `tickAfter` | the tick that waits until this card has ended, because it was filed from his answer about that tick: `tag:<tag>` or a card |
| `askedUntil` | when he last stopped being asked for a tick of it, as on a tag |
| `anew` | on a card that waited for the owner: when a lead read his words on it as a wish to see it anew |
| `markAnswer` | who dropped the card by `say`, when, and to which print |
| `refs` | its references in other systems |
| `about` | the items of a measured criterion it is about |
| `asked` | on a task of the owner's own: what only its asker wrote, its steps among them |
| `quotes` | the lines of sources it quotes |
| `remark` | the remark on a pull request it came from |
| `imported` | where another tool had it |
| `source` | what that tool said of it |
| `firstVersion` | the version a requirement first worked in, on the board it moved from |
| `breaks` | the criterion or the rule a defect breaks |
| `redTest` | the result that shows a defect |
| `passed` | since when that result passes on the target (13) |
| `unreproduced` | the last batch whose worker could not make a defect show, by facts, and what it tried: the next worker is told |
| `redFiled` | that the tool filed it for a check that is red |
| `seen` | what somebody saw that shows a defect, on a criterion no test can show |
| `beyond` | that a finding proposed it beyond what is written |
| `argues` | the text a finding argues with |
| `stops` | the ordered card that cannot be finished without it |
| `finding` | that a review filed it |
| `selfNamed` | that an agent filed it under another name than the tool gave it |
| `cut` | that the engine filed it for criteria the target does not meet |
| `findings` | findings added to it since |
| `thing` | whose it was when it was filed or taken in: `card`, `matter`, `task`, `requirement`, `word` or `finding` |
| `unshownWork` | who took a defect that nothing shows into work, why and when |
| `handedBack` | who took it off the owner's tasks and when |
| `twinOf` | the card that names the same criteria |
| `prunedUnder` | the pruning that closed it, while its line is not written |
| `brings` | the requirements it brings the code to, each with its criteria |
| `whence` | for each of its criteria which one of `brings` it is, by places, or the test of the fault it mends |
| `named` | the results that prove its criteria, when they are not those `whence` gives |
| `aside` | named results of a criterion that reads otherwise now or went, kept until it is back |
| `probes` | the commands that guard it |
| `worded` | for each criterion the act that gave it its words |
| `agreed` | the owner's yes to a requirement, a block of words. `reads` holds the parts of the agreed text that read otherwise now |
| `textN` | the act that changed its text in force last |
| `untouched` | the requirements above it whose change was said to leave it as it is |
| `reread` | the change after which it has to be read again |
| `retired` | the change that took it out |
| `form` | that it is about the form of the code |
| `did` | the text the product still does, while the new one is on its way |
| `didN` | since which act |
| `earlier` | the texts it had while the product did another one |
| `standing` | which of its criteria are met and who looked at it (13) |
| `accepted` | who let it into work, a block of words with `rule`, when a rule did |
| `shelved` | the same of an acceptance laid aside |
| `demoted` | who took it out of work, with what let it in as `was` |
| `parked` | who put it away and `why`, a block of words |
| `dropped` | who dropped a requirement and `why`, while a card that brings the code to it has not ended, or a change that is about it is on its way |
| `broughtBack` | who brought it back after either |
| `linked` | who joined it to a card it came from, where that was not whoever filed it |
| `held` | who holds it: the batch by facts, `clone`, `machine` and `since`, or `carried` for work outside a batch |
| `batch` | its last batch, by facts |
| `commits` | its own commits, where a landing said them |
| `landed` | how it landed, while somebody still has to do something with it |
| `done` | who declared it done, a block of words with `note`, for as long |
| `released` | the version that took it, and its day |
| `sees` | who looked at it, with what note and at which commit |
| `ticks` | the owner's ticks: `of` a criterion, counted from 1, or `all`, and when |
| `exhibits` | the files that show it |
| `items` | the texts that go out from a matter |
| `returns` | each time the owner sent it back, with his words |
| `resetN` | the act since which its proofs count, after it came back |
| `backN` | the act that brought it back last |
| `editN` | the number of the last act of the owner or the lead that changed its criteria or its why |
| `editId` | the id of that act, which stays the same when a shared board numbers it again |
| `planned` | the parts of the plan's words that its worker changed, as the plan has them |

**The line of a card that ended**, a requirement too:

| Field | What it holds |
|---|---|
| `kind` | as in its file |
| `title` | as in its file |
| `plain` | as in its file: a question to the owner names a card by it |
| `class` | as in its file: a defect charged to a critical card is critical |
| `classGiven` | as in its file: a list says when a class is the default |
| `difficulty` | as in its file: a list names it |
| `area` | as in its file: the list of areas counts it and the list of cards is narrowed by it |
| `rank` | only when it is not the card's number: the lists print finished cards in that order |
| `priority` | as in its file: a list names it and orders by it |
| `tags` | as in its file |
| `refs` | as in its file: an outside system may still be owed a text |
| `caused_by` | as in its file: health counts the defects that got past a check by it |
| `textN` | as in its file: what was agreed under a requirement whose text changed later is read again, also once that requirement is dropped |
| `repo` | as in its file |
| `repoGiven` | as in its file |
| `for` | as in its file |
| `result` | as in its file |
| `released` | as in its file; a version writes it after the card ended |
| `retired` | as in its file |
| `form` | as in its file: a release gives such a requirement no line |
| `redTest` | as in its file: a red result older than the mend is no news |
| `batch` | its last batch, when that is not the one that landed it |
| `twinOf` | as in its file |
| `landed` | when and at which commit it landed, and the batch by facts |
| `done` | who declared it done and when |
| `found` | the findings that count for it: what each `names`, and the `title` of one added to it. Health counts them |
| `commits` | its own commits |
| `texts` | the texts that went out from a matter, by their numbers: a command may name one |
| `ended` | `how` (`landed`, `done` or `dropped`), `n` and `at`; for a dropped one also `why`, `under` which pruning, and whose words |
| `worked` | of a dropped requirement: from when and where the product did it, and since when no more. A version asks this |
| `accepted` | what let it into work, as in its file, with no name of an agent: health counts it, and a rule lists the cards it let in |
| `serves` | the cards and requirements it came `of`, each with the `criteria` it met there, an empty list when it named the requirement and none of its criteria; `only` when it named one and did not come from it |
| `ticks` | the owner's ticks on criteria a repair brought back; of any other card his last one |

A line says `by` only when a person filed the card, and it holds no agent. What stands behind the colon says who asks for the field after the card has ended.

**A change**:

| Field | What it holds |
|---|---|
| `what` | what it does: `new`, `edit`, `retire`, a pruning or a rule |
| `on` | the requirement it is about |
| `summary` | what it changes, in a sentence |
| `set` | the new text, part by part |
| `base` | the agreed text it was written on |
| `baseParts` | the parts of that text |
| `after` | the change it was written on, when that one is on its way |
| `parts` | the other requirements, rules and prunings that change with it, each with the same fields |
| `cards` | the cards that build it |
| `travels` | that it comes into force with their landing |
| `rules` | the rules it came with |
| `scope` | whom and what it reaches |
| `touched` | how much it touched when it was proposed |
| `argv` | the command that proposed it |
| `account` | what was said of each requirement it may touch |
| `ahead` | the results named for criteria it brings |
| `quotes` | the lines of sources it quotes |
| `his` | that it is the owner's own |
| `awaitsProof` | that its cards landed and a criterion still has no proof |
| `readAgain` | the parts to be read again, since a text under them changed |
| `rewrites` | how a part was written anew on a changed text |
| `settle` | what the owner chose when he dropped a card of it: `narrow` or `revert` |
| `inForce` | that it is in force, only in the write before its file goes |
| `outs` | each time a revert took it out of force |
| `agreed` | the owner's yes, a block of words |
| `held` | the words it was filed with, which agree it once `account` is complete |
| `applied` | who applied it, only in the write before its file goes |
| `dropped` | who dropped it, only in the write before its file goes |
| `was` | what a revert of its landing puts back |

**The line of a change that ended**:

| Field | What it holds |
|---|---|
| `what` | as in its file |
| `on` | as in its file |
| `summary` | as in its file |
| `parts` | of each part what it did and to which requirement, rule or pruning |
| `cards` | as in its file |
| `travels` | as in its file |
| `his` | as in its file |
| `rules` | as in its file |
| `quotes` | as in its file |
| `agreed` | as in its file |
| `inForce` | which landing brought it into force and when |
| `applied` | who applied it and when |
| `dropped` | who dropped it, when and why |
| `tookOver` | the criteria a requirement took over from one that it retired |
| `over` | `how` it ended, `n` and `at` |

**A pruning**:

| Field | What it holds |
|---|---|
| `on` | the requirement or the tag it cuts |
| `branch` | that it cuts everything below it too |
| `what` | what goes, in words |
| `why` | why |
| `until` | the day, the tag or the card it ends with |
| `group` | the prunings it was put to the owner with |
| `outside` | the entries that are not in the tree |
| `change` | the change it came with |
| `quotes` | the lines of sources it cuts |
| `proposed` | that it waits for the owner's yes |
| `proposal` | who proposed it and when |
| `accepted` | the owner's yes, a block of words |
| `dropped` | who turned it down, a block of words with `why` |
| `lifted` | who lifted it, a block of words with `why` |
| `knocks` | the findings that fell under it. A card it closed says so on its own line |
| `reaches` | the requirements it cuts, each with since when it does and does not |
| `cuts` | the entries that joined it, each with `what` and `why` |

**The line of an act** in the history holds `id`, `n`, `person`, `machine`, `at`, `act`, `words` and `by`. An agent stands there as `agent`. A few facts that a command asks of the past stand under `of`; the list is in `lib/record/domain/lines.mjs`. `work` says that a worker made the edit with its report. What an act did to the board stands in the files of its write.

### 3.8 Who reacts to what stands

This holds for the record that holds only what stands now. Only the tests can make such a board so far (13).
The watch, the hub that writes to the lead's thread and the engine each keep, on their own machine, what they have told or handled, and compare it with what stands. None of them reads what came since a place in the past, so a break of any length costs nothing: what still stands is told or handled once, what ended meanwhile never is, and what ended and came back is told again.

| Who | What it keeps | Where |
|---|---|---|
| the watch | the keys of what it printed and what stands still | `local/watch.json` |
| the hub, for the lead's thread | the keys of what it sent there and what stands still | `local/lead-thread-sent.json` |
| the engine | what stood when a worker's turn started: `tip`, the target's commit, and `stood`, for each card the names of what its worker could learn | `met` of the agent |
| the engine, for a finding nobody could reproduce | the same, when the report was handed in | the card's report |

- **A key of the watch and the hub says what stands and since when**, never the number of an act: a shared board gives the acts that waited on a machine new numbers. A red gate keeps for that `since_at`, when its unbroken run of red began.
- **What stands without a break has one key**, whatever acts are written about it meanwhile: a push that fails, a CI that cannot be followed, a CI red at one commit, a runner that cannot start and a card stopped for the same reason each keep `since`, which the next act of the same kind takes over. A used budget is named by its day, its limit and when the limit was set.
- **What stopped and began again has another key.** The act that brings it back writes the moment: `waits.again` for what waits for a person and for a question to the lead, the mark of a card that was reopened, `demoted` of a requirement whose agreement was taken back, `reopened`, `owedAt` and `askedUntil` for a tick. A question that holds two cards goes on waiting while one of them is away, so its key stays.
- **Three things have no such moment**: cards with no reference, a repository with no checkout on this machine, and conflict markers about which a question to the owner was open meanwhile. Nothing in the record says since when they stand. When one ends and comes back while nobody looks, it is not told again; `next` lists it all the same. The first two are known by their cards, so a group with other cards is told.
- **A name the engine compares** is an answer with its question, the last act that changed a card's criteria or why (`editId`), a card it waits on with how that ended, and for a finding nobody could reproduce also the text of a requirement, a rule and a probe. The landings that came are the commits the target holds and `tip` does not.
- **A shared board is looked at first**, before anything is told or handled: by the engine at the start of each round, by the watch once a minute, and by the command that names a lead thread. While the remote is away, the machine goes on with what it holds and asks again a minute later.
- **Two machines keep their own**: each tells its own lead what stands, and none knows what the other told.
