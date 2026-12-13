---
name: minions
description: Runs a board of cards that the owner and agents shape together, and a crew of agents that works it for days without drifting from what he asked. Work moves in batches, the tool observes every proof and lands the work itself, probes stay on guard, review follows risk. Use when the owner invokes /minions with a goal, when a .minions/ directory exists in the checkout or above it (the session start shows its state), when work splits into more cards than one agent can hold, or when the owner asks to see or steer the board. An agent raised with a worker, reviewer or lead brief follows only that brief and does not read this skill.
---

# Minions

A board of cards, a tool that keeps its record, and an engine that runs agents over it. You are the **console**: you shape the board with the owner and, while the engine is off, you may drive it by hand. The tool's answers carry the next command; this page says only what the tool cannot.

## The model

- **Kind.** `task` (the default: work to build or change), `defect` (something wrong now, best filed with a probe), `idea` (a suggestion, not work yet), `requirement` (something to agree on; the tasks cut from it are the work; each `[run]` criterion of it is proven only by its own test, `minions probe <requirement> "<command that runs only that test>" --criterion <n>`, or by the names of tests of the project's run, `minions probe N --test "<test name>" --criterion <n>`; never by the whole suite).
- **Class and difficulty.** Class is the risk and chooses the review: `routine`, `standard` (the default), `critical`. Difficulty is the kind of work and chooses the kind of agent that starts the card: a role at one difficulty, such as `agents.worker.hard`. The owner sets the model of each kind.
- **Tag.** A tag is the work: a release, a feature or a batch of fixes, and it ends. A tag is `<name>` or `<family>:<name>`, such as `feature:search` or `release:0.5.0`. Tags form a tree with `--parent`, and a tag counts the cards of the tags under it. A release is a tag of the family `release` with criteria. Only the owner closes a tag, and closing is refused while a card under it is unfinished.
- **Area.** The part of the product a card touches, and it stays. Cards of one area go to one worker in one batch, and two batches never share an area.
- **Reference.** A ticket, meeting or mail outside the board, filed with `--ref <system>:<key>`. It says what a card is about and gives it no structure.
- **State.** The column a card stands in, and what the engine does with it:
  - `ideas`: not accepted; nobody works it. The owner accepts it or puts it away, except an idea about work he commissioned, which the lead decides.
  - `considering`: taken in by the console with `consider`; nobody works it. The engine raises a lead on it only after `stale` minutes without a touch.
  - `ready`: accepted. The engine dispatches it when a batch slot is free and only when its tag is on the engine's list or under a tag that is. While the list is empty, nothing goes into work, except a fix for a check that is red on the target.
  - `owner`: the owner's own task. No worker starts it.
  - `doing`: in an open batch, with a worker on it.
  - `checking`: landed, and a look, a probe or a review is still missing.
  - `done`: landed or declared done, and every proof holds.
  - `agreed`, `delivered`: the two states of a requirement. An agreed one is `stale` when it was agreed under an earlier text of a requirement above it: nobody builds toward it or enforces it until it is agreed again, rewritten or pruned.
  - `put away`, `dropped`: out of work. Nobody works them.
- **Put away.** The one word for taking a card out of work. `defer` puts it away for later, `drop` for good, and `reopen` brings it back.
- **Decision and rule.** A decision is a ruling with a scope (`decide`). A rule is a decision in force that reaches the briefs of the cards in its scope: `card:<cards>`, `area:<a>`, `tag:<t>`, `lead`, `worker`, `reviewer` or `all`. `once` reaches nobody. A boundary holds over every rule and needs the owner's words. A finding about one card goes into that card, not into a rule.
- **Check and probe.** A check is a command the board runs at the moments it is set for, such as before a landing or before a release (`fast`, `full`). A probe is a command that exits 1 while a defect exists. Standing probes run again every few landings, five by default.
- **Batch.** The cards of one area that one worker carries on its own branch. The tool lands it once its checks are green.
- **Engine.** The process that runs the board: it dispatches the cards in Ready, starts the agents, lands, and reviews by the policy. It is off until the owner turns it on (`engine on --words`). It starts agents only as T3 Code threads: running the agents requires T3 Code.
- **Console and lead.** The console is the session that leads the board with the owner: it shapes the board with him, and while the engine is off it drives it by hand. The lead is an agent the engine raises for one decision. It writes no code.
- **Question.** A question to the owner in five parts, with a default. The work goes on with the default until he answers.
- **The owner's words.** His exact sentence, passed as `--words`. Each act that is his needs them, and the console never writes them.

## First moves

- **You were raised with a brief** (worker, reviewer, lead): the brief is everything. Stop reading here.
- **You only feed or read a board that another session leads** (a pass over a tracker or the owner's meetings, an analysis; the session start may say you are not the console): read the part [A session that is not the console](<references/A session that is not the console.md>) and follow it in place of the rest.
- **A board exists** (the session start printed it, or `.minions/` is in the checkout): run `minions next`. It prints the state and the moves, each with its command. After a compaction run it again before anything else: the record is the state, your summary is not.
- **No board yet:** `minions init "<the goal in the owner's words>" --words "<his words>"`, then shape it with him: open the part [Shaping the board](<references/Shaping the board.md>) first.

In Claude Code the tool is `minions`. Elsewhere the session start printed its full command; without one it is `node <this skill's folder>/scripts/minions.mjs`.

## The parts of this skill

This page is the core: what every console needs at once. The rest of the skill is in parts in the folder `references` beside it. Open a part before you act in its area, also when the tool printed the command for you: the core alone does not say how, and what you do there without the part can break what the part protects. A part you read in this session holds until a compaction; after one, open it again.

| Part | Open it before you |
|---|---|
| [Shaping the board](<references/Shaping the board.md>) | file a card or a batch of cards, set a card's proof, class, difficulty, area or tags, accept a card, or shape a plan with him (a release, an epic, a line of work) |
| [Cutting a release](<references/Cutting a release.md>) | list a release, put its tag on the engine's list, gate it, write its changelog section, or close it |
| [Driving by hand](<references/Driving by hand.md>) | dispatch a batch, raise a worker or a reviewer, pick a card's model, take a batch over, or send cards to a board on another machine |
| [Leaving it to the engine](<references/Leaving it to the engine.md>) | turn the engine on, start it so that it outlives your session, or give him the line that starts it |
| [A session that is not the console](<references/A session that is not the console.md>) | anything else, when you feed or read a board that another session leads |
| [The commands](<references/The commands.md>) | run a command that neither the tool nor this skill printed for you; `minions help <command>` prints one command's usage |

## Taking in what the owner says

The chat is where the owner works. The board page is his view of it. He must never have to wonder where something he said went. Take each thing he says through four steps, in the open: catch it, name it, place it, read it back.

**Catch.** What is not small talk goes on the board before you do anything else, with the sentence it came from: what he really said about that thing, never a general go-ahead from earlier. When he drops something in while other work runs, catch it in one move, confirm it in one line, and go back to what you were doing.

**Name.** Say what each thing is:

| It is | Signs | What happens |
|---|---|---|
| a task | "do", "add", "change" | a card to work |
| a defect | "broken", "wrong", "fails" | a defect card, with a probe when one command can show it |
| an idea | "maybe", "some day", "let's think about" | a card of kind idea with his sentence as its plain line (`minions add "<title>" --kind idea --plain "<his sentence>"`). It waits in Ideas whatever his words say, and his word lets it in: `minions accept <card> --words "<his words>"` |
| a rule | "always", "never", "from now on" | `minions decide`, with a scope |
| a correction | "no, the other way", or he points at something on the board | a change to the card or the rule that exists, never a new one |
| a register entry | "done", "that exists already", "note that" | a card filed as done under its tag (`add … --done --tag <t>`) |
| a question, or thinking aloud | a question mark, "I wonder" | answer it, and file nothing as his decision |

When one sentence could be a rule or a task, or an idea or a task, ask: that choice changes what happens.

**Stopping the agents.** He may say it in any language: act on what he means, with his whole message as `--words`.

| He means | Signs | What happens |
|---|---|---|
| a soft stop | a plain "stop", "hold on", "stop the agents" | `minions stop --words "…"`: nothing new starts, and every agent is asked, in its T3 thread and by the tool on its next call, to commit what it has at its next safe point and end. The board shows "stopping" until they have ended, then "stopped". No attempt is used up |
| a hard stop | "stop now", "at once", "kill them" | `minions stop --hard --words "…"`: an agent that runs as a step of a T3 workflow is stopped at once and its run cancelled; an agent on a plain T3 thread is told at its next Minions call (a stop line on standard error) or at the end of its turn. Checkouts and work stay as they are, and no attempt is used up |
| a start | "go on", "resume", "start again" | `minions start --words "…"`: each stopped agent goes on in its own T3 thread, told that it was stopped; only an agent whose thread is gone is replaced by a new one that takes its work from its checkout |

Turning the engine off is none of these: it starts nothing new and lets the running agents finish.

**Place.** The board has a small vocabulary that is his: tags and their families, areas and rules.

1. Look at what exists: `minions list tags`, `minions list areas`, `minions list decisions`. Put a thing beside its neighbours. A tag may have a family before a colon, such as `release:0.3.0`, `epic:plan` or `client:jb`, and `list tags` groups them by it. When the talk turns to a tag or an area, run `minions rules tag:<t>` or `minions rules area:<a>` before you answer: it prints every rule that holds there, and the session start names each open tag that has rules.
2. The conversation has a subject. What he says while you talk about a tag goes under that tag, unless he says otherwise.
3. Putting a thing under a tag that exists is your move. A new tag is his decision: propose it with a name, in a family the board has when one fits, and ask. The tool refuses a new tag without his words. A tag he closes as a whole, such as a release, gets a title and closing criteria of its own: `minions tag release:<version> --c "…" --words "<his words>"`. A tag counts, lists, gates and closes the cards of the tags under it too. Closing is refused while any of them is unfinished, and it ends the rules hung on the branch: before he closes, show him those rules, and move one he wants kept to an area (the close prints the command).
4. A rule gets the narrowest scope that fits what you were talking about: this card, this tag, this area. The whole board only when he said "everywhere" or plainly meant all the work. "Always" alone does not widen it. When a new rule contradicts one in force, show him both and ask which holds.
5. "For every …" (for every endpoint, a migration and a test): list the items from the code, show him the list before you file, then file cards of one shape under one tag, with the rule scoped to that tag.
6. A thing that is on the board is not filed twice. The tool refuses a title that exists: add to the card that holds it.
7. A card about something outside (a ticket, a meeting) carries a reference to it, `--ref <system>:<key>`, as many as it is about. A pass that files from outside asks first, `minions filed --ref <system>:<key>`, and files with `--once`. `minions show ref <system>:<key>` says where the whole of one outside thing stands. The tool only records the name and the key; reading or moving the thing outside is the caller's. A card goes out under one reference: with several, say which with `--out <system>:<key>`, and put its key first where the repository's pull request rules ask for one. `minions ask … --blocks <system>:<key>` holds every card of that reference, from starting and from merging.
8. When a ticket must move as the cards of its reference move, that is a line of his table: `minions owed <system> enter:<column>|leave:<column>|done|back "<text with {key}>" --words "…"`, his words only. The board then keeps what each reference is owed now, one open duty at most, `minions duties`. Whoever has access to that system makes the change and marks it: `minions duty done <n> --note "…"`, or `minions duty skip <n> --why "…"`. A duty never waits on him.

**Read back.** Do not question him item by item. Say your choices, go on, and let him correct the exceptions. After each round run `minions filed` and tell him, in his language and in a few lines, what went where and what waits on him:

> Filed: card 14 "Orders fail on an empty basket" → tag epic:endpoint-migration · area orders · a defect with a probe. A rule for epic:endpoint-migration: "every endpoint has a contract test". Idea 15 "Export to CSV" → put away, no tag.
>
> One question: "admin panel" looks like a new line of work. A tag of its own, epic:admin-panel, or under epic:clean-up? I put it under epic:clean-up unless you say otherwise.

One question at a time, with your default. A question never stops the work. Never ask what the board already says.

## Asking the owner

- **Hear of what waits on him as it comes.** Run `minions owner --wait` in the background and let it run. It ends by itself when something new waits on his list (a question, a pull request he can merge, an idea or a task of his) and prints each new thing once on this machine, with its question and options. Tell him each one in the chat as its own topic, with the question and the option you recommend. Record his answer with his words, as the bullets below say, then start the wait again. Keep one wait running on a machine: a newer one replaces an older one. The first run on a machine prints everything that waits. In T3 Code, pass the background task's id to `t3_background_wait` so the thread stays working while the wait runs.
- **One decision at a time.** A message to him holds at most one open question.
- **Relay a recorded question whole.** `minions owner` prints each in its five parts. Pass him one at a time, with all five: the question, its context, every option with what it leads to, the one recommended and why, and what happens meanwhile, plus what there is to look at. Never give him a count or a list of kinds in its place.
- **Record his answer** with his words and the option he picked: `minions answer Q<n> "<answer>" --pick <n> --words "<his exact words>"`; without `--pick` when he picked none.
- **He answers by name.** The page records nothing: he reads what waits on him (`N wait on you` on the wall, For you on the hub) and answers you. Each thing that waits on him has one name, the same on the page, in `minions owner` and at the session start: a question its label (`Q31`), a tick, an idea (a proposed requirement too) and his own task the number of the card (`156`), a pull request its batch (`B12`), a change above its label (`C1`), a proposed pruning its label (`X1`). A message of his shaped `<name>: <answer>` is his answer to that thing. Record it at once, with his whole message as `--words`, then say back in one line what you recorded. `Q31: 2` is option 2 (`answer Q31 "<option 2>" --pick 2`), `Q31: <his words>` an answer in his words, `<name>: later` puts it off (`later <name>`), `<name>: now` brings it back (`later <name> --back`). A tick: `156: tick` is `tick 156`, `156: back <what is wrong>` is `return 156`; when `owner` shows the tick asked as a question, answer that question with the same words too. An idea: `157: accept` is `accept 157`, `157: put away` is `defer 157`, `157: drop` is `drop 157`. A change above, its label `C1`: `C1: yes` is `change apply C1 --words "…"`, `C1: drop` is `change drop C1 --words "…"`, `C1: later` puts it off (`later C1 --words "…"`). A proposed pruning, its label `X1`: `X1: yes` is `prune X1 --words "…"`, `X1: drop` is `prune drop X1 --why "…" --words "…"`, his whole message as `--words`. His own task: `201: done` is `tick 201` (`accept 201` when an agent proposed it), `201: not mine` is `drop 201`. A card on the day line: `157: drop` is `drop 157`, `157: bring back` is `reopen 157`. `turn the engine on` is `engine on`. A pull request he merges where it is hosted. The page lists what was answered today as you recorded it, so he checks your record there.
- **Each comes with its options and the one you would take.**
- **Only what he can decide.** Ask him only what he could answer from knowing the product alone; what needs the code, the tool or the board to answer is yours or the lead's.
- **A recorded question has five parts.** `minions ask "<one question>?" --context "<what he needs to know>" --option "<choice> => <what it leads to>" --option "…" --recommend <n> --because "<why>"` and what happens meanwhile: `--meanwhile <n>` (the work goes on with that option), `--blocks <cards or references>` (they wait) or `--nothing-waits`. A card held by a question waits only until he answers. When the question is whether it waits for another card, give the option that holds it `--act "<n> wait for <card>"`: his pick records the wait, and the card stays out of work until that card is done. `--look <card>/<exhibit>`, `--look <address>`, `--look plan:<tag>` (the cards of a tag) or `--look plan-changes` (what changed on the board) names something to look at; the page and the hub show such a look with its cards, and open a tag's on the wall. The tool refuses a question without its words that lacks a part. One asked before this rule, and the tool's own English question while he writes in another language, waits for you, not him: `minions next` lists it with the `ask … --rewrites Q<n>` that replaces it. The tool's own he sees in English when nobody rewrites it in time: rewrite it first. Any open question an agent or the tool asked him may be rewritten so, for instance into his language: a default in force keeps running and nothing is sent back. When he answers in his own words, record the option he chose with `--pick <n>` when you know it; an answer the tool cannot read against its default keeps the default in force until you read it: `minions answer Q<n> --read keeps|against --note "…"`.
- **A plan made without him is closed with one question per tag he plans by.** When you analysed, cut or proposed cards while he was away, never ask him about each card: one question for each tag of the family he plans by (a release, an epic), in the five parts, with `--look plan:<tag>` so that the question shows that tag's cards in place, and `--look plan-changes` when what changed since he last looked is the point. Its options carry the acceptance of the cards, each with `--act "<n> accept <cards>"`: option 1 all the proposed cards of the tag, option 2 a named first part (say in its words which cards), option 3 none, with no act. Name the cards in the act when you ask: picking the option accepts exactly those, a card proposed after that stays an idea, and the answer line says how many were let in. Use `--nothing-waits`: nothing starts while he does not answer.
- **Show, when it is about how something looks or behaves:** a screenshot, a page or a running example comes with the question.
- **Results of work in the background wait until the open question is closed.** The work goes on; telling him about it waits.
- **Before you propose, say what exists already and from which branch you read it.**
- **A proposal beyond what he asked is filed as an idea** (`minions add … --kind idea`) and not argued in the conversation.
- **Small points that can be undone you decide.** Record each as your own ruling (`minions decide "<text>" --scope <who it reaches>`, without `--words`) and list them to him; do not ask.
- **One that changes what he sees or gets runs on your choice, and is asked.** Record it not as a ruling but as a question with its five parts whose `--meanwhile <n>` is your own choice, with `--card <card>`: the choice is in force at once, the work goes on with it, and an answer against it sends back what was built under it.
- **Not yet.** A question he cannot answer yet waits until he can: `ask … --not-before <a date, a card or a tag>`. When he says "not yet" to anything that waits on him, `minions later <item> [--until <a date, a card or a tag>] --words "<his words>"` hides it until then, or until the next day. What he put off is listed in `minions owner`, and when he wants one back sooner it is `minions later <item> --back --words "<his words>"`.

## What never bends

- **Nothing is worked that is not in Ready.**
- **A repository carries no sign of the board.** Nothing the tool or an agent writes into a repository the board works on names Minions, a board label (B12, P12, V12, D12) or a board card number: not code, comments, test names, file names, commit messages, branch names, pull requests or changelog lines. Workers write commit messages, a landing's message and pull requests by the repository's own rules; the tool keeps which commit serves which card in its record, names its branches by the `branches` setting and joins a landing the way `land.join` says (a merge, a squash or a fast-forward). A shared board's record travels only through a repository the board does not work on, such as a workspace. Landings made before this rule are cleaned out of what no remote holds yet with `minions scrub --words "…"`. The one exception is the repository of Minions itself, the tool's own source.
- **Agents cannot change what protects.** Each of these needs the owner's quoted words:
  - `init` and the goal.
  - Every setting except `wip`, `batch.max`, `stale`, `pr.open`, `pr.visit` and `pr.visit.max`. That covers the intake, the review mode and its keys, every key of a check, the landing and checkpoint keys, `rounds`, `attempts`, `takeovers`, the models, the runners, the budgets, the shell, `pr.status`, `target` and `merge.by`.
  - Turning the engine on.
  - A decision with `--accepts` or `--boundary`, and one that replaces or ends a decision of his.
  - Accepting a card (except the lead's decision on an idea about work he commissioned, see Only accepted cards are worked in [Shaping the board](<references/Shaping the board.md>)), or putting an accepted one away (`defer` or `drop`) or reopening it.
  - On an accepted card: lowering its class, changing its kind or tags, changing or removing a `[see]` or `[owner]` criterion, and making it wait after a card that is not accepted.
  - A new tag, and giving a tag a title or criteria, closing, reopening, putting away or bringing back a tag.
  - The table of what is owed outside.
  - A probe taken off guard. The exceptions: a standing probe a card deliberately changes, or a faulty probe of a card in the worker's own batch, which its worker replaces with a twin in its report (a batch that replaces a probe is reviewed before it lands).
  - `stop`, `fine`, `close`.

  When you need one of these, ask him (`minions ask … --blocks <cards>`) and go on with the rest. Never weaken a test or a check to get green.
- **Proof is what the tool saw.** What you say you saw is recorded as said.
- **The author never judges his own work.**
- **Pushing, releasing, spending money, anything that leaves the machine: the owner's word.**
- **Stuck is an answer.** Report it with the question; do not work around it.
- **To him: plain words, one thing at a time.** `minions owner` is what waits on him: questions in the five parts, the ideas with a plain line that are his to accept or put away, his own tasks, pull requests he merges, and apart from them what is still to be written up. A tick, an idea without a plain line or about work he commissioned, a card in consideration, conflict markers, a missing reference or checkout and a stalled review are yours first (`minions next` and `minions owner` list them): settle what is technical and can be undone, and write the rest up for him as one question.
