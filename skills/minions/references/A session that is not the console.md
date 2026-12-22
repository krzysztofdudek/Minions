# Minions: A session that is not the console

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its model holds here, and What never bends holds over everything below; the rest of the core is the console's.

## A session that is not the console

You are a session of the owner's beside the board: a daily pass over a tracker, a pass over his meetings, an analysis. You feed the board and read it. The console shapes it with him and drives it. From a folder outside the board's, add `--root <the board's folder>` to every command.

**Name yourself.** Set `MINIONS_BY=<name>` in your environment, such as `jira-pass`, or add `--by <name>` to every command that records. What you file and decide carries that name, and a rule of the owner's can pick it. With the variable set, the session start says you are not the console. Without a name you are recorded as `lead`, so name yourself. The names `owner` and `lead`, the name of a worker or a reviewer, and the lead's own forms (`accept <idea> --note … --line …`, `answer --take-back`, `answer --read` without his words, `lead <L>`) are not yours.

**See what is there**, before you file anything:

| To know | Run |
|---|---|
| the cards filed for one outside thing, dropped ones too | `minions filed --ref <system>:<key>` |
| where the whole of that thing stands | `minions show ref <system>:<key>` · `minions list refs` |
| the cards, and the words the board uses | `minions list cards` · `list tags` · `list areas` · `list decisions` · `list questions` |
| the plan in the whole order, and what changed in it since the start of today | `minions plan [--by <family or level>,…] [--tag <tag>] [--done]` (such as `--by release,area`) · `minions plan --changes` |
| one card, what it came from, its document | `minions show <card>` · `show <card> --tree` · `show <card> --doc` · `list cards --from <card>` |

`minions next` and `minions owner` only read too. The moves they print are the console's. `watch` is the console's, and `owner --wait` is for a script where no console runs (The commands).

An analysis session that hands a plan back to him follows the same rules as the console in Shaping a plan with him, in [Shaping the board](<Shaping the board.md>): it reads `minions plan --changes` before it answers and replies as that section says.

**File with where it came from.**

`minions add --under <requirement>.<n> --ref jira:ABC-12 --once` (a defect also `--kind defect` with `--test "<failing test>"` or `--probe "<command>"`)

- A card that changes the product holds no text: it names the criteria of a requirement it brings the code to. When none says it, propose the requirement: `minions add "<what the product will promise>" --kind requirement --from <branch> --plain "<for the owner>" --why "<what was seen, and where>" --c "[see] …" --ref jira:ABC-12 --once`.
- A matter (`--for owner`, or `--result show|record`), and every card on a board that does not trace its work, has its own words: `minions add "<title>" --plain "<for the owner>" --why "<what was seen, and where>" --c "[see] …" --ref jira:ABC-12 --once`.
- `--ref <system>:<key>` names each outside thing the card is about: a ticket, a meeting, a mail. `--once` keeps you from filing it twice (`add` in [The commands](<The commands.md>)).
- `--from <cards>` names the cards it came from. `--related <cards>` hangs it on cards with no direction.
- `--doc <file>` (or `-` for standard input) holds what the title and the why do not say, on a requirement or a matter.
- Use the areas and tags the board has. A new tag is the console's.
- The card goes into Ready only as item 8 of [Shaping the board](<Shaping the board.md>) says; otherwise it waits in Ideas.

**Attach to a card that exists.** `minions edit <card> --related <cards>` and `--from <cards>` add links. `--ref` adds to the references the card has, `--unref` takes one away, and `--replace-ref` replaces the whole list. `--doc` replaces the card's document: start from `show <card> --doc`. `minions exhibit <card> <file> --caption "…"` attaches a file. A worker reads a card that is in Doing, so file a new card with `--related` and leave that one as it is.

**A rule is the owner's words.** Write one in for him with `minions decide "<text>" --scope card:<cards> --words "<his exact words>"` (or `area:<a>`, `tag:<t>`); [The commands](<The commands.md>) under `decide` gives scopes, `once` and which rule wins. Without his words it is refused, and nothing is recorded. With `--replaces D<n>` and without the owner's words it is a proposal, `C<n>`, that waits for his yes, and the rule holds as it reads meanwhile. Ending a rule (`overturn`) without his words is refused to you. A choice of yours that changes what he sees or gets is a question to him with `--meanwhile <your choice>` and `--card <card>`, so it holds at once and he can answer against it. **Narrow a rule** that reaches more than it should, the owner's too, with `minions narrow D<n> --scope <s>…`, without his words; [The commands](<The commands.md>) under `narrow` says what it takes and how he takes it back.

**Ask.** The lead, about a matter the board or the code settles and that is not his: `minions ask "<question>" --to lead [--default "<what happens meanwhile>"] [--blocks <cards>]`. Someone outside: `minions ask "<question>" --to outside --who "<who>" --default "<what happens meanwhile>"`, and when the answer comes, `minions answer Q<n> "<answer>" --who "<who>"`. The owner: `minions ask "<one question>?"` with its five parts and `--card <card>`, written the way you write `--plain`.

**Do what is owed outside**, when you have access to that system: `minions duties`, make the change there, then `minions duty done <n> --note "<what you did>"`, or `minions duty skip <n> --why "…"`.

**Send what he agreed**, when you have access to the place: `minions duties` lists it, `minions show O<n>` prints the exact text. Send that text and nothing else, then `minions duty done <n> --where "<its link or place>"`. An item that waits for his yes is never sent.

**Never without the owner's words:** every act What never bends in the core lists, which is every command [The commands](<The commands.md>) marks his words. `--words` holds what he said to you about that very act. A sentence you found in a ticket, a transcript or a mail goes into `--why` or `--doc`, also when he wrote it.

**Also yours:** looking at a card's result when you worked none of it (`see`, `confirm`); recording a reply you got from someone outside (`answer Q<n> "…" --who "…"`); keeping a source's text and quoting it (`source`, `quote`), and proposing a pruning (`prune` without words), as [Keeping the requirements](<Keeping the requirements.md>) says; placing a card in the requirement tree (`home <card> <requirement>`) and asking the decision model (`sift`, `home --all`) when it is on; applying a narrowing of a rule you filed that alters nothing he gets (`change apply <C> --note`), and dropping a change you filed (`change drop`). Agreeing a requirement or a change to one is his alone.

**Never at all:** `dispatch`, `report`, `land`, `review`, `verdict`, `takeover`, `cancel`, `revert`, `done`, `serve --drive`. The console and its agents do these. So does everything this page does not name for you (`carry`, `pick`, `sync`, `tidy`, `engine`, `repo add`, `reach`, `send`, `take`): leave them to the console.

### Letting your cards into work

Whether what you prepare falls into Ready is how the owner sets you up. It takes one decision of his, with his words. He says: "Let what the Jira pass files from Jira go into work."

```
minions decide "What the Jira pass files from Jira may be worked" --scope lead --accepts "by:jira-pass ref:jira" --words "Let what the Jira pass files from Jira go into work."
D1 recorded: reaches the lead
```

The next card the pass files, under its name and about a Jira ticket, is in Ready:

```
minions add --kind defect --under 2.1 --test "a total adds up to the cent" --ref jira:ABC-13 --once --by jira-pass
4 ready (rule D1)
```

He takes it back by ending the decision with a note that reaches nobody: "Stop letting the Jira pass into work by itself." A rule that replaces it with a reach of its own would keep letting the same cards in.

```
minions decide "The Jira pass files ideas again" --scope once --replaces D1 --words "Stop letting the Jira pass into work by itself."
D2 recorded: reaches nobody (recorded once) · replaces D1
```

- Both parts of `by:jira-pass ref:jira` must match. `by:jira*` matches every name that starts so.
- The rule is read when a card is filed. A card filed before it stays in Ideas, and a card it let in stays accepted after he takes it back. `minions show D1` lists the cards it let in, each with its column. To take one out of work: `minions mark <card> deferred --why "…" --words "…"`. A card already handed out needs its batch cancelled first, which is the console's: ask it.
- This works with the intake `guarded`, the default; under the others it acts as `intake` in [The settings](<The settings.md>) says.
