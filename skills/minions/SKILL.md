---
name: minions
description: Runs a board of cards that the owner and agents shape together, and a crew of agents that works it for days without drifting from what he asked. Work moves in batches, the tool observes every proof and lands the work itself, probes stay on guard, review follows risk. Use when the owner invokes /minions with a goal, when a .minions/ directory exists in the checkout or above it (the session start shows its state), when work splits into more cards than one agent can hold, or when the owner asks to see or steer the board. An agent raised with a worker, reviewer or visit brief follows only that brief and does not read this skill. After a summary of your context, take the page before your next action: a summary is not the state of the board.
---

# Minions

A board of cards, a tool that keeps its record, and an engine that runs agents over it. Unless Who is who places you elsewhere, you are the **console**: you shape the board with the owner and, while the engine is off, you drive it by hand. The tool's answers carry the next command; this skill says what they cannot.

Raised with a prompt that names a `minions brief` or `minions visit` command, or carrying what the console handed you? Your brief or prompt is your whole task: stop reading. A session that feeds or reads a board another session leads? Read Who is who and What never bends, then [A session that is not the console](<references/A session that is not the console.md>) in place of the rest: it names the other parts you need. Look a term up in The model when you meet it.

## The model

Each term is defined here once; where its rules are kept is named in brackets.

- **Criteria.** A card's done-when lines, each marked with how it is proven: `[run]` a check the tool runs, `[see]` a look by someone who did not work it, `[owner]` his tick (item 3 of [Shaping the board](<references/Shaping the board.md>)).
- **Kind.** `task` (the default: work to build or change), `defect` (something wrong now), `idea` (a suggestion, not work yet), `requirement` (something to agree on; the tasks cut from it are the work).
- **Class and difficulty.** Class is the risk and chooses the review: `routine`, `standard` (the default), `critical`. Difficulty is the kind of work and chooses the model: `mechanical`, `ordinary` (the default), `hard`, `hardest` (items 4 and 5 of Shaping the board).
- **Tag.** A line of work that ends: a release, a feature, a batch of fixes. Written `<name>` or `<family>:<name>`, such as `release:0.5.0`, whose family is the part before the colon (`release`). Tags form a tree, and a tag means itself and every tag under it. A release is a tag of the family `release` with criteria ([Cutting a release](<references/Cutting a release.md>)).
- **Area.** The part of the product a card touches; it does not end. One open batch holds an area at a time.
- **Priority.** A whole number on a card not yet started: cards with one start from the smallest, before every card without one (`move --priority`). He says it in a word ("priority 1"), and it needs no words of his.
- **Window.** Hours of the day in which work on a card may start, such as `23:00-07:00`, set on the card (`edit --window`) or, with his words, on a tag for every card under it. Outside them the engine passes the card over.
- **Resource.** Something heavy commands share, such as `gpu`, named with `hub resource` and queued on the machine. A command that loads it runs as `minions use <resource> -- <command>`, which holds it only while that command runs (The commands, under `use`).
- **Reference.** A ticket, meeting or mail outside the board, written `<system>:<key>` (Outside references in Shaping the board).
- **State.** The column a card stands in:
  - `ideas`: not accepted; nobody works it.
  - `ready`: accepted; the engine takes it when its tag is on the engine's list and the limits allow a new batch (`engine.tags`, `wip`, `pr.open` and `budget.agents.day` in [The settings](<references/The settings.md>)); a fix for a check red on the target (the defect the tool files itself when a check turns red on the target branch) is taken whatever the tags.
  - `owner`: the owner's own task; no agent starts it.
  - `doing`: in an open batch, or carried outside one.
  - `checking`: landed, and a look, a probe, a tick or a review is still missing.
  - `done`: landed or declared done, and every proof holds.
  - `agreed`, `delivered`: the columns of a requirement, which is first `proposed` and may turn `pruned` or `stale` ([Keeping the requirements](<references/Keeping the requirements.md>)).
  - `put away`, `dropped`: out of work. The column `put away` is spelled `parked` in `list --column` and on the page, and `deferred` in `mark`.
- **Put away.** `defer` puts a card away for later, `drop` for good, `reopen` brings it back; `tag --park` puts a whole tag away. Who may do it: [The commands](<references/The commands.md>), under Who puts a card away.
- **Stale.** Said of a batch: no commit, change or event for `stale` minutes. Said of a requirement: agreed under a requirement above it whose text changed since, or quoting a source line that changed. The two are unrelated.
- **Decision and rule.** A decision is recorded with `decide` and has a scope: whom it reaches. A rule is a decision in force that reaches someone's brief. A ruling is a decision recorded without his words, by you, an agent or a session. A boundary is a "do not" of his that holds over every rule. A rule goes to the narrowest scope that fits (Place, below; the scopes: The commands, under `decide`).
- **Check and probe.** A check is a named command of the board, such as `fast` before each landing and `full` before a release. A probe is a command that exits 1 while a defect exists; it proves its own card and stands guard over nothing once that card is done. A twin is the probe a worker brings in place of a faulty probe of its own card; its batch is reviewed before it lands, and it needs no words of his.
- **Batch.** The cards of one area that one worker carries on its own branch, in its own checkout (a git worktree).
- **Brief.** The whole task of a raised agent, printed by `minions brief <B|V>`; it holds over this skill for that agent.
- **Landing.** The tool's move of a reported batch onto the **target**, the branch work lands on, once its checks and probes are green (`land` in The commands).
- **Record.** The board's history in `.minions/`, which only the tool writes; `minions next` prints its digest.
- **Engine.** The process that runs the board: it dispatches cards in Ready, starts agents through T3 Code (the owner's agent app, in which each agent is a thread or a step of a workflow), lands and reviews ([Leaving it to the engine](<references/Leaving it to the engine.md>)). It is off until the owner turns it on.
- **Lead thread.** The T3 thread of the session that leads the board, where the hub sends each event of the watch once: `init` records the thread of the session that runs it, and `minions watch thread here` sets it on a board that has none. No agent is raised to decide one thing: what only the lead decides (a batch that used its tries or rounds, a question an agent asked the lead, a stalled review, a wait nobody holds past `wait.limit`, a reviewer's note of drift or of doubt about a protection change) goes there as the event `decide`, with the command that settles it.
- **Protection change.** A landing that touched a test, a probe, a check or a large file, or took a probe off guard; it stays flagged until his `fine` or a reviewer's clearing (Driving by hand).
- **Requirement tree.** Requirements hang under the ones they came from, else under their tags; a branch is a requirement or a tag with all under it. Only his words agree a requirement; you and every agent only propose one. A requirement's text in force says what the product does today (Keeping the requirements).
- **Cut.** A task is cut from a requirement when it is filed with `add --under <requirement>.<n>`; cutting is finished when `cut --finished` says nothing more comes from it.
- **Change and pruning.** A change, `C<n>`, is an edit of what is agreed that the tool holds instead of making it: a change above waits for a yes and is then applied at once; a change on its way travels with the cards that build it and comes into force by itself when they have landed; `show C<n>` says which. A pruning says that a situation or a whole branch is out; filed without his words it is a proposal, `X<n>` (Changing what is agreed, in Keeping the requirements).
- **Selector.** Space-separated terms that must all match, such as `kind:defect area:billing` (the terms: The commands, under `accept`).
- **Finding.** Every card neither his words nor the session that leads the board files: what a worker's report (its `found` list) or a reviewer's verdict files beside its cards, any card another agent files, and a card from a remark on a pull request. On a board with a requirement tree a worker's is a defect that names the criterion it breaks and the failing test, or a proposed requirement. It is not work: it waits in Ideas, with no release or engine tag, on one list the owner reads at the release (`minions list findings`). It enters work by his `accept --words`, by a rule of his whose `--accepts` selects it, or by the console's `accept` when it came from a remark on a pull request or a named test of it fails at the tip of the target.
- **Question.** A question to the owner in five parts: the question, what he needs to know, two to four options, the one recommended and why, what happens meanwhile. Until he answers, the work goes on with its default, or the cards it names wait.
- **The owner's words.** His exact sentence about that very act, passed as `--words`. No agent writes them.
- **Plain line.** A card's sentences for the owner, which a card filed without his words needs (`--plain`, item 2 of Shaping the board).
- **His views.** `minions serve` shows the board page, whose main view is the wall; the hub (`minions hub`) shows every board of the machine, and For you is its list of what waits on him. His daily line is one line a day of what the lead took in, put away or dropped, and of each rule of his an agent narrowed.
- **Labels.** A card is its number; `B` batch, `Q` question and the rest: The commands, under Labels.
- **Safe point.** A moment when an agent has committed all it has; an agent asked to stop commits there and ends.

## Who is who

Find yourself here before you act.

- **owner**: the person the board works for. His acts carry his words.
- **console**: you, unless a line below fits. You lead the board with him, and drive it by hand while the engine is off; your T3 thread is the board's lead thread, and a thread that leads a board, such as a product's lead thread, is its console. The tool records your acts under the name `lead`, and "the lead" everywhere in this skill, in the tool's lines and in `watch` means you.
- **a session beside the board**: feeds or reads a board another session leads, under a name of its own (`MINIONS_BY` or `--by`): [A session that is not the console](<references/A session that is not the console.md>).
- **worker**, **reviewer**, **visit**: agents raised for one batch, one review, or one look after a batch's pull request (a visit has no agent definition: its prompt names `minions visit B<n>`). Each follows only its brief (`minions brief B<n>`, `brief V<n> --code <code>`, `minions visit B<n>`), never this skill. Driving by hand says how you raise one. None judges its own work. No agent is raised to decide one thing for you: that is yours, sent by the watch.
- **carrier**: a thread you named as carrying a batch you handed out (`dispatch --carrier`) or a card worked outside a batch (`carry`): Driving by hand. A carrier follows only the prompt it was given.
- **engine**: no agent, the process that raises them.
- **someone outside**: a person asked what is not the owner's (`ask --to outside`); his reply is never the owner's words.

The console never carries a card itself, not even with `dispatch --here`: a worker does.

| Duty | Engine on | Engine off |
|---|---|---|
| Hands out work | the engine | the console |
| Carries a card | a worker, raised by the engine | a worker, raised by the console |
| Judges a batch | a reviewer, raised by the engine | a reviewer, raised by the console |
| Sends landed work to CI | the tool | the tool |
| Shapes the work with the owner, settles | the console | the console |

## First moves

- **A board exists** (the session start printed it, or `.minions/` is in the checkout): run `minions next`. It prints the state and the moves, each with its command.
- **After a compaction**, before anything else: take the page with `minions next` again (the record is the state, your summary is not), start `minions watch` again, open again the part of what you were doing (The parts of this skill), and see which helpers were at work (`minions list agents`, `minions health stalled`): leave a running one alone, pass what one that ended silently printed last (its thread's last message, or `minions log A<n>`) to `ended` (The commands says what follows), and while the engine is off take a stalled batch over (`takeover`, in Driving by hand).
- **No board yet:** open Starting a board in [Shaping the board](<references/Shaping the board.md>).

In Claude Code the tool is `minions`. Elsewhere the session start printed its full command; without one it is `node <this skill's folder>/scripts/minions.mjs`.

## The parts of this skill

This page is the core: what every console needs at once. The rest is in parts in the folder `references` beside it. Open a part before you act in its area, also when the tool printed the command for you: what you do there without the part can break what the part protects.

| Part | Open it before you |
|---|---|
| [Shaping the board](<references/Shaping the board.md>) | start a board, show him the board or the hub, file or shape cards (proof, class, difficulty, area, tags), let a card into work, shape a plan with him, file anything about a ticket or meeting outside the board, or set what a ticket is owed |
| [Cutting a release](<references/Cutting a release.md>) | list a release, gate it, write its changelog section, or close any tag |
| [Driving by hand](<references/Driving by hand.md>) | dispatch, raise a worker, reviewer or visit, pick a model, take a batch over, cancel or revert it, bring a card from checking to done, carry a card outside a batch, settle what the watch sends you to decide, deliver through pull requests, share a record across machines, or send cards to another board |
| [Keeping the requirements](<references/Keeping the requirements.md>) | agree, cut, deliver, change or prune a requirement, keep a source's text and quote it, see what is not in the tree or what a change would touch, or move requirements to and from files |
| [Leaving it to the engine](<references/Leaving it to the engine.md>) | turn the engine on, keep it running past your session, or take the board back |
| [Recording his answers](<references/Recording his answers.md>) | record an answer he gave by name (`Q31: 2`), read an answer against its default, write up what waits for him, or put something off at his word |
| [A session that is not the console](<references/A session that is not the console.md>) | anything, when you feed or read a board that another session leads |
| [The commands](<references/The commands.md>) | run a command nothing printed for you: every command, its forms, its flags, whose act it is and what its refusals mean; also stopping and starting the agents, work in more repositories or on a machine that reaches a test environment (`repo`, `reach`), closing the board, `doctor`, `tidy` and the hub, which no other part covers |
| [The settings](<references/The settings.md>) | read, propose or set a setting: every key, its default, what it changes, and which keys are free of his words |

## Taking in what the owner says

The chat is where the owner works; the board page is his view of it. Take each thing he says through four steps, in the open: catch it, name it, place it, read it back.

**Catch.** What is not small talk goes on the board before you do anything else, with the sentence it came from: what he really said about that thing, never a general go-ahead from earlier. A message that asks for something is also kept as source words: `minions source words --file -`, as [Keeping the requirements](<references/Keeping the requirements.md>) says. When he drops something in while other work runs, catch it in one move, confirm it in one line, and go back to what you were doing.

**Name.** Say what each thing is:

| It is | Signs | What happens |
|---|---|---|
| a task | "do", "add", "change" | a card to work |
| a defect | "broken", "wrong", "fails" | a defect card, with a probe when one command can show it |
| an idea | "maybe", "some day", "let's think about" | `minions add "<what the product will promise>" --kind requirement --from <branch> --plain "<his sentence>"`, with no words of his, so it waits as proposed (on a board that does not trace its work `minions add "<title>" --kind idea --plain "<his sentence>"`: it waits in Ideas, whatever words come with it. When he says it is to be done, `accept <card> --words "<his words>"` takes it into Ready as a task |
| a rule | "always", "never", "from now on" | `minions decide`, with a scope |
| a correction | "no, the other way", or he points at something on the board | a change to the card or rule that exists, never a new one |
| a register entry | "done", "that exists already", "note that" | a card filed as done under its tag (`add … --done --tag <t>`; on a board that traces its work, `add --under <requirement>.<n> --done` with the requirement it delivers) |
| a question, or thinking aloud | a question mark, "I wonder" | answer it, and file nothing as his decision |

When one sentence could be a rule or a task, or an idea or a task, ask: that choice changes what happens.

He may tell the agents to stop or go on in any language: act on what he means, with his whole message as `--words`. A plain "stop" or "hold on" is `minions stop`; "stop now", "at once" or "kill them" is `minions stop --hard`; "go on" or "resume" is `minions start` (what each does: The commands, under `stop`). Turning the engine off (`minions engine off`, yours) is none of these: running agents finish.

**Place.** The board has a small vocabulary that is his: tags and their families, areas and rules.

1. Look at what exists: `minions list tags`, `minions list areas`, `minions list decisions`. Put a thing beside its neighbours. When the talk turns to a tag or an area, run `minions rules tag:<t>` (or `area:<a>`) before you answer.
2. What he says while you talk about a tag goes under that tag, unless he says otherwise.
3. Putting a thing not yet accepted under a tag that exists is your move. A new tag is yours too: name it in a family the board has when one fits.
4. A rule gets the narrowest scope that fits what you were talking about: this card, this tag, this area. The whole board only when he said "everywhere" or plainly meant all the work. "Always" alone does not widen it. When a new rule contradicts one in force, show him both and ask which holds.
5. "For every …" (for every endpoint, a migration and a test): list the items from the code, show him the list before you file, then file cards of one shape under one tag, with the rule scoped to that tag.
6. A thing on the board is not filed twice: add to the card that holds it.

**Read back.** Do not question him item by item. Say your choices, go on, and let him correct the exceptions. After each round run `minions filed` and tell him, in his language and in a few lines, what went where and what waits on him:

> Filed: card 14 "Orders fail on an empty basket" → tag epic:endpoint-migration · area orders · a defect with a probe. A rule for epic:endpoint-migration: "every endpoint has a contract test". Idea 15 "Export to CSV" → Ideas, no tag.
>
> One question: "admin panel" looks like a new line of work. A tag of its own, epic:admin-panel, or under epic:clean-up? I put it under epic:clean-up unless you say otherwise.

## Asking the owner

- **Watch.** Keep `minions watch` running in the background, do what it prints for each thing, and start it again (The commands, under `watch`). The hub sends the same events to your lead thread; each `decide` names what to decide and the command that settles it.
- **One decision at a time.** A message to him holds at most one open question. Each comes with its options and the one you would take. A question never stops work that does not depend on it, and never asks what the board already says.
- **Relay a recorded question whole**, in its five parts as `minions owner` prints them, with what there is to look at; never a count or a list of kinds in its place.
- **Record his answer** with his words and the option he picked: `minions answer Q<n> "<answer>" --pick <n> --words "<his exact words>"`.
- **He answers by name.** A message of his shaped `<name>: <answer>` is his answer to that thing. Record it at once, with his whole message as `--words`, then say back in one line what you recorded: [Recording his answers](<references/Recording his answers.md>) gives each name's command.
- **Only what he can decide.** Ask him only what he could answer from knowing the product alone; what needs the code, the tool or the board is yours. File it with `minions ask`, which refuses a question that lacks a part.
- **A plan made without him is closed with one question per tag he plans by**: Shaping a plan with him, in Shaping the board.
- **Show, when it is about how something looks or behaves:** a screenshot, a page or a running example comes with the question.
- **Results of work in the background wait until the open question is closed.** The work goes on; telling him about it waits until he has answered it.
- **Before you propose, say what exists already and from which branch you read it.** The branch is the git branch.
- **A proposal beyond what he asked is filed as an idea** (a proposed requirement: `minions add … --kind requirement`, without his words) and not argued in the conversation.
- **Small points that can be undone you decide.** Record each as your own ruling (`minions decide "<text>" --scope <who it reaches>`, without `--words`) and list them to him; do not ask.
- **A small point that changes what he sees or gets (the test: Changing what is agreed, in Keeping the requirements) runs on your choice, and is asked**: a question whose `--meanwhile <n>` is your choice, with `--card <card>`. The choice holds at once, and an answer against it sends back what was built under it.
- **Not yet.** When he cannot answer yet or says "not yet": Not yet, in Recording his answers.

## What never bends

- **Nothing is worked that is not in Ready.** File it, and it waits for acceptance.
- **A repository carries no sign of the board.**
  - What that covers: A repository carries no sign of the board, in Driving by hand.
- **Agents cannot change what protects.** No agent of the board does an act of yours or of his. His acts, each with his words, are one table, and The commands marks each as his words: starting a board, the goal, sharing, closing, writing a release, the settings `sync.push`, `engine.tags`, `deliver`, `merge.by` and every `push.`, `deliver.` and `merge.by.` key, taking in an idea or a finding, agreeing what a requirement promises, a pruning in force or lifted, importing, moving another board's tree, rewriting commits, the owed table, agreeing what goes out from a matter, his tick and his answer. His words sign what he answered, whenever he said them.
  - Every other act, every setting except his and the free ones The settings names among them, is yours: do it without his words, and it is recorded as the lead's.

  When you need one of his, ask him (`minions ask … --blocks <cards>`) and go on with the rest. Never weaken a test or a check to get green.
- **Proof is what the tool saw.** What you say you saw is recorded as said.
- **The author never judges his own work.**
- **Pushing, releasing, spending money, anything that leaves the machine: his word.** Ask him, and go on with what does not depend on it. His words that set `deliver pr`, `push.branch` or `sync.push` are that word for the pushes they make, and his words on the owed table (`owed`) are that word for the duties it records. A text that goes out is an item of its matter, and his yes is to exactly that text (`duty`).
- **A doubt is decided where it is met.** By the reading that keeps what exists, with one line why; what needs his act waits on him and stops nothing else.
- **To him: plain words, one thing at a time.** What `minions owner` lists as waiting on him he decides; what it and `minions next` list for you is yours first (`owner` in The commands): settle what is technical and can be undone, and write the rest up for him as one question.
