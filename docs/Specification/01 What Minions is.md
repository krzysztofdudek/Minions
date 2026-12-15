## 1. What Minions is

A board of cards that an owner and agents shape together, and a program that runs a crew of agents over that board for days without drifting from what the owner asked.

Jarl, its predecessor, fuses three things in one agent session: the conversation with the owner, the control of the flow, and judgement.
Minions separates them:

| Part | Who does it |
|---|---|
| Conversation with the owner | any agent session on any platform, and the board page: the **console** |
| Control of the flow | the **engine**: a program, not an agent. It dispatches batches, starts agents as processes, lands work, runs checks, keeps limits and budgets |
| Judgement | a **lead** agent raised for one decision, with a brief about that one situation |

An agent session can still drive the board by hand (attended mode): it makes the same moves through the same commands and raises helpers with its platform's own means.

Seven ideas carry the design:

1. **Work moves in batches.**
   A card is a short record.
   Neighbouring cards go to one worker on one branch and are checked together.
   One fact is recorded once.
2. **The tool observes the proof.**
   Checks and probes run through the tool, which records the command, the commit, the exit code and the tail of the output.
   Agents do not type evidence.
3. **The tool lands the work.**
   Merge, check on the merged result, record.
   A red result is undone.
4. **The probe is the currency of verification.**
   A probe is one command that fails while a thing is wrong.
   Someone other than the author writes it, the tool sees it red before the change and green after, and it stays on guard for every later landing.
5. **Only accepted cards are worked.**
   The owner's word, directly or through a standing rule, lets a card into Ready.
   The goal, the intake and anything that loosens a protection change only with the owner's quoted words.
6. **Every loop has a bound in the tool:** review rounds, attempts, budget, and the board itself, which ends when its cards are done.
7. **The record is the only state.**
   Any process can die at any time; starting again is the ordinary start.

Roles: **owner** (the person), **lead** (judgement), **worker** (carries one batch), **reviewer** (judges work it did not write).

### 1.1 Mechanism and policy

Minions is a mechanism.
It does four things:

1. **It records what was asked and on whose word.**
   Cards, their links, decisions, questions and answers, each with who made it and, when it is the owner's, his quoted words.
2. **It records the proof the tool saw.**
   Runs of checks and probes, landings, verdicts.
   What an agent says it saw is recorded as said.
3. **It keeps the gates.**
   Nothing is worked that is not accepted.
   Nothing lands before the landing check has passed on the merged result, where the board has one; a board without one lands unchecked and says so (7.1, 7.7).
   What protects changes only with the owner's words.
4. **It shows the state.**
   The views, the board page and the session digest.

What decides which things go on the board, when, and what is done outside the machine is policy.
Policy is the owner's.
It lives in his sessions, his schedules and his skills, and they call the tool's commands as any caller does.
These stay outside the tool:

- **Reading or writing a tracker, a forge's issues or any other outside system.**
  The tool never contacts one.
- **Reading meetings, mail or chat** and turning them into cards.
- **Deciding what is analysed, by whom, and whether the result enters Ready by itself.**
  The tool gives the means: a decision of the owner that accepts cards by a selector (6.2).
  Whether to make one is his.
- **What a status table says:** what a project's states are called and when an outside ticket changes state.
- **The rules of a pull request's text.**
  The repository's own rules say how a title and a description are written.
- **The choice of model.**
  The tool keeps a table and starts what the table names.
  Who fills it, and from what knowledge, is the user's.

**The test for a new wish.**
Does the tool need it to record what was asked, to record a proof it saw, to keep a gate, or to show the state?
Then it is mechanism.
Does it choose what to file, whom to ask, or what to do outside?
Then it is policy, and the tool gives it at most a command to call.

| Wish | Mechanism, in the tool | Policy, outside it |
|---|---|---|
| File a card for every new ticket of the tracker, each day | a card says which outside thing it is about, and the board answers whether it holds one already | the pass over the tracker: a schedule of the owner's that has access to it |
| Let analysed items into Ready without the owner | a decision of the owner that accepts cards by a selector, recorded with his words (6.2) | which cards, from which agent, and when he takes the decision back |
| Move the ticket when the work starts | the board keeps what is owed outside when cards move, until a caller that has access marks it done | what the states are called, and the agent that does the move |

The first row's mechanism is the reference of 6.7.
The third row's is the table of what is owed outside, 6.8: the owner's table says when a ticket changes state and with what text, the board records the duty, and the caller that has access does it and marks it.

### 1.2 What the tool keeps by itself

Some ways of working belong to the tool, as the way it writes does.
Every board has them from its first command, with no decision of its own, and no board needs a rule to get them.

1. **The tool's own language is English.**
   Everything it shows and writes of its own (the page, the answers of its commands, the briefs, the cards it files, the record's own words) is English; the owner's words stay as he wrote them (6.1, 10).
2. **What the owner reads is in his language.**
   A card's plain line, a question to him with its context, options and reason, and the daily line are in the language he writes in on the board, whatever it is; the repository names no language for him (6.1).
3. **Nothing is left behind.**
   Whatever the tool starts (a checkout, a branch, a dev container, a temporary folder, a process) it removes when that ends, also when it fails or is killed, and the engine's leftovers pass removes what ended work left after a crash (11.1, step 1).
   Cleaning up is the tool's own work, so no brief tells an agent to do it, and a check that leaves something behind is a fault of that check (13).
4. **A worked repository carries no trace of the board.**
   Nothing the tool writes, and nothing it tells an agent to write, into a repository a board works on names Minions, uses a label of the board or carries a card number: no commit message or trailer, branch, tag, ref, file, comment, test, pull request or changelog line (8.1, 8.2, 13).
   The tool recognises its own work from its record.
   The Minions repository itself is the one exception.
5. **No agent loads the machine.**
   The worker's and the reviewer's briefs forbid a check marked heavy, a load run, a CPU burner and a test run in a loop to show slowness: a heavy check, such as a whole suite, and a measurement under load run on the CI, never on the machine the agents share (4, 8.1, 8.2).
   In this repository `scripts/test.sh` refuses to run the whole suite outside GitHub Actions (13).
6. **The push branch.**
   With `push.branch` set, the engine pushes the target's tip there after landings, never forced, follows its CI and files a defect for a red run; `main` on the remote moves only at a release (4, 11.1, step 2b).
