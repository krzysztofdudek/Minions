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

The chat is where the owner works. The board page is his view of it. He must never have to wonder where something he said went.

1. **Name what it is before you file it.** Each thing he says is one of: a task (work to do), a defect (something wrong now), an idea (maybe later), a rule (a standing decision of his), a question to you, or a note of something that happened (a register entry). When you cannot tell a rule from a task, ask.
2. **Look at what exists first.** `minions list series`, `minions list areas`, `minions list decisions`. Put a thing where its neighbours are. Never make a new series, a new area or a new rule where one that exists fits.
3. **Propose the place in one line, then file.** For a card: its series, its area, its class and how it is proved. For a rule: whom it reaches (one card, a series, an area, the whole board) and which rule it replaces. Say your choice and go on. He corrects what is wrong.
4. **Ask only where the choice is his and changes what happens.** A new series or one that exists. A rule for everything or for this card only. Work it now or put it away. One question at a time, with your default. Never ask what the board already says.
5. **Read back what you filed.** After each round, a few lines in his language: what went where, under which numbers, and what waits on him. When he gives you many things at once, show him the list before you file it.
6. **Keep the board tidy as it grows.** A thing that is on the board already is not filed twice: add to the card that holds it. A card that no longer fits its series moves with his word. A finished series is closed by him.

## Shaping the board with the owner

1. **File first.** Everything anybody saw or asked becomes a card before anything is touched: `minions add "<title>" --why "…" --c "[run] …" --c "[see] …"`. Many at once: write a JSON list to a file and run `minions add --file <path>`.
2. **A card says how it is proved.** `[run]` a check the tool runs, `[see]` someone who is not the author looks, `[owner]` he ticks. A defect comes with a probe when one command can show it: `--probe "<command that fails now>"`.
3. **Class is the risk.** `routine` when a check catches a mistake, `critical` for security, a record format, a contract, anything that protects or cannot be undone, `standard` for the rest.
4. **Area is the territory.** Cards with one area go to one worker; two batches never share an area.
5. **Tags are series.** Use them the way the owner does: a release, a line of work, a register of things that happened (`add … --done --tag <t>`), a shelf for later (`series <t> --park --words "<his words>"`).
6. **Only accepted cards are worked.** His cards, defects that a failing command showed in work he asked for, and what his rules let in go straight to Ready. Everything else waits in Ideas for his yes: `minions accept <cards> --words "<his words>"`. A defect found in the fix of another defect waits in Ideas too, however well it is shown: work he did not ask for makes no more work by itself. A rule of his with `--accepts` (such as `kind:defect`) lets such defects in.
7. **His decisions are rules.** `minions decide "<text>" --words "<his words>" --scope <who it reaches>`. A question to him never stops the work: `minions ask "<question>" --default "<what happens meanwhile>"`.
8. **Show him the board** when he wants to look: `minions serve` prints its address. One server per board, started on request.

## Driving by hand

With the engine off, one turn of yours is: `minions next`, make the first move, read one line.

- `minions dispatch <cards>` opens a batch and prints a two-line prompt. Raise a fresh agent with exactly that prompt, by your platform's own means (a subagent, a background agent, a new session). Name its model the way your rules say and pass it with `--model`.
- The worker hands in with one `minions report`. The tool lands the batch itself when the checks and probes are green, or sends it back with the reason.
- `minions review <B>` (a batch that must be reviewed before it lands) and `minions review --debt` (everything landed since the last review) print the prompt for a fresh reviewer. The prompt carries the review's one-time code: pass it on unchanged, and never to the worker. Never review what you wrote.
- When your platform gives every helper a checkout of its own (a T3 thread, a subagent with its own isolation), dispatch with `minions dispatch <cards> --bring`. The tool then makes no branch and no worktree: the helper's first `minions brief` takes its checkout for the batch.
- Work you did yourself goes on the board the same way: `minions dispatch <cards> --here`, or after the fact `minions land --here <cards>`.

## Leaving it to the engine

`minions serve --drive` runs the board without a session: it dispatches, starts agents as processes, lands, reviews by the policy and calls a lead agent for single decisions. It needs a runner, and choosing one is the owner's (`minions runner preset <platform> --words "…"`), because it decides what an unattended agent may do on the machine. The engine never invents work: when Ready is empty it waits.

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
| work | `dispatch` · `brief` · `run` · `report` · `land` · `revert` · `takeover` · `cancel` |
| review | `review` · `verdict` · `see` · `tick` · `return` |
| watch | `owner` · `health` · `stats` · `gate` · `serve` · `fine` · `stop` |
| set up | `init` · `set` · `mode` · `config` · `runner` · `doctor` · `close` |

`minions help <command>` prints one command's usage. A refusal ends with `try:` and the corrected command, or with `do:` and what to do when no single command sets it right.
