# Minions

**Give your coding agent a long list. What gets merged is only the work your own tests passed, and nothing you did not ask for.**

Minions is a plugin for your coding agent. You talk to your agent the way you do now. The agent keeps a board of the tasks and hands them to other agents, and a command-line tool that comes with the plugin, `minions`, checks every piece of work before it is merged. It works with you in the session, or by itself in the background while you are away. Either way your agent runs it, not you.

**Version 0.4.0.** Tried with real agents only through Claude Code, on small projects, for minutes at a time.

![The board page of a demo project](docs/board.png)

The board, in your browser: what waits on you, and every task with the test run that proved it.

## What goes wrong today, and what you get instead

You hand an agent a long list and come back later.

| Today | With Minions |
|---|---|
| It says "done", and the tests are red or were never run. | Nothing is merged until your own test command has passed. The tool runs it. The agent that wrote the code does not get to say so. |
| It fixed three things nobody asked for and skipped one that you did. | Only what you agreed to is worked. What an agent notices on the way is put in front of you and waits for your yes. |
| Two agents changed the same files. | Each task belongs to one part of the code, and only one agent works in a part at a time. If two parts collide after all, the merge catches it and that work is redone. |
| A review agent keeps finding one more thing, and the work never ends. | A reviewer's complaint stops work only when it comes with a failing test. A complaint about the fix of a complaint waits for your yes. |
| The agent loosens a test to get green. | Work that deletes or skips a test is flagged for you. The goal, the test command, the amount of review and the budget change only when you say so. |
| It stops and waits for you over a detail. | It asks one question with a default answer and works on with the default until you reply. |
| To learn what happened you read the whole chat. | One page shows what is done, with which proof, and what waits on you. |

You could do all of this by hand with branches and a task list. Minions is the bookkeeping: who works on what, what was proved, and what was merged.

**Use it when** you have about ten tasks or more, or work you would split over several agent sessions, and a command that can tell right from wrong: `npm test`, `pytest`, `cargo test`, `make check`. The project can be in any language. **It adds little** for one small task, or where no command can check the work.

## How it works

1. **You say what you want and how it is checked.** In your agent's session, in your own words.
2. **Your agent turns it into cards.** A card is one task with a line for each thing that proves it is done: a test that must pass, something a second agent must look at, or something only you can tick. Each card also names the part of the code it touches, such as `search` or `billing`. The agent proposes the cards, their parts and which of them are risky. You correct them, and what you agree to goes into work. Say "go ahead" up front, as in the example below, and the agent takes your request as the agreement. Either way it records your decision together with the sentence you said, and the board lists everything that was decided in your name.
3. **Workers take the cards in batches.** A batch is the cards from one part of the code. One worker gets it: a fresh agent with only those cards and the rules that apply to it, on a branch of its own. Two batches never share a part, so two workers stay out of each other's files. Nothing depends on a long chat.
4. **Every batch is checked before it is merged.** The tool runs your test command on the finished batch. On green the batch is merged. On red it goes back to its worker. A batch with risky work is first read by a reviewer, a second agent that did not write it.
5. **You come back to a board.** Finished cards, each with its proof. A few things that wait on you: a question, an idea an agent had, something to tick. Nothing else.

When nothing you agreed to is left, it stops. It never invents work to stay busy. The same five steps run with you in the session or without you: without you, the tool hands out the batches by itself, and that is called the engine.

## Start

You need Claude Code, Node.js 20 or newer and git 2.30 or newer. Install the plugin once:

```
claude plugin marketplace add krzysztofdudek/Minions
claude plugin install minions@minions-marketplace
```

`claude plugin list` then shows `minions`. Start a new `claude` session in your repository. Say "Use minions", what you want, and what the test command is. The tests should be green before you start: a batch cannot be merged while they are red. This is what I said on a small project with two things to fix:

> Use minions. Two things: search(notes, tag) in src/search.mjs should return only the notes that carry the tag, and titles(notes) should come back sorted by title. The check is npm test. Go ahead, and tell me where things stand when you are done.

It came back with this (shortened):

> Both changes are done and on local `main` (63f771a). `npm test` passes, 3 of 3. Nothing was pushed. […]
>
> A worker did both changes in one batch, and a separate reviewer then checked what landed.
>
> **One thing for you to decide (card 3, not worked on).** The reviewer found that sorting can make `titles` throw a `TypeError` when a note has `title: null`; before this change it didn't throw. […]
>
> The repo doesn't say whether a title can be null. If it can't, leave the card or drop it. If it can, I suggest sorting untitled notes last. To have it worked, tell me yes and where those notes should go. […]
>
> I accepted cards 1 and 2 in your name, quoting your request.

The work I asked for was merged with its tests green. The thing nobody asked for was on my desk, not in my code. In git it left one commit for each task and one merge commit.

Three things to say next:

- **"Show me the board."** Your agent starts the board page, the one in the screenshot at the top, and gives you its address, such as `http://127.0.0.1:4517/`.
- **"Stop."** Work in progress stays on its branches, and the board picks up from there later.
- **"Undo the last merge."** Its merge commit is reverted and its cards go back to be worked again.

Codex, GitHub Copilot CLI and Cursor: the plugin files are included and were not run with a live agent yet. [docs/platforms.md](docs/platforms.md) has the steps.

## Leaving it for hours

In a session you are there, and your agent hands out the work when you say so. To leave, tell it:

> Run this board on its own. At most ten agents a day.

Your agent sets that limit and starts the engine. When nothing you agreed to is left, the engine starts no more agents and waits. The board page shows it working, and what waits on you when you come back.

Three things to know before you leave:

- **What the agents may do.** They work without asking you. With Claude Code they may edit files and run commands. Each is started in the working copy of its own batch, and nothing fences it in there. The command that starts them is a setting only you can change, so you can make it stricter.
- **Name a limit.** Without one the engine goes on until the work you agreed to is done, however many agents that takes.
- **It has to outlive your agent's session.** Your agent starts it as a service or in a terminal that stays open. Where it cannot, it gives you the one line to run yourself.

## What it costs

Minions costs nothing of its own. Every agent is a run on your account, at your agent's price. How much of the work a reviewer reads is yours to choose, because review is paid in agent runs: [docs/review.md](docs/review.md).

Two of the seven trials as an example, each a board of six small tasks, on Haiku for workers and Sonnet for reviewers: one took 9 agent runs and 0.48 USD, the other 10 runs and 0.43 USD. A real repository will cost more for each run. [docs/trials.md](docs/trials.md) has every trial.

## What it puts on your machine

| What | Where | When |
|---|---|---|
| The plugin: instructions for your agent, the tool, three kinds of helper agent | your agent's plugins | It acts when you ask for it, or when a session starts in a folder that has a board. |
| The board's record | `.minions/` in your repository. Git does not see it. | From your first task until you close the board. |
| One branch and one working copy for each batch | your repository, and the folder `<repository>.minions/` beside it | Only while the batch is in work. Both are removed when it is merged. |
| One merge commit for each batch | the branch your work lands on | After your test command passed. |
| The board page | a local server on your machine | Only while you want to look. |

- **It never pushes your work and never releases.** Those stay yours, and so do your pull requests and your CI. The one push it makes is a shared board's own record, and only after you allow it.
- **Nothing leaves your machine** except what your agents send to their own provider. There is no service, no key and no account.

## What it does not do, and how far it was tested

- **It does not prove who is typing.** Agents and you are the same user of the machine, so the record of your decisions is something you can read, not a lock.
- **It does not stop sabotage.** A worker cannot approve its own work by accident. One that sets out to can, because nothing on your machine tells one agent from another.
- **It writes no tests for you.** Without a test command, work is merged unchecked by a machine, and the board says so.
- **Tested:** the tool's own tests pass on Windows, Linux and macOS. With real agents, all through Claude Code, there were seven trials on small projects on Linux and one on macOS. Two of the seven ran on the tool's own repository, and that board then carried a day of the tool's own development: 81 cards were done under it by the end of that day, the two trials included.
- **Not tried:** work longer than minutes, a batch of more than five cards, a slow or flaky test suite, a restart in the middle, a board shared by a team, live agents on Windows, and Codex, Copilot CLI or Cursor as the agent.

## More

- [docs/review.md](docs/review.md): how much is reviewed, and how you choose.
- [docs/trials.md](docs/trials.md): each trial and what it changed.
- [docs/platforms.md](docs/platforms.md): Codex, GitHub Copilot CLI, Cursor and T3 Code, and what was checked on each.
- [docs/guide.md](docs/guide.md): behind the conversation. What your agent runs, for the curious and for agents.

To remove it: `claude plugin uninstall minions@minions-marketplace`, then `claude plugin marketplace remove minions-marketplace`. To end a board, tell your agent to close it.

## License

MIT. Made by [Krzysztof Dudek](https://github.com/krzysztofdudek). Questions and problems: [open an issue](https://github.com/krzysztofdudek/Minions/issues) and say what you asked for and what came back.

---

<div align="center">
  <img src="yggdrasil.svg" alt="Yggdrasil" width="150" />
</div>
