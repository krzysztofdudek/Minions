# The process benchmark

This benchmark counts what it costs a crew of coding agents to run the process of one piece of work, under two tools: Jarl 6.4.0, the predecessor, and Minions, this repository. Both tools get the same work. No model is called. A script plays every agent, makes the calls each tool's rules ask for, and counts what goes in and out.

The latest numbers are in [results.md](results.md), and the same numbers as JSON in [results.json](results.json).

## What it measures

For each tool, and for each role (the director or console, the worker, the reviewer, the merger where one exists):

1. How many times the role calls the tool.
2. The characters it writes: the command line, or for Jarl's MCP tools the tool's name with its JSON arguments, plus the files it composes (a packet of cards, a verdict, a probe), the prompt it raises an agent with, and the report it hands back.
3. The characters it reads: everything the tool prints back, the prompt it was raised with, and the reports handed to it.
4. Other commands the process makes an agent run by hand: `git worktree add`, `git merge`, running the check to record what it printed.
5. The size of each text a role reads once: the director's skill and reference, one worker brief, one reviewer brief, one merger brief, the role definitions.
6. The size of "where am I": Jarl's `resume` and Minions' `next`, in the middle and at the end.
7. Standing context: what sits in a session before any work.
8. The record on disk at the end.
9. Each count divided by the number of tasks.

Characters are JavaScript string lengths. Four characters are roughly one token. The benchmark converts nothing further and estimates no money or time.

## What it does not measure

- The work itself. Commits, the diff a reviewer reads and the probes a reviewer runs to find a defect are the same under both tools, so the benchmark leaves them out.
- The agents' thinking, retries and mistakes. A real agent calls more often than the fewest calls a rule allows.
- The quality of the result. One reviewer per lease and one reviewer per debt of 15 cards find different things; the benchmark plants the same findings and checks only that each tool's rules bring them up.
- The Minions engine. It is being built on another branch; the console drives the board by hand here.

## The scenario

`lib/scenario.mjs` builds one scenario from a seed. Its shape comes from a real two-day loop that Jarl ran: 188 tasks in 56 packages. Titles are invented from word lists about a travel planner.

- Tasks arrive in packets: a design brings 8 to 10 tasks, a review 6 to 8 fixes, a usability test 20 to 28 findings. A packet's type is drawn with weights 0.45, 0.35 and 0.2, and the last packet is cut to reach 188.
- The 56 packages are shared out over the packets in proportion to their size, so a package holds 1 to 4 tasks of one packet.
- Every task has one acceptance line proved by a test, `[test]` in Jarl and `[run]` in Minions. One task in five also has a line that needs judgement, `[read]` in Jarl and `[see]` in Minions.
- Each task gets a class: 20 percent routine, 70 percent standard, 10 percent critical. Jarl's tiers light, standard and strong take the same tasks. A package takes its strictest task's class.
- 30 percent of the packages, chosen by the seed, hold one review finding that sends work back. Every row of the results uses the same packages.

Every package lands on a throwaway git repository whose check, `node check.mjs`, passes.

## How each tool is driven

Each package is a lease in Jarl and a batch in Minions. Three are in flight at once. A new packet arrives when no filed package waits to start. Every event (a packet arrives, an agent hands back) gives the director one turn.

**Jarl**, as `init` leaves it, called through its MCP server as its skill asks:

- A turn starts with `resume` and `branches`, as the loop in `references/jarl.md` says.
- The director files each task with `new`, leases a package with `set … in-progress`, makes the worktree with git, prints the worker's brief and raises the worker with that brief as its prompt.
- The worker merges the base into its worktree, does the work, runs the check and records one evidence row for line 1 of every issue in one call. It reports in a few lines.
- A fresh examiner gets its brief as its prompt, runs the check, records its own row, and gives the verdict with `review`. A finding gives `changes`; the director records a `round`, the same worker fixes and records a new row, and a fresh examiner looks again.
- A merger gets its brief and the branch to merge. It calls `merge-driver flags`, `scope`, merges with git, runs the check, records `merged`, sets the issues `done` and runs `show` on each issue, as its brief says.

**Minions**, with intake opened by the owner's words at `init`, in `balanced`, `fast` and `strict`:

- A turn is `next` and one move, as the skill says.
- The console files a packet as one JSON file and `add --file`, then dispatches each package and raises the worker with the two-line prompt `dispatch` prints.
- The worker runs `brief`, does the work, runs `minions run fast` and reports with `report … --done all`. The tool lands the batch.
- A batch that needs a review before it lands gets a reviewer. A finding comes with a probe file that fails until the fix; the worker fixes and reports again, and the batch lands on the green probe.
- When `next` lists a debt review, the console opens one. A finding of a debt review becomes a blocker card at the top of Ready; the console dispatches it like any card.
- At the end, while cards wait in Checking and debt remains, the console opens one more debt review.

## Assumptions

Every choice that moves a number, roughly in the order of how much it moves them.

1. **Jarl's director boots on every event.** `references/jarl.md` starts every turn with `resume` and `branches`. The benchmark counts one turn per packet and per agent report. These calls print about 2.6 million of the 3.9 million characters the Jarl director reads; the results show both. A director that booted less often would read less.
2. **Jarl's director copies each brief into the prompt.** `references/jarl.md` says to raise the worker "with the output of `brief <ids>`". The benchmark counts that text as written by the director and read by the agent: about 1.1 million characters. Minions' console writes a two-line prompt, and the agent runs `brief` itself.
3. **Standing context per agent.** The results multiply the standing context by the number of agents raised, assuming every raised agent carries the whole MCP tool list. A host that loads tool schemas on demand holds only the 40 names; the results give that size too.
4. **Fewest calls, read from each tool's own rules.** Jarl's worker and examiner each record one evidence row per package in one call that names all its issues; the examiner records again on every round, as step 3 of its brief says; the worker records again after a round, as `next --as jarl` asks. Jarl's merger runs `show` on each issue after `done`, as step 6 of its brief says: 188 calls. The director names the branch in the merger's prompt, so the merger skips `resume`.
5. **Filing.** Jarl gets `--tier` on every `new`, because it prints a long note without one, and no `--prio`, so it prints a short note. Minions gets a class only where it is not `standard`, its default.
6. **Rework.** Each tool raises a planted finding only when its own rules review that package. Under Jarl every package in this scenario holds a standard task or a judgement line, so every package is examined. Under Minions a debt review covers every batch that landed without a review before, so even `fast` catches all 17 findings, in fewer and larger reviews.
7. **Class mapping.** Minions' routine, standard and critical stand for Jarl's light, standard and strong. Both tools describe them the same way ("a check catches a mistake" against "a check or test decides").
8. **Judgement lines** are `[read]` and `[see]`, judged by a reviewer, not `[owner]` lines the owner ticks. The scenario has no owner ticks, no questions, no red checks, no conflicts and no takeovers.
9. **Agents' reports.** A Jarl worker reports what changed, the command and its output, and its commits, built from the real run; an examiner reports its verdict, its findings and the first line `review` printed; a merger reports `merged <sha>`. A Minions agent ends with the tool's last line, as its brief says.
10. **Other commands.** The benchmark counts the git commands and check runs that each tool's process asks for, and executes them. It counts the merger's `git merge` with the `-c` settings that `merge-driver flags` printed, as the merger must type them, and runs a plain `git merge`, because the settings touch only `.jarl/` files, which never reach a branch.
11. **Models** are placeholder names. Jarl's goal declares no Model line, as `init` leaves it, so the first lease prints a note about it.
12. **The defects below** are worked around by the console marking a card seen by hand. That adds one `next` and one `see` per case: 4 cases in each Minions row.

## Defects found in Minions

1. `dispatch` and `review` do not create `.minions/local/inbox/`, though section 7.4 of the specification says they do and every brief sends the agent there. An agent's file tool creates the folder, so nothing stops.
2. A card with a `[see]` line stays in Checking after its batch lands with the fix and a green probe, when a confirmed blocking finding of a batch review named that card. Section 7.6, rule 7, says the line is satisfied then. `next` reports that nothing needs a move, so the board never finishes.
3. The same happens after a debt review: the card a blocker names keeps its `[see]` line unsatisfied after the blocker card lands. The specification does not say what should happen there.
4. When the debt is under its threshold and cards with a `[see]` line wait for a review, `next` reports that nothing needs a move. The board finishes only after a debt review that the digest never asks for.
5. The verdict of a debt review that covered one batch reads "1 batch leave the debt".

## How to run it

```
bench/run.sh --jarl <a directory of Jarl 6.4.0>
```

The directory is a checkout of `github.com/krzysztofdudek/JarlSkill` at tag `v6.4.0`, or the installed plugin, for example `~/.claude/plugins/cache/jarl-marketplace/jarl/6.4.0`. `run.sh` builds the dev container's image, starts it with this repository at `/work` and the Jarl directory read-only at `/jarl`, and runs `node bench/run.mjs` inside. It writes `bench/results.md` and `bench/results.json`. The full run takes about three minutes.

Other options of `bench/run.mjs` pass through: `--seed`, `--tasks`, `--packages`, `--rework`, `--judgement`, `--routine`, `--critical`, `--wip`, `--modes balanced,fast,strict` and `--out <dir>`. `--no-jarl` runs only Minions.

The test `skills/minions/scripts/tests/bench.test.mjs` drives a 12-task scenario under Minions to the end with every task done, so the driver cannot drift from the tool unnoticed. No test needs Jarl.

## Files

| File | What it holds |
|---|---|
| `run.sh` | the Linux entry: builds the image and runs the benchmark in it |
| `run.mjs` | the runner: the scenario, the four runs, the results |
| `lib/scenario.mjs` | the scenario generator |
| `lib/jarl-driver.mjs` | plays Jarl's director, workers, examiners and mergers through its MCP server |
| `lib/minions-driver.mjs` | plays Minions' console, workers and reviewers through its CLI |
| `lib/mcp.mjs` | a small MCP client over stdio |
| `lib/meter.mjs` | the counters |
| `lib/repo.mjs` | the throwaway repositories, the check, the work |
| `lib/texts.mjs` | the sizes of the skills and role definitions |
| `lib/report.mjs` | writes `results.md` |

The code under `bench/` follows section 2.1 of the specification: it starts git and node as programs with argument lists and calls no shell. `run.sh` is the exception: it is the entry for Linux, where the dev container runs.
