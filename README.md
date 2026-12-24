# Minions

Minions is a plugin for your coding agent. You give the agent a list of work. It writes each task down as a card on a board and hands the cards to other agents. A program that comes with the plugin merges their work into your branch only after your own test command passed on it.

**Version 0.5.0.** I use it every day on my own projects, through T3 Code. The agents it starts run only as T3 Code threads.

![The board page of a demo project, with its board sheet open over the wall](docs/board.png)

## What it does for you

I gave agents long lists and came back later. I kept finding the same problems:

- The agent said "done", and the tests were red, or nobody had run them.
- It fixed three things I never asked for and skipped one I did.
- Two agents edited the same files and broke each other's work.
- A review agent found one more thing after every fix, so the work never ended.
- To learn what happened, I had to read the whole chat.

Minions puts rules around this, and a program keeps them:

- **Your test command decides.** The tool runs it on the merged result before anything lands. A red result goes back to the agent that wrote the code.
- **Only what you agreed to is worked.** An agent that notices something else files it as an idea. A finding about work you asked for is decided by the session that leads the board within your rules; it takes in only what a person using the product would plausibly hit and tells you each day. Everything else waits for your yes.
- **One agent per part of the code.** Each card names the part it touches. Two agents never work in the same part at the same time.
- **A complaint needs proof.** A reviewer stops work only with a command that fails while the defect is there. A finding about work you asked for, even a defect in its fix, is for the session that leads the board to decide.
- **Everything is written down.** Each decision made in your name carries the sentence you said. Each landing carries the test run that allowed it.
- **One page shows the state.** What is done, what is in work, and what waits for you.

## Who it is for

It fits when:

- you have ten tasks or more, or work you would split over several agent sessions;
- one command tells right from wrong, such as `npm test`, `pytest`, `cargo test` or `make check`;
- the work is in git, on your machine.

The project can be in any language.

It adds little for one small task: a plain agent session does that faster. Without a test command, the tool lands work that no machine checked, and the board says so. A team at one board was never tried.

## What the work looks like

I tried it on a small project with two things to fix. This is what I typed into a Claude Code session:

> Use minions. Two things: search(notes, tag) in src/search.mjs should return only the notes that carry the tag, and titles(notes) should come back sorted by title. The check is npm test. Go ahead, and tell me where things stand when you are done.

This came back (shortened):

> Both changes are done and on local `main` (63f771a). `npm test` passes, 3 of 3. Nothing was pushed. […]
>
> A worker did both changes in one batch, and a separate reviewer then checked what landed.
>
> **One thing for you to decide (card 3, not worked on).** The reviewer found that sorting can make `titles` throw a `TypeError` when a note has `title: null`; before this change it didn't throw. […]
>
> The repo doesn't say whether a title can be null. If it can't, leave the card or drop it. If it can, I suggest sorting untitled notes last. To have it worked, tell me yes and where those notes should go. […]
>
> I accepted cards 1 and 2 in your name, quoting your request.

The two changes I asked for were merged with the tests green. The thing nobody asked for came to me as a question, and it never reached my code. Git got one commit per task and one merge commit.

Behind that answer, five things happened:

1. My agent wrote each task as a **card**. A card says what to do and how to prove it is done.
2. The two cards touched one part of the code, so they went out as one **batch**.
3. A **worker**, a fresh agent, got the batch on a branch and a working copy of its own. It saw only those two cards and the rules for them.
4. The tool merged `main` into the batch's working copy and ran `npm test` there. The run was green, so the tool moved `main` to that merge.
5. A **reviewer**, a second agent that wrote none of it, read the change after it landed. Its finding became card 3. It was about work I had asked for, so the session that leads the board decided on it, and I got a line about it that day.

## Install and start

You need Node.js 20 or newer, git 2.30 or newer, and T3 Code. Every agent Minions starts is a T3 Code thread: a worker, a reviewer or a lead. A session without T3 Code can still read and steer a board, but no agent is started for it.

### The plugin, for the agent your threads run

A T3 thread runs one provider's agent, and that agent loads Minions through its own plugin. For Claude Code:

```
claude plugin marketplace add krzysztofdudek/Minions
claude plugin install minions@minions-marketplace
```

`claude plugin list` then shows `minions`. Start with green tests. When a test already fails on your branch, the tool files a card for that failure and lands only work that breaks nothing more.

Start a new T3 thread in your repository. Say "Use minions", what you want done, and which command checks it. The example above is that first message. That thread leads the board, and child threads work the cards in the checkouts T3 makes for them. Minions' own development runs this way.

### Other providers

The same plugin carries manifests for four more agents. I checked them less:

| Agent | Install | How far it was checked |
|---|---|---|
| GitHub Copilot CLI | `copilot plugin marketplace add krzysztofdudek/Minions`, then `copilot plugin install minions@minions-marketplace` | A Copilot session loaded the skill, the hook and the helper agents. Copilot asks before it runs the tool, because the tool lives outside the project folder. The two install commands were never run. |
| OpenAI Codex | `codex plugin marketplace add krzysztofdudek/Minions`, then `codex plugin add minions@minions-marketplace` | The files match Codex's documentation. No Codex session ever ran it. |
| Cursor | clone this repository and link it into `~/.cursor/plugins/local/minions` | The files match Cursor's published schema. No Cursor session ever ran it. |
| Google Antigravity | `agy plugin install https://github.com/krzysztofdudek/Minions`, or the path of a clone | `agy plugin validate` 1.5.29 finds the skill, the hook and the agents. The tool's tests check what the hook gives a session. `agy plugin validate --strict` passes once one expected warning is filtered out. No Antigravity session ever ran it, because one needs a Google sign-in. |

[docs/platforms.md](docs/platforms.md) has the steps for T3 Code and for each agent, and what was checked on each.

## What you say next

You talk to your agent. It runs the tool. A few sentences you will use:

- **"Show me the board."** The agent starts the board page and gives you its address, such as `http://127.0.0.1:4517/`.
- **"Q1: 2."** Everything that waits for you has a short name: `Q1` for a question, a card number for an idea or for something only you can tick off. You answer in the chat with that name, and the agent records your sentence.
- **"Stop."** Nothing new starts, and every agent at work is asked to commit what it has at its next safe point and end. The board shows "stopping" until they have, then "stopped". No attempt is used up.
- **"Stop now."** An agent that runs as a step of a T3 workflow is stopped at once, and its run is cancelled. An agent that runs as a thread on your list cannot be stopped at once, because T3 cannot interrupt a thread: it is told to stop at its next call to Minions, or when its current turn ends. Its work stays where it is, and nothing lands until you say "Go on." The stop holds over a restart of the machine.
- **"Go on."** Each stopped agent carries on in its own T3 thread, with its whole conversation; only one whose thread is gone is replaced by a new agent that starts from its checkout.
- **"Undo the last landing."** The tool reverts that batch's merge commit, and its cards go back to Ready.
- **"Close the board."** The tool prints the board's numbers and removes its record.

## The board page

<img src="docs/waits-on-you.png" alt="What waits on you, on a phone" width="320">

The page runs on your machine and updates by itself. It is one wall, made for a glance on your phone:

- **The header:** how many requirements are delivered out of all of them, what went red in the last day or week, who is at work, what waits on you, and how far each release has come.
- **The tiles:** one per part of what you asked for, with its name, how many of its requirements are delivered out of how many, and the marks that count something: what waits on you there, who works on it, what went red. A tile opens its part: where the agents' time went, how much of it grew from other work, its days, its line for you, its open faults, its ready cards and its rules.
- **What waits on you:** the questions, ideas and checks that only you can make, each with what to tell your agent, and what the lead took into the work in the last day.
- **The board sheet**, under the board's name: the engine, every sign of drift with its level (red landings, stalled work, review debt, changed tests), the last landings and events, the rules of the whole board, and everything recorded in your name.

The page is read only, with one exception. The board sheet's Pause switch stops the engine from starting new work, and agents at work finish what they hold. Everything else you tell your agent.

**Many boards, one page.** `minions hub` serves every board it finds on your machine on one page, at `http://127.0.0.1:4516/` unless you pick another port. Its first screen is For you across all boards, and To release lists every text that waits for your yes before it goes out. Tell it once where your boards live, for example `minions hub find add "~/repos/*/*"`. [docs/guide.md](docs/guide.md) has the service files that keep it running on Linux and macOS.

**Heavy commands take turns.** Name something heavy your machine shares, such as a GPU, with `minions hub resource gpu --what "loading or running a model"`, and an agent runs its heavy command as `minions use gpu -- <command>`: one such command runs at a time, from every board on the machine. Virtual machines or containers on one host can share one line: the host opens its hub to them with a key, and each of them names the host as the keeper of `gpu`. When the host does not answer, each machine goes on with its own line, unless you tell it to wait. [The commands](skills/minions/references/The%20commands.md) has the example under `hub`.

## Leaving it to run on its own

In a session, your agent hands out the work and you are there. To walk away, tell it something like:

> Run this board on its own. Take the cards tagged release:1.0, at most ten agents a day.

Three settings decide what happens while you are away. Each one needs your own words:

- **How T3 Code starts the agents.** `t3-workflow` starts each agent as a step of a T3 workflow, off your thread list. I ran it with live agents. An agent may edit files and run any shell command in its thread, and the tool does not fence it into its working copy.
- **Which cards it may take.** The engine works only cards under the tags you name. With no tag named, it starts nothing, except the fix for a test that went red on your branch. Where the code does not meet a requirement you agreed under one of those tags, it files the card itself.
- **How much it may spend.** A daily limit of agents, tokens or dollars. Without one, it goes on until the cards you agreed to are done.

The **engine** is the part that then runs the board: it hands out batches, starts agents, lands work and calls reviews. It needs a process that outlives your agent's session. On Linux your agent starts it as a service of your user. Elsewhere it gives you one line to run in a terminal you keep open. The hub can drive every board too.

The engine never invents work. Where the code does not meet a requirement you agreed under the engine's tags, it files the card that brings it there; when nothing you agreed to is left, it waits.

## What it costs

Minions costs nothing of its own. Every agent is a run on your account, at your provider's price. Minions has no service, no account and no key.

Review is the expensive part. You choose how much of it you pay for: `fast`, `balanced` or `strict`, and a class for each risky card. [docs/review.md](docs/review.md) explains the choice.

The numbers I have are from small trials with Claude Code, Haiku as the worker and Sonnet as the reviewer and the lead. Boards that started with three to six small cards cost between 0.18 and 0.98 USD each. The dearest one ran before the rule that a defect in the fix of a defect waits for you: its five cards grew to sixteen, and the reviews cost eight times the work. [docs/trials.md](docs/trials.md) has every trial. A real repository costs more per agent.

## What it puts on your machine

| What | Where | How long |
|---|---|---|
| The plugin: the instructions for your agent, the tool, two helper agents (worker, reviewer) and a hook that shows the board when a session starts | your agent's plugins | until you remove it |
| The board's record | `.minions/` in the folder where the board started. Its own `.gitignore` keeps it out of git, all but `people.json`, the list of the keys that people sign with. | until you close the board |
| A branch and a working copy for each batch | your repository, and a folder `<repository>.minions/` beside it | while the batch is in work. Both go once it lands. |
| One merge commit for each batch | your branch | for good, like any commit |
| The board page | a server on `127.0.0.1` | while you want to look |
| The hub's settings | `~/.config/minions/settings.json` (`%APPDATA%\minions` on Windows) | only when you use the hub |

The engine removes what ended work left behind: working copies, branches and temporary folders. It does that after a crash too. Without the engine, `minions tidy` does the same.

By default it pushes nothing to your remote. It pushes only when you turn that on: batches straight onto your branch at the remote (`deliver push`) or as pull requests (`deliver pr`), your branch to a branch of your choice for CI (`push.branch`), or the record of a board you share (`share`, `init --shared`, or a board made in a folder below the top of a repository with a remote). Your agents talk to their own provider. Apart from what you turn on here, Minions sends nothing anywhere.

## What it does not do

- **It cannot tell you from an agent.** You and your agents are one user of the machine. The words recorded in your name show you what was decided. They lock nothing.
- **It does not stop an agent that wants to cheat.** A worker cannot hand in a verdict on its own batch, because the reviewer's code never reaches it. An agent set on getting around the tool could still find a way.
- **It writes no tests for you.** It runs the ones you have.
- **It does not read your tracker, mail or meetings.** A session of yours can do that and file cards through the tool.

## How far it was tried

- **The tool's own tests** run on Linux, macOS and Windows on every push to next and main, and on each pull request. Not every run passes.
- **Seven trials** with real agents through Claude Code, on 4 December 2026, on Linux. They found faults of the tool, and I fixed them. One more trial ran on macOS. [docs/trials.md](docs/trials.md) tells each one.
- **Its own development.** I have built Minions on a Minions board since 4 December 2026. By 11 December that board held 1,141 finished cards and 774 landed batches, from 2,974 agent runs. Its engine starts each agent as a step of a T3 Code workflow, running Claude Code.
- **Never tried:** a live agent on Windows; a T3 thread running Codex, Copilot CLI or Cursor as a worker; a board shared by a team.

## More

- [docs/guide.md](docs/guide.md): what your agent runs behind the conversation, boards over several repositories, the hub, pull requests and CI.
- [docs/review.md](docs/review.md): how much is reviewed, and how you choose.
- [docs/platforms.md](docs/platforms.md): T3 Code, and the plugin for Claude Code, Codex, Copilot CLI, Cursor and Antigravity, step by step.
- [docs/trials.md](docs/trials.md): each trial and what it changed.
- [docs/board-interface.md](docs/board-interface.md): the board page, place by place.
- [docs/spec.md](docs/spec.md): the full specification the tool is built and tested against.
- [CHANGELOG.md](CHANGELOG.md): what changed in each version.

To remove it from Claude Code: `claude plugin uninstall minions@minions-marketplace`, then `claude plugin marketplace remove minions-marketplace`. Close your boards first: a board left open keeps its `.minions/` folder.

## License

MIT. Made by [Krzysztof Dudek](https://github.com/krzysztofdudek). For a question or a problem, [open an issue](https://github.com/krzysztofdudek/Minions/issues) and say what you asked for and what came back.

---

<div align="center">
  <img src="yggdrasil.svg" alt="Yggdrasil" width="150" />
</div>
