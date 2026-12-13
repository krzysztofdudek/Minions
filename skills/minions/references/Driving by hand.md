# Minions: Driving by hand

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## Driving by hand

With the engine off, one turn of yours is: `minions next`, make the first move, read one line.

- `minions dispatch <cards>` opens a batch and prints a two-line prompt. Raise a fresh agent with exactly that prompt and add nothing but the model. Use your platform's means that outlives your turn and gives the agent a checkout of its own: a thread in T3 Code, a background agent, a new session. Use a subagent only where the platform has nothing else. Where the user's rules say how agents are raised, they decide. When the card's pick or the board's table names what to start, `dispatch` prints it with where it came from: start that. Otherwise name the model the way your rules say and pass it with `--model`.
- When your platform gives every helper a checkout of its own (a T3 thread, a subagent with its own isolation), dispatch with `minions dispatch <cards> --bring`. The tool then makes no branch and no worktree: the helper's first `minions brief` takes its checkout for the batch.
- A helper hands in on the board: the worker with one `minions report`, a reviewer with one `minions verdict`. What your platform says when a helper ends is only a signal to run `minions next`; read the result there.
- After a worker's report the tool lands the batch itself when the checks and probes are green, or sends it back with the reason.
- `minions review <B>` (a batch that must be reviewed before it lands) and `minions review --debt` (everything landed since the last review) print the prompt for a fresh reviewer. The prompt carries the review's one-time code: pass it on unchanged, and never to the worker. Never review what you wrote.
- A batch you handed out stays yours while the engine runs, also when it comes back: your helper fixes it and reports again. Name the helper you hand it to, such as its T3 thread, with `--carrier <thread id or label>` on `dispatch`. The engine starts no worker of its own on it; once it goes stale, a lead decides who carries it. To give it to a fresh helper of your own, `minions takeover <B> --hand`; a plain `takeover` hands it to the engine.
- A helper that ended without the tool's last line: pass on what its platform printed, `minions ended <B|V|L> --said "…"`. When credit or a usage limit ran out, the tool says so and when to try again; that is no attempt.
- Work you did yourself goes on the board the same way: `minions dispatch <cards> --here`, or after the fact `minions land --here <cards>`.

## A repository carries no sign of the board

Nothing the tool or an agent writes into a repository the board works on names Minions, a board label (B12, P12, V12, D12) or a board card number: not code, comments, test names, file names, commit messages, branch names, pull requests or changelog lines. The one exception is the repository of Minions itself, the tool's own source.

- Workers write their commit messages, the message of the commit that lands their work (`landing_message` in the report) and their pull requests by the repository's own rules. The tool keeps which commit serves which card in its record.
- The tool names the branches it makes by the setting `branches` (`{name}` by default, such as `feature/{name}`) and joins a landing the way `land.join` says: `merge` (the default), `squash` or `ff`.
- A shared board's record travels only through a repository the board does not work on, such as a workspace; `minions sync` refuses one registered with `minions repo add`.
- Landings made before this rule, with the board's lines or card numbers, are rewritten in what no remote holds yet with `minions scrub --words "…"` (`--dry` shows what it would do first).

## What to start

**A card says who works it.** When you take a card into Ready (you file it as ready, he accepts it, or you shape one that is there), write its pick from the user's model guidance, on the owner's machines the model-choice skill: `minions pick <cards> --worker "<model> provider=<p> effort=<level>, because <kind>, <fast|cheap>" --reviewer "<model> provider=<p> effort=<level>, because <why>" --data <the day of its model data>`. The kind of task is the card's difficulty. The reviewer takes the pick one row harder, from the other provider when the host has both. Keep picks alike for cards that belong in one batch: a batch joins only cards with the same worker pick. Copy no model table into the board; the guidance stays where it is kept up to date.

**Before you dispatch, check the pick's day.** `dispatch`, `takeover` and `review` print the pick and where it came from (`from card 12, picked from the model data of 2026-12-04 …`). When the guidance you read now gives a later day for its data, pick again with `minions pick` before you dispatch; the board records the change. A card with no pick falls back to the table below, and the line says so.

The table `agents.<role>.<difficulty>` says which model, provider and options an agent gets for a card with no pick, and for the lead. When the user has guidance of his own on models (his rules, a skill, a note), fill the table from it: `minions set agents.worker.hard "<model> effort=<level>" --words "<his words>"`. The table is his, so show him the lines you propose and use his words. Without such guidance leave what `runner preset` wrote: dated defaults.

## Another board on another machine

When work has to run where only another machine reaches, such as a client's test environment, hand the cards over in a file: `minions send <cards> --to <file>` here, `minions take <file>` there, and later `minions send --results all --to <file>` there and `minions take <file>` here. The owner carries the file, or tells you how: it leaves the machine, so it needs his word. What comes back is what the other board says. It proves nothing here and moves no card. A card you sent is not started here, even after its results are back; `minions send --back <cards>` takes it back.
