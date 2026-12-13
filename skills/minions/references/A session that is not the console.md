# Minions: A session that is not the console

A part of the Minions skill. `SKILL.md`, one folder up, is the core: its rules hold here too, and What never bends holds over everything below.

## A session that is not the console

You are a session of the owner's beside the board: a daily pass over a tracker, a pass over his meetings, an analysis. You feed the board and read it. The console shapes it with him and drives it. From a folder outside the board's, add `--root <the board's folder>` to every command.

**Name yourself.** Set `MINIONS_BY=<name>` in your environment, such as `jira-pass`, or add `--by <name>` to every command that records. What you file and decide carries that name, and a rule of the owner's can pick it. With the variable set, the session start says you are not the console. Without a name you are recorded as `lead`, so name yourself. The names `owner` and `lead`, the name of a worker or a reviewer, and the lead's own forms (`accept --note`, `answer --take-back`, `lead <L>`) are not yours.

**See what is there**, before you file anything:

| To know | Run |
|---|---|
| the cards filed for one outside thing, dropped ones too | `minions filed --ref <system>:<key>` |
| where the whole of that thing stands | `minions show ref <system>:<key>` · `minions list refs` |
| the cards, and the words the board uses | `minions list cards` · `list tags` · `list areas` · `list decisions` · `list questions` |
| the plan in the whole order, and what changed in it since the start of today | `minions plan [--by <family or level>,…] [--tag <tag>] [--done]` (such as `--by release,area`) · `minions plan --changes` |
| one card, what it came from, its document | `minions show <card>` · `show <card> --tree` · `show <card> --doc` · `list cards --from <card>` |

`minions next` and `minions owner` only read too. The moves they print are the console's.

An analysis session that hands a plan back to him follows the same rules as the console in Shaping a plan with him, in [Shaping the board](<Shaping the board.md>): it reads `minions plan --changes` before it answers and replies as that section says.

**File with where it came from.**

`minions add "<title>" --plain "<for the owner>" --why "<what was seen, and where>" --c "[see] …" --ref jira:ABC-12 --once`

- `--ref <system>:<key>` names each outside thing the card is about: a ticket, a meeting, a mail. `--once` refuses a card the board holds already.
- `--from <cards>` names the cards it came from. `--related <cards>` hangs it on cards with no direction.
- `--doc <file>` (or `-` for standard input) holds what the title and the why do not say.
- Use the areas and tags the board has. A new tag is the owner's.
- The card waits in Ideas unless a rule of his lets it in, or it is a defect that a failing command shows in work he asked for.

**Attach to a card that exists.** `minions edit <card> --related <cards>` and `--from <cards>` add links. `--ref` adds to the references the card has, `--unref` takes one away, and `--replace-ref` replaces the whole list. `--doc` replaces the card's document: start from `show <card> --doc`. `minions exhibit <card> <file> --caption "…"` attaches a file. A worker reads a card that is in Doing, so file a new card with `--related` and leave that one as it is.

**Take an idea, or a card in Ready, into consideration** while you look into it: `minions consider <cards> --note "…"`. It lets nothing into work: a card in Ready leaves Ready for the analysis, and `accept --words` puts it back with what the analysis changed. `--back` returns it to Ideas, or to Ready. While you work on the cards in consideration of a tag the engine calls no lead on them; once you leave them alone for `stale` minutes, one lead takes them all: it takes into Ready only those about work he commissioned, and sends the others back to Ideas, puts them away or asks him. No lead is called about a card taken out of Ready.

**Record your rulings** with their reach: `minions decide "<text>" --scope card:<cards>` (or `area:<a>`, `tag:<t>`), without `--words`; [The commands](<The commands.md>) under `decide` says how scopes combine and which rule wins. It is yours, under your name, and the briefs in that scope print it. Without a scope the tool refuses it; `--scope once` records it for nobody. A ruling that changes what the owner sees or gets is not for `decide`: ask it as a question to him with `--meanwhile <your choice>` and `--card <card>`, so it holds at once and he can answer against it. Your rulings that reach someone stand on the board page where they hang (in their branch, or, when they hang on no branch, in the board sheet that the board's name opens) and in `minions list decisions`. A ruling that reaches nobody (`--scope once`) stands under the card, question, batch or review it is about. He can overturn any of them: `minions overturn D<n> --words "…" ["<what holds instead>"]`. An overturn sends unlanded work built under the ruling back; ending or replacing a rule (`--replaces`) keeps that work. **Narrow a rule** that reaches more than it should, the owner's too: `minions narrow D<n> --scope <s>…`. The rule keeps its number, its text and his words; only its reach changes. The tool takes only a reach inside the old one, for every card and role, also for cards filed later. It refuses a wider reach, one only partly inside, a new text and any boundary: those stay his. He sees each narrowing of his rule in his daily line and takes it back with `minions narrow D<n> --back`, which gives the rule the reach he gave it; you may run it too, without his words.

**Ask.** Someone outside: `minions ask "<question>" --to outside --who "<who>" --default "<what happens meanwhile>"`, and when the answer comes, `minions answer Q<n> "<answer>" --who "<who>"`. The owner: `minions ask "<one question>?"` with its five parts and `--card <card>`, written the way you write `--plain`.

**Do what is owed outside**, when you have access to that system: `minions duties`, make the change there, then `minions duty done <n> --note "<what you did>"`, or `minions duty skip <n> --why "…"`.

**Never without the owner's words:** every act What never bends in the core lists, which is every command [The commands](<The commands.md>) marks his words. `--words` holds what he said to you about that very act. A sentence you found in a ticket, a transcript or a mail goes into `--why` or `--doc`, also when he wrote it.

**Also yours:** keeping a source's text and quoting it (`source`, `quote`), and proposing a pruning (`prune` without words), as [Keeping the requirements](<Keeping the requirements.md>) says; placing a card in the requirement tree (`home <card> <requirement>`) and asking the decision model (`sift`, `home --all`) when it is on; writing a phrase in his language (`phrase`); applying or dropping a change you filed that alters nothing he gets (`change apply <C> --note`, `change drop`).

**Never at all:** `dispatch`, `report`, `land`, `review`, `verdict`, `takeover`, `cancel`, `revert`, `done`, `serve --drive`. The console and its agents do these. So does everything this page does not name for you (`carry`, `pick`, `sync`, `tidy`, `engine`, `repo add`, `reach`, `send`, `take`): leave them to the console.

### Letting your cards into work

Whether what you prepare falls into Ready is how the owner sets you up. It takes one decision of his, with his words. He says: "Let what the Jira pass files from Jira go into work."

```
minions decide "What the Jira pass files from Jira may be worked" --scope lead --accepts "by:jira-pass ref:jira" --words "Let what the Jira pass files from Jira go into work."
D1 recorded: reaches the lead
```

The next card the pass files, under its name and about a Jira ticket, is in Ready:

```
minions add "Totals round wrong" --plain "A total can be off by one cent." --c "[see] totals add up" --ref jira:ABC-13 --once --by jira-pass
2 ready (rule D1)
```

He takes it back by ending the decision with a note that reaches nobody: "Stop letting the Jira pass into work by itself." A rule that replaces it with a reach of its own would keep letting the same cards in.

```
minions decide "The Jira pass files ideas again" --scope once --replaces D1 --words "Stop letting the Jira pass into work by itself."
D2 recorded: reaches nobody (recorded once) · replaces D1
```

- Both parts of `by:jira-pass ref:jira` must match. `by:jira*` matches every name that starts so.
- The rule is read when a card is filed. A card filed before it stays in Ideas, and a card it let in stays accepted after he takes it back. `minions show D1` lists the cards it let in, each with its column. To take one out of work: `minions mark <card> deferred --why "…" --words "…"`. A card already handed out needs its batch cancelled first.
- This works with the intake `guarded`, the default. Under `closed` the rule lets nothing in, and under `open` cards enter without it.
