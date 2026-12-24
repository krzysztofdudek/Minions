# Behind the conversation

You do not need this page to use Minions: your agent runs the tool for you. It is here for the curious, and for agents. It shows what stands behind the things you say.

## Whose decision it is: `--words`

Some things on a board are yours alone: its goal, its test command, how much is reviewed, the budget, and which cards are worked. The tool records such a decision only together with the words you said, passed as `--words "…"`.

- **Why.** The board then shows which decisions were yours and which an agent made, each with the sentence it came from. `minions filed --all` lists what was recorded in your name since the start of today.
- **What needs them.** Starting a board, filing a card of your own, accepting or putting away a card, and changing any setting except six small ones: `wip`, `batch.max`, `stale`, `pr.open`, `pr.visit` and `pr.visit.max`.
- **What happens without them.** A card filed without words is an agent's idea and waits in Ideas. With its plain line it is listed in `minions owner` for you to accept or put away:

  ```
  1. idea 1 · Export to CSV: You would share your lists   → minions accept 1 --words "…"
     or put it away: minions drop 1 --why "…" --words "…"
  ```

  A setting without words is refused:

  ```
  minions: setting mode is the owner's: it needs his exact words
  try: minions mode fast --words "<the owner's exact words>"
  ```

- **How an agent uses them.** In a session you say what you want in your own sentence. The agent passes that sentence on and is told never to write one for you.
- **What they are not.** A lock. Agents and you are one user of the machine, so the words are a record that you can read, not a proof of who typed.

## Areas and batches

`--area` names the part of the code a card touches: `--area search`, `--area billing/tax`.

- Cards of one area go to one worker in one batch. No two batches that are open at the same time share an area, so two workers do not meet in the same files. A reported batch that a question holds does not keep its area closed: other cards of that area can start in a new batch while the question is open. The same holds for a batch a question stopped, while every card still open in it waits on an answer.
- When an agent files cards for you, it sets the area, and you can change it: `minions edit 4 --area search --words "…"`.
- A card with no area is still worked. The tool then cannot keep it apart from the others and says so: `no area: collisions are not checked`.
- Three batches are open at once by default: `minions set wip 2`.
- If two batches touch the same files after all, the second landing finds the conflict in its own copy. Your branch is not touched, and the batch goes back to its worker with the files named.

## What a tag, an area and a kind of agent are for

Three things sort the work, and each does one job. Keep them apart.

- **A tag is the work.** A release, a feature or a batch of fixes is a tag, and it ends. You close a release once its cards are finished. Tags form a tree with `--parent`, and a tag counts the cards of the tags under it.
- **An area is the part of the product, and it stays.** Cards of one area go to one worker in one batch, so an area says where the work happens. Set it with `--area`.
- **A reference is a pointer, never structure.** A ticket, a meeting or a mail outside the board goes on the card with `--ref <system>:<key>`. The card keeps its place on the board.
- **A kind of agent is a role at one difficulty.** `agents.worker.hard` is the worker that a hard card starts with, and `agents.reviewer.hard` is its reviewer. The card's `--difficulty` chooses the kind of agent, and its `--class` chooses the review. You set the model of each kind.

A finding about one card goes into that card: into its document (`minions edit <card> --doc <file>`), into a question about it, or into a new card filed with `--from`. It is not a rule. A rule holds for a release, an area, one card or the whole board, and it goes to the scope that matches:

| The rule holds for | Scope |
|---|---|
| one release, and the features under it | `tag:release:0.5.0` |
| one part of the product | `area:cart` |
| one card, and the cards that came from it | `card:1` |
| everything, when you say so | `all` |

This example files a release with two features and three rules, one for each kind of scope. The shop's requirements come first, because a card that changes the product holds no text: it names the criterion it brings the code to. Run it as written in an empty folder. The last four lines show where each rule holds: the lead's list holds those that hold for no card.

```
minions init "Run the shop" --check "fast=npm test" --words "Run the shop and ship the next release."
minions tag release:0.5.0 --title "Release 0.5.0" --c "[owner] The release is good to ship" --words "Release 0.5.0 is the next version."
minions tag feature:search --parent release:0.5.0 --words "Search is in the release."
minions tag feature:cart --parent release:0.5.0 --words "The cart is in the release."
minions add "The shop sells" --kind requirement --plain "A customer finds a product and buys it." --words "The shop sells."
minions add "A product is found by its code" --kind requirement --from 1 --plain "A customer finds a product by typing its code." --c "[see] a product code finds its product" --words "Search by product code is in the release."
minions add "The cart keeps the price" --kind requirement --from 1 --plain "A customer sees the price they were shown." --c "[see] the cart price matches the product page" --words "The cart keeps the price."
minions add --under 2.1 --tag feature:search --area search --words "Search by product code is in the release."
minions add --under 3.1 --tag feature:cart --area cart --words "The cart keeps the price."
minions decide "Every release names each feature in its notes" --scope tag:release:0.5.0 --words "Name every feature in the notes."
minions decide "Prices in the cart include tax" --scope area:cart --words "Show the tax in the cart price."
minions decide "The old search box stays until the new one is confirmed" --scope card:4 --words "Keep the old search box until I confirm the new one."
minions rules tag:release:0.5.0
minions rules area:cart
minions rules lead
minions rules 4
```

To move an existing board into this shape, make three changes, one at a time:

1. Give each release its tag with its criteria: `minions tag release:<version> --title "…" --c "…" --words "…"`. Put each feature tag under it with `--parent`.
2. Where a tag names an area, such as `search`, give its cards the area with `--area`, and the feature tag they belong to. `edit --tag` gives a card exactly the tags it names, so the list you give is the list it keeps.
3. Move each rule scoped to such a tag to the area: `minions decide "<its text>" --scope area:<area> --replaces D<n> --words "…"`. Check it with `minions rules area:<area>`.

The example below starts from an empty folder. It files the search work under a tag named `search`, with a rule on that tag, and then makes the three changes.

```
minions init "Run the shop" --words "Run the shop."
minions add "The shop sells" --kind requirement --plain "A customer finds a product and buys it." --words "The shop sells."
minions add "A product is found by its code" --kind requirement --from 1 --plain "A customer finds a product by typing its code." --c "[see] a product code finds its product" --words "Search by product code is wanted."
minions add --under 2.1 --tag search --words "Search by product code is wanted."
minions decide "Search results link to the product page" --scope tag:search --words "Search results link to the product page."
minions tag release:0.4.0 --title "Release 0.4.0" --c "[owner] The release is good to ship" --words "Release 0.4.0 is the version before."
minions tag feature:search --parent release:0.4.0 --words "Search is in the release."
minions edit 3 --area search --tag feature:search --words "Search is the area, and the release holds it."
minions decide "Search results link to the product page" --scope area:search --replaces D1 --words "Search results link to the product page."
minions rules area:search
```

## One board per topic

A board does not have to sit at the top of a repository. Run `minions init` in any folder, for example one folder per piece of work in a notes repository, or a folder that git does not see at all. The record is `.minions/` in that folder, and you run the board's commands from there.

- **Cards name their repository.** Tell the board where each one is checked out, `minions repo add api ~/code/api`, then file with `--repo api`. When that repository's main line is not named like the board's target, name it once: `minions set target.api master --words "…"`. A card without `--repo` works the board's product. At the top of a repository `minions init` names that repository as the product; elsewhere you name it: `minions set product api`.
- **A board with no product holds plain work.** Notes, research, calls to make: you file each with words of its own, it is worked in the board's folder, and its report finishes it, with no branch, landing or changelog line. A card with no criterion waits after its report until the session that leads the board closes it. Such a board takes no requirement and no card with `--repo` until you name a product, and what you filed before stays plain work.
- **Each card is checked and merged in its own repository.** The board has one set of check commands and runs them in the batch's copy of that repository, so every repository has to answer to them.
- **One target branch for all.** It is the branch checked out where you ran `init`, or `main` in a folder with no repository. `--target <branch>` picks another.
- **Where the working copies go.** `minions set worktrees "{repo}.trees/{name}" --words "…"`. `{repo}` is the repository's folder name, and a relative path starts beside that repository.
- **More than one machine.** Start the board in a repository it does not work on, such as a workspace: in a folder of a repository that has a remote, such as a topic of a workspace, it is shared from the start (`--local` keeps it on one machine); at the top of a repository the board works on that repository and stays local, and `minions share --words "…"` makes a local board shared later, keeping every card and number. Commit its folder there once, so the other clones know the board. Until the record is pushed, `minions next`, and `minions health` say that it is local or not pushed yet, with the command that changes it. A code repository the board changes never carries the record: point the board at those with `minions repo add`, and `minions sync` refuses one of them. Its events stay out of git: allow the push, run `minions sync`, and run `minions sync` on a new clone before anything else. From then on `minions sync` carries the record on a branch of its own, `minions-record/<id>`, and never touches your working copy: no pull, no checkout, nothing staged. It pushes that branch only after you allow it once for this board: `minions set sync.push true --words "…"`. Every machine writes a file of its own. Numbers come from the machine that drives the board: for cards, batches, reviews, questions, rulings, runs, probes and agents alike. What another machine files carries a label until the driving machine gives it a number on its next sync, such as `gaia-3` for a card and `Bgaia-b1` for a batch. The label keeps working afterwards, and a number never changes once it is given. If two machines ever wrote one file, sync stops and names it, and the board says since when it stands unsynced. `minions hub` runs it for every shared board it holds, once a minute (`--sync-every <seconds>` to change that). Without the hub, call it from a timer of your own, for example the cron line `*/5 * * * * cd "<the board's folder>" && minions sync`. On a new machine run `minions repo add` again, because the paths stay local. Pull the code repositories too. Pictures travel with the record, the log stays on the machine that made it for 14 days (`log.days`), and those of finished work leave its branch after 30 days (`sync.keep`); working copies stay on the machine that made them, so finish a batch where it was started. Sync before you hand out work: a machine that has not seen the other's latest record can start the same card.

## One process for the whole machine

`minions hub` finds the boards of the machine and drives every one whose engine is on. Each board gets an engine process of its own, so a busy board never holds up another. Tell it where your boards are once: `minions hub find add "~/repos/*/*"`.

- **Turning a board's engine on or off** works as before: `minions engine on --words "…"`. The hub picks the change up within a few seconds.
- **A limit for the whole machine.** Each board starts at most `wip` batches, and with many boards that adds up. `minions hub agents 4` lets at most 4 agents run at once on this machine, over every board. A board that hits the limit waits for a seat. A free seat goes first to the waiting board that runs the fewest agents. `minions hub agents` shows the limit and who waits, and so do `minions hub --status` and each board's health. `minions hub agents none` removes the limit.
- **One full test suite at a time.** A board's checks are full test suites, and several of them at once (workers proving their work, a landing checking it, other boards) load the machine until timing tests fail. A run of a configured check therefore waits for a free place among the suites of the whole machine, and says so: what runs now and how many wait ahead. A landing's check goes ahead of a worker's proof run. `minions hub suites` shows the limit, what runs and what waits; `minions hub suites 2` lets two run at once, `minions hub suites none` removes the limit, and the default is 1. Virtual machines on one host can share the limit: `minions hub resource suites --keeper <address>` on each of them puts its suites in the host's line. Probes do not wait for it. Whatever the limit, the checks themselves run one at a time on a machine, unless the command of a check keeps its own time in a queue of its own (`checks.<name>.queues`), as `lease cpu -- …` does.
- **One hub per machine.** A second hub starts nothing when the first one runs with the same settings, and says which hub holds the port.
- **Stopping the hub** (`minions hub --stop`) returns once the hub and its engines are gone, and leaves every engine on in its record. An engine in the middle of a landing ends it first, and the stop says what it waits for; you can end that wait with Ctrl-C, and the engine still ends by itself. The next start goes on from the records.
- **A shared board** has an engine on each machine that turns one on: `minions engine on` and `engine off` change that machine only, and it takes only the cards under its own `engine.tags`. `minions stop --hard` stops the agents of every machine at its next sync, and `minions start` starts them again.
- **What the work stands on.** The first line of `minions hub --status` says what holds the work now: you (and how many things), the gates of pull requests, credit, people outside, a place this machine cannot reach, or nothing. Each board has the same line, and stale work is listed with its move. `minions owner` lists what waits on you on a board, and you answer in the chat. Another program can show you the same list and bring back the option you picked: it reads the list with `minions owner --json` and records your answer with `minions say`. A text that is to go out from your board is shown to you there whole, with whom it goes to, and nothing of it goes out before your yes.

The hub runs on port 4516 unless `--port` or `"hub": { "port": … }` in `settings.json` says otherwise. It keeps nothing of its own, so it fits a user service. The tool installs none; copy one of these.

Linux, `~/.config/systemd/user/minions-hub.service`, then `systemctl --user daemon-reload && systemctl --user enable --now minions-hub` (and `loginctl enable-linger $USER` to keep it running without a login):

```
[Unit]
Description=Minions hub

[Service]
ExecStart=/usr/bin/node /path/to/minions/skills/minions/scripts/minions.mjs hub
Restart=on-failure
KillMode=process

[Install]
WantedBy=default.target
```

macOS, `~/Library/LaunchAgents/com.minions.hub.plist`, then `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.minions.hub.plist`:

```
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.minions.hub</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/node</string>
    <string>/path/to/minions/skills/minions/scripts/minions.mjs</string>
    <string>hub</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>/tmp/minions-hub.log</string>
  <key>StandardErrorPath</key><string>/tmp/minions-hub.log</string>
</dict>
</plist>
```

`KillMode=process` matters. Agents and check runs are started apart from the hub so that they outlive it, and the next engine picks them up. With any other setting, systemd kills every one of them at each stop or restart of the service. On macOS, launchd stops only the hub's own processes, so the plist needs nothing for this.

Put your own paths in place of `/path/to/minions` and of `node` (`which node` prints it). A service has no shell profile, so the runners the boards use must be on the service's `PATH`: add `Environment=PATH=…` to the Linux unit, or an `EnvironmentVariables` dictionary to the plist.

## Kinds of card and their risk

- A card is a `task` unless you say otherwise. `--kind defect` marks something that is wrong now, and `--kind idea` a suggestion, which waits in Ideas until it is accepted.
- A card that changes the product names what it brings the code to, `--under <requirement>.<n>`, and has no title or text of its own: it reads as those criteria do, and follows them when you change them. Your agent proposes the requirement first when none says it yet. Your own tasks, and work whose result is only shown or recorded, keep their own words.
- A defect names the criterion it breaks and what shows it: the test that fails (`--test "<test name>"`) or a probe, a command that exits 1 while the defect exists: `minions add --kind defect --under <requirement>.<n> --probe "<command>"`. On a criterion a person judges, what was seen is enough (`--seen "<what was seen>"`). The tool runs the probe at once and refuses one that passes. The command is kept whole, as text, and names only files of your repository: a longer check is a program written inside it (`node -e "…"`), and one that names a file outside the repository or in the board's folder is refused. In a checkout with a dev container, the first run waits for dispatch or for `minions probe <card>`, so filing starts no container. The probes of working copies that lie in one folder of their own run in one shared container, so a new copy builds nothing; a project whose dev container has a setup command such as `postCreateCommand` gets one for each copy. `minions set probes.container off --words "…"` runs the probes on the machine instead. Any other failure, an error the probe does not catch included, says the probe could not look (its setup broke, the code lacks an option it uses), so it shows nothing: such a probe is refused, and a defect whose probe fails that way on the target is not given to a worker. A probe written as a script exits 2 when its setup fails. While the defect is in work, that criterion reads not met, also when its own tests pass, and a release counts it as a gap; it comes back once the test or the command passes, or the defect is finished or put away.
- A probe can itself be faulty, so that finished work never passes it. The card's worker may then replace it with one that guards the same thing. The new probe has to fail on a commit from before the fix and pass on the finished work, and a reviewer judges it before the batch lands. A probe that would guard less, or no probe in its place, needs your words.
- A requirement or a matter an agent files carries a plain line for you, `--plain "…"`: one to three sentences in your language on what goes wrong, when you would meet it and what you lose without it. You read it first, in `minions show` and in the question the lead writes up for you from it; the title and the why stay for the agents. The tool refuses one without it. Your own need none, and a card that names a requirement's criteria reads as they do.
- The risk of a card is its class: `--class routine`, `standard` (the default) or `critical`. [review.md](review.md) says what each means and how much review it gets.

## Checks

- A board has at least one check. Each check runs at one of three moments: before every landing, every N landings on the target's tip, or only before a release. The first check the board was given runs before every landing, the others before a release, and `init` says which is which. `minions set checks.<name>.when landing|release|<N> --words "…"` changes it.
- A probe proves no criterion and leaves the record once its card has landed and it has passed there: no landing, gate or release runs it again.
- A slow suite: give the board a fast check for landings and a full one for the end, `--check "fast=…" --check "full=…"`. `minions run full` runs the full one, and `minions gate` runs every check that has not run at the tip and says whether the board is ready to release. A check that reads the CI result of the pushed branch, such as one that fetches the CI's report, is named with `minions set checks.<name>.ci true --words "…"`: the engine then runs it once after each green or red CI result, with `MINIONS_CI_BRANCH` set to the branch that CI ran for, and no check runs after a CI result unless it is named so.
- A check that needs a database or a network runs like any other command of yours. The tool starts it in the batch's copy of the repository.
- A check can read its outcomes from a run made elsewhere, such as your CI. Your CI keeps each run's JUnit report as an artifact. The check's command fetches the report of the run for the commit into the folder the check runs in, and exits 1 when the run did not pass or the report is not there. `minions set checks.<name>.outcomes junit <report file> --words "…"` names the report, and the tool then records each test with its outcome. The tool removes the report once it has read the outcomes, so the report is gone after the run; the record keeps each test's name and outcome, not a failure's message or stack. Minions' own repository does this with `scripts/fetch-junit.mjs`.
- A check that goes red and then green on the same commit is recorded as flaky, and each result that changed gets one defect marked flaky.
- Every check stands under a requirement you agreed: a result that fails files its defect under the criterion that names it, or the one that names the check, whoever ran the check on the target: a landing, the engine, `minions gate` or you. `next` and `health` list the checks that have none.
- Without any check, work lands unverified by a machine, and the board says so on every landing.

## When something goes wrong

- **An agent stops in the middle.** The engine starts a worker again on the same batch. After the same batch has come back three times, it starts no worker on it: the session that leads the board decides, sent it by the board's watch, settles it within your rules, the board's and your general ones, and asks you what they do not settle.
- **You have uncommitted work.** A landing is made in the batch's own copy and then moves your branch forward. If your uncommitted changes overlap what lands, the landing waits and says so.
- **You want it to stop.** `minions engine off --why "<one line>"` for one board (the start of each session then says since when, who and why), `minions hub --stop` for all of them. Cards in work stay in Doing with their branches. The record on disk is the whole state, so `minions engine on --words "…"` or the next `minions hub` picks up where it was.
- **A landed batch was a mistake.** `minions revert B1 --why "…"` undoes its merge commit and puts its cards back in Ready.
- **A batch is stuck with its worker.** `minions takeover B1 --why "…"` gives it to a fresh worker, and `minions cancel B1 --why "…"` puts its cards back in Ready.
- **It has a question for you.** The question comes with a default. The cards that wait on it stay waiting until you answer, unless a sentence of yours lets such work go on with the default: `minions answer Q1 --pick 1 --words "…"`. Answer with an option, or in your own words: those make no rule and start nothing until your agent has written down how it reads them, and it tells you how. Your answer stays on the board until the work it asks for is done.

## A session that is not the console

The session you talk to leads the board: it is the **console**. You can have other sessions that only feed it and read it, such as a daily pass over your tracker, a pass over your meetings or an analysis. They use the same commands. From a folder outside the board's, each command takes `--root <the board's folder>`.

**Give each one a name.** Set `MINIONS_BY=<name>` in its environment, such as `jira-pass`, or have it add `--by <name>` to every command that records. The board then shows what that session filed and decided. A rule's `by:` cannot pick it: it matches only the agents the tool named. With the variable set, the session is told at its start that it is not the console. Without a name it is recorded as `lead`, like the console.

**What it does:**

- **Sees what is there**: `minions filed --ref jira:ABC-12`, `minions show ref jira:ABC-12`, `minions list cards` (also `tags`, `areas`, `decisions`, `questions`, `refs`), `minions show <card>`.
- **Files with where the thing came from**: `minions add --under <requirement>.<n> --ref jira:ABC-12 --once`, or a proposed requirement when none says it yet, with `--from <cards>`, `--related <cards>` and `--doc <file>` where they apply. The card waits in Ideas unless a rule of yours lets it in, or it is a defect that a failing command shows in work you asked for.
- **Attaches to a card that exists**: `minions edit <card> --related <cards>`, `--from <cards>` (a card of another board the hub finds is written `<board>#<number>`), `--ref …`, `--doc <file>`, and `minions exhibit <card> <file>`. `--ref` adds to what the card has, `--unref` takes one reference away, `--replace-ref` replaces the whole list, and `--doc` replaces the card's document.
- **Writes your rules in for you**: `minions decide "<text>" --scope card:<cards> --words "…"` (or `area:<a>`, `tag:<t>`). A rule is only your words: an agent without them is refused, the session that leads the board included. A rule without a scope is refused too, with the scopes to choose from. Replacing a rule without your words (`--replaces D<n>`) only proposes the change, and the rule holds as it reads until your yes. What no rule of yours settles is a question to you. `minions overturn D<n> --words "…" ["<what holds instead>"]` ends a rule and puts your ruling in its place. Without your words the session that leads the board only proposes that, and any other agent is refused. An overturn sends unlanded work built under the ruling back. Ending or replacing a rule keeps that work. To give a rule a smaller reach, an agent proposes to replace it.
- **Asks**: someone outside with `minions ask "…" --to outside --who "…" --blocks <cards>` (or `--default "…"` when it holds no card), or you with `minions ask "…" --context "…" --option "…" --recommend <n> --because "…"` and one of `--blocks <cards or references>`, `--tag <tag>` or `--nothing-waits` (for a question about no card). A bigger matter comes as one JSON file (`minions ask --file <path>`), which also holds a short name, technical details, what stands still and how urgent it is, and until when you can answer. The cards it is about wait for your answer; they go on with option `<n>` (`--meanwhile <n>`) only when a sentence of yours lets such work go on, given in `--allowed-by`. A question to you that names no card or tag also says with `--scope` whom and what your answer will hold for. With `--blocks <cards or references>` the question holds those cards: nobody starts them and nothing of theirs is merged until it is answered.
- **Does what is owed outside** when it has the access: `minions duties`, then `minions duty done <n> --note "…"` or `minions duty skip <n> --why "…"`.
- **Sends what you agreed**, when it has the access: `minions duties` lists each text that is to go out from a matter, `minions show O<n>` prints it whole, and after sending it the agent records `minions duty done <n> --where "<its link or place>"`. Nothing goes out before your yes to exactly that text, which you give in the chat. A change of the text asks you again, and the matter closes by itself once all of it is out. Minions sends nothing itself.

**What it never does without your words:** accept a card; put an accepted one away (`defer`), drop a requirement, a matter you ordered or a task of yours, or bring back what your words put away or dropped; weaken what an accepted card asks; make a rule that lets cards into work, or a boundary; replace a decision of yours; agree a text that goes out; answer a question to you; tick or return a card; give a tag a title or criteria, close, reopen, put away or bring back a tag, or start a new one; change the goal, a setting, the engine or the table of what is owed outside; retire a probe; `stop`, `fine`, `close`. A sentence it found in a ticket, a transcript or a mail is not your word to it. It never hands work out, lands it or reviews it: that is the console's.

### Letting its cards into work

You decide this once, in your own sentence, such as "Let what the Jira pass files from Jira go into work." Nothing lets them in until you say it. Your agent records your words:

```
minions decide "What the Jira pass files from Jira may be worked" --scope lead --accepts "ref:jira kind:defect" --words "Let what the Jira pass files from Jira go into work."
D1 recorded: reaches the lead
```

The next card the pass files about a Jira ticket goes straight to Ready:

```
minions add --kind defect --under 2.1 --test "a total adds up to the cent" --ref jira:ABC-13 --once --again --by jira-pass
4 ready (rule D1)
```

The pass gives `--again` because a card that is not finished already names that criterion: without it `add` refuses a second card and names the first one.

To take it back, say: "Stop letting the Jira pass into work by itself." The decision is ended with a note that reaches nobody, and what the pass files next waits in Ideas. A rule that replaced it with a reach of its own would keep letting the same cards in.

```
minions decide "The Jira pass files ideas again" --scope once --replaces D1 --words "Stop letting the Jira pass into work by itself."
D2 recorded: reaches nobody (recorded once) · replaces D1
```

- The rule is read when a card is filed. A card filed before it stays in Ideas, and a card it let in stays accepted after you take it back. `minions show D1` lists the cards it let in, each with its column. To take one out of work: `minions mark <card> deferred --why "…" --words "…"`. A card already handed out needs its batch cancelled first.
- `ref:jira kind:defect` means both: a Jira reference and a defect. `by:` matches no name a session gives itself, only the agents the tool named.

## The commands

| To | Run |
|---|---|
| start a board | `minions init "<goal>" --check "fast=<your test command>" --words "…"` |
| say what the product promises, file a card for it, accept an agent's | `minions add "<title>" --kind requirement --c "[run] …" --words "…"` · `minions add --under <requirement>.<n> --words "…"` · `minions accept <cards> --words "…"` |
| see the board and the next move | `minions next` · `minions show <card>` |
| see what waits on you | `minions owner` |
| hand out and hand in by hand | `minions dispatch <cards>` · `minions report <batch>` |
| review | `minions review <batch>` · `minions review --debt` |
| let the engine do it | `minions hub find add "<folder>"` · `minions engine on --words "…"` · `minions hub` · `minions hub --stop` |
| record a batch's pull request, with delivery through pull requests | `minions pr <batch> <address>` |
| land a batch by hand, after its pull request is merged too | `minions land <batch>` · after a squash or a rebase: `minions land <batch> --commit <commit>` |
| undo a landing | `minions revert <batch> --why "…"` |
| end a board | `minions close --words "…"` |

`minions help` lists every command and `minions help <command>` prints one command's usage. A refusal ends with the corrected command.

## Your pull requests and your CI

Minions pushes your work only when you say so. By default it merges each finished batch into your branch once the check is green. Push that branch and open a pull request when you are satisfied, and your CI runs as it always did.

Your repository carries no sign of the board. Commit messages, branch names, pull requests and code never name Minions, a batch, a probe or a card number: agents write them by your repository's own rules, and the board keeps which commit serves which card in its own record. A landing is a merge commit with the message the worker wrote, as for a pull request; `minions set land.join squash --words "…"` lands one commit instead, and `ff` lands the batch's own commits. `minions set branches "feature/{name}" --words "…"` names the branches the tool makes the way your team does. The one exception is the repository of Minions itself.

To land straight on a branch of your remote, run `minions set deliver push --words "…"`. The tool fetches that branch, merges the batch onto it, runs your check on this machine and pushes the result, never by force. Every machine of a shared board then starts from what the others landed. A shared board asks you to choose this way or pull requests before it starts a card, because work that lands on one machine only would not reach the others. Work that landed on your machine before you switched has to be on that branch first: `set` names those cards and prints the `git push` that brings them there, and no card starts until then. Commits of your own in your checkout are never pushed along. When the remote refuses the push, for example on a protected branch, the tool says so and lands nothing. Your CI on that branch runs after the landing, so choose a branch your CI runs on: for Minions itself that is its working branch, not `main`.

To send the work through pull requests, run `minions set deliver pr --words "…"`. A finished batch then waits for its pull request instead of moving your branch.

- **The check comes first.** When a worker reports, the tool fetches the target from `origin`, or from the remote that `deliver.remote` names, and runs your test command on the batch merged into it. Green moves nothing. Red sends the batch back to its worker. If the target itself is red, the batch waits instead, and the tool files a defect card for it.
- **The agent opens the pull request.** The worker's agent pushes the batch's branch and opens a pull request with the tools it has: into the target, or, for a stacked batch, into the branch of the batch below it. It then records the address: `minions pr B1 <address>`. Your CI runs on the pull request as it always did.
- **One request per pull request.** A pull request serves one request, so with `deliver pr` a batch holds cards of a single request: the same tags and the same outside references, such as a Jira ticket. `minions dispatch` refuses a mix and names the split. `minions next` never proposes a mix.
- **Stacked pull requests.** A batch may start while the batch before it waits in an open pull request. That is allowed when its cards wait for cards of that batch, or when its area is held by batches that are all in open pull requests and it stands on the top of their stack. It starts from the reported work of the batch below, and its pull request goes into that batch's branch. Merge the pull request of the batch below first. The tool tells the batch on top what to merge in when the batch below lands. A stack holds at most `pr.depth` batches: the default is 2, and `1` allows no stacking. If the batch below is cancelled, or reverted after it landed, the batch on top is refused until you cancel it, and its cards then go back to Ready.
- **Land it once it is merged.** With the engine on, the tool lands the batch on its own once its pull request is merged. It fetches the target and looks for the work there, whatever way the pull request was merged. If the target holds more than the checked work, for example other changes squashed in, the tool says so and lands nothing. With the engine off, run `minions land B1` after the merge, and the tool fetches the target and looks for the work in it. After a merge commit or a fast-forward, it finds the work without help. After a squash or a rebase the target holds new commits, so name the commit that brought the work: `minions land B1 --commit <commit>`.
- **A visit looks after the pull request.** With the engine on, nobody waits with the pull request open in a session. The engine starts a short visit when a pull request is recorded. With `pr.status` set, the tool looks at it every `pr.visit` minutes, 30 by default, and the engine starts a visit at once when a gate turns red or a remark is not filed yet; while that command cannot answer, a visit looks after the pull request every `pr.visit` minutes, the period doubling up to `pr.visit.max` while it waits on someone. Without `pr.status`, nothing starts another visit on a clock: a card that joins the pull request, or `minions pr B1 --wake`, brings the next one. The visit opens the pull request if it is not open, fixes a red check, records what it saw and ends. A visit never writes under the pull request: it files each remark as a card or as a question for you, with the remark's address, and you answer people yourself. A pull request that waits only for your merge gets no visit and shows in `minions owner`.
- **You say who merges.** `minions set merge.by worker --words "…"` lets the visit merge once the forge allows it, by the forge's own merge. The default is `owner`: you merge. A named repository has its own setting, `merge.by.<name>`.
- **A fix for a remark goes into the same pull request.** When you accept a card that came from a remark, it joins the batch of that pull request, and the next visit makes the fix there.
- **Open pull requests have their own limit.** A batch that waits for its pull request frees its worker. `pr.open`, 3 by default, caps how many wait at once; while that many wait, nothing new starts.
- **A closed pull request sends the batch back.** `minions pr B1 --closed --why "…"` sends the batch back to its worker and forgets the pull request.
- **An unreachable remote holds the batch.** While the remote cannot be reached, the batch waits. A remote that does not answer within `remote.timeout` seconds, 60 by default, counts as unreachable too. With the engine on, the tool tries the remote again every `remote.pause` minutes, five by default. Once the remote answers, it tries the held landing again.

Undoing a batch takes a pull request too. `minions revert B1 --why "…"` makes the undo on a branch of its own, and your agent opens a pull request from it. When that is merged, run `minions revert B1` again, with `--commit <commit>` after a squash or a rebase. The cards go back to Ready once the target holds the undo. When that pull request is closed instead, `minions revert B1 --closed --why "…"` forgets the undo, and you can make it again later.

A board is one person's on one machine, unless it is shared (started in a folder of a repository that has a remote, started with `--shared`, or shared later with `minions share`), which keeps its record in git (see [One board per topic](#one-board-per-topic)). A shared board was not tried with a team yet.

## The CI of a push

With `push.branch` set (`minions set push.branch next --words "…"`), the tool pushes the target to that branch after its landings. The tests of one branch run one at a time, so the tool waits for the CI of a push before it pushes again, and then pushes everything that landed meanwhile in one push. It reads that CI through the command `push.ci`, and a pull request's gates through `pr.status`.

This goes on with the engine off. The hub looks once a minute at each board that has `push.branch` set: it pushes what landed and reads the finished CI run onto the board. It starts no batch, no review and no agent. Without the hub, a landing waits for the push until one runs, and `minions next` reads the CI of what was pushed before. `minions stop` stops the pushes too.

A board in a repository whose remote is on GitHub gets both commands when `minions init` makes it: `node "{templates}/GitHub CI.mjs"` and `node "{templates}/GitHub pull request.mjs"`, the ready scripts that come with Minions. They read the runs with `gh`, which must be installed and signed in on the machine. Nothing else needs setting there. A board made before this version with `push.branch` set has no `push.ci` either. On GitHub it still reads the CI with the same script: its pushes wait for the CI, and a red run files a defect. A job that never ran is not a red run: the tool asks GitHub to run it again, up to three times for a commit, and then shows it as waiting for a runner. When a whole run was cancelled, the tool asks for nothing, because a person may have stopped it on purpose, and names the jobs that never ran. A pull request is not red for a check whose job never started: its gates stay pending, and no agent is raised to mend it. Nothing needs setting there. A `push.ci` set by hand replaces the script.

For another host, the agent that sets up the board writes the command. It is a program that runs in the checkout and answers about one pushed commit. It is kept outside the repository it checks, for example beside the board, and never committed into that repository. The tool gives it these variables: `MINIONS_PUSH_COMMIT` (the commit pushed), `MINIONS_PUSH_BRANCH`, `MINIONS_PUSH_REMOTE` and `MINIONS_PUSH_AT` (the time of the push). The program prints one JSON object and exits 0, in one of three forms:

- `{"state":"passed"}`: the CI of the commit is green.
- `{"state":"red","failed":[{"name":"CI","url":"…","jobs":["test (ubuntu)"],"tests":["the search box opens"],"files":["tests/search.test.mjs"]}]}`: the CI is red. The tool files one defect that names the failing jobs and tests. Give at least one entry in `failed`.
- `{"state":"not answering","ended":false,"said":"the run is still going"}`: the next push waits. List the runs of the pushed commit that the program read in `runs`, each as `{"id","name","conclusion","url"}`. With `"ended":true` nothing waits. If a run of the commit was ever listed, or answered `passed` or `red`, the tool shows that it ended without a result, with `said`. If none was, the tool shows that no CI run came for the commit, with `said` when there is one. Without `said`, on a commit with no answer on record yet, it shows that only two minutes after the push, since GitHub may take that long to list a new run.

If the program exits with 127, the check cannot run on this machine. Nothing waits, and the tool shows the CI as not followed. Any other exit code, or output that is none of the three forms, makes the next push wait until the CI of the last push has a green or red result, and the tool shows the first line the program printed to its error output.

Set the command with `minions set push.ci "node <path to the program>" --words "…"`. The tool refuses a command that holds a literal address or key, so the program reads its token from the environment of the machine. Without `push.ci` on a GitHub remote the tool reads the CI with the ready GitHub script; elsewhere it pushes after each landing, follows no CI, and shows no warning about it.

## Windows

The tool itself runs under `cmd`, PowerShell and Git Bash, and `bin\minions.cmd` starts it. The examples on this page are written for a POSIX shell: on Windows, run them in Git Bash.

## The plugin and a clone

The plugin puts the `minions` command on the path of the agent's own shell. A clone gives you the same command in a terminal of your own. Keep the two at the same version: `minions --version` prints it.

In a clone, `scripts/test.sh <files>` runs the named tests. Without files, `scripts/test.sh` refuses on a machine: the whole suite runs on GitHub. `MINIONS_TEST_PROCESSES=1 scripts/test.sh <files>` starts the tool as a process for every command, the way CI runs the tests. `scripts/test.sh --program <file>` runs another program of the repository in the same place. All of them run in the project's dev container, so Docker and the `devcontainer` command must be installed. For `scripts/test.sh`, the working copies of a clone that lie in one folder of their own share one dev container with it, the same one their probes run in. Every other checkout keeps a container of its own and takes the same image, which is built only when the machine has none of that `.devcontainer`; two runs that need it at once end with one build, and a build that writes nothing for five minutes is ended and tried once more. The first run builds the dev container's image. A long run goes to GitHub instead: `node "scripts/Long run.mjs" <name> <tip> faults <test file> [<test file> …]` plants faults in a committed tip there, waits, and gives the output and exit code `scripts/Plant faults.mjs` would give here; `--list <file>` takes faults written by hand. The same command takes `tests <test file> …` for named files run whole, `rounds <n> <test file> …` for the same files over and over, `costs <test file> … [--base <ref>]` for what each file costs, and `record <test file> …` or `record all` for tests of the tool on the new form of the record that is being tried. The short test files of a change run here.
