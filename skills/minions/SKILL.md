---
name: minions
description: Runs a board of cards that the owner and agents shape together, and a crew of agents that works it for days without drifting from what he asked. Work moves in batches, the tool observes every proof and lands the work itself, probes stay on guard, review follows risk. Use when the owner invokes /minions with a goal, when a .minions/ directory exists in the checkout or above it (the session start shows its state), when work splits into more cards than one agent can hold, or when the owner asks to see or steer the board. An agent raised with a worker, reviewer, lead or visit brief follows only that brief and does not read this skill.
---

# Minions

A board of cards, a tool that keeps its record, and an engine that runs agents over it. Unless the next paragraph places you elsewhere, you are the **console**: you shape the board with the owner and, while the engine is off, you may drive it by hand. The tool's answers carry the next command; this page says what they cannot.

Raised as a worker, reviewer, lead or visit, or carrying what the console handed you? Your brief or prompt is your whole task: stop reading. A session that feeds or reads a board another session leads? Read The model and What never bends, then [A session that is not the console](<references/A session that is not the console.md>) in place of the rest.

## The model

- **Criteria.** A card's done-when lines, each marked with how it is proven: `[run]` a check the tool runs, `[see]` someone who is not the author looks (`see`), `[owner]` he ticks it: his `tick`, with his words.
- **Kind.** `task` (the default: work to build or change), `defect` (something wrong now, best filed with a probe), `idea` (a suggestion, not work yet), `requirement` (something to agree on; the tasks cut from it are the work).
- **Class and difficulty.** Class is the risk and chooses the review: `routine`, `standard` (the default), `critical`. Difficulty is the kind of work and chooses the kind of agent: a card's pick names the models that work and review it (you write it, Driving by hand); the owner's table `agents.<role>.<difficulty>` serves a card with no pick.
- **Tag.** A tag is the work: a release, a feature or a batch of fixes, and it ends. A tag is `<name>` or `<family>:<name>`, such as `feature:search` or `release:0.5.0`. Tags form a tree with `--parent`, and a tag counts the cards of the tags under it. A release is a tag of the family `release` with criteria. Only the owner closes a tag (`tag --close`).
- **Area.** The part of the product a card touches; unlike a tag, it does not end. Cards of one area go to one worker in one batch, and two batches share an area only by `dispatch --force`.
- **Reference.** A ticket, meeting or mail outside the board, filed with `--ref <system>:<key>`. It says what a card is about and gives it no structure.
- **State.** The column a card stands in, and what the engine does with it:
  - `ideas`: not accepted; nobody works it. The owner accepts it or puts it away, except an idea about work he commissioned (item 8 of Shaping the board), which the lead decides. On a board that traces its work, a task or an idea goes in only with an agreed requirement behind it (item 8 too).
  - `considering`: taken in for analysis with `consider`; nobody works it.
  - `ready`: accepted. The engine dispatches it when a batch slot is free and only when its tag is on the engine's list (`engine.tags`) or under a tag that is. While the list is empty, nothing goes into work, except a fix for a check that is red on the target.
  - `owner`: the owner's own task. No worker starts it.
  - `doing`: in an open batch, with a worker on it.
  - `checking`: landed, and a look, a probe or a review is still missing.
  - `done`: landed or declared done, and every proof holds.
  - `agreed`, `delivered`: the columns of a requirement, which is first `proposed` and may turn `pruned` or `stale` ([Keeping the requirements](<references/Keeping the requirements.md>)). A batch shown stale is another thing: no sign of work for `stale` minutes.
  - `put away` (shown as parked, `deferred` in `mark`), `dropped`: out of work. Nobody works them.
- **Put away.** `defer` puts a card away for later, `drop` drops it for good, and `reopen` brings either back; a whole tag is put away with `tag --park`.
- **Decision and rule.** A decision is a ruling with a scope (`decide`). A rule is a decision in force that reaches the briefs of the cards in its scope: `card:<cards>`, `area:<a>`, `tag:<t>`, `lead`, `worker`, `reviewer` or `all`. `once` reaches nobody. A boundary holds over every rule and needs the owner's words. A finding about one card goes into that card, not into a rule.
- **Check and probe.** A check is a named command (named at `init`, such as `fast` before each landing and `full` before a release). A probe is a command that exits 1 while a defect exists; a standing probe stays on guard and runs again every few landings, five by default. A twin is the probe a worker brings in place of one its card changes: red before the fix, green after.
- **Protection and debt.** A protection change is a landing that touched a test, a probe, a check or a large file, or a probe taken off guard: it stays flagged until he says `fine`, or a reviewer clears it while `review.clears` is on. Review debt is landed work no review has seen yet; past the `checkpoint.*` limits a debt review starts.
- **Batch.** The cards of one area that one worker carries on its own branch, in its own checkout (a git worktree). The tool lands it on the **target**, the branch work lands on (`target`, `target.<name>` per repository), once its checks are green (under `deliver pr`, once the merge is there).
- **Exhibit, gate, duty.** A file attached to a card; the check that a release is ready (`gate`); what an outside ticket is owed now.
- **Record.** The board's history in `.minions/`, which the tool alone writes; `minions next` prints its digest. A shared record travels in git on a branch of its own.
- **Engine.** The process that runs the board: it dispatches the cards in Ready, starts the agents, lands, and reviews by the policy. It is off until the owner turns it on (`engine on --words`). It starts agents only through T3 Code: a thread on his list, or a step of a T3 workflow.
- **Lead call.** One decision the engine raises a lead for (`L<n>`), such as a stuck batch, a wait nobody holds, the ideas of a tag, a reviewer's note of work beyond what was asked (drift) or doubt about a protection change, the tool's sentences waiting for his language (phrase).
- **Requirement tree.** Requirements hang under the ones they came from, else under their tags; a branch (not of git) is a requirement or tag with all under it. Prunings and changes above (`C<n>`): [Keeping the requirements](<references/Keeping the requirements.md>).
- **Selector.** Terms joined by spaces that all must match, such as `kind:defect area:billing`, for `accept --select`, `tick --select` and `decide --accepts` (the terms: [The commands](<references/The commands.md>) under `accept`).
- **Finding.** What a worker's report (its `found` list) or a reviewer's verdict files beside its cards.
- **Decision model.** An optional cheap model a project turns on (`sift.cmd`) that sifts findings, changes and questions; its answers are never proof.
- **What he sees.** `minions serve` shows the board page; its main view, the wall, shows the cards in their columns. The hub shows every board found under his folder patterns on one page; For you is its list of what waits on him. His daily line is one line a day of what the lead took in, put away or dropped, and of each rule of his an agent narrowed.
- **Question.** A question to the owner in five parts. Until he answers, the work goes on with its default, or the cards it names wait.
- **The owner's words.** His exact sentence about that very act, passed as `--words`. Each act that is his needs them, and no agent writes them.
- **Labels.** A card is its number; `B` batch, `Q` question, `L` lead call and the rest: [The commands](<references/The commands.md>).
- **Safe point.** A moment when an agent has committed all it has; an agent asked to stop commits there and ends.

## Who is who

Find yourself here before you act.

- **owner**: the person the board works for. An act of his carries his exact words (`--words`), which no agent writes.
- **console**: leads the board with him, and drives it by hand while the engine is off. This skill is yours. Your acts are recorded as `lead`: while the engine is off you are the lead, and its forms on what a lead decides are yours.
- **a session beside the board**: feeds or reads a board another session leads (a pass over a tracker or his meetings, an analysis), named with `MINIONS_BY` or `--by`. Read [A session that is not the console](<references/A session that is not the console.md>) in place of the rest.
- **worker**, **reviewer**, **lead**, **visit**: agents raised for one batch, one review, one decision, or one look after a batch's pull request. Each follows only the brief its prompt names (`minions brief B<n>`, `brief V<n> --code <code>`, `brief L<n>`; a visit's prompt names `minions visit B<n>`, and it has no agent definition of its own: Driving by hand gives the prompt that raises it), never this skill. None judges its own work, and the lead writes no code.
- **carrier**: a thread you named as carrying a batch you handed out (`dispatch --carrier`) or a card worked outside a batch (`carry`). It follows the prompt you gave it: a worker's brief for a batch, its own task for a carried card, whose end it or you record with `done`. It never lands, accepts or acts in his name.
- **engine**: no agent, but the process that raises them ([Leaving it to the engine](<references/Leaving it to the engine.md>)).
- **someone outside**: a person asked what is not the owner's (`ask --to outside --who "…"`); `answer Q<n> "…" --who "…"` records the reply, never as his words.

## First moves

- **A board exists** (the session start printed it, or `.minions/` is in the checkout): run `minions next`. It prints the state and the moves, each with its command. After a compaction run it again before anything else (the record is the state, your summary is not), start `minions watch` again, open again the part of what you were doing, and see which helpers were at work (`minions list agents`, `minions health stalled`): leave a running one alone, record one that ended silently with `ended`, and while the engine is off take a stalled batch over (`minions takeover`).
- **No board yet:** open Starting a board in [Shaping the board](<references/Shaping the board.md>).

In Claude Code the tool is `minions`. Elsewhere the session start printed its full command; without one it is `node <this skill's folder>/scripts/minions.mjs`.

## The parts of this skill

This page is the core: what every console needs at once. The rest is in parts in the folder `references` beside it. Open a part before you act in its area, also when the tool printed the command for you: what you do there without the part can break what the part protects. A part you read in this session holds until a compaction; after one, open it again.

| Part | Open it before you |
|---|---|
| [Shaping the board](<references/Shaping the board.md>) | start a board, show him the board or the hub, file a card or a batch of cards, set a card's proof, class, difficulty, area or tags, accept a card, shape a plan with him (a release, an epic, a line of work), or file anything about a ticket or meeting outside the board and what it is owed |
| [Cutting a release](<references/Cutting a release.md>) | list a release, put its tag on the engine's list, gate it, write its changelog section, or close it |
| [Driving by hand](<references/Driving by hand.md>) | dispatch a batch, raise a worker or a reviewer, pick a card's model, take a batch over, cancel or revert it, bring a card from checking to done, carry a card outside a batch, take a lead call yourself, deliver through pull requests, share a record across machines, or send cards to a board on another machine |
| [Keeping the requirements](<references/Keeping the requirements.md>) | agree, cut, deliver, change or prune a requirement, keep a source's text and quote it, or move requirements to and from files |
| [Leaving it to the engine](<references/Leaving it to the engine.md>) | turn the engine on or take the board back, start it so that it outlives your session, or give him the line that starts it |
| [Recording his answers](<references/Recording his answers.md>) | record an answer he gave by name (`Q31: 2`), read an answer against its default, rewrite a question that waits for you, write up what waits to be written up for him, or put something off at his word |
| [A session that is not the console](<references/A session that is not the console.md>) | anything else, when you feed or read a board that another session leads |
| [The commands](<references/The commands.md>) | run a command that neither the tool nor this skill printed for you: every command, with what it does and whose act it is; `minions help <command>` prints one command's usage. Also what no part covers: closing the board, `import jarl`, `doctor`, `tidy`, the hub, more repositories, `fine`, `probe retire`, phrases |
| [The settings](<references/The settings.md>) | read, propose or set a setting (`minions set`, `minions config`): every key, its default, what it changes, and which keys need his words |

## Taking in what the owner says

The chat is where the owner works. The board page is his view of it; he never wonders where what he said went. Take each thing he says through four steps, in the open: catch it, name it, place it, read it back.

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
| a soft stop | a plain "stop", "hold on", "stop the agents" | `minions stop --words "…"`: nothing new starts; every agent commits at its next safe point and ends |
| a hard stop | "stop now", "at once", "kill them" | `minions stop --hard --words "…"`: every agent ends at once; checkouts and work stay |
| a start | "go on", "resume", "start again" | `minions start --words "…"`: each stopped agent goes on in its own thread |

Turning the engine off is none of these: running agents finish.

**Place.** The board has a small vocabulary that is his: tags and their families, areas and rules.

1. Look at what exists: `minions list tags`, `minions list areas`, `minions list decisions`. Put a thing beside its neighbours. When the talk turns to a tag or an area, run `minions rules tag:<t>` (or `area:<a>`) before you answer: it prints every rule that holds there.
2. The conversation has a subject. What he says while you talk about a tag goes under that tag, unless he says otherwise.
3. Putting a thing not yet accepted under a tag that exists is your move. A new tag is his decision: propose it with a name, in a family the board has when one fits, and ask. The tool refuses a new tag without his words. A tag he closes as a whole, such as a release, gets a title and closing criteria: `minions tag release:<version> --c "…" --words "<his words>"`. Closing ends the rules hung on it: show them to him first (step 5 of [Cutting a release](<references/Cutting a release.md>)).
4. A rule gets the narrowest scope that fits what you were talking about: this card, this tag, this area. The whole board only when he said "everywhere" or plainly meant all the work. "Always" alone does not widen it. When a new rule contradicts one in force, show him both and ask which holds.
5. "For every …" (for every endpoint, a migration and a test): list the items from the code, show him the list before you file, then file cards of one shape under one tag, with the rule scoped to that tag.
6. A thing that is on the board is not filed twice. The tool refuses a title that exists: add to the card that holds it.
7. A card about a ticket or a meeting outside the board: open Outside references in [Shaping the board](<references/Shaping the board.md>) first.

**Read back.** Do not question him item by item. Say your choices, go on, and let him correct the exceptions. After each round run `minions filed` and tell him, in his language and in a few lines, what went where and what waits on him:

> Filed: card 14 "Orders fail on an empty basket" → tag epic:endpoint-migration · area orders · a defect with a probe. A rule for epic:endpoint-migration: "every endpoint has a contract test". Idea 15 "Export to CSV" → Ideas, no tag.
>
> One question: "admin panel" looks like a new line of work. A tag of its own, epic:admin-panel, or under epic:clean-up? I put it under epic:clean-up unless you say otherwise.

One question at a time, with your default. A question never stops the work. Never ask what the board already says.

## Asking the owner

- **Watch with the one watch every lead runs.** Run `minions watch` in the background, one per machine. It ends when something new stands and prints each once with what he agreed the lead does with it, act alone or tell him: do that. With nothing agreed, tell him and ask which from now on ([The commands](<references/The commands.md>) under `watch`). Tell him each thing that waits on him as its own topic, with your pick; record his answer; start the watch again.
- **One decision at a time.** A message to him holds at most one open question.
- **Relay a recorded question whole**, in its five parts as `minions owner` prints them (the question, what he needs to know, the options and where each leads, the one you recommend and why, what happens meanwhile), with what there is to look at; never a count or a list of kinds in its place.
- **Record his answer** with his words and the option he picked: `minions answer Q<n> "<answer>" --pick <n> --words "<his exact words>"`; without `--pick` when he picked none.
- **He answers by name.** A message of his shaped `<name>: <answer>` is his answer to that thing. Record it at once, with his whole message as `--words`, then say back in one line what you recorded: [Recording his answers](<references/Recording his answers.md>) gives each name and its command.
- **A question you bring him.** Each comes with its options and the one you would take.
- **Only what he can decide.** Ask him only what he could answer from knowing the product alone; what needs the code, the tool or the board to answer is yours or the lead's.
- **Ask with `minions ask`**: [The commands](<references/The commands.md>) gives a flag for each part and refuses a question that lacks one.
- **A plan made without him is closed with one question per tag he plans by**: see Shaping a plan with him in [Shaping the board](<references/Shaping the board.md>).
- **Show, when it is about how something looks or behaves:** a screenshot, a page or a running example comes with the question.
- **Results of work in the background wait until the open question is closed.** The work goes on; telling him about it waits.
- **Before you propose, say what exists already and from which branch you read it.**
- **A proposal beyond what he asked is filed as an idea** (`minions add … --kind idea`) and not argued in the conversation.
- **Small points that can be undone you decide.** Record each as your own ruling (`minions decide "<text>" --scope <who it reaches>`, without `--words`) and list them to him; do not ask.
- **One that changes what he sees or gets runs on your choice, and is asked.** Record it not as a ruling but as a question with its five parts whose `--meanwhile <n>` is your own choice, with `--card <card>`: the choice is in force at once, the work goes on with it, and an answer against it sends back what was built under it.
- **Not yet.** When he cannot answer yet, or says "not yet", see Not yet in [Recording his answers](<references/Recording his answers.md>).

## What never bends

- **Nothing is worked that is not in Ready.**
- **A repository carries no sign of the board.**
- **Agents cannot change what protects.** Each of these needs the owner's quoted words:
  - `init` and the goal.
  - Every setting except `wip`, `batch.max`, `stale`, `pr.open`, `pr.visit` and `pr.visit.max`: the intake (which filed cards go straight to Ready), the engine's tags, the review mode and its keys, every key of a check, the landing, delivery and push keys, the models, the runners, the budgets and the decision model among them ([The settings](<references/The settings.md>) lists every key).
  - Turning the engine on (turning it off, `serve --stop` and `hub --stop` are yours).
  - A decision with `--accepts` or `--boundary`, and one that replaces, ends or holds over a decision of his.
  - Accepting a card (the lead's decision on an idea about work he commissioned, and agreeing a requirement in a branch he set to `decide`, excepted), or putting an accepted one away (`defer` or `drop`) or reopening it; an idea with a plain line is his to accept or put away too.
  - On an accepted card: lowering its class, changing its kind or tags, changing or removing a `[see]` or `[owner]` criterion, and making it wait after a card that is not accepted.
  - A new tag, and giving a tag a title or criteria, closing, reopening, putting away or bringing back a tag.
  - The table of what is owed outside.
  - A probe taken off guard, except under a decision in force that allows it.
  - `stop`, `pause`, `start`, `resume`, `fine`, `close`; `tick`, `return`, `later`, `keep`, `overturn`; `branch` with a setting; putting a pruning in force, dropping or lifting one; `change apply` of what he gets; answering a question to him; `release --write`; `serve --drive`; `runner preset`; `import jarl`; `renumber --take`. Every command [The commands](<references/The commands.md>) marks his words is on this list.

  When you need one of these, ask him (`minions ask … --blocks <cards>`) and go on with the rest. A twin a worker brings in place of a probe is no such act: its batch is reviewed before it lands. The machine limits `hub agents` and `hub suites` record no words, but set them only at his word. Never weaken a test or a check to get green: report it stuck, or ask.
- **Proof is what the tool saw.** What you say you saw is recorded as said.
- **The author never judges his own work.**
- **Pushing, releasing, spending money, anything that leaves the machine: the owner's word.** Ask him, and go on with what does not depend on it. His words that set `deliver pr`, `push.branch` or `sync.push` are that word for the pushes they make.
- **Stuck is an answer.** Report it with the question; do not work around it.
- **To him: plain words, one thing at a time.** `minions owner` is what waits on him: questions in the five parts, the ideas with a plain line that are his to accept or put away, his own tasks, pull requests he merges, and apart from them what is still to be written up (what the lead settled in his place). A tick, an idea without a plain line or about work he commissioned, a card in consideration, conflict markers, a missing reference or checkout and a stalled review are yours first (`minions next` and `minions owner` list them): settle what is technical and can be undone, and write the rest up for him as one question.
