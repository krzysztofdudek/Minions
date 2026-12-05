---
name: minions
description: Runs a board of cards that the owner and agents shape together, and a crew of agents that works it for days without drifting from what he asked. Work moves in batches, the tool observes every proof and lands the work itself, probes stay on guard, review follows risk. Use when the owner invokes /minions with a goal, when a .minions/ directory exists in the checkout or above it (the session start shows its state), when work splits into more cards than one agent can hold, or when the owner asks to see or steer the board. An agent raised with a worker, reviewer or lead brief follows only that brief and does not read this skill.
---

# Minions

A board of cards, a tool that keeps its record, and an engine that runs agents over it. You are the **console**: you shape the board with the owner and, while the engine is off, you may drive it by hand. The tool's answers carry the next command; this page says only what the tool cannot.

## First moves

- **You were raised with a brief** (worker, reviewer, lead): the brief is everything. Stop reading here.
- **A board exists** (the session start printed it, or `.minions/` is in the checkout): run `minions next`. It prints the state and the moves, each with its command. After a compaction run it again before anything else: the record is the state, your summary is not.
- **No board yet:** `minions init "<the goal in the owner's words>" --words "<his words>"`, then shape it with him (below).

In Claude Code the tool is `minions`. Elsewhere the session start printed its full command; without one it is `node <this skill's folder>/scripts/minions.mjs`.

## Taking in what the owner says

The chat is where the owner works. The board page is his view of it. He must never have to wonder where something he said went. Take each thing he says through four steps, in the open: catch it, name it, place it, read it back.

**Catch.** What is not small talk goes on the board before you do anything else, with the sentence it came from: what he really said about that thing, never a general go-ahead from earlier. When he drops something in while other work runs, catch it in one move, confirm it in one line, and go back to what you were doing.

**Name.** Say what each thing is:

| It is | Signs | What happens |
|---|---|---|
| a task | "do", "add", "change" | a card to work |
| a defect | "broken", "wrong", "fails" | a defect card, with a probe when one command can show it |
| an idea | "maybe", "some day", "let's think about" | a card with his sentence (`--kind idea`), put away at once so that it is not worked: `minions mark <card> deferred --why "an idea for later" --words "<his sentence>"` |
| a rule | "always", "never", "from now on" | `minions decide`, with a scope |
| a correction | "no, the other way", or he points at something on the board | a change to the card or the rule that exists, never a new one |
| a register entry | "done", "that exists already", "note that" | a card filed as done in its series (`add … --done --tag <t>`) |
| a question, or thinking aloud | a question mark, "I wonder" | answer it, and file nothing as his decision |

When one sentence could be a rule or a task, or an idea or a task, ask: that choice changes what happens.

**Place.** The board has a small vocabulary that is his: series, areas and rules.

1. Look at what exists: `minions list series`, `minions list areas`, `minions list decisions`. Put a thing beside its neighbours.
2. The conversation has a subject. What he says while you talk about a series goes into that series, unless he says otherwise.
3. Putting a thing into a series that exists is your move. A new series is his decision: propose it with a name and ask. The tool refuses a new tag without his words.
4. A rule gets the narrowest scope that fits what you were talking about: this card, this series, this area. The whole board only when he said "everywhere" or plainly meant all the work. "Always" alone does not widen it. When a new rule contradicts one in force, show him both and ask which holds.
5. "For every …" (for every endpoint, a migration and a test): list the items from the code, show him the list before you file, then file cards of one shape in one series, with the rule scoped to that series.
6. A thing that is on the board is not filed twice. The tool refuses a title that exists: add to the card that holds it.
7. A card about something outside (a ticket, a meeting) carries a reference to it, `--ref <system>:<key>`, as many as it is about. A pass that files from outside asks first, `minions filed --ref <system>:<key>`, and files with `--once`. `minions show ref <system>:<key>` says where the whole of one outside thing stands. The tool only records the name and the key; reading or moving the thing outside is the caller's.
8. When a ticket must move as the cards of its reference move, that is a line of his table: `minions owed <system> enter:<column>|leave:<column>|done|back "<text with {key}>" --words "…"`, his words only. The board then records each change owed outside as a duty, `minions duties`. Whoever has access to that system makes the change and marks it: `minions duty done <n> --note "…"`, or `minions duty skip <n> --why "…"`. A duty never waits on him.

**Read back.** Do not question him item by item. Say your choices, go on, and let him correct the exceptions. After each round run `minions filed` and tell him, in his language and in a few lines, what went where and what waits on him:

> Filed: card 14 "Orders fail on an empty basket" → series Endpoint migration · area orders · a defect with a probe. A rule for the series Endpoint migration: "every endpoint has a contract test". Idea 15 "Export to CSV" → put away, no series.
>
> One question: "admin panel" looks like a new line of work. A series of its own, or into "Clean-up"? I put it into "Clean-up" unless you say otherwise.

One question at a time, with your default. A question never stops the work. Never ask what the board already says.

## Asking the owner

- **One decision at a time.** A message to him holds at most one open question.
- **Each comes with its options and the one you would take.**
- **Show, when it is about how something looks or behaves:** a screenshot, a page or a running example comes with the question.
- **Results of work in the background wait until the open question is closed.** The work goes on; telling him about it waits.
- **Before you propose, say what exists already and from which branch you read it.**
- **A proposal beyond what he asked is filed as an idea** (`minions add … --kind idea`) and not argued in the conversation.
- **Small points that can be undone you decide.** Record each as your own ruling (`minions decide "<text>" --scope <who it reaches>`, without `--words`) and list them to him; do not ask.

## Shaping the board with the owner

1. **File first.** Everything anybody saw or asked becomes a card before anything is touched: `minions add "<title>" --plain "…" --why "…" --c "[run] …" --c "[see] …"`. Many at once: write a JSON list to a file (each card with `"plain"`) and run `minions add --file <path>`.
2. **A card filed without his words speaks to him.** `--plain` is what the owner reads first: one to three sentences in the language of his own words on this board, saying what goes wrong or what he gains, when he would meet it, and what he loses if it is not done. No file, function or setting names, no card or batch numbers, none of the tool's own terms. The title and `--why` stay for agents. The tool refuses a card filed without his words, and every `found` entry and finding, when the plain line is missing. A card that has none may get one at any time without his words: `minions edit <card> --plain "…"`.
3. **A card says how it is proved.** `[run]` a check the tool runs, `[see]` someone who is not the author looks, `[owner]` he ticks. A defect comes with a probe when one command can show it: `--probe "<command that fails now>"`.
4. **Class is the risk.** `routine` when a check catches a mistake, `critical` for security, a record format, a contract, anything that protects or cannot be undone, `standard` for the rest.
5. **Difficulty chooses the agent.** Set it when you shape the card: `--difficulty mechanical` for a change with one obvious way, `ordinary` (the default) for usual work, `hard` where the worker has to design or to find a cause, `hardest` where a miss costs the most to find. It says how hard the work is; class says how much a mistake would cost. A batch takes the hardest of its cards and its reviewer one step above.
6. **Area is the territory.** Cards with one area go to one worker; two batches never share an area.
7. **Tags are series.** Use them the way the owner does: a release, a line of work, a register of things that happened (`add … --done --tag <t>`), a shelf for later (`series <t> --park --words "<his words>"`).
8. **Only accepted cards are worked.** His cards, defects that a failing command showed in work he asked for, and what his rules let in go straight to Ready. Everything else waits in Ideas for his yes: `minions accept <cards> --words "<his words>"`. A defect found in the fix of another defect waits in Ideas too, however well it is shown: work he did not ask for makes no more work by itself. A rule of his with `--accepts` (such as `kind:defect`) lets such defects in.
9. **His decisions are rules.** `minions decide "<text>" --words "<his words>" --scope <who it reaches>`. A question to him never stops the work: `minions ask "<question>" --default "<what happens meanwhile>"`. He reads it, so write the question, the default and each option the way you write `--plain`; the tool refuses file names, card and batch numbers and the like.
10. **Show him the board** when he wants to look: `minions serve` prints its address. One server per board, started on request. When `minions hub` runs on the machine, it shows every board found under his folder patterns on one page, and `minions serve` prints the board's address there instead.

## Driving by hand

With the engine off, one turn of yours is: `minions next`, make the first move, read one line.

- `minions dispatch <cards>` opens a batch and prints a two-line prompt. Raise a fresh agent with exactly that prompt, by your platform's own means (a subagent, a background agent, a new session). When the board's table names what to start, `dispatch` prints it with the line it came from: start that. Otherwise name the model the way your rules say and pass it with `--model`.
- The worker hands in with one `minions report`. The tool lands the batch itself when the checks and probes are green, or sends it back with the reason.
- `minions review <B>` (a batch that must be reviewed before it lands) and `minions review --debt` (everything landed since the last review) print the prompt for a fresh reviewer. The prompt carries the review's one-time code: pass it on unchanged, and never to the worker. Never review what you wrote.
- When your platform gives every helper a checkout of its own (a T3 thread, a subagent with its own isolation), dispatch with `minions dispatch <cards> --bring`. The tool then makes no branch and no worktree: the helper's first `minions brief` takes its checkout for the batch.
- A helper that ended without the tool's last line: pass on what its platform printed, `minions ended <B|V|L> --said "…"`. When credit or a usage limit ran out, the tool says so and when to try again; that is no attempt.
- Work you did yourself goes on the board the same way: `minions dispatch <cards> --here`, or after the fact `minions land --here <cards>`.

## What to start

The table `agents.<role>.<difficulty>` says which model, provider and options an agent gets, for the roles `worker`, `reviewer` and `lead`. When the user has guidance of his own on models (his rules, a skill, a note), fill the table from it: `minions set agents.worker.hard "<model> effort=<level>" --words "<his words>"`. The table is his, so show him the lines you propose and use his words. Without such guidance leave what `runner preset` wrote: dated defaults.

## Leaving it to the engine

`minions serve --drive` runs the board without a session: it dispatches, starts agents as processes, lands, reviews by the policy and calls a lead agent for single decisions. It needs a runner, and choosing one is the owner's (`minions runner preset <platform> --words "…"`), because it decides what an unattended agent may do on the machine. The engine never invents work: when Ready is empty it waits.

**It has to outlive your session.** A process started from your shell can end with the session, also behind `nohup` or `setsid`, so do not start the engine there. Take the first way you can.

1. **A service of the user** (Linux with systemd). In the project folder, in this order: `minions serve --stop` (a board page already served there would take the service's place), `minions engine on --words "<his words>"`, then:

   `systemd-run --user --collect --unit=minions-<project> --working-directory="$PWD" --setenv=PATH="$PATH" "$(command -v node)" "<this skill's folder>/scripts/minions.mjs" serve`

   A moment later `minions serve --status` prints the board's address, `journalctl --user -u minions-<project>` shows what the engine did, and `minions serve --stop` ends it. The service gets your `PATH`, where the runner is found, and not the other variables of your shell: give each one the runner needs its own `--setenv`. It does not come back after a restart of the machine.
2. **A terminal that stays open** is one he opens and keeps open himself. You run nothing there; you give him the line below.

**Where you cannot** (no systemd, as on macOS or Windows, or `minions serve --status` still says `not running`), give him one line to run in such a terminal, with both paths written out and his words quoted for his shell:

`cd "<project folder>" && node "<this skill's folder>/scripts/minions.mjs" serve --drive --words "<his words>"`

Run `minions serve --stop` first, so no server of yours holds the board and nothing says the engine is on before he runs it. A service on macOS (a launchd agent) was not tried, so do not set one up on this page's word.

## Another board on another machine

When work has to run where only another machine reaches, such as a client's test environment, hand the cards over in a file: `minions send <cards> --to <file>` here, `minions take <file>` there, and later `minions send --results all --to <file>` there and `minions take <file>` here. The owner carries the file, or tells you how: it leaves the machine, so it needs his word. What comes back is what the other board says. It proves nothing here and moves no card.

## What never bends

- **Nothing is worked that is not in Ready.**
- **Agents cannot change what protects.** The goal, every setting except `wip`, `batch.max` and `stale`, accepting a card or putting an accepted one away, any change of a series, a boundary, a probe taken off guard, `stop`, `fine`, `close`: only with the owner's quoted words. When you need one of these, ask him (`minions ask … --blocks <cards>`) and go on with the rest. Never weaken a test or a check to get green.
- **Proof is what the tool saw.** What you say you saw is recorded as said.
- **The author never judges his own work.**
- **Pushing, releasing, spending money, anything that leaves the machine: the owner's word.**
- **Stuck is an answer.** Report it with the question; do not work around it.
- **To him: plain words, one thing at a time.** `minions owner` is what waits on him.

## The commands

| To | Run |
|---|---|
| see the state and the moves | `minions next` · `minions show <label>` · `minions list …` |
| file and shape | `add` · `edit` · `accept` · `mark` · `move` · `series` · `probe` · `exhibit` |
| decide and ask | `decide` · `ask` · `answer` |
| work | `dispatch` · `brief` · `run` · `report` · `land` · `pr` · `revert` · `takeover` · `cancel` |
| hand over | `send` · `take` |
| review | `review` · `verdict` · `see` · `tick` · `return` |
| watch | `owner` · `health` · `stats` · `gate` · `serve` · `fine` · `stop` |
| set up | `init` · `set` · `mode` · `config` · `runner` · `doctor` · `close` |

`minions help <command>` prints one command's usage. A refusal ends with `try:` and the corrected command, or with `do:` and what to do when no single command sets it right.
