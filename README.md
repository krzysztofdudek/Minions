# Minions

**A board of cards you shape with your coding agents, and a tool that runs a crew of agents over it for days without drifting from what you asked.**

Version 0.1.0-alpha.6. It changes daily, and seven trials with real agents are all the real work it has seen. The section [Where it stands](#where-it-stands) says what was checked and how.

## Why

Jarl, the tool I built before this one, ran a two-day loop of 188 tasks for me. The agents typed 1,196 evidence entries by hand. Reviewers gave 151 verdicts, and 84 of them sent work back. One decision of mine, to skip the review where a test decides, took 28 separate waivers to apply. On an earlier day that Jarl measured, 52% of the tokens went to reviewers.

Minions keeps what worked there and changes how the work moves.

- **Work moves in batches.** A card is a short record. Neighbouring cards go to one worker on one branch and are checked together.
- **The tool observes the proof.** `minions run` runs your check and records the command, the commit, the exit code and the end of the output. Agents type no evidence.
- **The tool lands the work.** It merges in the batch's own worktree, runs the check and the probes there, and moves your branch only when they are green.
- **A probe stays on guard.** A probe is one command that fails while a thing is wrong. Someone other than the author writes it. The tool sees it fail before the fix and pass after, and runs it again at every later landing.
- **Only accepted cards are worked.** Your cards, defects that a failing probe shows in work you asked for, and what your rules let in go to Ready. Everything else waits for your yes: a reviewer's remark with no proof, and a defect found in the fix of a defect, even a proven one.
- **Agents cannot change what protects.** The goal, the checks, the review mode and almost every other setting change only with your quoted words.
- **Review follows risk.** One setting, `fast`, `balanced` or `strict`, says which cards are reviewed before they land, which in one review of everything landed, and which not at all. A finding blocks only with a probe that fails now.

## What you install

| Piece | Where it lands | What it does | When it acts |
|---|---|---|---|
| The skill `minions` | your agent's plugins | Turns a session into the board's console: it shapes the board with you and can drive it by hand. | When you invoke it, or a session starts in a folder that holds a board. |
| The tool `minions` | the plugin | Keeps the record, runs checks and probes, lands batches, prints each agent's brief. | When you or an agent call it. |
| A session-start hook | the plugin | Prints the board's state as the session's first context. Where there is no board it prints nothing. | At the start of a session. |
| Three agent definitions | the plugin | `worker`, `reviewer` and `lead`. Each runs the brief its prompt names and follows only that. | When a console raises one. |
| `.minions/` | the folder you start a board in | The record: one line per event. It stays out of git unless you start the board with `--shared`. | From `minions init` until `minions close`. |
| Batch branches and worktrees | your repository, and a folder beside it | One branch and one worktree per batch of cards. With `dispatch --bring` the batch lives in the checkout its worker's platform made. | While the batch is in work. Both are removed when it lands. |
| Merge commits | the branch your work lands on | One per landed batch, with the trailers `Minions-Batch` and `Minions-Loop`. | After the check and the probes are green. |
| The board page | a local server, one per board | The board in a browser. | Only while `minions serve` runs. |

- **Never touches:** it never pushes and never releases. Those stay yours.
- **Needs:** Node.js 20 or newer and git 2.30 or newer. No dependencies, no key, no service.
- **Costs:** nothing of its own. Every agent is a run on your account.
- **In the agent's context:** the skill's description always. The board's state at the start of a session, when the folder holds a board. The skill's body when a session works the board. There is no MCP server.

## Install

Claude Code:

```
claude plugin marketplace add krzysztofdudek/Minions
claude plugin install minions@minions-marketplace
```

To try it for one session without installing: `claude --plugin-dir <a clone of this repository>`.

Codex, GitHub Copilot CLI and Cursor: [docs/platforms.md](docs/platforms.md) has the steps for each and says what was checked there.

## A board by hand

These are the tool's own commands. A console session runs the same ones for you.

```
minions init "Ship the notes app" --check "fast=npm test" --words "ship it"
minions add "Search finds notes by tag" --why "people cannot find old notes" \
  --c "[run] a tagged note is found" --c "[see] results read well" --area search --words "do the search first"
minions next
```

`next` prints the state of the board and the moves, each with its command:

```
moves:
1. 1 ready card in area search → minions dispatch 1
```

`minions dispatch 1` makes a branch and a worktree and prints a two-line prompt for a fresh agent. That agent runs `minions brief B1`, works, runs `minions run fast`, and hands in one report. The tool lands the batch and answers:

```
B1 landed at 98d135e · fast green in 0 s (R2) · 1 checking
```

The card is in Checking, not Done: its second line needs someone's eyes, so it waits for a review.

`minions owner` prints what waits on you. `minions serve` prints the address of the board page.

## Leaving it to the engine

`minions serve --drive` runs the board without a session. It dispatches batches, starts each agent as a process through its platform's headless mode, reviews by the policy, calls a lead agent for single decisions, and stops starting agents when a daily budget is reached. When Ready is empty it waits. It never invents work.

It needs a runner: the command that starts an agent. Choosing one is yours, because it decides what an unattended agent may do on your machine.

Start it where it outlives your agent's session: a terminal of your own, tmux, a service. A host may stop every process an agent started when its session ends: under T3 Code on Linux, two board servers started from a thread were gone once the thread went quiet.

## What it does not do

- It does not prove who is typing. Agents and you are the same user of the machine. What it guarantees is narrower: nothing is recorded as yours without your words, and the board lists everything recorded in your name since your last visit.
- It does not stop sabotage. The one-time code of a review keeps a worker from approving its own work in the ordinary course. A worker that writes code to steal that code can get it, for the same reason: one user, one machine.
- It writes no checks for you. Without a landing check, work lands unverified by a machine, and the board says so.
- It gives no estimates of time.

## Where it stands

| Part | State on 4 December 2026 |
|---|---|
| The tool, the server, the engine | Their tests pass on Windows, Linux and macOS, with Node 20 and 22. Agents in those tests are small scripts. |
| A real agent working a board | Seven trials on 4 December. Four ran an engine with Claude Code agents (Haiku workers, Sonnet reviewers and lead) on a small project of three to six cards, 34 agent runs in all. Batches landed with no hand on them, and a batch that hit a conflict went back to its worker and landed on the second try. The first three trials each showed defects of the tool. In the third, reviews kept finding defects in the fixes of defects and a board of 5 cards grew to 16. With the rule that stops this, the fourth ended by itself after 9 agent runs. The fifth and the seventh are the next row. The sixth ran the engine as a service of the host's user, outside any agent session, with the installed plugin: 10 agent runs (7 Haiku workers, 2 Sonnet reviewers, 1 Sonnet lead) did 9 cards. Reviews found 3 defects in the sample project's own work (cards 9, 10 and 11), each proven; all three were fixed and landed, so all 9 cards are done. 4 remarks were left for the owner, the board ended by itself, and the service stayed up. With the seventh, the six engine trials together made 48 agent runs. Nothing larger was tried: no batch of more than four cards, no work longer than minutes. |
| T3 Code | Tried live on this repository: a thread led the board, and its child threads were the workers and the reviewers, each worker in a checkout T3 made (`minions dispatch --bring`). Five workers and five reviewers did 16 cards. The workers' batches landed by themselves, three of them after a review. The trial found 9 defects of the tool, all fixed in it. In a seventh trial the engine, run as a service of the host's user, started the threads itself through the `t3` runner: three workers and one reviewer did 3 cards, and the board ended by itself. |
| Claude Code, Copilot CLI | Plugin, hook, skill and agents checked in a live session each. The two install commands for Claude Code were run in a container. |
| Codex, Cursor | Files checked against the documentation. No session was run. |
| Runners for unattended agents | The Claude Code runner ran in five trials and the T3 Code runner in one. Those for Codex, Copilot CLI and Cursor are written from each platform's documentation and were never run. |
| The board page | Six screens, served by `minions serve`. Checked in a browser on Linux against a demo board (`scripts/demo.sh`); not looked at on a board of hundreds of cards. |
| An independent review | Two rounds on 4 December found 20 serious defects in the code, each shown by a failing test or an argument. All are fixed and their tests pass. There was no third round. |

## Against Jarl

[bench/](bench/) drives one scripted scenario, 188 tasks in 56 packages, through Jarl 6.4.0 and through Minions and counts what the agents write and read. Under Minions the agents call the tool 3.2 times less often, write 16.4 times less text and read 14 times less. [bench/README.md](bench/README.md) says what the benchmark measures and where the comparison is weak. It measures the cost of running the process. It does not measure the work itself or the quality of the result.

## Remove it

Claude Code:

```
claude plugin uninstall minions@minions-marketplace
claude plugin marketplace remove minions-marketplace
```

A board is removed with `minions close`, or by deleting its `.minions/` folder and the `minions/…` branches you do not want to keep.

## License

MIT. Made by [Krzysztof Dudek](https://github.com/krzysztofdudek).
