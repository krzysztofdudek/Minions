## 11. The engine

### 11.1 What it does

The engine makes the moves that need no judgement and raises agents for the rest.
It keeps no state of its own: every tick reads the record.
A tick runs when the record changes, when a process it started ends, and every 15 s.
A tick goes in steps: one landing (of one batch, or of a group together), one push, one look, one dispatch or one agent started is a step.
Between two steps the engine looks whether it was told to stop (10.1), and then ends the tick there; the next engine goes on from the record.
The running engine makes its landings, pushes and looks (from the remotes that are due to step 2c) in a thread of its own, one pass at a time, so it never lands two batches at once.
A tick waits for that pass only until it ends or a landing of it is in its check; then the tick goes on, and the ticks after it start reviews, workers, leads and ready cards while the check runs.
While it runs, no visit starts (step 2d), and no worker starts on a `--here` batch, whose folder may be the one being checked.
An engine told to stop during a landing starts nothing more and ends after that landing.
`_engine --once` makes the same steps one after another, once, and leaves the line for a seat when it ends.
Each tick first writes down that a round was made and whether a gap came before it (11.4).
Then, in order:

1. **Reconcile.**
   Finish detached runs.
   For every agent recorded as running: when its process has ended, record `agent.end` with its exit and time; when its process is gone with no result, record `lost`.
   A T3 agent whose process is gone with no result, as after a restart of the machine, while T3 still has its thread (the thread its output names, else the thread of the run it printed) is resumed instead: the tool stops what its group still holds, sends the thread `Minions here. The machine restarted while you worked, …` with `t3 thread send <thread> - --wait --json`, starts a new wrapper that waits on that answer, and records `agent.resume` with the new process and the thread; the agent keeps its number and its attempt, and its seat.
   It is recorded `lost` as before when T3 no longer has the thread or does not answer, when the tool stopped the agent itself, when its work is already in, or when the board is paused; a resumed thread that T3 refuses the message ends `lost` too.
   For the rest of the tick an agent this engine started is at work until its end is on the record, even when its process has ended since: it may have handed in after the tick read the record.
   So no step starts it again or asks the owner about it, or lands its batch before the next tick, which records the end and reads the record again.
   Finish or undo a half-made landing (7.7).
   An agent whose log holds the pause (`pause`, 7.9) ends `paused`, which uses up no attempt.
   **Leftovers.** The first tick of an engine process, and then one every ten minutes while no landing pass runs, removes what ended work left on this machine: the checkouts and branches of landed and cancelled batches, the dev containers of this board's checkouts whose folder is gone, the tool's test and probe folders in the system's temporary folder that no process holds and nothing touched within the hour (where the processes cannot be seen, outside Linux, only a folder in which nothing at any depth was touched for a day), the commands of checks whose starter is gone (a check's command carries `MINIONS_STARTER=<pid>@<record>`; only Linux shows it), and the processes of a check or a probe whose run is gone (they carry `MINIONS_RUN=<mark>`; only Linux shows it).
   Once an hour it also removes the T3 checkouts of finished agents, as at `engine on`.
   It never touches an open batch's checkout, a cancelled batch whose agent still runs, or a checkout with uncommitted changes.
   The checkout of a cancelled batch whose commits are found in no other branch stays while one of its cards is still open.
   When every card is done or dropped, the checkout and its branch go, and the commits are kept under a ref of the record, as `tidy` keeps them.
   A folder of a landed or a cancelled batch that git has no record of any more is deleted by a later pass once nothing holds it, unless a file in it differs from the commit it was at; its branch is a separate question.
   Every branch of a batch is deleted in one place, whoever asks: the commits no other branch, remote branch or tag holds are first kept under a ref of the record, the line names that ref, and a branch git refuses to delete is told as staying.
   One line names each checkout that stays. A restarted engine writes those lines again only when the set changes.
   It writes one line with the counts: `leftovers of ended work: removed 1 checkout, 1 branch, 2 test folders`; `tidy --check` lists the same and exits 1 while any of it remains.
2. **Stop here** when the engine is off (`engine off`), the board is stopped (`stop`, `pause`, 7.9), or a daily budget is reached.
   With the engine off, and the board not stopped, it first carries what landed, and nothing else.
   For each repository with `push.branch` set and a checkout here it reads the CI of the pushed commits, runs the checks that `checks.<name>.ci` marks after a green or red result, and then pushes the target's tip, all as in step 2b: a push waits for the CI run of the push before it.
   It opens no batch or review, lands nothing and starts no agent.
   Where no engine process holds the board, the hub makes a pass that does only this (10.1.1, Driving).
   On a shared board the machine that recorded the newest landing or push of that repository does it, since with the engine off the record names no machine, and another clone may hold an older tip.
   With the engine on it first tries the remotes that are due and the landings they stopped (11.4).
   With the engine on and running, on a board that traces its work and holds no `door.start` yet, it records one with the target's tip (6.2.1); `engine on` does the same.
   A reached budget asks the owner nothing: it is a named wait (11.4), which `next` shows as `the daily budget of agents is used (<used> of <limit> today): the engine starts no agent until tomorrow, or until budget.agents.day is raised`, and the watch reports once a day as `stuck`.
   Only the helpers started count toward it: `budget.tokens.day` and `budget.usd.day` are no longer settings, since T3 runners report no usage (04).
   The wait ends by itself when a new day begins or the limit is raised or removed.
   Every tick, the engine on or off, first withdraws each open question to the owner that the engine asked itself before it stopped asking (a budget, a runner that cannot start, a refused push): what it was about is a named wait now.
   It opens no lead call and raises no agent to decide one thing: what only the lead decides goes to the lead (11.5). An open lead call of an older record stays as it was, and is read as history (3.4).
   2a.
   **Merged pull requests.**
   With `deliver pr` and the engine on: find the work of each batch in an open pull request in the fetched target and land it (7.7.1, item 9).
   It starts no agent, so it runs before the budget stop of step 2 and with no worker runner set.
   2b.
   **Reported batches that nothing lands.**
   With `deliver` local, `land.auto` on and the engine on: land each reported batch that needs no review, waits for neither a question nor a red target, and has no live worker and no report of it in progress: first, alone, each one that came back for a landing conflict, then two or more of one repository together, and each one that leaves alone, in report order, as `land` does (7.7, Landing together).
   It does not wait for the landing turn or lock: a landing another command holds is tried again on the next tick, and a landing asked for by hand while the engine lands is taken by the engine when its own is done (7.7).
   A batch that could not land is tried again when its batch or the target moves, and `next` says why it waits when uncommitted changes in the target's checkout block it.
   It starts no agent, so it runs with no worker runner set.
   After those landings it runs each interval gate that is due, for each repository with a checkout here, on the target's tip (7.7, Gates on an interval); a red one stops no landing and files the defect of the landing that broke it.
   A card in checking whose probe is red runs that probe again once the record has changed since the engine last did: one probe of each such card, on the target's tip, under the landing lock; a card whose probe passes leaves checking without a landing.
   With `push.branch` set (and `deliver` local), after those landings, for each repository with a checkout here: when the target's tip is not the commit it last pushed there, the engine pushes it to `push.branch` on `deliver.remote`, never forced, and records `push`.
   The CI command (`push.ci`, in 4) runs in the checkout through the shell, with `MINIONS_PUSH_COMMIT` (the pushed commit), `MINIONS_PUSH_BRANCH`, `MINIONS_PUSH_REMOTE` and `MINIONS_PUSH_AT` (the time of the push) in its environment. It prints one JSON object and exits 0: `{"state":"passed"}`; `{"state":"red","failed":[{"name":…,"url":…,"jobs":[…],"tests":[…],"files":[…]}]}` with at least one entry in `failed`; or `{"state":"not answering","ended":true|false,"said":"…"}`. The answer may also list the runs it read in `runs`, and the record shows them. `{templates}` in the command stands for the folder of the ready scripts that come with the tool. A board in a repository whose remote is on GitHub gets `node "{templates}/GitHub CI.mjs"` as `push.ci` and `node "{templates}/GitHub pull request.mjs"` as `pr.status` when `init` makes it. Those scripts read the runs with `gh` in the checkout. They answer `not answering` with `ended` false while a run of the branch goes, and for two minutes after a push while GitHub does not list its run yet; a commit that a newer push took its place before GitHub started it answers `ended` true with that reason in `said`. Every answer lists in `runs` the runs of the commit itself that the script read, and none of another commit. A commit whose run GitHub lists as going for that commit, while the branch list does not show it going, answers `ended` true with that run in `runs`, and a commit that GitHub started no run for answers `ended` true with no reason. They exit with 127 when `gh` is not installed, and with 1 when `gh` cannot answer. A job that never ran has no step and ends `cancelled`, `timed_out`, `failure` or `startup_failure`. A run is not red for such a job: an ended answer names it in `said` and lists it under `notRun`. A run that ended as `cancelled` was stopped as a whole, possibly by a person: its jobs that never ran are named in `said` after `not run:`, are listed under `stopped`, not under `notRun`, and are never asked for. The ready script of `pr.status` reads the job of a check that ended without a pass the same way: when the job never started, the check is not red and the gates are `pending`, so no visit comes for a red gate. When the tool sets `MINIONS_PUSH_RERUN` to `1`, the script asks GitHub once for each run that has such jobs, with `gh run rerun <run> --failed` (GitHub refuses a rerun of a job while its run goes, so one call covers all of the run's jobs), and answers `{"state":"not answering","ended":false,"asked":[…]}` with the names of the jobs of the runs GitHub took, unless a newer push took the commit's place. When GitHub refuses the ask, the script answers `{"state":"not answering","ended":true,"refused":[…]}` and exits 0; the tool counts the refusal as one of its three asks, and the run is shown as ended with those jobs not run. The tool sets it for at most three asks a commit; after the third, a run that ends with such a job is recorded as waiting for a runner.
   The branch has one CI run going at a time, so the tests run in groups. While the command answers `not answering` with `ended` false for the last push, the engine does not push and says once that the tip waits. When that answer changes, the next round pushes the target's tip, which carries every landing made meanwhile. Without `push.ci`, nothing waits, unless the remote is on GitHub: there the ready GitHub script is the command, as when `init` makes the board. When the command cannot answer (it exits with a code other than 0 and 127, or prints nothing the tool reads), the tip waits until `ci` records `green` or `red` for the last push, because a push cancels a run of the branch that has not started yet. When it exits with 127, the check cannot run on this machine, and nothing waits. A check that `checks.<name>.ci` marks runs once after each green or red result of that branch, whatever its `when`, at the commit that CI ran on and with `MINIONS_CI_BRANCH` set to that branch, since the same commit can have a run of its own on another branch; the run records that branch as `ci_branch`, and `gate` does not count it as the check's run at the tip. No other check runs after a CI result.
   Whatever moved the target (its own landing, a `land` by hand, a landing at report time) is pushed on the next round.
   A remote branch that holds commits the target lacks refuses the push: the engine records `push` with `refused` and asks the owner nothing: the refusal is a named wait (11.4) that says which remote branch holds commits the target lacks and that the engine never forces a push; each round pushes again, and the wait ends once that branch holds nothing the target lacks or `push.branch none` is set.
   A remote that is missing or does not answer records `push` with `failed` and what git said, once; the engine tries again every `remote.pause` minutes.
   Then it follows the CI of each pushed commit newer than the last one with a result: the command is asked about each commit (`MINIONS_PUSH_COMMIT`), each commit at most once a minute, and at most five such questions a minute for each repository, the oldest first, until it answers `passed` or `red`.
   A `red` answer names its failing jobs, its failing tests and the addresses of its runs, and the engine files one defect, `CI fails on <branch>: <jobs>`, with those in its why and a plain line in the owner's language. Its why also lists the landings the push carried (those since the push before it) and, when one of them stands out, names it: the failing tests' files (`test at <file>:…` or `location: '<file>:…'` in the log) reach the files each landing changed through their relative imports, and the landing reached closest, by more failing test files at that distance than any other, is named and is the defect's `caused_by`; otherwise `caused_by` holds the cards landed since the last green run; it is an idea an agent filed about commissioned work, which the lead takes, defers or drops. A red run whose failing tests open defects already name is recorded against such a defect, and its address goes into the defect's why; nothing new is filed. A failing test goes only to a defect about that same test: a defect takes the tests it was filed for, not every test of a run it was recorded against, and the defect of a job takes no failing test by the job alone. A failing test that no open card or defect holds, and that the concluded run before it on the branch did not fail too, files nothing yet: one red result is taken as a flake, and the card for the test comes with the next red run in a row. A red run with a failing test that no open defect names files a defect for it, titled `CI fails on <branch>: <jobs>`, or `CI fails on <branch>: <the new tests>` while a defect with that title is open; its why lists the failing tests no requirement names (`2 failing tests no requirement names: …`). A failing test that a requirement's or card's `[run]` criterion names gets a card of its own instead, `Test "<name>" fails in the CI of <branch>`, behind every criterion that names it, and is held by it while it is open (6.1, One card per red or gone test): `filed card 4: CI fails on next: test (windows-latest); filed card 3 for the test "hub restarts on a new plugin"`; a red run whose every failing test has such a card files no `CI fails` defect, and the `ci` event records the first test's card. A red answer names only failing jobs. A red run that files no card says why, one sentence for each failing result, taken where the filing is decided: it waits for the next concluded run (and, when no agreed criterion names it, the `probe` command that names one), or a card, named by its number, holds it already. `health` shows these sentences after `CI red`, and `show` of a run of a `checks.<name>.ci` check of that commit shows them too. A run whose only trouble is jobs that never started is answered `ended`, with its reason in `said`, and files nothing.
   Where a configured check reads the branch (`checks.<name>.ci`), no such card is filed: each result red in two concluded runs in a row gets a defect of its own under the criteria that name it, or under the one that names the check, as the CI named them. When a red run names no failed test, the check that reads it says which results failed: what its own run lists, or its own result when it lists none, is filed by that run (6.1) once two of its runs in a row failed it. When no criterion names either, nothing is filed and the answer says so with the command that names the check.
   It records `ci` with `green` or `red` once for each pushed commit and asks no more about it.
   One process reads the CI of a board at a time (`local/ci.lock`); another that comes meanwhile leaves the reading to it.
   With the engine off, `next` reads the CI too, in the same way and with the same limits, before its digest, so whoever leads the board by hand sees a new answer at once, also where no hub runs. It prints each answer as a line of its own (`CI of 4e1ab9e on origin/next is red: filed card 12: CI fails on next: …`), so a test red in two concluded runs files its card while a session leads the board by hand.
   The record keeps about each commit whether a run of it was ever seen (`ci.seen`): an answer `passed` or `red`, or one that lists a run or a job of the commit in `runs`, `asked`, `refused`, `notRun` or `stopped`. An answer that the run of the branch still goes and lists none of these keeps the tip waiting and is no run of this commit, so it records nothing, unless the last record of the commit is `blind`. That alone tells a commit for which no CI run came from one whose run ended without a result, and `health`, the board and its feed read the one record. When the command answers `not answering` with `ended` true for a commit no run of which was seen, it records `ci` with `ended` and `none` set, with the reason in `said` if the answer gave one: no CI run came for that commit. Without a reason it does so once, and only two minutes after the push when the commit has no record yet, since GitHub may take that long to list the run of a new push; until then `health` says the CI is not concluded yet. For a commit a run of which was seen, an `ended` answer with a reason records `ci` with `ended` and that reason, once for each such answer; one without a reason records `ci` with `ended` and no reason when the last record is `blind`, `going` or `none`, so the run stops holding the cards that wait for it, and otherwise changes nothing. A listed run with no reason on a commit with no record yet records only that it was seen: its result comes on a later answer. The engine keeps asking: a run started again for the commit can still pass or fail. A run of the commit that goes again after an `ended` record is recorded as `going`, with `first` set when no run of it had been seen. An answer that the run of the branch still goes, after a `blind` record (not one with `absent`), is recorded as `going` with `first` set, and with `unseen` when no run of the commit was ever seen.
   When the command exits with 127, the check cannot run on this machine: the engine records `ci` with `blind`, `absent` set, and the first line the command printed, once for each push, and `health` says the CI is not followed; nothing waits for it, and no card is held by it. When it exits otherwise, or prints nothing the tool reads, it records `blind` without `absent`, the tip waits as described above, and the cards waiting for that run stay held by it.
   It starts no agent.
   2c.
   **Looks.**
   With `pr.status` set: run it for each batch whose pull request is recorded and whose look is due, and record what it answered (7.7.1, item 10).
   It starts no agent either.
   2d.
   **Visits.**
   For each batch that waits for its pull request, no agent runs on it and a visit is due (7.7.1, item 10): start a visit.
   It needs the worker runner and is held by credit and the budgets as any agent; it is no worker, so `wip` does not hold it, and it is no attempt.
   2e.
   **Cards for criteria not met.**
   In each round with the engine on, the engine files one card for each two criteria, in their order, of each agreed leaf that carries a tag on `engine.tags`, or stands under a requirement that carries one, where the target does not meet them.
   Only `[run]` criteria count: one with no test of its own that proves it, or one whose named test a run on the target failed, did not list or skipped.
   A named test no run could say anything of (a check that could not start) files nothing.
   A leaf that is proposed, stale, pruned, put away or on its way with no text in force gets none, nor does a criterion an unfinished card already names (every card neither done nor dropped, one waiting in Ideas or put away too), a defect also by what it says it breaks, when it brings no criterion itself, nor one an agreed change on its way rewords or removes.
   The card names its leaf and those criteria, carries the leaf's release and engine tags, is no finding, and is accepted at `card.add` as `under` (6.2), with `cut` on the event; with `intake` closed it waits in Ideas.
   With no `engine.tags` none is filed.
   A card dropped leaves its criteria with no unfinished card, so the next round files one again.
   When the engines of two clones file for the same criteria before either heard of the other, the card the record orders second is dropped, naming the first.
   A batch already opened on the dropped card does not land, and `next` shows the command that cancels it (3.4).
   A leaf of a repository with no checkout on this machine gets no card here: the engine says which requirements wait for which checkout, once, and files the cards of the others.
   A leaf the tool refuses to file for any other reason is told with its number, once, and the next leaf is tried; neither ends the round.
3. **Reviews before landing.**
   For each reported batch that needs one and has no open review: open it and start a reviewer.
   A reviewer that ends without a verdict is started again, `attempts` times in all for one review.
   After that the review is **stalled**: the engine starts it no more, and it goes to the lead (11.5), who has a fresh reviewer finish it by hand (`review`) or cancels the batch; the owner is asked nothing about it (he may raise `attempts`, and the engine then starts the reviewer again).
   A session takes over an engine's review that has no reviewer running with `minions review <B>` (or `review --debt`): the review gets a new code, the code the engine gave is dead, the session raises the reviewer itself, and the engine starts no reviewer on that review again.
   While the engine's reviewer runs, `review` refuses and names it.
   The same holds for a debt review (step 7).
   `next`, `owner` and `health` show the review as stalled (9).
4. **Batches that came back** (red, guard, conflict, markers, probe, changes) with no live worker: the worker who carried it last hears what came back in its own thread and goes on there (below); only when it has no thread the engine can reach is a worker started again on the same batch, and its brief shows what came back.
   **No new agent without something new.**
   A batch whose last worker met it as it stands, a turn that ended with a report or done after its start, gets no worker and no message until something new came since that turn started: an answer that decides about its cards (a referral such as `asked the owner: Q…`, an older board's rewrite and an answer the engine wrote are none, nor an answer by that worker itself), an edit of the criteria or the why of one of its cards by the owner or the lead (a console `edit`, or one with `--words`), the owner's `fine` on its markers, a card it waits on (`after`) that landed or was done, the landing of the batch it stands on, a landing that touches its files (the files it changed against the target and its conflict files; each landing with a commit records the files it changed, whether the tool merged it, a pull request did or the work was made in place; a landing whose files git could not tell, or one recorded before landings held them, counts as touching), a change of the agreed text of a criterion one of its cards names, or a rule that reaches its cards where it did not when that turn started, or no longer does: a rule reaches when the worker's brief would print it, so a change on its way that is not in force is nothing new.
   The edits, placements and siftings of the tool do not count.
   Meanwhile what is coming next lists its worker as waiting for `something new: an answer that decides, a landed commit it waits on or that touches its files, an edit of the criteria or why of one of its cards by the owner or the lead, a change of the agreed text of a criterion one of its cards names, or a rule that starts or stops reaching one of its cards`, that is its holder (9.1), and it is held, so it is no wait nobody holds (step 7a).
   **The same worker goes on in its own thread.**
   When the last worker's runner is a T3 one, it was started on this machine and T3 still has its thread, the engine sends that thread one message instead of starting a worker (`agent.resume` with `again`, and `answered`, `back` and `news`): the answers to the questions it stopped on, the return (any kind but markers and a question) and what came new since its turn started; the worker goes on in the same checkout, and what is coming next lists `worker <name> goes on with B3 in its own thread`.
   One worker hears a return at most `attempts` times; after that the batch waits for something new.
   When T3 no longer has the thread, the engine records `agent.gone` and starts a fresh worker on the batch only once something new came; the return that worker never heard does not count.
   With any other runner a worker has no thread the engine reaches, and something new starts a fresh worker.
   Every worker started since the last takeover is an attempt, except the first one after a landing conflict with a tip of the target the batch has not conflicted with before: the target moved under it, which is not the worker's failure.
   While such a conflict is the latest return and no worker has started after it, one attempt fewer is counted, so that the worker who is to resolve it is started.
   After `attempts`, or when the review rounds are used up, the engine starts no worker on it: the batch goes to the lead (11.5), who takes it over (`takeover`) or cancels it, and what is coming next lists its worker as waiting for `the lead's decision: <why>`.
   When the batch has already been taken over `takeovers` times, the lead's command is `cancel`, unless the owner raises `takeovers`; the owner is not asked.
   A batch that came back for conflict markers waits for a word on them instead (7.7): no agent is started for it and it does not escalate until the owner clears the markers with `fine`, and the next worker then reports again, or it is taken over or cancelled as leftovers, or its worker removes them and reports again.
   It is a thing that waits for whoever leads the board (7.3, step 6a): `next` offers `B3 came back for conflict markers in <file:line, …>: no worker starts on it until you say whether they are meant to be there → minions takeover B3 --worker <name> --why "…"   or   minions fine B3   (when they are meant to be there)` (`minions cancel B3 --why "…"` in place of the takeover once it was taken over `takeovers` times), what is coming next lists its worker as waiting for `a word on its conflict markers, from whoever leads the board`, and it is not counted among what waits on the owner.
5. **Dead workers.**
   An open, unreported batch whose agent ended or was lost: start a worker again (it counts as an attempt).
   A batch that waits because a card of it stopped on a question (7.5) gets no worker while a question holds one of its cards; after an answer that decides, its worker hears the answer in its own thread and goes on there (step 4), and a fresh worker in the same checkout, which counts as no attempt, starts only when that thread is gone or its runner has none.
   A batch that a session dispatched by hand is held by the worker that session raised: its carrier, named by `dispatch --carrier <thread id or label>` (or `takeover --hand --carrier`), or else recorded from that worker's first sign, the checkout its first `brief` takes or its first report.
   The engine never starts an agent of its own on it: what is coming next shows its worker waiting for `the worker <by> handed it to by hand, until it reports or goes stale (…); <carrier> carries it`.
   Once it goes stale by `stale` (9), the lead decides who carries it (11.5): the matter names the carrier and says to look whether it still works on it before taking it over.
   A plain `takeover` gives it to the engine, which starts that worker on its next round; from then on it is the engine's.
   An agent of the engine on a batch that a carrier holds, whose report hands in no commit of its own and no done card, ends nothing: the batch stays open with its cards and its carrier (`batch.stand`), and the stale time starts over.
6. **Stuck cards.**
   A question `--to lead` that holds a card not yet finished goes to the lead (11.5), who answers it (`answer`); once it is answered, the batch's worker hears the answer in the same round.
   6a.
   **What waits for whoever leads the board** (7.3): a tick, conflict markers, references and a missing checkout.
   Each such thing that is not settled goes to the lead (11.5): one per card ticked, tag, batch with markers and repository with no checkout, and one for the cards with no one reference.
   Nothing that waits in `ideas` goes there: an idea about work he commissioned that the session filed waits for its word, and `next` names it; a finding waits for the owner (6.2).
7. **Debt.**
   Over a threshold, or a card has waited for a look longer than `checkpoint.look`, or under it when nothing else can move and the debt holds a card (7.3), and no open debt review for that repository and area: open one and start a reviewer.
   7a.
   **Waits nobody holds** (9).
   Each wait that has waited `wait.limit` minutes goes to the lead (11.5).
   A ready defect that no run shows red on the target (it has no probe and no check of its own, or its probe or check passes there, or fails there for another reason than its fault) is no wait of its own: it is dispatched like any card, and its worker works it by its criteria (8.1).
   The owner is not asked.
8. **Shaping.**
   No agent shapes a card: an accepted card with no criterion is in no proposed batch and waits for the session that leads the board, which writes what done means, and `next` names it whether the engine runs or not (`1 ready card has no criterion and waits for the lead, who writes what done means: 12`).
9. **Dispatch.**
   A card held by the blocker `no agreed requirement behind it` (6.2.1), or by the decision model's reading of it beyond its requirement (4.2), is in no proposed batch, as no other blocked card is.
   With the decision model on, the dispatch of a proposed batch reads each of its cards that has no reading for its texts as they stand (4.2); a card read beyond its requirement, or one the model gives no answer on, stays in Ready, the engine says why (`held in Ready: …`) and goes on with the next proposed batch without it. Once a call of the round gave no answer, no other card is read that round; each is read again at the next.
   While open batches are fewer than `wip` (a batch that waits for its pull request does not count), and with `deliver pr` fewer than `pr.open` batches wait for their pull request: take the first proposed batch of `next` whose repository has a checkout on this machine, dispatch it, start a worker.
   A card whose repository has none here is never dispatched, neither in place nor in the record's own checkout: it stays in Ready (7.4), and what is coming next shows it waiting for `a checkout of <name> here`.
   The same holds for steps 3 to 5 and 7: an open batch or a review of a repository with no checkout here (opened on another machine that shares the record) gets no worker and no reviewer from the engine here, and does not escalate; what is coming next shows its worker, its review or its reviewer waiting for `a checkout of <name> here`.
10. **Idle.**
    Nothing started, nothing running, nothing ready: the engine records nothing and waits.
    Apart from the cards of 11.1 step 2e, which come from requirements the owner agreed, it never invents work.
    When what is left waits on the owner, `next` says so.
    Only what holds work in his queue counts there (questions that hold cards, his own tasks that hold cards, pull requests he merges); when nothing does and things wait for whoever leads the board, `why` says `nothing to start: 2 things wait for whoever leads the board`.

The engine starts at most one agent per batch or review at a time, and never more than `wip` workers.

### 11.2 Runners

A runner is a command template in `runner.<role>.cmd`.
The tool splits it into arguments (at spaces; double quotes keep an argument together), replaces the placeholders inside each argument and starts the program with that argument list, in the agent's directory (the batch or review worktree; without a shell.
On Windows a program that resolves to a `.cmd` or `.bat` file is started through `cmd.exe /d /s /c` with each argument quoted by the tool.
Placeholders: `{prompt}` (the spawn prompt, which by 2.1 needs no quoting; a template without it gets the prompt on standard input instead), `{dir}`, `{root}`, `{model}`, `{provider}`, `{effort}` and `{options}` (what the table names, below), `{log}`, `{agent}` (the record's writer and the agent's number, `k3x9q2ab-A12`, which no other record and no other attempt shares).
The environment carries `MINIONS_ROOT`, `MINIONS_BY` (the agent's name), `MINIONS_AGENT` (what `{agent}` gives, by which an act as the owner is refused, 4.1) and a `PATH` that starts with the tool's `bin` directory, so the agent's `minions` is this installation; every other variable it inherits from the process that starts it.
The file the agent is started from, `local/agents/<A>.json`, holds only what the tool sets (those three variables and the `bin` directory), never the inherited environment with its tokens, and the tool creates it and its folder readable by their owner alone where the system has such a mode.
Output goes to `local/log/<day>/<A>.log`.
An agent that runs longer than `runner.<role>.timeout` is stopped and recorded as `timeout`.
Before the engine starts an agent again for the same batch or review, it stops what is left of the earlier one's process tree.
On Windows, where a `.cmd` or `.bat` program goes through `cmd.exe`, a value that holds `"`, `%`, `^`, `&`, `|`, `<`, `>`, `!` or a line break is refused with the key it came from: no escaping of those is safe there.

**What an agent's output is.**
It is whatever the agent's program printed, kept in `local/log/<day>/<A>.log`.
It is not the record's events.
T3 Code prints one JSON object per line: the thread and its run as they start, and at the end the status with the reply or the error.
`runner.<role>.output` names the reader that turns those lines into messages for people; each message keeps its raw line. The readers are `t3-json` and `text`, and `text` shows each line as it is.
The kinds are: `ends` (the end of a run, with its status, its thread and its reply or its error) and `other` (a line the reader does not know, a run still going, or plain text).
A line of the platform's own bookkeeping, which carries no message, is a **service row**: an `other` message with `service: true`. No reader that is left marks one, so every message has `service: false`.
`minions log <A>` prints the messages without the service rows, `--all` with them, and `minions log <A> --raw` the lines as they came.
A reader of the log asks only for what came after the last line it has.
It hides the service rows behind one quiet control beside its tabs that counts them and shows them on a press.

Minions starts agents only through T3 Code.
`runner preset t3-workflow [--role <role>] --words "…"` writes T3's template and its `usage` and `output` readers.
Each preset also holds its table of what to start and the date it was looked at.
The preset table lives in one module.
The presets `claude`, `codex`, `copilot` and `cursor` are gone: `runner preset` refuses each with the command that switches the board, `runner preset t3-workflow --words "…"`, and records nothing.
A runner whose program is one of those platforms' (`claude`, `codex`, `copilot`, `cursor-agent`), as a board that took such a preset before still holds, starts no agent: the engine raises none and says once in its run `the <role> runner starts <program>, and Minions runs agents only through T3 Code: no agent is started until the owner switches the board: minions runner preset t3-workflow --words "<the owner's exact words>"`, the engine's status on the board carries the same line, and `engine on` and `serve --drive` are refused with it.
The owner asks nothing: the line names the one command.
`runner test <role>` starts the runner with the prompt `Reply with the single word: ready` in a temporary directory and prints what came back.

**What to start.**
A card says who works it: its `pick` (6.1), written with `pick` by the agent that takes it into Ready, from the user's model guidance (on the owner's machines the model-choice skill), so the tool holds no table of models of its own that could drift from that guidance.
A worker takes the worker pick of the batch's cards; a reviewer, the reviewer pick of the cards in its scope, of the hardest card when they differ; the source is `card <n>`: `model: gpt-6.2-sol · provider=codex · effort=medium · from card 12, picked from the model data of 2026-12-04 because hard, cheap`.
A batch joins only cards with the same worker pick: `dispatch` refuses cards that pick different workers, or some a pick and some none, naming each pick with its cards, and the proposals of `next` and of the engine keep them apart.
The pick carries the day of the model data it came from, so the agent that dispatches compares it with the day of the guidance it reads now and, when the guidance is newer, picks again with `pick` before it dispatches.
A lead has no pick.

A card with no pick for the role falls back to the table.
A batch has the difficulty of its hardest card.
A reviewer takes the step above the hardest card in its scope; `hardest` stays `hardest`.
A lead takes the hardest card of its situation, `ordinary` with none.
The line `agents.<role>.<difficulty>` answers for that role and difficulty.
It holds words separated by spaces: `name=value`, and a word without `=` is the model.
`model` and `provider` are read as such, every other name is an option of the platform, for example `effort=high`.
Without that line the tool reads `models.<role>.<class>` for the highest class of the same cards.
Without either, the choice is the caller's.
`dispatch`, `takeover` and `review` print `model: opus · effort=high · from agents.worker.hard, as no card has a worker pick`; a `--model` given to them is printed instead.
The engine ends its line about a started agent with the same, and says what the runner command has no placeholder for.
`runner test <role>` starts what an `ordinary`, `standard` card would get.

In a template `{provider}` and `{effort}` stand for the provider and the option `effort`; `{name:text}` gives the text used when the value is empty.
`{options}` as an argument of its own becomes every option as `id=value`, each after the flag that precedes `{options}` in the template.
A `{model}` or `{effort}` with no value drops its argument, and with it the flag before an argument that is only the placeholder or `key={placeholder}`.

`runner preset` also writes the four `agents` lines of each role it sets, from the preset's own table, and prints them with the date the table was looked at.
They are defaults, to be replaced with the user's own choice.
A line the user changed is kept and named.

**Stopping an agent that lives on.**
An agent in another program goes on when its command is killed.
`runner.<role>.stop` names the command that stops it, with `{run}`: the last run id the runner printed (a JSON object with `runId`) that has no end yet.
When the tool stops an agent (`minions stop`, a new start on the same batch or review, an agent lost or stopped at its timeout), it runs that command, and on success adds `{"runId", "status": "cancelled", "error": "stopped by Minions"}` to the agent's output, so the same run is not stopped twice.
T3's command line cannot stop a thread: when an agent's T3 run has ended while its thread still works, `stop` is refused and `cancel` leaves the agent running; both say to stop the thread in T3, and the agent ends when the thread does.
A lead's answer sent to such a thread can start a later run on it, which T3 numbers by ordinal (`latestRunId`, `…:ordinal:2`).
The tool follows the thread then: `log` ends with that run, its ordinal, the thread's status and its newest words, the thread's last change counts as the agent's sign for silence (a thread that changed in the last ten minutes is never silent), and `stop` is refused while the thread works.

**Where the agent runs.**
`runner.<role>.session` says whether the runner's agent is a child of the engine (`local`, the default) or lives in another program's session that does not inherit the engine's environment (`remote`, such as a T3 thread).
A remote agent has no `MINIONS_ROOT`, no `MINIONS_BY`, no `MINIONS_AGENT`, no `MINIONS_REVIEW_CODE` and none of the tool's `bin` on its PATH: its prompt names the tool the engine runs, and what else it needs from the environment travels in the prompt too.
For a reviewer that is `--code` and `--root` (7.6).
A remote lead, and a remote worker whose batch has a checkout already, gets `brief … --raised`: the tool then writes the file `minions-agent` into the git directory of the linked worktree the brief is read in, which marks it as an agent's checkout (4.1); a remote reviewer's code does the same.
A main checkout is never marked.
A remote worker or lead gets `--root` when the record is not the main checkout of the repository its session starts in; when the path holds a character a prompt cannot hold (2.1), the prompt carries `--record <id>` instead.
The id is made of the record folder's name and a hash of its path.
The tool writes the path under that id into `minions-records/` in the git common directory of the agent's repository, so every checkout of that repository reads it.
With no such checkout on this machine the agent is not started and the owner is asked.
A brief read with `--root` or `--record` prints every command it names with the same flag.
`runner preset t3-workflow` sets `remote` for the roles it writes.

Choosing a runner decides what an unattended agent may do on the machine, so every `runner.*` key is the owner's.

### 11.3 Credit and usage limits

A platform that has run out of credit, or hit a usage limit of the account, ends every agent at once with the same answer.
That is not the work failing, and it is not an attempt.

- `runner.<role>.limit` is a regular expression for that answer.
  When an agent ends with an exit code other than 0 and the platform's own final answer matches it, `agent.end` records `limit` instead of `failed`, with what the platform printed from the match to the end of its line.
  The final answer is read by the runner's output: with `t3-json`, the `error` of the object T3 prints.
  What the agent read, ran or said before it does not count, though it may quote the same sentence.
  A log of either kind with no such record is matched on its lines that are not JSON.
  With `t3-json`, an end that says `the agent's turn was cut short` also counts as `limit` when no record of the log names a thread: that is how T3 ends a turn that ran out of credit under it, before it had a thread.
  With any other output the last 16 KiB are matched as they are.
  The `t3-workflow` preset ships `Claude API rate limit reached|You've hit your \w+ limit`, read from real answers of the platform on 4 December 2026: Claude Code printed `You've hit your weekly limit · resets 2am (Europe/Warsaw)` as the agent's last message, and T3 Code ended the thread with `Claude API rate limit reached. Try again later.`
  A role with no `runner.<role>.limit` at all, as on a board that took its preset before the setting existed, takes T3's when its output is `t3-json`, and none otherwise; a limit set to nothing means none.
- An agent that ended `limit` is no attempt for its batch or review, and it does not count toward `budget.agents.day`: no batch escalates and no review stalls because of it.
- Agents **cannot run** from the first such end until the hold lifts.
  Meanwhile the engine starts no agent and dispatches nothing.
  `credit.pause` minutes after the last such end it starts one agent, and no other while that one runs.
  The hold lifts when an agent started after the last such end runs for a minute or ends any other way, or when the record shows work after it (a report, a verdict, a run by an agent); the engine then goes on by itself.
- While agents cannot run, `next` and `owner` say so in one line: `agents cannot run for lack of credit or a usage limit since 2026-12-04 19:53 UTC+01:00 (A12 on B60: "You've hit your weekly limit · resets 2am (Europe/Warsaw)"); the next try is due at 2026-12-04 20:23 UTC+01:00` (`A13 tries now` while the try runs, `a try is due now` once it is due).
  A time written in words is the local time of the machine that wrote it, with its zone named (`UTC`, or `UTC+01:00`), so a container on UTC is not read as local time.

- A session that leads by hand raises its helpers itself, and the record does not see them end.
  When one ends without its last line, the session passes on what its platform printed: `minions ended <B|V|L> --said "<what it printed>"`.
  When that matches the limit of a runner or of a preset, the tool records a `limit` end on that batch or review and answers with the same line, then `it counts as no attempt on B3: raise no new agent until the next try is due, then hand B3 out again`.
  Anything else is recorded nowhere: `that is not what a platform prints when credit or a usage limit ran out: nothing recorded on B3`, with the next move.

### 11.4 Holds: what stops the engine and waits by name

A hold is something outside the work that stops it or cuts it off, or a stop the engine cannot move by itself.
There are eight: no credit (11.3), a reached daily budget (step 2), a runner that cannot start, a remote that cannot be reached, a refused push (11.1, step 4), a pull request its last visit left as it found it, a batch that used its tries, and a gap in the engine's rounds.
None of them is an attempt, and the engine asks the owner about none of them: each is a named wait.
`next` and `owner` print one line for each hold that stands.
A hold that `stops` work is also the engine's `why`.

**A runner that cannot start.**
When the program of a runner cannot be started, the engine records `runner.fail` with the role, the batch or review and what the system said, once for each such cause, and stops for the round.
The hold says `the <role> runner could not start on <label> at <time> ("<what it said>"): the engine tries it again each round, and the wait ends once an agent of it starts or runner.<role> is changed`; it stops work.

**A pull request as its last visit left it.**
With `pr.status`, a pull request whose every look since its last visit found it as that visit did (7.7.1, item 10), with a gate red, a remark not filed yet or a merge its worker does, gets no visit, and waits by name: `the pull request of B3 (<address>) stands as its last visit found it at <time>: a gate is red; no visit comes until its status changes or the owner answers a question about it, so whoever leads the board looks at it`. It ends when a look finds it otherwise.

**A batch that used its tries.**
A batch whose takeovers and attempts are both used up waits by name: `B3 (cards 12 14) came back 3 times after 1 takeover: the engine starts nothing more on it, and whoever leads the board takes it over or cancels it`.

**What the watch reports.**
The watch reports a reached budget, a runner that cannot start, a pull request as its last visit left it and a batch that used its tries as `stuck` (a batch that used its tries only when it is no `escalated` matter of `decide`, 11.5), once for each (the budget once a day, the runner once for each time it began to fail, the pull request once for each look it stands on), with `the engine waits: <the hold's line>`.

**A gap in the rounds.**
A machine that sleeps, or an engine that is not running, makes no rounds.
When a round comes more than `engine.gap` minutes after the end of the one before, the time between them is a gap.

- An agent that ended in a gap, or within `engine.gap` minutes after it, and left no report or verdict, records `agent.end` with `gap`.
  It is no attempt, and the engine starts it again as it would any batch or review with no live agent.
  It still counts toward the daily budgets, since it ran.
- A check that ends red after running across a gap runs again at once, twice at the most.
  The red run is not recorded, and green after it is not `flaky`.
  A detached run that ends red or is lost across a gap records `run.end` with `gap`, and a new detached run of the same command starts.
- The hold lifts as the credit hold does: when an agent started after the cut one runs for a minute or ends any other way, or when the record shows work after it.
  It stops nothing: `the engine made no round from <time> to <time>: A3 on B1 ended across that gap and counts as no attempt; the engine starts it again` (`A4 runs now` while it does).

**An unreachable remote** (with `deliver pr` only).
A fetch of the target that fails while `git ls-remote <remote>` fails too records `remote.down`.
A remote that answers and refuses the fetch, for example for a branch it lacks, is no hold.
A fetch that gets no answer within `remote.timeout` seconds records `remote.down` at once, with `no answer within <n> s`; git and what it started for the remote (ssh, a remote helper, a credential helper) are stopped.
Every git call to a remote that the tool makes has that limit, so a remote that hangs never holds the engine's round longer.
The next fetch that succeeds, whoever makes it, records `remote.up` and lifts the hold.

- While the hold stands the engine dispatches nothing from that repository and starts no worker and no reviewer there.
  An agent that ends without leaving its work while the remote does not answer records `agent.end` with `remote`: no attempt.
- Every `remote.pause` minutes the engine, when it is on, fetches again by itself.
  No agent is started to try.
- A landing that the remote stopped (a report, an approval, `land`) is tried again by the engine once the remote answers, when `land.auto` is on: it records `batch.retry` and lands as in 7.7.1.
  The refused call says so when the engine is on: `do: nothing more: the engine tries origin again and lands B1 when it answers`.
- The line: `origin cannot be reached since <time> ("<what git said>"); B1 waits to be checked; the next try is due at <time>` (`a try is due now` once it is due).
  What is coming next shows the held workers, reviews and dispatches waiting for `origin to be reachable`.

Without a `worker` runner, `engine on` is refused with the preset command; with a runner of a removed platform, as above.

### 11.5 What waits for the lead

No agent is raised to decide one thing (the owner's word of 2026-12-15: every board has a lead thread). What only the lead decides is a matter of the session that leads the board, and the watch sends each to the lead's thread once, as the event `decide` (7.3), with the command that settles it from that session:

| Matter | What it is | The command |
|---|---|---|
| `stuck` | an open question `--to lead` that holds a card not yet finished (step 6) | `answer Q<n> "<your answer>"` |
| `red` | a check red on the target with a failed result that no criterion of an agreed requirement names and no open defect holds, so nothing is filed for it; or one a criterion was named for after that run, which the check's next run on the target files | `probe <requirement> --test "<check>" --criterion <n>`; or `run <check>` |
| `escalated` | a batch the engine starts no worker on: it used its `attempts` or its review rounds, it was handed out by hand and went stale (steps 4 and 5), or its worker says that every finding it came back for is itself wrong (7.6) | `takeover B<n> --why "…"` or `cancel B<n> --why "…"`; only `cancel` once it used its `takeovers`; for a disputed finding `review B<n> --finding V<n>.<n>` or `finding V<n>.<n> --end --note "…"` |
| `stalled` | a review whose reviewer ended `attempts` times without a verdict (step 3) | `review B<n>` (or `review --debt`), a fresh reviewer by hand, or `cancel B<n> --why "…"` |
| `tick` | a card or tag that waits for his tick (7.3) | `ask … --act "1 tick <card>"` with its five parts, or, once his answer did not tick it, `add … --from Q<n>` for what he says is missing |
| `markers` | a batch that came back for conflict markers (7.7) | `takeover B<n> --worker <name> --why "…"` (or `cancel`), or `fine B<n>` when they are meant to be there |
| `refs` | cards that would go out under no reference or under two (7.3) | `edit <card> --ref <system>:<key>` or `edit <card> --out <reference>` |
| `away` | cards in Ready whose repository has no checkout here (7.4) | `repo add <name> <its folder>` |
| `wait` | a wait nobody holds past `wait.limit` (step 7a, 9.1); a reported batch is no wait while a landing runs in its repository, its merge or its check | the move the wait names |
| `drift` | a drift entry of a review's verdict (7.6) | `drift V<n> <entry> --criterion <requirement>.<n>`, `--card <n>`, `--asked <Q>` or `--words "…"`, with `--note` |
| `doubt` | a reviewer's doubt about a change to what protects (7.6) | `doubt V<n> <entry> --keep` or `--card <n>`, with `--note`; never handed to the owner |

Each matter has a key that stays the same for as long as it does: a batch taken over again, a stalled review started again and given up again, a tick answered again, a group with other cards and a wait that began again are new matters. A matter that is settled leaves the list; one the lead leaves as it is stays in `next` and is not sent again. A stop whose question went to the lead, and a batch that is an `escalated` matter, are not sent as `stuck` besides. The lead decides each by the reading that keeps what exists, with one line why; only what is his goes to the owner, as one question (`ask`).

`next` lists the same matters among its moves, a wait among them only when it is a card's; a board with no lead thread set (`watch thread`, 7.3) shows setting one as its first move.

