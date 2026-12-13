# Minions: Driving by hand

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## Driving by hand

With the engine off, one turn of yours is: `minions next`, make the first move, read one line.

- `minions dispatch <cards>` opens a batch and prints a two-line prompt. Raise a fresh agent with exactly that prompt and add nothing but the model. Use your platform's means that outlives your turn and gives the agent a checkout of its own: a thread in T3 Code, a background agent, a new session. Use a subagent only where the platform has nothing else. Where the user's rules say how agents are raised, they decide. When the card's pick or the board's table names what to start, `dispatch` prints it with where it came from: start that. Otherwise name the model the way your rules say and pass it with `--model`.
- When your platform gives every helper a checkout of its own (a T3 thread, a subagent with its own isolation), dispatch with `minions dispatch <cards> --bring`. The tool then makes no branch and no worktree: the helper's first `minions brief` takes its checkout for the batch.
- A helper hands in on the board: the worker with one `minions report`, a reviewer with one `minions verdict`. What your platform says when a helper ends is only a signal to run `minions next`; read the result there.
- `dispatch` refuses a card that is not ready or not shaped, an area an open batch holds, a repository with no checkout here and the like; the refusal names the move, and [The commands](<The commands.md>) lists them under `dispatch`. It does not hold to the engine's tags: it says so when a card is outside them. `--force` shares an area and skips the limits; use it only when you know the two batches touch different files.
- After a worker's report the tool answers one of three ways. **Landed**: the checks and probes were green, and the cards stand in `checking` or `done`. **Sent back**, with the reason: raise the same helper again with the same prompt (or tell it in its thread); it fixes and reports again. Each return spends an attempt; after `attempts` it waits for a decision, a lead's while the engine runs, and `minions next` offers the move. A batch sent back for conflict markers waits for you: if they are leftovers, take it over; if they may land, ask him (his `fine` lets them). **Waits for a review**: its class asks for one before it lands; run `minions review <B>`.
- A batch that is green and reported but not landed (`land.auto` off, or a review approved it while the target moved) is landed by `minions land <B>`; `minions next` offers it.
- `minions review <B>` (a batch that must be reviewed before it lands) and `minions review --debt` (everything landed since the last review) print the prompt for a fresh reviewer. The prompt carries the review's one-time code: pass it on unchanged, and never to the worker. Never review what you wrote. The verdict is the tool's, from the findings: `approve` lands the batch; `changes` sends it back to its worker with the findings. When every confirmed finding had a probe and all pass after the next report, it lands with no further review (a pass on probes); otherwise the next review is a delta round, which reads only what changed since and the open findings. A debt review files its findings and sends nothing back. A review that does not approve spends a round; once `rounds` are used, hand the batch to a fresh worker with `minions takeover <B> --why "…"`, or ask him.
- A batch you handed out stays yours while the engine runs, also when it comes back: your helper fixes it and reports again. Name the helper you hand it to, such as its T3 thread, with `--carrier <thread id or label>` on `dispatch`. The engine starts no worker of its own on it; once it goes stale, a lead decides who carries it. To give it to a fresh helper of your own, `minions takeover <B> --hand --why "…"`; a plain `takeover <B> --why "…"` hands it to the engine.
- **Take over or cancel.** A batch whose helper is gone, stuck, silent past `stale` minutes or out of attempts goes to a fresh worker in the same checkout with `minions takeover <B> --why "…"`; its work so far stays. After `takeovers` the engine asks him instead. `minions cancel <B> --why "…"` closes a batch without landing it when its work should not go on: its cards return to Ready, where a running engine may take them again at once.
- A helper that ended without the tool's last line: pass on what its platform printed, `minions ended <B|V|L> --said "…"`. When credit or a usage limit ran out, the tool says so and when to try again; that is no attempt.
- Work you did yourself goes on the board the same way: `minions dispatch <cards> --here`, or after the fact `minions land --here <cards>`.
- **A card worked outside a batch**, such as requirement work a child thread does: `minions carry <card> --carrier "<thread>" --progress <file>`. Put its task and its limits in the helper's prompt: it never lands, accepts or acts in his name. When it is finished, `minions done <card> --note "…"`; `minions carry <card> --off --why "…"` puts it back in Ready.
- **A lead call with no lead.** With the engine off, `minions next` offers lead calls to you: read `minions brief L<n>` and close the call as it says, `minions lead L<n> --made <what you recorded> --note "…"`.

## Delivery through pull requests

With `deliver pr`, nothing lands on the target by the tool's hand:

1. The worker reports as usual. The tool merges and checks against the remote's target; green records the batch as ready for its pull request.
2. The worker (or a visit) pushes its branch, opens the pull request with its own means and records it: `minions pr <B> <address>`. That is refused without a green check at the reported tip.
3. With the engine on, a short visit agent looks after it every `pr.visit` minutes (`visit <B>`) and records what it saw (`pr <B> --seen …`). By hand, raise a helper with `minions visit <B>`.
4. Who merges is `merge.by`: `owner` (the default) lists it under what waits on him, `worker` lets the visit merge once the forge says it can.
5. Once the work is on the target, the engine records the landing; by hand, `minions land <B>`, or after a squash or rebase `minions land <B> --commit <commit>`.
6. A pull request closed without merging: `minions pr <B> --closed --why "…"`; the batch goes back to its worker.

## What to start

**A card says who works it.** When you take a card into Ready (you file it as ready, he accepts it, or you shape one that is there), write its pick from the user's model guidance, on the owner's machines the model-choice skill: `minions pick <cards> --worker "<model> provider=<p> effort=<level>, because <kind>, <fast|cheap>" --reviewer "<model> provider=<p> effort=<level>, because <why>" --data <the day of its model data>`. The kind of task is the card's difficulty. The reviewer's pick is one difficulty harder than the card's, from the other provider when the host has both. Keep picks alike for cards that belong in one batch: a batch joins only cards with the same worker pick. Copy no model table into the board; the guidance stays where it is kept up to date.

**Before you dispatch, check the pick's day.** `dispatch`, `takeover` and `review` print the pick and where it came from (`from card 12, picked from the model data of 2026-12-04 …`). When the guidance you read now gives a later day for its data, pick again with `minions pick` before you dispatch; the board records the change. A card with no pick falls back to the table below, and the line says so.

The table `agents.<role>.<difficulty>` says which model, provider and options an agent gets for a card with no pick, and for the lead. When the user has guidance of his own on models (his rules, a skill, a note), fill the table from it: `minions set agents.worker.hard "<model> effort=<level>" --words "<his words>"`. The table is his, so show him the lines you propose and use his words. Without such guidance leave what `runner preset` wrote: dated defaults.

## One record on several machines

A board made with `init --shared` travels in git on a branch of its own (`minions-record/…`), so clones on several machines share it. `minions sync` commits and fetches it, and pushes only while `sync.push` is on (his words); the hub syncs every minute. Two clones may give the same number to different things: `minions renumber` gives a duplicate its next free number, and `minions renumber --take --words "…"` makes this clone the one that numbers cards. `engine on` moves the engine to the machine it runs on. What a machine has (`repo add`, `reach`) stays on that machine.

## Another board on another machine

When work has to run where only another machine reaches, such as a client's test environment, hand the cards over in a file: `minions send <cards> --to <file>` here, `minions take <file>` there, and later `minions send --results all --to <file>` there and `minions take <file>` here. The owner carries the file, or tells you how: it leaves the machine, so it needs his word. What comes back is what the other board says. It proves nothing here and moves no card. A card you sent is not started here, even after its results are back; `minions send --back <cards>` takes it back.
