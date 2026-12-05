# The trials

Seven trials with real agents, all on 4 December 2026, on Linux, with Claude Code. Each one is told here with what it showed and what was changed after it. The README carries only the sum.

| Trial | How it ran | Size | What it showed |
|---|---|---|---|
| 1 | The engine, agents as background processes | 5 cards, 8 agent runs | The board looked dead while it waited on its owner. A reviewer's remark with no proof went straight into work, so the work had no end. All three fixed. |
| 2 | The same, on the fixed tool | 3 cards, 5 agent runs | A reviewer showed a defect with a failing command, the batch went back, the fix passed and landed with no second review. The daily budget stopped new agents. |
| 3 | The same, with a budget of 12 | 5 cards, 12 agent runs | Reviews kept finding defects in the fixes of defects, each one proven. A board of 5 cards grew to 16 and the reviews cost eight times what the work cost. |
| 4 | The same, after the rule that stops that | 6 cards, 9 agent runs | The board ended by itself: 6 cards and 2 proven defects done, 4 remarks left for the owner. The lead agent asked one question with a default and the work went on. |
| 5 | T3 Code: a thread led the board, its child threads worked and reviewed, on this repository | 3 cards at the start, 23 at the end, 11 threads | The whole round on real work. Each worker's batch landed from the checkout T3 made. The trial found 9 defects of the tool, all fixed in it. |
| 6 | The engine as a service of the host's user, outside any agent session, with the installed plugin | 6 cards, 10 agent runs | The service had what the agents need, the board ended by itself and the service stayed up. |
| 7 | The same service, starting T3 threads through the `t3` runner, on this repository | 2 cards, 4 threads | The engine handed out both cards, a reviewer thread handed in its verdict, a proven defect was fixed by a third thread, and the board ended by itself. |

## After the trials

- **macOS.** One more trial ran on macOS 27 with Claude Code: a board led from a session, then the engine with a budget of three agents. Six cards were done and the board page answered. It showed no fault of macOS and six faults of the tool, all fixed since.
- **The tool on its own repository.** The fifth and the seventh trial ran on a board in this repository, and on the same day that board carried the fixes that followed: 81 cards done in all by the end of the day, the two trials included, by threads in T3 Code, each batch landed by the tool, the risky ones after a review. One batch carried five cards. Reviews sent four batches back before they landed, each time with a failing test.
- **What the owner says.** A session was given seven things at once, among them a question, a duplicate and something that looked like a new line of work. It filed each where it belonged, answered the question without filing it, did not file the duplicate, and asked before it made a new series.

## What the trials did not cover

- Work longer than minutes. The longest trial took 6 minutes from the first agent to the last.
- A batch of more than four cards.
- A restart of the machine while a board runs, and sign-ins that expire over days.
- Agents other than Claude Code. The runners for Codex, GitHub Copilot CLI and Cursor were never run.
- A live agent on Windows. The tool's own tests pass there.
- Anyone but the author at the board.

## The rule the third trial led to

A defect goes into work by itself only when a failing command shows it in work on a card the owner let in. A defect found in the fix of a defect waits for the owner's word, even a proven one. A fix that its own failing command decides is not reviewed a second time. On the third trial's record this would have ended the board at 8 cards and 2 reviews. The fourth trial, with one card more, ended at 8 cards and 2 reviews.

## Costs that were measured

Claude Code reported these for the engine trials, with Haiku for workers and Sonnet for reviewers and the lead: about 0.47 USD, 0.18 USD, 0.98 USD, 0.48 USD and 0.43 USD. The T3 trials ran on a subscription and were not counted.

## The review before the trials

Two rounds of an independent review on 4 December found 20 serious defects in the code, each shown by a failing test or an argument. All are fixed and held by tests. There was no third round.
