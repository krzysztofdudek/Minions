## 7. Commands

### 7.1 Setting up

- `init "<goal>" [--shared] [--target <branch>] [--intake <v>] [--mode <v>] [--check "<name>=<command>"]…` Creates the record, in any folder: the top of a repository, a folder under it, or a folder in no repository.
  The target is `--target`, else the branch checked out in the folder's repository; a folder in no repository gets `main`, the branch its named repositories land on, and `init` says so.
  In a linked worktree whose main checkout holds a record at the same place, `init` is refused, also when `--root` names that worktree: the tool would never read the second record (5). It writes nothing, names the board in force there and says how to make a throwaway board: a repository of its own in a temporary folder, named with `--root`.
  Prints the effective configuration in four lines, where the list of checks says when each runs, and then when the standing probes run (`checks fast (before a landing), full (before a release) · standing probes every 5 landings`): the first `--check` before a landing, every other before a release, unless a setting says otherwise (4).
  When no landing check exists it says: `no landing check: work will land unverified by a machine (minions set checks.fast.cmd "<command>")`.
- `tag …` (6.5); `set <key> <value>`; `mode <fast|balanced|strict>`; `config`.
- `trace`; `trace start --words "…"`; `trace out --words "…"`: whether the board traces its work (6.2.1), and the owner's answer to the board's first question.
  `trace` prints the state (`on`, from the tree or from his start; `waits`, with whether the question is asked; `out`), and `--json` gives `state`, `from`, `at`, `words` and `asked`.
  `trace start` files a top requirement from the board's goal, agreed by his words, sets its branch to `decide`, and records the start; it is refused on a board that traces already or has no goal.
  `trace out` takes the board out for good, and is refused on a board that is out already. Both take his words and record nothing without them.
- `repo [list]`: prints each repository recorded here with its path (`<name> at <path>`, `(folder gone)` when that folder is missing), or says none is recorded and gives `repo add`.
- `repo add <name> <path>`: records the path in `local/repos.json`.
  A name is letters, digits, dots, dashes and underscores, so that `merge.by.<name>` can carry it; another name is refused and records nothing.
  A recorded path whose folder is gone counts as no checkout of that repository here (7.4); `repo add` again with its new folder brings it back.
  Its answer says who merges that repository's pull requests (`repository <name> at <path> · its pull requests are merged by the owner (merge.by.<name>; the owner's words change it)`, 7.7.1 item 11).
  When the repository has no branch named as its target (`target.<name>`, else `target`), a second line says so and gives `minions set target.<name> <branch> --words "…"`.

### 7.2 Filing and shaping

- `add "<title>" --plain "<for the owner>" [--for owner] [--why "…"] [--c "<criterion>"]… [--probe "<command>"] [--class <c>] [--difficulty <d>] [--kind <k>] [--area <a>] [--tag <t>]… [--after <cards>] [--caused-by <cards>] [--from <cards and a label>] [--related <cards>] [--remark <address> --from <B>] [--doc <file>|-] [--repo <name>] [--ref <system>:<key>]… [--out <system>:<key>] [--once] [--top] [--done [--note "…"]] [--again]` `--doc` reads the card's document from a file, or from standard input with `-`; `edit --doc` replaces it, and an empty one removes it.
  Line ends are read as `\n` and trailing space is dropped.
  A document longer than 20 000 characters is refused with its size, and nothing is recorded.
  `--tag` is given once for each tag, in the form of 6.5.
  `--in C<n>`, with `--kind requirement`, brings the new requirement into that change on its way, as one of its parts (6.1): it is filed unagreed, whatever words it carries, and agreed in the write of the yes on the change; with `--with`, a list or `--done` it is refused.
  `--with <cards>`, with `--kind requirement`, files the new requirement as a change that travels with those cards: each stands under it, and it holds no text in force until cutting it is finished and every one of them has landed (6.1).
- `add -` or `add --file <path>`: bulk.
  The input is a JSON array of cards, or an object `{ "defaults": {…}, "cards": [...] }`.
  Card keys are the flag names (`title`, `plain`, `why`, `c` or `criteria` as an array of strings, `probe`, `class`, `difficulty`, `kind`, `area`, `tags`, `after`, `caused_by`, `from`, `related`, `doc` as one string of markdown, `repo`, `refs` or `ref`, `once`, `done`, `note`).
  A `doc` that is not one string, or longer than 20 000 characters, is refused and the list files nothing.
  One call files any number of cards and prints one line per card: number, column, and why it is in that column (`12 ready (owner)`, `13 ideas (waits for the owner: minions accept 13 --words "…")`); on a board that traces its work a card with no agreed requirement behind it says it is held and what mends it (6.2.1).
  After the lines of the cards one line names their classes, the cards of one class together, with `(default)` when nobody gave one: `class standard (default): 12 14 · class critical: 13`.
  `add` refuses a card whose title is on the board already: with case, spaces and punctuation set aside (signs such as `+` or `$` still count) it equals the title of a card that is neither done nor dropped.
  The refusal names that card and its column, and ends with the `edit` command that adds to it what the refused call carried: its why, its plain line when the card has none, its done-when lines after the ones the card has, its probe and its tags (on an accepted card the tags only with the owner's words).
  A call that carried none of these gets the line `--c "<criterion>"` to fill in.
  A list that holds one such card, or one title twice, files nothing.
  `--again` files anyway.
  `--from` takes any number of cards and at most one other label (a review, batch, run, question or decision), as one list (`--from 12,13,D4`) or flag by flag; `--related` takes cards.
  A link names a card on the board: a card that does not exist is refused with the command that leaves it out, and a card does not link to itself.
  A list (`from` and `related` as one string or a list of strings or numbers) checks every card's links before it files any.
  A dropped card keeps its links, and both ends still show them.
  Both flags also take a card of another board the hub finds (10.1.1), written `<board>#<number>`: `<board>` is the board's folder name, its `key` in the hub, or that key without its hash.
  A name with spaces is written as it is, between commas (`--related "2026.12.01 - Meetings app#3"`); a name one of whose words reads as a number or a label is written as its key.
  A board the hub does not find, a name two boards share and a card that board does not have are refused.
  The record keeps only the other board's id, its name and the card's number, and the other record is not written.
  `show` prints these links as `<name>#<number>`.
  In the hub, the card's page on either board shows each as a link with the other card's title and column, computed from the records as they are then; served by `serve`, or when the hub does not find the other board, it is the plain text `<name>#<number>`.
  `send` leaves them out.
- `edit <card> [the add flags] [--add-c "<criterion>"]… [--replace-c "<criterion>"]… [--unref <system>:<key>]… [--replace-ref <system>:<key>]… [--title "…"] [--after none]`: `--after none` takes every wait off the card and takes no card beside it. `--for agents` hands an owner's task back to the agents (6.1). `--c` sets the criteria of a card that has none; on a card that has some it refuses and names `--add-c` (adds one) and `--replace-c` (replaces the whole list), so no criterion is dropped silently.
  `--ref` adds references to the ones the card has and keeps them; `--unref` takes one away alone; `--replace-ref` sets the whole list, and `--replace-ref ""` empties it. `--ref ""` is refused while the card has references, and the refusal names those flags, so none is dropped silently. `--out` names the one it goes out under (6.7).
  All of it or none: when one part is refused, nothing is recorded.
  4.1 says which edits are the owner's.
  `--from` and `--related` add links to the ones the card has; a label that is not a card replaces the card's `from`.
  `edit <requirement> [the same] --in C<n>` adds a changed or narrowed text of an agreed requirement to that change on its way, as one of its parts (6.1); a requirement the change brings or retires, a requirement another change retires, and the requirement the change was filed on are refused; a part that changes what another change on its way changes is refused unless it is written onto the text that one leaves (`--onto C<n>`, on `--with` too), and a part of a change to be read again on that requirement writes it again on the text in force (6.1).
  `edit <requirement> [--title, --plain, --c, --add-c, --replace-c or --doc] --with <cards>` files a change of the requirement's agreed text that travels with those cards (6.1): the earlier text holds until it comes into force, and it carries the text only, so another field or a probe beside it is refused. Without a text it puts the cards into the change on its way to the requirement and opens its cutting again; with none on its way it is refused.
- `owed`; `owed <system> enter:<column>|leave:<column>|done|back "<text>" --words "…"`; `owed <system> <moment> --off --words "…"`: the table of what is owed outside (6.8).
- `duties [--all]`; `duty done <n> --note "…"`; `duty skip <n> --why "…"` (6.8).
- `consider <cards|all> [--note "…"] [--back]`: takes ideas, and cards in Ready, into consideration; `--back` returns them to `ideas`, or a card taken out of Ready to Ready.
  Any caller may do it for an idea, since it lets nothing into work, and it needs no words of his. For a card in Ready, the console or a session beside the board takes it out without his words. An agent of the board (a lead, a worker or a reviewer) is refused and asks the owner. `--back` needs no words of his, for any caller.
  It refuses a card that is put away, dropped or in consideration already, and any card that is neither an idea nor in Ready. `--back` refuses a card that only shows as considered because a card that came from it is in work (`card 12 is in consideration while card 20 is in work, and nobody moved it there: it goes back to ideas when card 20 leaves Doing`).
  `accept all` takes the cards in consideration as well as the ideas, and puts a card taken out of Ready back into Ready.
- `pick <cards> [--worker "<model> [provider=<p>] effort=<level>, because <why>"] [--reviewer "…"] --data <yyyy-mm-dd>`: writes who works the cards (11.2): for the worker, the reviewer or both, a model, an effort, a provider when the host has more than one, one line of why, and `--data`, the day of the model data the pick was taken from.
  A pick without a model, an effort or a why, or without the day, is refused and nothing is recorded.
  A pick for one role keeps the other.
  It is recorded as `card.edit` with `set.pick`, so a re-pick stays in the card's history, and its line names what it replaced (`12 picked: worker … · reviewer … (worker was …)`).
  `pick <cards> --clear` takes the pick away.
  A requirement and the owner's own task take none, since no agent is sent to them, and a batch's worker does not pick for its own cards.
  `show` prints each pick (`worker pick: …`), and its JSON carries `pick`.
- `accept <cards|all> --words "…"`: its line names the class of every accepted card, as `add` does (`accepted 12 13 14: ready · class standard (default): 12 14 · class critical: 13`).
  On a requirement changed since agreed, or a stale one, it agrees it again (`agreed again 12: …`, 6.1).
  Only three hands agree a requirement: the owner's words; the session that leads the board with him, without words, in a branch he set to `decide` (`branch`), recorded as `accepted: session (lead)`; and nobody else. A worker, a reviewer or the lead raised by the engine only proposes one: their `accept` of a requirement is refused (`<who> only proposes a requirement: agreeing requirement 12 takes the owner's words, or the session in a branch he set to decide; nothing is recorded`), and so is the session's in a branch that is written only or set to ask me (`requirement 12 stands in a branch that is written only, as every branch is until the owner sets it: only the owner's words agree it; nothing is recorded`). The session agrees requirements apart from other cards. The lead accepts an idea about work the owner commissioned (it came from a batch or from a review of one, or its `caused_by` or `from_cards` names an accepted card) with `--note "…"` instead of `--words`; the tool records it as the lead's decision. Any other idea is accepted by his words only.
  `accept --select <selector> --words "…"` accepts the cards a selector covers as one act of his, the way `tick --select` does: the record holds one act that names the cards it accepted, and his words list shows them under that sentence (`accept --select kind:requirement area:billing --words "billing is agreed"`).
  `--line "…"` on `accept` (the lead's take-in) is one plain sentence for the owner's daily line of what the lead took, put away and dropped, in the language he writes in: what was done with the card and why. It shows as written under the day's line in the board page's sheet of what waits on the owner (10.3), and the day's line is the lead's intake of the last 24 hours.
  On a board that traces its work (6.2.1), `accept` of a task or an idea with no agreed requirement behind it is refused and records nothing, from the owner and from the lead's intake alike (`card 12 has no agreed requirement behind it: work enters Ready only under a requirement it builds or keeps; nothing is recorded`).
  The refusal prints what the decision model offers (`offered by the decision model (not proof): criterion 1 of requirement 2 (…)`) and three ways to mend it: put it under a requirement that already promises it (`home <card> <requirement>`), bring a change to a requirement with it (`edit <requirement> --add-c "…" --with <card>`), or bring a new requirement with it (`add "…" --kind requirement --from <branch> --c "…" --with <card>`).
  In a set (several numbers, `all`, `--select`) the backed cards are accepted, and the others are named at the end with the same mending (`not accepted, with no agreed requirement behind it: …`); when none is backed the whole call is refused.
  One `accept --words` agrees the card and the change or new requirement it travels with, as one act (`requirement 14 agreed with the same words, with the card that builds it`; `C3 agreed with the same words: …`), and is refused while that change's account is open; the lead's intake never agrees them.
  An idea accepted this way becomes a task (`12 was an idea and is a task now: an idea is never work`).
  `--under <requirement>.<n>` takes one defect in under the criterion of a text in force it breaks: the defect is put under that requirement and records what it breaks (`5 stands under criterion 1 of requirement 2 (…), which it breaks: "…"`; `show` reads `breaks criterion 1 of requirement 2: "…"`). It is refused for a card that is not a defect, for a requirement that cannot back work or a new one still on its way, and for a number past its criteria.
  When nothing written covers a defect, the session leading the board brings what is missing in a branch set to `decide`, and only when a person using the product would plausibly meet the fault: a criterion with `edit <requirement> --add-c "…"` and `change apply C<n> --note "…" --about "…" --decided "…" --means "…"`, or a requirement with `add … --kind requirement` and `accept <requirement> --note "…" --about "…" --decided "…" --means "…"`. Each is recorded as decided in his place with its three-part write-up, listed in `owner` under what was decided without him (`what you are promised, written in your place for a fault a person using the product would meet`), and counted apart in `requirements` (`brought by the intake in his place: …`). Outside a branch set to `decide`, only his words bring a criterion a defect misses. Otherwise the finding stays a proposal: no work and no question.
  A defect that says a text is wrong is a proposed change to that text, which waits for the owner, and never work: its refusal points to `edit <requirement> --replace-c …`.
  The owner's own task (`--for owner`) and a card whose result is shown or recorded (`--result show|record`) need no requirement; setting either on an accepted card takes his words.
- `mark <cards> dropped|deferred|open --why "…" [--line "…"]` (also `drop`, `defer`, `reopen`; `--line` as on `accept`, for the lead's intake: `drop` and `defer` take it too)
  Dropping a card still open of a change partly landed is refused, for any caller, unless the owner's words choose `--narrow` with the text as it reads with what landed (`--replace-c`, `--plain`, `--title`, `--doc`) or `--revert`; the cards of one change at a time (6.1). Dropping the last card of a change none of whose cards landed drops the change in the same write.
  Dropping or putting away an accepted card without `--words` is refused: `putting away the accepted card <n> is the owner's: it needs his exact words; nothing is recorded`, and its next move, besides quoting him (left out when an agent of the board calls), is the question that keeps the card out of work until he decides: `ask … --blocks <n>`; his question holds it, and no batch takes it until he answers.
- `move <card> --top | --bottom | --before <card> | --after <card>`: `--before` and `--after` put the card right before or after the other one in the whole order (6.1).
  The two may stand in different columns; a card that is in work, landed, declared done, dropped or a delivered requirement is refused on either side, and so is the card itself.
  `--top` and `--bottom` put the card before the first or after the last other card of its own column.
  Any caller may move a card, accepted or not.
  The answer gives the card's place in its column and, when the card has one, in the whole order: `12 is 2 of 5 in ready · 7 of 31 in the whole order`.
  The tool records `card.rank` for the moved card, and also for the cards right after its new place when their ranks leave no room between them; those keep their order.
- `probe <card> "<command>" [--at <commit>]`; `probe <card>` with no command runs the first run of each probe of the card that `add` filed in a dev container and that has no run yet (6.4); `probe <requirement> "<command that runs only its test>" [--criterion <n>]` (the test of one of its `[run]` criteria, green or red, 6.1); `probe <card or requirement> --test "<test name>"… [--check <check>] [--criterion <n>]` (the names of the tests of a check that prove one of its `[run]` criteria, settled from that check's runs; only those tests run now when the check has a command for chosen tests, 6.1, 6.3); `probe move <P> <new path>` (the script moved below `{probes}` with the same text: the probe keeps its number and card, 6.4); `probe retire <P> …`; `probe exclusive <P> [--off] --why "…"` (the probe runs alone at a landing and in a gate on an interval, 6.4); `probes` (its first line says how many standing probes run every N landings, for the cards of the recent landings and any red, and how many only before a release; then each probe with its last result); a probe that reads a file of the tool's own source (`skills/minions/scripts/lib` or `skills/minions/page`) is refused, since a probe drives a command or the page
- `exhibit <card> <file> [--caption "…"]`: copies the file into `local/exhibits/<card>/` and records it.
- `send <cards> --to <file>`; `send --results <cards|all> --to <file>`; `send --back <cards>`; `take <file>` (7.10).
- `decide "<text>" [--scope <s>]… [--replaces <D>] [--over <D>] [--accepts "<selector>"] [--until <card, tag or date>] [--boundary]` Scopes: `lead`, `all`, `worker`, `reviewer`, `once` (recorded, reaches nobody), `area:<a>`, `tag:<t>`, `card:<cards>`. There is no default scope.
  With `--in C<n>` the rule is a part of that change on its way (6.1): it holds nothing, and ends nothing it replaces, until the change comes into force, and the yes on the change covers what would need the owner's words now.
  Several scopes of one kind (roles, areas, tags, cards) mean "or", and scopes of different kinds "and", met by one and the same card of a brief: `--scope tag:a --scope tag:b --scope area:api --scope reviewer` reaches the reviewer of a card in area `api` that carries `a` or `b`, and a brief whose one card is in `api` and whose other card carries `a` holds no such rule. A decision recorded before 0.4.0 keeps the meaning it was recorded with: each scope "and" the others, each met by any card of the brief.
  `card:<cards>` reaches a card and every card that came from it (`from_cards`), at any depth.
  `tag:<t>` reaches every card that carries the tag or a tag under it, at any depth (6.5), read from the tree as it stands when a brief is written: a card filed later is reached, and after a tag moves to another parent its cards get the rules of the new branch and no longer those of the old one.
  A decision without `--scope` is refused, whether it comes with the owner's words or without them: the refusal names the scopes to choose from, the areas and open tags of the board, and nothing is recorded; `--scope once` is a scope.
  A decision scoped to `tag:<t>` ends while that tag or a tag above it is closed (6.5).
  A decision with `--until` ends when that card is done or that tag is closed; one brought over from a Jarl loop also ends while that card is dropped or put away (7.11).
  `--until <YYYY-MM-DD>` is a date: the decision stops reaching anyone at the start of that day, by the local day of the machine that reads the record.
  A date that is not later than today, or not in the calendar, is refused and nothing is recorded.
  What the decision let into work or what was built under it before that day stays so.
  `--until` takes no reference, so a tag with a family may stand there with or without the prefix (`--until release:0.3.0`, `--until tag:release:0.3.0`).
  A tag written like a date or a card is named `tag:<t>`.
  `--boundary` marks a "do not" that every brief and the session digest print first.
  The tool prints which roles the decision now reaches, then, under `in force over the same ground:`, every decision in force that reaches a role it reaches and a card it reaches (or that one of the two reaches with no card filter, or that both reach by tags alone and one tag is the other's or under it, or that both reach by areas alone and one area is the other's or under it, whatever cards exist).
  With `--replaces`, the work built under a replaced decision is kept: no batch is held, sent back or listed.
  Without the owner's words, `--replaces` of a rule whose tags or cards have a requirement under them is recorded as a change above (`C1 proposed: replace D1 with "…"`, 6.1): the rule it replaces holds until the change is applied, and a part of it that only his words make waits for his yes.
  A decision that replaces exactly one decision in force, with a scope other than `once`, keeps what that one lets into Ready and until when it holds, unless it gives `--accepts` or `--until` of its own; one recorded `once` to end a rule keeps neither.
  `--over <D>` records a rule that holds over another where the two contradict each other: briefs print it below the other, and in a brief that holds both its line says `holds over D<n>` and the other's `gives way to D<n>`; `show D<n>`, `show <card>` and `list decisions` say the same of each rule in force.
  The other must be in force, a rule and not a boundary, not replaced by the same decision, and meet this one: reach a role this one reaches and a card this one reaches (or either reaches every card), or, when both reach by tags alone and one tag is the other's or under it, or both reach by areas alone and one area is the other's or under it, meet whatever cards exist.
  Otherwise it is refused and nothing is recorded; naming a decision of the owner needs his words.
  The page's End, which replaces a rule with a note that reaches nobody, keeps it too.
  Only `overturn`, and an answer that does not keep a question's default, send work back.
- `narrow <D> --scope <s>…` or `narrow <D> --back`: any agent, without the owner's words, on a rule in force that is not a boundary (a boundary needs his words).
  With `--in C<n>` the narrowing, after the same checks of the new reach, is a part of that change on its way (6.1): the rule keeps its reach until the change comes into force, and a boundary takes the yes on the change.
  On a rule whose tags or cards have a requirement under them, a narrowing without his words is recorded as a change above that waits (6.1), after the same checks of the new reach; on a boundary it waits for his yes.
  It records `decision.narrow` with the new scope: the rule keeps its number, text, author and words, and from then on reaches what the new scope names.
  The new reach must lie inside the old one for every card and role, now and for cards filed later: its roles among the old ones (or the old one reaches every role), and each kind of ground the old one names met by grounds of the new one that sit on it or under it (a tag under the tag, an area under the area, a card that came from the card).
  A narrowing never ends a rule: a reach on a tag in a closed branch is refused, and a closed branch ends a rule only through a tag of the reach it was given, never through a tag an agent narrowed it to, so `--back` still stands after that tag closes.
  A wider reach, one only partly inside, the same reach, `once`, a new text and `--boundary` are refused and nothing is recorded; the refusal names `decide … --replaces D<n> --words "…"`, the owner's way to change it.
  An agent's `decide` with the same text and `--replaces` of an owner's rule whose reach it narrows is refused with the `narrow` command instead.
  `--back` gives the rule the reach the owner last gave it, past every narrowing an agent made since; it is refused when nothing is left to take back.
  Work built under the rule is kept either way.
  `show D<n>` lists each narrowing, who made it, when, and what the rule reached before.
  The owner's daily line names each rule of his an agent narrowed in the last 24 hours, its reach before and now, and `narrow D<n> --back` while it can still be taken back.
- `prune <card or tag> "<what is out>" [--branch] --why "…" [--words "…"] [--until <a date, a card, a tag or words>]`: with his words it is recorded and in force; without them it is a proposal that prunes nothing (line 116).
  With `--in C<n>` the pruning is a part of that change on its way (6.1): it prunes nothing until the change comes into force, `prune <X> --words "…"` is refused for it, `--group` beside it is refused, and dropping the change drops it.
  It records `prune`: what is out of the branch, the reason, his words and the day, with an `until` that ends it on that date, when that card is done or when that tag closes; words that name none of these are only shown, and nothing but his words ends such a pruning.
  A pruning reaches the card or tag it hangs on and everything under it: the cards that came from that card, and every card of the tag and of the tags under it, with the cards that came from a requirement of theirs. Nothing outside the branch is reached, and a card filed under it later is.
  A pruning puts out one situation, or with `--branch` the whole branch. A situation pruning (the default) leaves the branch agreed and at work: only the named case is out, its sentence goes into the brief of every worker and reviewer whose cards it reaches, and a finding that names it closes under it and is counted (`X1 recorded: <what> is out of requirement 12 (<title>), which stays agreed and at work`). A branch pruning puts the node and everything under it out: its requirements are `pruned`, its cards not in work are held until it is lifted or ends (6.1), a proposed requirement under it is closed there, and so is a later finding that is beyond or argues on it (`X1 recorded: requirement 12 (<title>) is out, and everything under it: <what>`). `show X<n>`, `list prunings` and `requirements` name the kind; `--json` gives `kind`, `situation` or `branch`.
  Without `--why` it is refused and nothing is recorded.
  Without his words it is recorded as a proposal, `X1 proposed: …`: it prunes nothing, the lines quoted onto it read `proposed`, and it waits on him as `X1: yes`, `X1: drop` or `X1: later` (6.1). His words put it in force (`prune X1 --words "…"`); `prune drop X1 --why "…" --words "…"` drops it, and the lines quoted onto it hold nothing again. The drop always takes his words, also when the agent that proposed the pruning, the session or the lead drops it; his words are kept and read back by `show X1`.
  A pruning proposed with `--group <name>` joins that group, and `show X1` names the group and the words that put all of it in force. `prune --group <name> --words "…"` puts every proposed pruning of the group in force as one act of his, and his words list shows that act once, naming both (`in force as one act of yours, 2 prunings of the group paper: X1 X2`). `prune X1 X2 --words "…"` puts several named prunings in force as one act the same way. The tool refuses `prune X1 extra --words "…"` (`prune X1 takes only the owner's words`). It also refuses a group with no proposal waiting for his words (`none waits for your words`) and a name with no pruning in it (`no pruning is in the group nothing`).
  `prune lift <X> [--why "…"] --words "…"` lifts it, his words only; on a pruning lifted already it is refused.
  Without his words the lift is refused when nothing stands under the branch, and otherwise recorded as a change above that waits for him.
  `show X<n>` reads it back with what it reaches; `list prunings` lists those in force and the proposals waiting for him, `--all` the lifted, dropped and ended too; `show <card>` names the branch prunings that hold the card (`pruned by X1`) and the situations pruned in its branch (`a situation is pruned in its branch: X2 (<what>)`).
  A proposed requirement that stands under the branch when a branch pruning is recorded is closed under it: dropped with the pointer `under X<n>: <what is out>`, and counted (`closed under X1, each counted there: proposal 31 (<title>)`).
  Each finding and proposal closed under a pruning stays in the record (`prune.knock`): `show X<n>` gives `knocked on 3 times: each finding closed under it is kept below` and one line for each (its day, whether it was a proposal, where it was found, its title and what it named); `--json` gives `knocks` (the count) and `closed`; `list prunings` and `requirements` end each pruning with its count. A lifted pruning keeps them.
- `branch <card or tag> [written|decide|ask] --words "…"`: the owner's only. It sets who agrees a requirement in the branch and everything under it: `written` (written only, the default of every branch: only his words), `decide` (the session decides: the session may agree one too), `ask` (ask me: only his words, and every proposal under it reaches him as an idea, `since its branch is set to ask you`). The nearest setting above a requirement holds: the requirement itself, then the requirements it came from, nearest first, then its tags and the tags above them; of two settings at the same distance the stricter holds. Without a setting it reads the one that holds and where it comes from (`requirement 12 (<title>): ask me: … (from tag feature:x)`; `--json` gives `setting`, `from`, `by`, `words`). Without his words, or from an agent of the board, it is refused and nothing is recorded.
- `change [list] [--all]`; `change apply <C> --words "…"`; `change apply <C> --note "…"`; `change agree <C> --words "…"`; `change account <C> <requirement, D<n> or C<n>>… --as changed|narrowed|retired|untouched [--why "…"]`; `change drop <C> --why "…"`: the changes above, and the changes that travel with cards (6.1).
  `change account` answers candidates of the change's account: untouched takes `--why`, one reason for every candidate named; changed, narrowed and retired only where another change does that to the candidate. `change agree`, `change apply` and `accept` of a requirement a change brings are refused while a candidate stands unanswered.
  `retire <requirement> --in C<n> [--into <requirement>]… [--place <card>:<requirement>]…` retires an agreed requirement as a part of that change on its way (6.1): each requirement in `--into` is agreed or brought by the change, and is neither the retired one nor retired by it; `--place` puts a card still to land under the retired requirement under one of `--into`. With two or more in `--into`, or none, a card still to land with no place refuses the call and `change agree`, and nothing is recorded. The answer names the cards that go under the one requirement in `--into`, and which named tests go with their criterion to which requirement and which stay.
  `change agree` is the owner's yes on a change that travels with cards: it is on its way, and comes into force by itself when cutting it is finished and every card of it has landed; `change apply` on such a change is refused with when it comes into force, and `change drop` on one partly landed is refused with the two ways the owner chooses as he drops its cards still open (6.1).
  `change` and `list changes` list those that wait, each with its line of counts, and the changes that travel with cards on their way, each with how far its cards are; `--all` adds the applied and dropped; `show C<n>` reads one back with what it touches now, and for an edit the difference it would make, as `show` gives it for a changed requirement.
  `change apply` with the owner's words applies it: the edit is recorded, or the command is run again with his words, and its answer names what the change touched and each requirement it made stale.
  The session applies one without his words only with `--note "<why it alters nothing he gets>"`; the requirement stays agreed under the new text, and nothing under it turns stale.
  With the write-up (`--about "…" --decided "…" --means "…"`), the session applies an edit that only adds criteria, in a branch set to `decide`, to bring a criterion a defect misses (6.2.1): its answer says it was applied in his place, and he sees it under what was decided without him.
  A lift, and a change that only his words make on an accepted card or a rule, are refused to the session (`C1 is the owner's: it lifts a pruning, which alters what he gets`), with the move of one question to him.
  A worker, a reviewer or the lead is refused (`<who> proposes changes and never applies one: …`).
  An edit whose requirement changed since it was proposed is refused: applied then, it would undo that change without a word.
  `change drop` takes the one who proposed it, the session or the owner; `--why` is needed unless he drops it with his words; the earlier text holds.
  An applied or dropped change is refused either way.
- `requirements [<card or tag>]`: the tree. A requirement hangs under the requirements it came from, else under its tags, else at the top; each tag holds the requirements filed directly under it, each requirement what came from it, and each pruning stands on its branch.
  A requirement is `proposed` (not agreed), `agreed`, `stale` (agreed under an earlier text of a requirement above it, or quoting a line its source no longer holds; either way suspended, 6.1), `delivered` or `pruned` (a pruning in force reaches it); `show <card>` gives the stage and where the requirement hangs.
  Rules on a tag reach the cards that came from a requirement under that tag, and rules on a card reach every card that came from it.
  A card that came from no requirement is its own requirement, and its criteria are its boundary: `requirements <card>` says so and lists them; for a card under requirements it names them, the nearest first.
  A requirement is `stale` while the newest copy of a source it quotes no longer holds a line it quoted (see `source`).
  `requirements export <folder>` writes the tree as files, one Markdown file per requirement that is not dropped, named `<number> <title>.md`; a file of the folder that names a requirement under another name (renamed or dropped) is removed, and a file with no number yet is left for an import. The open cards under the tree (a card that is not a requirement, not dropped, not done or landed, and hangs under a requirement) go into the folder's `Open cards`, one file each, named the same way; a file there of a card that is no longer open is removed. A file reads:

  ```
  ---
  no: 12
  board: k3x9a2
  title: the total adds the lines
  stage: agreed
  parent: 7
  tags: feature:x
  refs: jira:ABC-12
  change: C3
  ---

  ## For the owner

  The total is the sum of the lines.

  ## Why

  …

  ## Criteria

  - [owner] every total is the sum of its lines

  ## Quotes

  - jira:ABC-12#3 · The total adds the lines.
  - point 1: jira:ABC-12#4 · Each line counts once.

  ## Document

  …
  ```

  The header holds `no` (absent on a requirement still to be filed), `board` (the key of the board it was exported from), `title`, `stage` (the stage, then `in consideration` when it is there and `parked` when it is parked), `parent` (the requirements it came from), `tags`, `refs` and `change` (a change above that waits on it, whose text the file holds; only read by people); a key without a value is left out. The sections come in that order and each only when it holds something; `Quotes` gives one line per quoted line of a source, its number in the newest copy and its text (a line quoted to a point starts `point <n>: `, and `point <n> (gone): ` when the requirement no longer has that point; the whole requirement's quotes come first, then the points in order), and `Document`, the last, runs to the end of the file.
  An open card's file has the same form with the header `no`, `board`, `kind` (task, defect or idea), `title`, `stage` (`ideas`, `ready`, `doing` or `owner` for the owner's own task, then `in consideration` and `parked` as above), `parent` (the requirements and cards it came from), `after`, `related` and `cause` (the cards it waits after, is related to and was caused by), `tags`, `refs`, `class`, `difficulty` and `area`, and the sections `For the owner`, `Why`, `Criteria` and `Document`. A link names only what the export holds: one to a card outside it is left out.
  `requirements import <folder> [--dry]` reads the files and files what differs from the board, through the commands that file it by hand and their rules: a changed title, plain line, criteria or document of an agreed requirement is filed as a change above for the owner (`C3 proposed: the plain line of requirement 12 …`), whatever hangs under it; a change of anything else, or of a requirement not agreed yet, is an `edit`; a new file is filed with `add --kind requirement` and goes into consideration, then gets its number in its header and its name; a changed set of quoted lines is a `quote`, of the whole requirement or of one point (`quote 12.1 …`); a line quoted to a gone point is only taken away, with the whole requirement's quote of that source, and the criteria and the quotes to points are not changed in one import. A file it disagrees with in a way it cannot settle (a header key or section it does not know, a parent that is no requirement, a quote whose text is not the line it names, two files with one number, a new requirement with no line for the owner, criteria, tags or a document the file takes away) is named with its line, and nothing is recorded. It drops no requirement that has no file, and it agrees nothing: `--words` is refused. `--dry` lists what it would file and records nothing. A step its command refuses stops it there; what came before is recorded, and an import of the same files goes on from there. A file that renames goes first, and each file after it is read against the board as it is then, so a file that names the renamed requirement by its title is not filed again for that. After it each file it acted on, and each file whose requirement a rename reached, is written again as `requirements export` writes it, so an export then equals the files, and an import of the same files records nothing. The board's own import leaves the files of `Open cards` as they are.
  Files that another board exported move its tree here: `requirements import <folder> --words "…"` files every requirement and open card of the folder on this board in one write, under this board's numbers, with the links between them (parents, `after`, `related`, `cause`) naming the new numbers, the quotes as they were, and the stage each had there: an agreed, delivered or stale requirement and a card in Ready or in work arrive agreed by the owner's words (so the move needs them), the rest as proposals or ideas, in consideration and parked as they were. A requirement whose file holds a change that waits for the owner, or that was pruned there, arrives in consideration. It prints the numbers, there → here. It refuses, recording nothing on either board, files of more than one board, a file with no number or with a board other than the rest, a link to a number in no file, a stage, kind, class or difficulty it does not know, and a tag closed on this board. What came from that board before (the record keeps where each card came from) is left as it is and links resolve to it, so moving the same files again records nothing. `--dry` lists what it would file. The board the files came from is not touched.
  `requirements --undelivered [<card or tag>]` lists what is agreed and not delivered: each agreed or stale requirement (proposed, delivered and pruned ones are left out, and so is a card that is its own requirement, which is work already), where it hangs, and the cards cut from it with their columns, or that none is cut yet. The session proposes the cards for what is missing; a card starts on the owner's word.
- `source <system>:<key> --file <path>|- [--day <YYYY-MM-DD>]`: keeps a copy of a source's text, which the session brings; the tool reads no outside system. `--day` is the day the text was copied (today by default; a later day is refused). It records `source.copy` and prints the line counts, and names each requirement the new copy makes stale.
  `show source <system>:<key>` reads back the newest copy, every line with words numbered as in the file and in one of five states: `quoted` (by an agreed, stale or delivered requirement or card), `pruned` (by a pruning in force, or a requirement a pruning reaches), `proposed` (only by a proposed requirement or a proposed pruning), `context` (marked by `quote context`: a line that asks for nothing) or `not decomposed yet`; then the requirements gone stale. A line is matched by its text, so a line that only moved keeps its state.
- `source <system>:<key>#<lines> --overrides <system>:<key>#<lines>`: records that lines of one copy override lines of another. It is an act of its own, recorded apart from prunings, and it makes no copy: `source jira:ABC-40#2 --overrides jira:ABC-12#4` answers `jira:ABC-40, line 2, overrides jira:ABC-12, line 4 of the copy of 2026-12-01`. `show source` marks each overridden line with the lines that override it (`overridden by jira:ABC-40 line 2`), and the overriding source lists what it overrides (`overrides: jira:ABC-12, line 4 (by line 2)`). Two overrides between the same two sources both stand, and naming a pair again replaces it. `--overrides <system>:<key>#none` takes off all of them. A line that moved in a newer copy keeps its overrides. The tool refuses a source that overrides itself, and lines given without `--overrides`. It also refuses an override whose other source has no copy kept or whose lines are not named. `source <system>:<key> --under <system>:<key>` stands a source under another with its own day, and `show source` names it both ways (`under: …`, `sources under it: …`); `--under none` takes it off, and a source never stands under itself.
- `quote <card or X> <system>:<key>#<lines>…`: a requirement, a card or a pruning quotes lines of the newest copy of a source (`3`, `3-5`, `2,7-9`); quoting the same source again replaces the quote, and `#none` takes it off. Lines past the copy, lines without words, or a source with no copy are refused. `quote context <system>:<key>#<lines>…` marks lines that ask for nothing: they read `context`, counted neither as quoted nor as not decomposed yet. A quoted line is refused. A new mark adds to the lines its source already has marked, and the answer lists every context line of the source; `#none` takes all of them off.
  `quote <card>.<point> <system>:<key>#<lines>…`, optional: lines quoted to one numbered point of a card's criteria (`quote 12.2 jira:ABC-12#5`); it replaces what that point quoted of the source, and `quote 12.2 <system>:<key>#none` takes it off. The quote follows the point's words, not its number: a point that moves keeps its lines, and lines quoted to another point leave a point that is gone. A point past the card's criteria, and a point of a pruning, are refused. The whole card's quote of a source and the quotes of its points stand side by side; `quote 12 <system>:<key>#none` takes off the whole card's quote and the quotes of its gone points.
  `show <card>` gives where a requirement comes from: each quote with its source, lines, the day of the copy and their text, else what ordered it: the owner's words that agreed it and their day; when his yes was short (three words or fewer, such as `1` or `Tak`), the question he answered with those words and the option he picked (`comes from: the question the owner answered on <day> (Q4): "…" · he picked: "…" · his words: "1"`); `written from what the product already does` for one the session agreed in a branch set to decide; or `no reason recorded` when nothing of these is in the record. A line `ordered by: a line of a source | the owner's own words | written from what exists · agreed by <who> on <day>` follows. `--json` gives the same under `origin.ordered` (`origin`, `reason` with its `kind` `source`, `words`, `question`, `exists` or `none`, and `agreed`), the board's state gives each requirement's `origin` and `ordered`, and counts the three origins per branch under `origins` (`source`, `owner`, `exists`, and `none` for one agreed by no hand of these). `requirements --unreasoned [<card or tag>]` lists for the lead each requirement with no reason recorded; the owner is asked nothing. `requirements --first-day [<card or tag>]` lists for the lead, a branch at a time, each requirement agreed before the rule took hold (`door.start`, 6.2.1) that is not in force, with why; it is refused before the rule took hold; `--json` gives `since`, `in_force` and every branch under `listed`. `show` of such a requirement adds `first day: agreed before the rule took hold, and in force: …` or `… and listed for the lead: <why>`, and `--json` gives it as `first_day`. A dropped or deferred card shows its reason, and the owner's words and day when it was his act (`dropped: <why> · by owner ("…") on <day>`); `--json` gives them under `mark`. Once a quote names a point it adds `source lines behind each point:`, a line per point with the quotes behind it (`2. jira:ABC-12, line 5 of the copy of 2026-12-01: "…"`, or `none`), then the findings: `finding: point 3 has no source line behind it: …`, and for lines quoted to a point it no longer has `finding: jira:ABC-12, line 5 is quoted to point 2, "<its words>", which card 12 no longer has: …` with the two commands that settle it. `--json` gives under `origin` the `points` (`point`, `text`, `quotes`) and the `findings` (`kind` `unbacked` with its `point`, or `point gone` with the quote and `quoted_to`), and each quote's `point` (null once gone). A quote whose line the newest copy no longer holds makes the requirement stale until it quotes that copy again, is rewritten or pruned.
- `sift <requirement>`; `sift <card>`, `sift C<n>`, `sift <system>:<key>`: asks the decision model, when the owner turned it on (4.2); with it off the command is refused with `the decision model is off on this board: the owner turns it on by naming the command that reaches it; nothing is recorded` and the command that does it.
  On a requirement it reads each file of its places in code against its criteria and prints, for each criterion, where it may be broken (`criterion 2 may be broken in lib/tax.mjs (0.61)`) or in how many of the files read it is held, with the tokens and calls it took. On any other card it asks again what it asks of a finding: whether its quote covers it and whether it falls under a pruning in force. On a change that waits it asks which agreed requirements outside what the change touches it may also turn stale; on a source, under which requirement each line not decomposed yet belongs.
  The tool asks the same by itself, with nothing to type, where the work meets it: a report's and a verdict's findings that end on a card (filed, proposed, or added to one; not those closed under a pruning) are asked about as the report or verdict records them, a change above as it is proposed, a source as its copy is kept, and a question to the owner as `ask` files it (7.2). Each answer is one line, `sifted, card 12: its quote may not cover it (0.83); it may fall under X1 (0.90), "…" (1,005 tokens; not proof: it creates, closes and changes nothing; the lead or the owner decides)`; a call that got no answer says why (`the decision model gave no answer: the command ended with 3: …`).
  Nothing it answers creates, closes, moves or changes a card, a pruning, a change or a question: the lead or the owner acts on it with the commands they already have (`drop`, `quote`, `change apply`, `prune`). `show <card>`, `show C<n>`, `show <requirement>` and `show Q<n>` list the newest answers under `sifted by the decision model (not proof: …):`, apart from `done when:` and never as `seen` or `failed`; `--json` gives them as `sifted`, each with `level: "sifted"`, `task`, `text`, `at`, `tokens` and `calls`. `show source` marks each line not decomposed yet that the newest answer on its newest copy mounts (`· sifted: under requirement 12 (0.66)`; `--json`: the line's `sifted`), and a line is mounted only by a quote.
- `phrase [--all]`; `phrase "<sentence>" "<phrase>"`: the board's phrases in the owner's language for the tool's own sentences (6.1). Alone it lists the sentences that something waiting on him is told in and that have no phrase yet (`2 sentences of the tool wait for a phrase in the owner's language; …`, each on a line, as `A new idea, not agreed yet: {1}`), and `--all` also those written, each `<sentence> → <phrase>`; `--json` gives `wanted` and, with `--all`, `written` (`sentence`, `phrase`).
  With a sentence as listed, or one that has a phrase already, it records the phrase, a new one replacing the old; anybody may write one.
  The phrase keeps every `{1}`, `{2}`… of the sentence, in any order, and passes the check of text for the owner (6.1); otherwise, or for a sentence the tool neither waits for nor has a phrase of, it is refused and records nothing.
- `home <card> [<requirement>]`; `home --all [--again]`: a card's place in the requirement tree (6.1). With a card alone it says where the card hangs (`card 6: requirement 2 (invoices add up), in the branch of 1 (money is right) · sifted by the decision model (0.80)`, or `card 8 has no place in the tree yet: …`). With a requirement anybody puts the card among that requirement's cards, the same link as the one it came from (6.1), and it says who did it and the card's tense (`card 8: requirement 3 (receipts come out), in the branch of 1 (money is right) · put under it by w2 · restores a text in force`, or `· builds a change on its way`). It is refused, and nothing is recorded, for a card that is no requirement, for a requirement as the card (`it is its own place` for one of the tree; one hangs under another by what it came from), for a card that came from a requirement of the tree already (`it stands under it already`), and for a requirement that only holds others, has no criteria of its own, is proposed, pruned, stale, put away, retired or outside the tree: that refusal names up to three requirements the card could stand under, nearest first (6.1). `home --all` asks the decision model under which branch every card with no place yet belongs, up to 100 cards a call, records each answer as `home` does for a card as it is filed (4.2), and says what it took: `sifted the place in the tree of 3 cards with no place yet: 2 under a branch, 1 fit no branch, 0 got no answer` and `it took 1 call, 1,005 tokens and 2.1 s; not proof: …`. It leaves out a card the model read as fitting no branch before and says how many (`… left out: the decision model read them as fitting no branch before (home --all --again asks again)`); `--again` asks about those too. With the model off it is refused as `sift` is; on a tree with no branch it is refused with `the requirement tree has no branches yet: a branch is an agreed requirement that hangs under none and holds at least one agreed requirement; nothing is recorded`. `--json` gives `home` (`requirement`, `top`, `sub`, `by`, `p`, `behind`, and for a card behind it `who`, `confirmed`, `tense`; 10.2), or for `--all` `asked`, `placed`, `none`, `unanswered`, `left`, `calls`, `tokens` and `secs`.
- `overturn <D> --words "…" ["<what holds instead>"]`: the owner's only.
  `overturn <D> --in C<n> ["<what holds instead>"]` ends it as a part of that change on its way, without his words now (6.1): it holds as written until the change comes into force.
  Without his words, on a rule in force whose tags or cards have a requirement under them, it is recorded as a change above that waits for his yes (6.1); elsewhere it is refused.
  It ends the decision and records his ruling in its place, with the same scope and `overturns` naming it: the text he gives, or `D<n> no longer holds: <its text>`.
  Briefs from then on carry the new decision and not the old one.
  Each batch whose `built` names the old decision is listed: one that has landed with `file what must be undone (minions add … --kind defect --from B<n>)`; one open or reported is held, sent back with a `batch.fail` of kind `ruling` that its brief prints under `What came back`, its `commit` the tip of its checkout then (or its last reported tip); one already back is named as such.
  A report of that same tip is refused, since its worker may not have read what holds now: the worker changes what it built under the old ruling and commits, or says under `ruling` in the report why nothing it built depends on it (recorded on the `batch.report`).
  The state gives each ruling in force and each entry of `decided` a `holds`: how many batches built under it are open or reported, the ones an overturn holds.
- `ask "<question>?" --context "<what he needs to know>" --option "<choice> => <what it leads to>"… --recommend <n> --because "<why>" (--meanwhile <n> | --blocks <cards or references> | --nothing-waits) [--look <card>/<file>|<address>|plan:<tag>|plan-changes]… [--not-before <a date, a card or a tag>] [--act "<n> <act> <what it acts on>"]… [--card <card> | --tag <tag>] [--rewrites <Q>] [--remark <address> --from <B>]`, and to the lead or someone outside `ask "<question>" --to lead|outside [--who "<who outside>"] [--default "<what happens meanwhile>"] [--option "<a choice>"]… [--blocks <cards or references>]` A question to the owner has five parts (6.1); one an agent asks without his words is refused when it lacks any.
  The options are the choices the asker sees; the board shows them as text, numbered, with what each leads to and which one is recommended, and the owner may still answer in his own words.
  `--meanwhile <n>` makes option `<n>`'s choice the question's default; to the lead and outside `--default` gives it as text, and the two do not go together.
  A question with a default does not hold anything.
  A question holds exactly the cards in `--blocks` and the cards that carry a reference in `--blocks` (6.7): they are neither started nor merged.
  A token with a colon in `--blocks` is a reference, except `tag:<t>`, which is a card list as everywhere else: the cards of that tag and of the tags under it.
  A tag with a family is written with the prefix there (`--blocks tag:release:0.3.0`); `release:0.3.0` without it is a reference.
  `--rewrites Q<n>` replaces an open question to the owner that an agent or the tool asked: one without its five parts, or one written again, for instance in the owner's language (6.1).
  With the decision model on (4.2), a question an agent asks the owner is read as it is filed: one `sift` event with `task: question` on it, and one line to the agent that asked, `sifted, Q12, read for the owner: yours and hard to undo · outward: it goes out or cannot be taken back (1,005 tokens; not proof: it creates, closes and changes nothing; the lead or the owner decides)`, or `yours and easy to undo · …`, or `an agent could decide this · …` with its reason (the kind, `you would not notice the difference`, `D<n> already answers it`, `asked before as Q<n>`). A question about who may decide, approve or agree something in his place (the kind `authority`) reads `yours and hard to undo · authority: who may decide in your place` whatever `differ` and `undo` say. A question that holds a requirement waiting to be agreed, in a branch where only his words agree one, reads `yours and hard to undo · agreement: only your words agree a requirement here` whatever the model answers (4.2). The question is filed whatever it reads.
  The same call reads, before the question is filed, whether a person who has read nothing of the project could understand each of its parts from the question alone (4.2). A part read as not understandable refuses the question: `the decision model read the context, the reason of this question to the owner as not understandable to a person who has read nothing of the project: say in them what each thing is, why it has to be decided now and what each option gives him or costs him, so that the question alone is enough. This is refusal 1 of 2 for card 12: the third reading like this files the question marked as hard to follow for him; only the decision model's reading is recorded`, with the `ask` command to complete; only the call's `sift` event (`task: stranger`) is recorded. The third such reading for the same card files the question with the mark and prints `filed marked as hard to follow: the decision model read <parts> as not understandable to a person who has read nothing, for the third time on card 12; the owner sees the mark`. A question about no card counts with the other questions of the same agent that name none. A model that answers none of these parts leaves `ask` as it is without this reading.
  A question an agent asks the lead is read the same way as it is filed, without the reading of its parts (4.2): one `sift` event with `task: question` on it and the same `sifted, Q12, read for the owner: …` line. When it reads as his and nothing waits on it, the tool adds `it reads as the owner's: whoever answers it in his place writes it up for him, minions answer Q12 "…" --about "<what it was about>" --decided "<what was decided>" --means "<what it means for him>", or passes it to him`. The question a worker's stop files for the lead (7.5) is read as the report records it.
  A question to the lead with a default (`--default`, or `--meanwhile`) lets the work go on with that default, which settles it in the owner's place: when it reads as his and its matter has no write-up yet and was not answered by him, `ask` refuses it without `--about "<what it was about>" --decided "<what was decided>" --means "<what it means for him>"` (`the decision model read this question to the lead, which the work goes on without an answer to, as the owner's (outward: it goes out or cannot be taken back), and it is settled in his place: …`); nothing is recorded, and the call is not recorded either. Each part is 1 to 3 sentences that pass the check of text meant for him (6.1); a part that fails it is refused by name (`--decided, what was decided, does not stand: it holds a card or batch number ("Card 2")`). The three flags are refused on a question to the owner or someone outside, and on one the owner asks himself.
  With the model off, for a question outside, or for one the owner asks, `ask` prints and records what it does without it; a call with no answer adds only its own `sift` event with why, and no line, and a question to the lead is then asked as without the model.
  `--not-before <a date, a card or a tag>` is for a question to the owner that he cannot answer yet.
  It is recorded and holds what it holds at once, its default is in force, and it is not shown to him until that day, until that card is done (or dropped), or until every card of that tag is done or dropped (or the tag is closed).
  A date is later than today and in the calendar; a card is not done yet; a tag has a card left to do.
  A condition that waits for a card the question itself holds is refused, since it would never come.
  Nothing is recorded when refused.
  A question leaves the owner's list by itself once nothing is left for him to answer; `answer` then refuses it with the reason (`Q1 is withdrawn: …`), and `show Q<n>` gives the same reason as `withdrawn:`.
  It is withdrawn when every card it holds is dropped or done, and it comes back when such a card is reopened.
  A question that holds nothing and is about one card is withdrawn when he ticks every criterion of his on that card, as `card <n> was ticked after the question was asked`, or when the card is sent back (`return`), as `card <n> was sent back after the question was asked`.
  A question about a tag that holds nothing is withdrawn when he ticks the whole tag, as `the tag <tag> was ticked after the question was asked`. Ticking one criterion of the tag is not the whole tag.
  Neither of those comes back, since it holds no card that could come back.
  A question asked after the tick stays, since nothing has decided it since. A question that holds its card stays when the card is sent back, and so does a question whose chosen option is what the work goes on with (`--meanwhile`): he can still answer it.
- `later <Q|B|card|X> [--until <a date, a card or a tag>] --words "…"`: the owner's "not yet" on anything that waits on him: a question, a pull request that waits for his merge (`B<n>`), a task of his own (its card number), or a proposed pruning (`X<n>`).
  `--until` takes what `--not-before` takes; with nothing named the item is back the next day.
  The latest word on an item wins.
  `later <item> --back --words "…"` brings it back at once, with his words; in the chat he says `<name>: now`, as `owner` prints it.
  The item leaves what waits on him (`owner`, the counts of `next` and the session start, the page, the hub); what it holds stays held, and a question put off holds no release, in `gate` or in `gate --tag <t>` (7.3); it is not written up for him a second time.
  It refuses an item that waits on him with nothing, and a condition that waits for the item's own card.
  `--act "<n> <act> <what it acts on>"` gives option `<n>` of a question to the owner one act of his that the board does when he picks it: `accept <cards>`, `tick <card> [<criterion>]` or `tick <tag>`, `return <card>`, `put away <cards or tag:<tag>>`, `bring back <cards or tag:<tag>>`, `drop <cards>`, `fine <batch or probe>`, `retire <probes>`, `overturn <decision>`, `rule <lead, all, worker, reviewer, area:<a> or tag:<t>>` (the option's choice is recorded as a rule that reaches them, word for word; never `once`, never a card), `engine on`, or `done <card>` for a task of his own.
  Once for each option at most.
  `ask` checks at once that the act is one of these and that its cards, tag, batch, probe or decision exist (and that `done` names his own task, `tick` with a number an `[owner]` criterion), and refuses otherwise, naming the option (`the act of option 2 does not stand: there is no card 9`); nothing is recorded.
  Nothing of the act is recorded when the question is asked.
  An option with no act behaves as every option does.
  `accept` names its cards when the question is asked, and picking the option accepts exactly those: a card filed after that is not let in by it.
  A question that closes a plan made without the owner is one question for each tag he plans by (a release, an epic), in the five parts, with `--look plan:<tag>` and options whose acts accept all the proposed cards of the tag, a first part the option names, or none, and with `--nothing-waits`.
  The board shows each act under its option (`picking it accepts “Invoice page” and “Invoice mail”`), each card named by its own line, and `owner` and `show` print it after the option's line. An option on more than three cards names the first three by their lines and counts the rest (`… and 9 more cards`).
  A question `--to outside` names who is asked (`--who`) and has a default: both are required, and `--who` goes with `outside` only.
  The work goes on with the default.
  Such a question is never counted as waiting on the owner (7.3).
- `answer <Q> "<text>" [--pick <n>] [--who "<who gave it>"] [--scope <s>]`: closes the question and records the answer as a decision. Without `--scope` the decision reaches the cards the question holds, so the next brief of each of them prints it; a question that holds no card records it `once`.
  `--pick <n>` is the owner's pick of option `<n>`, the same as picking it on the page: the text may then be left out, and is the option's choice.
  When that option carries an act (`ask --act`), the tool records the answer, then does the act with the owner's words and says so on the answer's line (`Q3 answered with option 1: recorded as D7 · option 1 accepts “Invoice page” and “Invoice mail”: 2 of the 2 it named let in`; an `accept` says how many of the cards it named were let in, and how many were accepted already).
  An act refused then (its card is gone, or accepted already) still leaves the answer recorded: the line says in plain words what was not done (`· not done: accepting “Invoice mail”, because “Invoice mail” is accepted already`), `answer.act` records why, and `next` offers it to the console until what it asked for holds.
  An answer without `--pick` to a question whose options carry acts records only the answer, and `next` lists it as an answer to act on until every one of the acts holds or the console settles it; when one of them already held at the time of the answer, only the console settles it: `answer <Q> --pick <n>|none --words "…"` on the answered question does the act of option `<n>` (refused, it records nothing), or records that none is done.
  Anyone may record the answer to a question to someone outside; `--who` says who gave it, is required there and is refused for any other question.
  The decision reads `<question> Answer from <who>: <text>`.
  A ruling keeps no card out of work: the lead's own answer to a stuck question frees the card it held. When the lead answered an earlier stuck question on the same card too, and the card is accepted and not done, the tool adds `card <n> stopped before, and a ruling freed it then too: it goes on in work again. A ruling keeps no card out of work; to keep it out until the owner decides, ask him: minions ask … --blocks <n>; his question holds it until he answers`.
  A lead that passes a stuck question to the owner answers it `answer <Q> "asked the owner: <Q2>"`, naming his open question: no decision is recorded, the cards the question held wait on Q2 as if it had been asked with `--blocks` (an option it gave meanwhile stops standing, and so does its default), and no worker starts until he answers Q2; his answer then becomes the answer to the lead's question, which the next brief of each card prints.
  When the question had a default and the answer does not keep it, the tool prints: `the default was in force since <time>: file what must be undone (minions add … --kind defect --from <Q>)`, then lists and holds the batches built under that default as `overturn` does.
  An answer with `--pick` (and every pick on the page) keeps the default exactly when the option picked is the default, in any language.
  Without a pick, an answer keeps the default when it starts with yes or ok, when it is the default word for word, alone or followed by its reason after a colon, a comma, a semicolon or a dash, or when the default leaves things as they are (leave it, keep it, as is) and the answer says the same in other English words.
  What follows such a start must be in English or repeat the default, and may not change it (but, except, only, instead).
  Without a pick, an answer goes against the default when it is another option word for word, in any language, or when the answer and the default with its options are all in English and the answer holds words that keep things or ask for something else (leave, keep, but, instead, change, no) and does not keep the default.
  Text counts as English by two short lists of words: those hardly any other language has, and those English shares with others (no, was, to), which prove nothing alone.
  At least one word of the first list and most of the words from either make it English; in a long text a third is enough.
  An answer made only of shared words counts as English beside an English default.
  Any other answer, such as one in another language, is read by whoever leads the board: the tool prints `whether these words keep the default ("<default>") is for whoever leads the board to read: until then the default stays in force and nothing is sent back (minions answer <Q> --read keeps|against --note "<how his words say it>")`, holds nothing, and `next` lists it as a move of the console: `<Q> was answered in words the tool does not read against its default ("<answer>" to "<default>"): read whether they keep it; until then it stays in force`.
  `answer <Q> --read keeps|against --note "<how his words say it>"` on such an answer records the reading (`answer.read`), by the lead or with the owner's words, never by a worker or a reviewer; an answer read already is refused.
  Read as keeping, nothing is sent back; read against, the tool prints the line to file what must be undone and holds the batches built under the default, as above.
  With the engine on and a lead runner set, the engine raises a lead call `keeps` on each such question (11), whose brief quotes the question, its options, its default, the answer and what was built under it, and gives the two readings.
  `answer <Q> --take-back --note "<why>"`, by the lead alone, closes a question a lead asked the owner about a defect no command shows (9.1) without an answer of his and records no decision: the lead decides the card itself. Any other question to the owner is refused, also one a lead has left with him as a question about the product.
  An answer by the lead or another agent to a question to the lead whose matter the decision model read as the owner's (4.2), hard or easy to undo, and a question taken back with such a reading, is refused unless it carries a write-up for him: `--about "<what it was about>" --decided "<what was decided>" --means "<what it means for him>"`, each part 1 to 3 sentences that pass the check of text meant for him (6.1); the refusal says why (`the decision model read Q2 as the owner's (yours and easy to undo · product: it changes what the product does; the same matter as Q1), and it is settled in his place: whoever settles it tells him what was decided without him. Write it in three parts, …`), and nothing is recorded. The write-up is a field of the `answer` event, `told` (`about`, `decided`, `means`), as it is of the `question` event when `ask` takes it. A matter that has a write-up already, or that the owner answered himself, needs none, and neither does passing the question to him (`asked the owner: <Q2>`). With the model off, or with no reading, `answer` is as above. The flags are refused on the owner's own answer and on a question to the owner or someone outside.
  A batch is built under the default of every open question with a default that names one of its cards or a card they came from (`--card`, `--blocks`, or a reference in `--blocks` that one of its cards carries).
  A question that names no card, such as one the lead asks about a drift entry, is built under by no batch: no brief carries its default, so an answer against it sends no work back and only prints the line to file what must be undone.

### 7.3 Views

- `next` (also the bare `minions`): the digest, at most about 30 lines before the rules:

```
Minions · <goal, cut to 90 characters>
<mode> · intake <intake> · target <branch> · landing check <name or "none"> · engine <on|off>
cards: 4 ideas · 12 ready (2 blocked, 1 unshaped) · 6 doing in 2 batches · 3 checking · 41 done · 6 parked
tags: release:1.0.0 151/188 · ux-fixes 22/28
review open: V3 of the debt · covers B2 B3 · cards 14 15 18 · reviewer r3
on the owner: 2 questions written (1 running on its default) · 3 things to write up · 1 task of your own · 2 pull requests to merge, holding 1 area     → minions owner
health: side work 0 commits · debt 9 cards, 1240 lines · red landings 1 · stale 0 · protection changes 0 · probes 63 standing

moves:
1. B4 came back: landing check red (R31)                → minions show B4
2. B5 is reported and needs a review before it lands    → minions review B5
3. 3 ready cards in area ui/board                       → minions dispatch 21 22 25
4. review debt is over the threshold                    → minions review --debt
boundaries and rules for you:
- D2 (owner: "do not wait for me"): …
```

  The `on the owner` line is the one line about him: how many questions to him are written and how many things wait to be written up for him, both given when either is above zero (the entries of `to be written up for you` in `owner`: a question asked without its five parts and each thing that waits for whoever leads the board, the ideas without a plain line and those about work he commissioned among them), then how many ideas with a plain line wait for his word to accept or put away, then his own tasks and the pull requests to merge when there are any, and `minions owner`.
  With none of these there is no line.
  With `deliver pr` the `on the owner` line counts the batches whose pull request is recorded and that the owner merges (`merge.by`, 7.7.1 item 11), and the areas they hold (`2 pull requests to merge, holding 1 area`); `owner` lists them under that line, one each with its cards, area, address, the branch it goes into when that is not the target, and the batch it stands on, and under it whether it can be merged now or is still in care, with its last look (`can be merged now: said by w3 12 minutes ago: gates green · no remark · can be merged`; `seen by the tool (pr.status) …` when the tool ran the owner's command), and `owner --json` and `board --json` carry them as `merges` (10.2), each with `can`, `look` and `joined`.
  One that waits only on his merge (the last look, taken after the last report, says the gates are green and the forge lets it be merged, every remark is filed, no card joined it since the last report, and no question holds one of its cards or a card of a batch it stands on) is also an item of what waits on him, kind `merge`: `B3 (cards 21 22) can be merged: <address> · <the last look>`, with the move `merge it on the forge; the tool lands it when it finds the work` (`…: minions land B3` while the engine is off); the hub puts it in `himself` and the page shows it in the sheet of what waits on him, with the address.
  `next` offers it as a move that says who looked and when: `B3 can be merged, said by w3 12 minutes ago: <address>; the owner merges it` (`seen by the tool (pr.status) …` when the tool looked), never as a bare fact.
  A question filed for a remark (7.7.1 item 12) says so in its line: `· the remark <address> on the pull request of B3: you answer it there`.
  A board waits on them, not on an agent: the engine's state says so when nothing else moves (`waits on the owner: 2 pull requests to merge`).
  When any card is in consideration, the `cards:` line names them after the ideas (`4 ideas · 2 considering · …`); with none, it reads as before.
  Decisions made without asking him are not counted on that line.
  `list decisions` shows them, and the board page shows those that reach someone.
  A ruling that reaches nobody shows in `list decisions` only with `--all`, and under the card, question, batch or review it is about.
  **What waits for whoever leads the board.**
  Ticks of the owner's criteria, the ideas without a plain line and those about work he commissioned, each card in consideration, each batch held for its conflict markers, the cards that would go out under no reference or under two (6.7), the cards in Ready whose repository has no checkout here (7.4), and each stalled review are not items of what waits on the owner, in `owner`, `board --json`, the page or the hub.
  Each is a move of the console, to settle or to write up for the owner as one question in the five parts, with the command that asks: `card 12 waits for the owner's tick on 1 criterion: settle it, or write it up for the owner → minions ask "<one question>?" --context "…" --option … --act "1 tick 12" --act "2 return 12" --recommend <n> --because "…" --nothing-waits --card 12 [--look <card>/<exhibit>]` (no `return` for a requirement), and for a tag `--act "1 tick tag:<tag>"` alone and `--tag <tag>` in place of `--card` (refused for a tag that was never given a title or criteria, closed or put away); the others hold their cards with `--blocks <cards>`.
  A tag waits for its tick here only once the work on every card of it is finished (done or landed, as a card's own tick waits).
  The ideas are one move together (`3 ideas wait for a word: 4 5 6; 5 holds the release: …`, naming a confirmed blocker of a review), the cards in consideration of one tag one move together and a card in consideration of no tag one of its own (`10 cards of the tag rel are in consideration: 1 2 3 4 5 6 …`), each batch with markers one of its own (`B3 came back for conflict markers in <file:line, …>: …`, followed by `B3: when they are leftovers, a fresh worker takes it over → minions takeover B3 --worker <name> --why "…"`, `no takeover is left: cancel it → minions cancel B3 --why "…"` once it was taken over `takeovers` times), the cards with no one reference one together, the cards of one repository with no checkout one together (`cards 21 22 stay in Ready: no checkout of <name> here: …`), and a stalled review keeps its own command (`V2 of B3 is stalled: <how> → minions review B3`, `minions show L<n>` while a lead call on it is open).
  A thing is no move while what its closed lead call named still holds it (8.4), while the question the engine asked the owner about it is open, after he picked the option that leaves it as it is, or while it is written up as its own command writes it: a tick while a question to the owner naming its card (`--card`) or its tag (`--tag`) is open, anything else while every one of its cards is held by an open question to the owner (`--blocks`) or is accepted by an option of one (`--act "<n> accept <cards>"`); a question that only names a card with `--card` settles nothing but that card's tick.
  An answer of his to such a question, given after the call closed or the question was asked, makes it a move again, so that what he said is acted on.
  For a tick, his answer also brings a move that files a card for what he says is missing, for words that do not tick it: `card 12: the owner answered Q3 "<his words>"; when that does not tick it, file a card for what he says is missing, and the tick waits until that card is done → minions add "<what is missing>" --c "<what he can check>" --caused-by 12 --plain "…" --from Q3` (a tag adds `--tag <tag>` and is caused by a card of it).
  While a card filed from that answer (`--from <Q>`) is neither done, landed nor dropped, the tick is settled; after that it is a move again, to ask him anew.
  With the engine on and a `lead` runner set the engine raises a lead call for each (11.1, step 6a), and asks the owner one question about a thing its calls did not move; with no `lead` runner every such thing is the console's, and the tool asks the owner nothing about it by itself.
  `board --json` lists them under `settle` (10.2), and `owner` prints them apart from what waits on him, as what is to be written up for him.
  `gate` counts an unticked criterion of the owner and a confirmed blocker that waits in ideas as reasons, whoever holds the move.
  `gate`, with or without `--tag`, also counts the commits not integrated since the rule took hold (6.2.1) as a reason (`<k> commits not integrated`), with a line that names them and the `land --here <card> --since <commit>` that adopts them; a landing prints the same line after it lands.
  The questions to someone outside come after the owner's line, in a block of their own: `waiting outside: <n> questions, meanwhile the work runs on its default`, then one line each with who it waits on, its default and since when, and the command that records the answer.
  They are never in `on the owner`, and no move is offered for them.
  The open duties owed outside (6.8) follow, in a block of their own: `owed outside: <n> duties, for a caller with access to that system → minions duties`, then one line each as `duties` prints it, at most five, and `… <n> more` after them.
  They are never in `on the owner`, and no move is offered for them.
  Every open review (no verdict yet, and its batch, if it has one, still open) has a `review open:` line that says what it covers: the batch or the debt's batches, and the cards.
  A card with a document, in Ideas, in consideration, in Ready or in the owner's column, whose decisions in force are newer than the document has the move `card 12 has 2 decisions since its document last changed: rewrite the card on its current state, or turn it into a requirement → minions show 12`.
  A decision counts when it names the card in its scope (`decide … --scope card:12`), is in force, and was recorded after the document last changed: `add --doc` and `edit --doc` set that moment, so rewriting the document ends the move for the decisions before it.
  While the card is in work the move waits.
  `dispatch` prints the same line before it starts the card's worker.
  Moves, in this order: answers of the owner not yet acted on; batches that came back (conflict, red, probe still failing, escalated); reported batches that wait for a review or a manual landing; what waits for whoever leads the board, stalled reviews among it; finished detached runs; stale batches (`minions takeover …`); debt over a threshold; unshaped cards in Ready; ready cards grouped into proposed batches; duplicates to renumber.
  Proposed batches: ready, unblocked, shaped cards grouped by (`repo`, `area`), in rank order, at most `batch.max` each, critical cards apart from the others, no group for an area that an open batch already holds, at most `wip` minus open batches groups.
  With `deliver pr` cards are grouped by their request too (the same tags and one reference, 7.7.1 item 8), a card that waits only after cards in an open pull request is offered, standing on it, and an area whose open batches all wait in pull requests is offered again, standing on the top one, while the stack is under `pr.depth`.
  Cards with no area form one group and the line says `no area: collisions are not checked`.
  A batch that came back is offered to `takeover` only when it has used its `attempts`, counted as the engine counts them (11.1, step 4): every worker started since the last takeover, except the first one after a landing conflict with a tip of the target the batch has not met before; while such a conflict is the latest return and no worker has started after it, one fewer is counted.
  When no worker of the batch was started by the engine, each return since the last takeover stands for one worker, and a conflict with a new tip is free unless it is the last return.
  After `takeovers` takeovers the move is the owner's: `cancel`.
  When no batch is open, no card can be dispatched (ready, shaped and not blocked) and the debt holds a card, the debt review is proposed even under the threshold, so a board can finish and work that waits on the owner holds nothing else; the engine does the same.
  A card that has waited for a look longer than `checkpoint.look` is a move of its own, `1 card has waited for a look longer than 1440 min: review the debt` (`2 cards have waited …` for more), and the engine opens the review for it under the threshold too.
  With the engine on, the digest says so and lists only the moves the engine does not make itself.
  While no server or hub drives the engine, it says so instead, and that the engine makes the other moves only once one does (`serve`, or `hub`).
  Every rule in force for the console is printed, one line each: the boundaries first, then the other rules, the newest first in each group.
  Exit code of `next --check`: 0 when at least one move needs no owner, 3 when none.
  It prints nothing.
- `show <label> [--tree] [--doc]`: everything about one entity, compact.
  A card's document comes last, under `document (<n> characters):`, each line indented by two spaces; `show <card> --doc` prints the document alone, as it was filed, and refuses a card that has none.
  A card in consideration says who took it in, when and with what note (`considered: by lead at <time>: <note>`), or which card in work holds it there (`considered: while card 20 (<title>) is in work, with nobody moving it`).
  Its `held by` line names the session that analyses it (`held by: the session <name>, which plans it with the owner, until it has left it alone for <stale> min`), for a card taken out of Ready too.
  A card's links follow its other lines: `came from: <cards>`, `came from it: <cards>` (the cards whose `from` names it) and `related: <cards>`, each card as `<no> <title> (<column>)`.
  With `--tree` the first two follow the links to any depth, one card a line, indented by depth; a card met again on the way is marked `(shown above)` and not followed.
  A card with a plain line shows it first (`for the owner: …`) and its why under it as `why, for agents: …`; a card without one shows `why: …` as before.
- `show <tag>`, or `show tag:<t>`, which a tag written like a label needs: its title, how many of its cards are done and its state; when it has a parent, the line `under: <root> › … › <tag>`; when tags stand under it, `tags under it:` and each of them at its depth, with its title, how many of its cards are done and its state; its criteria with the owner's ticks; his words when it was given a title or criteria; its cards with their columns; the rules scoped to it; and its history from the record, who did what, when and with which words.
  `--json` gives `{ tag, family, title, state, declared, done, total, columns, criteria, rules, by, words, parent, ancestors: [<nearest first>], children: [{ tag, title, state, done, total, children }], cards, history: [{ at, by, words, what }] }`.
- `rules <card>`, `rules tag:<t>` or `rules area:<a>`: the rules a brief would hold, each with its ground in brackets.
  A card prints the boundaries and the rules of its worker brief: the brief of its open batch, or of the card alone when no open batch carries it.
  A tag or an area prints the boundaries, the rules that hold on the whole board, and every rule that hangs on it or above it, for every role; each line names the role of its rule.
  `--json` gives `{ rules: [{ label, text, by, boundary, reach }] }`, where `reach` holds the rule's `roles` and `filters`.
- `show D<n>`: the decision, whether it is in force, what built under it, and, when its `accepts` let cards in, each of those cards with its column, also after the decision has ended (`let in 2 cards:`; `--json` gives `letIn`).
- `show ref <system>:<key>`: every card that carries the reference, by column, under one line of where the whole stands (6.7) with how many of its cards stand in each column: `jira:ABC-12 · in work · 3 cards: 1 ideas · 1 ready · 1 done`.
  `--json` gives `{ ref, system, key, stand, columns, cards: [{ no, title, column, kind, class, refs }] }`.
  A card's own `show` prints its references as `refs: …`.
- `list [cards|batches|runs|probes|reviews|decisions|prunings|changes|questions|agents|tags|areas|refs|sources] [--column <c>] [--area <a>] [--tag <t>] [--family <f>] [--from <card>] [--all]`: one line each.
  A line of `list decisions` for a ruling in force that is not the owner's ends with the command that overturns it.
  `list decisions --json` and `show D<n> --json` give a ruling's `scope` with card numbers (`card:3`), the form `decide` takes, not the record ids the board keeps.
  `list refs` prints every reference a card carries, in the form of the first line of `show ref`; `--json` gives `{ refs: [{ ref, system, key, stand, columns, cards: [<no>…] }] }`.
  A card's line names its class, with `(default)` when nobody gave one.
  `list sources` prints each source the record keeps: the day of its newest copy, and how many of its lines are quoted, pruned, proposed, context or not decomposed yet (`show source` gives the lines). `--json` gives `{ sources: [{ ref, day, copies, counts }] }`, with `counts` keyed by those five states.
  The filters narrow `list cards` only; `--from` keeps the cards that came from that card.
  `reach [<name>…] [--drop <name>]`: what this machine reaches (6.1), kept in `local/reach.json`.
  `list tags` prints every tag, whether a card carries it or only the tag itself has a title, criteria or a state, under the heading of its family, the families by name and the tags without one last under `no family:`.
  Each line holds the tag, its title when it has one, its state (`open`, `put away`, `closed`) and how many of its cards stand in each column, and under it each rule in force that is scoped to it.
  A tag with a parent (6.5) is not listed under its own family but under its parent, whatever the parent's family, one level deeper for each ancestor and marked `└`; the headings are those of the tags without a parent.
  `--family <f>` keeps one family, its tags listed flat, each with a parent ending in `· under <parent>`.
  `--json` gives `{ tags: [{ tag, family (or null), title, state (`open`, `parked`, `closed`), columns, criteria: [{ text, by, ticked }], rules, parent (or null), children: [<tags right under it>] }] }` in the same order.
  `list areas` prints every area a card names, once for each repository: how many of its cards stand in each column, and the open batch in it or `no batch open`.
  A batch is in the area of its first card.
- `owner`: the owner's digest, in three parts.
  First `waiting on you` (`waiting on you: nothing` when there is no question, own task or pull request to merge): the questions in the five parts, each with its command and under it its context, its options with what each leads to, the recommended one with why, what happens meanwhile and what there is to look at; each pull request that waits only on his merge (7.7.1); each delivered requirement to re-prove (6.1) whose own criteria wait for his tick (an `[owner]` criterion, or none of its own) or for a look (a `[see]` criterion), named by its number with what it waits for, the landing that reached it, `tick` or `see` to prove it again and `return` when it no longer holds (`1 · delivered requirement to re-prove, waits for your tick · <title> · B4 (card 7) reached it, since it has no places in code · its criteria: your tick of [owner] 1`; one whose own `[run]` checks prove it again waits on nobody); and each idea with a plain line that is not about work he commissioned, with `accept` and `drop` in his words. They are in the order of the page: the questions the decision model read as his and hard to undo first (4.2), then the most cards held, then questions, then pull requests, then ideas, the oldest first within each kind; then the pull requests to merge (7.7.1) and his own tasks under `what you do yourself:`.
  Each item starts with the name the board page shows for it (`Q31`; a tick, an idea and his own task the card's number; a pull request its batch) and ends with the line `he answers an agent with: Q31: 1 · Q31: 2 · Q31: <your words> · Q31: later`, what the owner may say in the chat for it; a tick asked as a question is printed under the card's number (`3 · your tick, asked as Q2: …`) with `tick`, `back <what is wrong>` and `later`. `--json` carries the same as `name` and `say` (`said`, `means`) on each item.
  Under a question the decision model read (4.2) stands its reading with the sifted mark, `sifted: yours and hard to undo · outward: it goes out or cannot be taken back`; `--json` gives it on the item as `sifted` (`level: "sifted"`, `task`, `reading` (`hard`, `easy`, `agent`), `kind`, `text`, `at`, `tokens`, `matter`).
  What is put off until later (7.2) is not listed under `waiting on you`: it has its own block, `put off by you:`, after `what you do yourself:`, one line each with what it is, its `until` and the command that brings it back.
  Ticks, the ideas without a plain line and those about work he commissioned, cards in consideration, conflict markers, cards with no one reference, missing checkouts and stalled reviews are no items of his: whoever leads the board settles them or writes each up as a question to him (7.3).
  Second, when there are any, under `to be written up for you, by whoever leads the board:`, each open question to him asked without its five parts and then each of those things, with the moves and commands `next` gives for it.
  Third, what he only reads: the questions to someone outside under `waiting outside:`, one line each with who it waits on and its default, and the open duties owed outside in the block that `next` prints, with every duty; neither is counted as waiting on him.
  The open reviews, with what they cover, follow.
  The lines of what holds the work (11.4) and, on a shared record that stands unsynced, of since when, come first.
  Then, when anything was recorded in his name since the start of today, `the owner's words since the start of today:`, one line for each sentence of his, however often it was recorded and whatever was recorded between: `- "<words>" · <what was done with it, counted> · via <how it last arrived> · <when it was last recorded>`, with `on <cards and prunings>` after the count when it covered any; the oldest sentence first. `filed --all` gives each one in full.
  Before `waiting on you` stands what was decided without him (4.2), for the last 24 hours, or `--period week` (the last 7 days) or `--period all`: `decided without you in the last 24 hours: 2 matters that look like yours, 1 hard to undo; 1 other question an agent could decide`, then under `hard to undo:` his matters hard to undo, the newest first, then under a line for each reason (`product, it changes what the product does (1):`) his other matters, each one line, `- Q4 · outward, it goes out or cannot be taken back · asked 2 times (Q4 Q7) · answered by lead, <time>` (`taken back by lead`, or `runs on its default since <time>, asked by <who>`), and under it its write-up, `what it was about: …`, `what was decided: …`, `what it means for you: …`, or `no write-up yet`. The other questions an agent could decide are only counted. Nothing is printed when nothing was decided without him in the period.
  `owner` does not print the decisions made without asking him (`list decisions`, the board page), what each sentence of his filed in full (`filed --all`), what landed (`list batches`) or Health (`health`).
  `--json` gives the same split: `waiting` (the questions and the pull requests that wait only on his merge, then his own tasks as items of kind `task`), `to_write_up` (`kind`, `line`, `cards`, `lead`, `moves` as `{ text, cmd }`), `later` (what `later` puts off (7.2), each with its `until`; empty when nothing is put off), and beside them `own`, `merges` (every pull request he merges, in care or ready), `outside`, `owed`, `reviews`, `holds`, `credit`, `unsynced`, and the record of what he did not see yet: `decided`, `words`, `landed` and `health`. `decided_without` gives the matters decided without him for the period: `period`, `text`, `from`, `matters`, `hard` (the rows of his matters hard to undo), `reasons` (`kind`, `why`, `matters`) and `others` (the count of the other questions); each row has `label`, `questions`, `asked`, `reading`, `kind`, `why`, `told` (`about`, `decided`, `means`, or null), `by`, `at` and `how`. `board --json` gives the same as `decidedWithout`, one for each of `day`, `week` and `all`.
- `owner --wait`: the items of `waiting on you` and nothing else. It waits until one of them is new on this machine, prints each new item once in the lines above and ends; with nothing new it prints nothing and keeps waiting. The machine keeps the names it has printed in its local folder (`owner-wait.json`) and forgets one that stops waiting, so it prints again when it waits again. A newer `owner --wait` on the machine replaces an older one, which ends at its next look, saying only that it was replaced, so an older wait left running takes no item. A machine's first run prints everything that waits. Items that come within a few seconds of each other print together. `--json` gives them as `new`.
- `watch [--for <minutes>]`: the one watch every lead of a board runs, whoever leads it (the console, a lead thread, the lead of another loop). The board gives the list of what it watches, the same for every lead: `owner`, each item of `waiting on you` as `owner --wait` prints it; `stuck`, a card whose worker reported it stuck and that is not done, dropped or parked, and a batch gone stale (no agent, commit or event for `stale` minutes); `red`, a gate whose last run on the target is red, once for each unbroken run of red; `board`, a card not yet done that another board reported on (`take`); and `delivery`, whatever the board delivers through and has recorded, without naming a forge: the remote not answering, a push of the target that failed or was refused, a hold for a CI that cannot answer, a CI run that is red, or a CI that cannot be followed. It waits until one of them is new on this machine, prints `new on the board: <n>` and each new one once, `<i>. <event> · <line>   → <command>` (an `owner` item in the lines `owner --wait` gives it), and under each the reaction the owner agreed for that event on this board, `agreed with the owner (D<n>): the lead acts on it alone` or `… the lead tells the owner`, or, with none agreed, `no reaction agreed with the owner yet: tell him, and ask him what the lead does with it from now on`; it ends with the command that starts it again. With nothing new for `--for` minutes (25 when not given, a little below the half hour after which agent hosts stop a command left in the background) it ends, saying so with the command that starts it again, and the next run prints what came meanwhile. The machine keeps what it printed in its local folder (`watch.json`), apart from `owner --wait`'s, forgets what stops standing and prints it again when it stands again; a newer watch on the machine replaces an older one, which ends saying only that it was replaced; a machine's first run prints everything that stands. `--json` gives `new` (each with `event`, `line`, `cmd`, `reaction` as `act`, `tell` or null, `decision`, and for an `owner` item also `kind`, `item`, `told` and `says`), `replaced`, `ended` and `again`.
- `watch events`: the events of the watch, one line each with what it covers and the reaction agreed for it on this board, and the command by which the owner agrees one. `--json` gives `events` (`event`, `what`, `reaction`, `decision`).
- `watch react <event> act|tell --words "…"`: the owner's choice of what the lead does when the watch sees that event, act on it alone or tell him. It needs his words and is recorded as a decision of the board for the lead (`When the board's watch sees <what it covers>, the lead acts on it alone.` or `…, the lead tells the owner.`), replacing the reaction agreed for that event before; the decisions list it with his words. The same reaction again records nothing.
- `plan [--by <level>[,<level>…]] [--tag <tag>] [--done]`: the outline of the work as Work shows it (10.3), as text, from the same `plan` and titles that the page reads, so that an agent and the owner speak of the same groups and cards.
  A first line says how many cards are not done, how the outline is grouped and how many are done, a second line is the strip of changes (the counts of `plan.changes` and since when, then his other acts in one line); under them each group, as its head and its rows.
  A group's head is its title, its tag when it has a title, `closed` or `put away`, how many changes it holds, how many of its cards are done, the others counted by state in words and, for a tag with criteria, how many of them hold; a closed tag's group is only its head, unless `--tag` narrows the outline.
  A row is one line, `<card> <plain line, else the title> · <marks of its change> · <state word> · requirement · waits for <what> · nothing cut from it yet · <references> · area <a> · <n> things to look at · also under <tags>`, a requirement first with the cards cut from it indented under it, then the other cards in the order work would be taken, each after the cards of the group it waits for; a card it waits for that stands in another group is named with that group.
  Done cards are one line per group (`3 cards done (plan --done shows them)`), listed with `--done`; cards put away or dropped show only while they changed since the start of today, as the page keeps them.
  The first line counts as `put away or dropped, not shown` only those that do not show.
  `--by` takes one tag family, and with several, separated by commas, a group is cut again by the next one inside it: `request` is one group per reference, named by it, a card with several standing under each and the others named on its row as `also under`, and `area` is the card's area, listed flat, each card cut from a requirement naming it as `cut from requirement <n> (<its plain line>)`; each has a last group for the cards that have none (`No request`, `No area`); without `--by` the tags with no family are the groups.
  A name that is no family and no level is refused with the families there are.
  `--tag` keeps the cards that carry the tag, in the outline and in `--changes`.
  `plan --changes` prints the strip and, under it, each changed row, the newest first: `<card> <plain line> · [reworded: title, plain line] [moved: was after card 3] [accepted · was idea] [new] [dropped]`, and for a reworded one the lines of the change under it, `- ` for the earlier line and `+ ` for the later, at most 40 and then how many more.
  It counts from the start of today on the machine's clock (4.1), does not take `--by` or `--done`, and records nothing.
  `plan --json` gives `{ plan, titles }`, as the board state carries them (10.2).
  `help plan` prints the usage.
  `help kinds` prints one table: each kind and state, whether the engine works it, and the command that moves a card between work and analysis. The session start of a console prints the same table.
- `filed --ref <system>:<key>…`: for a pass that feeds the board (6.7), for each reference given: `jira:ABC-12: filed as 12 (ready) "<title>", 14 (dropped) "<title>"`, or `jira:ABC-12: none filed`.
  `--json` gives `{ refs: [{ ref, cards: [{ no, title, column }] }] }`.
  It records nothing.
- `filed [--words "<start of a sentence>" | --all]`: reads back from the record what a sentence of the owner put on the board, so that the console can tell him what went where.
  A sentence is the words under which acts of his were recorded; every act with the same words belongs to it.
  Without a flag: the sentence of his most recent act.
  `--words` picks the most recent sentence that begins so, with case and runs of spaces set aside; here it only picks, and records nothing in his name.
  `--all`: every sentence recorded since the start of today on the machine's clock (4.1), the oldest first, each with what was recorded since then.
  For each: the words, how the last of them arrived and when; each card filed, with its number, title, kind, class, tags, area, column and proof lines, as the card stands now; each rule, with its label, text, scope and what it replaces; each change to a card that existed before the sentence; and under `also:` every other act (a setting, a tag, an answer).
  Runs, agents and `seen` are not part of a sentence.
  `--json` gives `{ "sentences": [{ words, via, at, cards, rules, changes, also }] }`.
- `health`: the drift indicators (9).
  `stats`: the numbers (9).
- `changelog <card> "<group>: <line>"`, `changelog <card> --none`: the card's line for the changelog, which the release writes into `CHANGELOG.md` (below).
  The group is one of `upgrade` (written `Before you upgrade`), `added`, `changed`, `fixed`, `removed`, `deprecated`, `security`, by name or by its heading; the line says, in the user's terms, who meets the change and what changed for them.
  A worker gives it in its report (7.5); anyone else mends it here until the release carries it.
  A card landed by hand (`land --here`, 7.7) with no line is asked for one when it lands: `card 1 has no changelog line, so the release notes will leave it out: minions changelog 1 "<group>: <line>", or minions changelog 1 --none if nobody using the product notices`. A card that has a line is not asked.
  A line that went out with a version is refused (`card 21's line went out with version 0.3.0, and a released section is not changed`), and a worker does not mend the line of a card of its own batch here: its report is the record.
  `show` prints `changelog: Fixed: <line>`, with `(released in 0.3.0)` once it went out; its JSON and the page's card carry `changelog` (`{group, title, line, by, released}`), and the page shows it under `For the changelog`.
- `release <version> [--date <yyyy-mm-dd>] [--repo <name>] [--batch <B>] [--write --words "…"]`: the release step that writes `CHANGELOG.md` once for a version, at the top of the checkout it runs in.
  It carries every card of that repository with a changelog line that landed or was declared done, is not dropped or put away, and went out with no other version.
  A card whose probe reads `CHANGELOG.md` waits for the release. `dispatch` refuses it (`card 1 waits for the release: a probe reads CHANGELOG.md, and a batch may not edit that file`); `show` gives `blocked by: the release (a probe reads CHANGELOG.md)`; `board` marks it `(waits for the release)`; `next` does not offer it; and no batch or lead call is opened for it.
  Before it writes, the release lists those cards: `2 cards wait for the release (a probe reads CHANGELOG.md): 1 2`. Each is marked `written by hand, not by the release`, with its line to mend (`to mend: Fixed: <line>`) or `no line yet: minions changelog <card> "<group>: <line>"`.
  With `--write` it runs their probes on the section it wrote. A card whose probe passes there is declared done (`card 1 is declared done, as its check passed on the section written · now in checking`). A card whose probe is red stays in Ready and still waits for the release; its red run is named.
  The version's section is `## <version> (<date>)` (today by default): it starts from what the file holds under that version already, or else under `## Unreleased`, and adds each card's line, as `- <line>`, to its group, unless the same line stands there already.
  The groups come in the order of the owner's changelog rules (`Before you upgrade`, `Added`, `Changed`, `Fixed`, `Removed`, `Deprecated`, `Security`), the lines within one in the order the file held them, then by card number; a paragraph before the first group and a group of another name are kept, the latter after the others.
  The section takes the place of the one it started from, or stands above the newest version; a file that does not exist starts with `# Changelog`.
  Without `--write` it prints the section and the cards it carries and writes nothing, so a reviewer who wrote none of it judges the text and the lines are mended on their cards first.
  With `--write` and the owner's yes in `--words` it writes the file and records `release`; each card it carried is then released in that version.
  Run again for the same version it writes the same text.
  With `--batch <B>` it works in the checkout of that open batch, and that batch lands the change (7.7); it is run from the console's own folder, since the owner's yes is refused in a batch's checkout (4.1).
  The tool never commits or tags: the release does that with the version.
- `gate [--tag <t>]`: release readiness: open cards (blockers first; a confirmed blocker that waits in `ideas` counts and is named), requirements (a line `requirements: 1 agreed with nothing cut from them · 2 in work · 3 delivered`, and every agreed requirement that is not delivered is a reason: `2 requirements not delivered`; a requirement that only holds others (6.1) gives no reason of its own, and the requirements under it that are not delivered or are to re-prove are the reasons, also when they carry none of the tags of `--tag`), debt, every check at the tip whatever its setting (one with no run at the tip runs then in the checkout of the target, recorded with `where: target`: `full (before a release): green at abc1234 (R12)`), standing probes at the tip, what an interval gate found red that an open card fixes (`known red: …`), ticks, questions (those to the owner or the lead hold the release unless they are put off, and a put-off one is not listed, except that in `gate --tag <t>` one put off until <t> or a tag under it is listed as `waiting after the release, not holding it`, each followed by `(put off until …)`; one to someone outside is listed and holds nothing); with `deliver pr`, a target that does not hold the fetched `<remote>/<target>` (7.7.1).
  Ends with `ready` or `not ready: <reasons>`.
  Exit code 0 or 1.
- `board [--json]`: the board as text, or the JSON the page reads (10.2).
  The text shows a `CONSIDERING` column between `IDEAS` and `READY` when any card is in consideration, and, when any requirement is agreed or delivered, a `REQUIREMENTS` lane last: each requirement with its line, and under it each card that came from it with its column.

### 7.4 Dispatching

`dispatch <cards> [--worker <name>] [--model "<text>"] [--here | --bring] [--carrier <thread id or label>] [--force]`

1. Every card must be `ready`, shaped and not blocked, all in one repository.
   A card in `ideas` is refused with the acceptance move.
   An area that an open batch already holds is refused unless `--force`.
   A reported batch that a question holds does not hold its area, and neither does a batch that a question stopped while every card of it still open waits on an answer (7.5).
   With `deliver pr` a batch is one pull request: its cards are of one request, a card that waits only after cards in an open pull request is not blocked, and an area held by a batch in an open pull request may take a batch that stands on it (7.7.1, item 8).
   A card of a named repository that has no checkout on this machine (no `repo add` here: the record is shared and the repository lives on another machine; or the folder `repo add` recorded is gone, removed or moved) is refused with any flag: `no checkout of <name> here: card 21 stays in Ready`, with the move `repo add <name> <its folder>`.
   The card stays in Ready; `show`, `board` and `next` say `no checkout of <name> here`, and `next` offers it as a move of the console (7.3), not as an item of the owner's.
   The board page lists these cards in what waits on the owner, one item per repository, with the same command.
2. Without `--here`: creates a branch named by the `branches` setting (4), with `{name}` the slug of the first card's title cut to 40 characters and `-2`, `-3`… added when an open batch, a local branch or a branch of `deliver.remote` has that name already, from the target's tip (for a batch that stands on another, from that batch's reported tip, 7.7.1 item 8) and a worktree at the configured path (`{name}` is `<loop>-B<no>-<slug>`), and writes `minions-root` into the worktree's git directory.
   `dispatch` and `review` also make sure the directory `local/inbox/` exists, because the brief sends the agent there.
   With `--here`: no branch; the base is the current HEAD of the target checkout; the work happens in that checkout.
3. Runs every probe of the cards in the new worktree and records the runs (`expect: fail`).
   A probe that passes here is reported: `P4 passes before any work: card 21 may be done already`.
   One that fails with an exit other than 1 is reported too: `P4 fails before any work for another reason than its fault, so it shows nothing of card 21: it exits 2, not 1: …` (6.4).
   A defect whose fault no run shows on the target is refused: `card 21 is a defect with no reproduction red on main now, so no worker is given it`, and when its probe failed there with an exit other than 1 the refusal names that run: `; its probe fails for another reason than its fault: P4 (R12): it exits 2, not 1: …`.
   The lead shows a defect's fault the same way, with a probe that exits 1 on the target. A probe that records (6.4) shows it on a board made for the run, removed after it, never on the board the lead leads.
4. Default worker name: `w<no>`.
   `--carrier` names whoever carries the batch by hand, such as the T3 thread it is handed to; the engine leaves the batch to that carrier (11, step 5).
5. Prints:

```
B3 open: cards 21 22 25 · worker w3 · <worktree path>
model: <the model of --model, or what the table names and from which line (11.2), or "your choice; record it with --model">
Raise a fresh agent with exactly this prompt:
You are a Minions worker. Go to <worktree path> and run: minions brief B3. Do what it prints. End with the one line the tool gives you.
```

A runner (11.2) gets the same prompt without the path, because it starts the agent in that directory: `You are a Minions worker. Run: minions brief B3. Do what it prints. Your agent number is A3. A question goes into a stuck report, never into your last message, and a run ends only with a report, done or stuck. End with the one line the tool gives you.` The number is that of the agent the engine starts for this run; the brief has no room for it (8.5), so the prompt carries it.

`brief <B|V|L>` prints the brief of that batch's worker, that review's reviewer or that lead call (8).
`--raised` is for the prompt of an agent in another program's session (11.2).

`keep <B> --words "…"`: the owner keeps the branch of a show (6.1) after its cards are done or dropped.

`takeover <B> --worker <name> [--model "<text>"] [--hand [--carrier <thread id or label>]] --why "…"`: a new worker continues in the same worktree.
With `--hand`, or while the engine is off, it prints a spawn prompt; with the engine on and no `--hand`, the engine carries the batch and starts that worker on its next round, so it prints no prompt.
While no server or hub drives the engine, it says so instead, and that the worker starts only once one does (`serve`, or `hub`).
The moves offer `--hand` for a batch a session holds.
`cancel <B> --why "…"`: cards return to Ready; the tool removes the worktree and the branch at once, and keeps each commit the branch holds beyond the base under a ref of the record (`refs/keep/<16 hex digits>`); the answer names it (`removed the worktree and the branch <branch>; its 1 commit is kept under refs/keep/<16 hex digits>`). The tool keeps a worktree that holds uncommitted changes and names it, since its work need not be committed; a record's worktree stays, and the answer names it, while it holds uncommitted changes. A worker that another machine started on the batch is not stopped here: the answer says where it still runs (`is not stopped here: it worked on B1, which is cancelled, and still runs on <machine>`).
An agent on the batch whose T3 run has ended while its thread still works is not stopped (11.2): `cancel` says so and that its thread is stopped in T3, the agent stays running until the thread ends, and the worktree and the branch stay; `tidy` keeps them too while that agent runs.

### 7.4.1 A checkout the platform made

Some platforms give every agent a checkout of its own: a new worktree on a new branch (a T3 thread, a subagent with its own isolation).
They cannot be sent into a worktree the tool made.
A batch can live in theirs.

- `dispatch <cards> --bring` opens the batch with no branch and no worktree of the tool's.
  The spawn prompt reads: `You are a Minions worker. In your own checkout of <repository>, on a branch of your own from <target>, run: minions brief B3. Do what it prints. End with the one line the tool gives you.` A runner the engine starts gets the same prompt with the number of its agent and the rule for questions after `Do what it prints.`, as 7.4 says. When the record is not at the top of that repository's main checkout, the command in the prompt carries `--root <root>`, or `--record <id>` in a runner's prompt that cannot hold the path (11).
- The first `brief B3` that runs inside a checkout of the batch's repository **adopts** it, when that checkout is a linked worktree, is on a branch other than the target, and its HEAD contains the batch's base.
  The tool records `batch.adopt` with the worktree and the branch and writes `minions-root` into its git directory.
  From then on that checkout is the batch's worktree in every sense of this specification: runs, the report, the review, the landing, and its removal with the branch after the landing.
- A branch that speaks of the board (the tool's name, the batch's label such as `B3`, or a card number of the batch's cards) is renamed by the adoption to the name the `branches` setting (4) gives the work, the name `dispatch` gives a branch it makes.
  A branch a remote already holds keeps its name, since renaming it would part it from that copy.
  `batch.adopt` records the branch under the name it has then.
- A checkout that does not fit is refused with what is wrong (`this checkout is on <target> itself`, `this checkout does not contain the batch's base <commit>`).
  A batch that already has a worktree is not adopted again: `brief` from another checkout prints the brief and says where the batch lives.
- The configuration key `dispatch.bring` (default `false`; the owner's, like every key) makes `--bring` the default, for a board whose agents are always started that way.
  The engine then dispatches with it.
- A reviewer of such a batch may work in a checkout of its own as well: `brief V2` and `verdict V2` are accepted from any checkout of the repository whose HEAD is the commit under review, and the reviewer's probes are registered and run there.
  A debt review's own detached worktree is still made by the tool unless the caller already stands in a checkout at the reviewed commit.
- Runner templates gain three placeholders for platforms that make the checkout: `{repo}` (the main checkout of the batch's repository; with `dispatch.bring` the agent is started there, not in a worktree), `{ref}` (the ref the agent's checkout starts from: the target for a worker, `<remote>/<target>` with `deliver pr` (7.7.1), the branch of the batch it stands on for a stacked batch, the batch's branch for its reviewer, the reviewed commit for a debt review) and `{title}` (`B3 · worker w3`, with only the characters section 2.1 allows).
- `runner preset t3` writes the template `minions _t3-thread {repo} --provider {provider:claudeAgent} --model {model} --option {options} --worktree {ref} --title {title}`, with `dispatch.bring` on, no usage reader, an output reader that takes the reply from the JSON objects it prints, and `runner.<role>.session` set to `remote` for the roles it writes.
  `minions _t3-thread` is the runner's command that lasts as long as the agent: it reads the prompt from standard input and starts a thread in a new worktree with `t3 thread start <project> - <the flags it was given> --json` (the `-` makes T3 read the message from standard input, so the prompt and a reviewer's code are in no command line), prints `{"threadId", "runId", "status": "running"}` at once, so an agent a restart cuts off names its thread, and looks at the thread as the workflow waiter does (`--every`, 30 seconds by default) until it stops working; then it prints `{"threadId", "runId", "status", "reply", "error"}` from `t3 thread show` and exits 0 only when the thread `completed`.
  A board that took the preset while it ran `t3 thread start … --wait --json`, which printed the thread only when it ended, runs this template in its place.
  A T3 thread does not inherit the engine's environment, so its reviewer gets the review's code and the record's root in the prompt (7.6), and the thread finds `minions` on its own PATH.
  An exit code other than 0 is a failed attempt like any other, unless the output names a usage limit (11.3); the thread stays in T3 for the owner to look at.
- `runner preset t3-workflow` starts each agent as a step of a T3 workflow instead, so its thread stays off the owner's thread list: T3 groups it under its run on the Workflows page, where it opens, reads and takes messages like any other thread.
  The preset first asks the server whether workflows are on (`t3 workflow list`).
  When they are off it sets nothing and is refused with T3's sentence and the setting to turn on: Settings → Labs → Workflows, or `"workflowsEnabled": true` in `userdata/settings.json` of the server's T3 home.
  Otherwise it writes the workflow `minions-agent` to `minions-agent.ts` in the folder T3 loads workflows from (`$T3CODE_WORKFLOWS`, else `~/.t3/workflows` on the host of the server) and the same keys as the `t3` preset, with the template `minions _t3-workflow {repo} --provider {provider:claudeAgent} --model {model} --option {options} --ref {ref} --title {title} --key minions-{agent}` and the stop command `t3 workflow cancel {run} --reason "stopped by Minions"` (11.2).
  T3's command line only starts a run, so `minions _t3-workflow` is the runner's command that lasts as long as the agent: it reads the prompt from standard input, writes the workflow file again when it differs, starts the run with the key and the payload (the project, the prompt, the provider, the model, the options, the ref and the title) as `--input` JSON, prints `{"runId", "status"}` and looks at the run with `t3 workflow show` (after a quarter of a second, then twice as long each time, at most every 5 seconds) until it is `completed`, `paused`, `cancelled`, `stopped`, `skipped` or `failed`.
  It then prints `{"runId", "threadId", "status", "reply", "error"}`, the error being T3's detail, and exits 0 only on `completed`.
  A `paused` run (a failed step, which T3 would resume by itself) is cancelled first.
  A run T3 does not start, such as for a project that is not registered (`t3 project add <its folder>`), is printed with T3's answer and exits 1.
  The prompt and a reviewer's code are on the command line of `t3 workflow start` for as long as that call takes: T3 has no form that reads the payload from standard input.
  A spawn prompt is short (2.1), far under the size a command line holds.
  The key is the record's writer and the agent's number, so every attempt is a run of its own and no two records share one.
  With workflows off, `dispatch` without `--here` and every start of an agent by this runner are refused the same way and start nothing; the engine says why it could not dispatch, or asks the owner once as for any runner that cannot start.
  T3 removes no worktree when a run ends: the worker's checkout is adopted and removed as in this section.

### 7.5 Running checks and reporting

- `run <check> [--cmd "<command>" | --test "<name>"…] [--detach] [--not-covered "<text>"]` Runs the named check (or the given command under that name) through the system's shell (2.1) in the current checkout, after replacing `{dir}`, `{root}` and `{probes}`. In the checkout of an open batch whose target has changed a file that checkout changes too, one line follows the run's result: `B<n> <target> changed <files>, which this checkout changes too: merge <target> into your branch …`, the text of 8.1 `Catch up first`; it is printed only while the batch does not hold the target's tip, and it is no attempt.
  Environment: `MINIONS_DIR` (that checkout), `MINIONS_ROOT`, `MINIONS_PROBES` (`<root>/.minions/probes`); every other variable the check inherits from the command that runs it.
  The file the check is started from, under `local/runs/`, holds only those three variables, never the inherited environment with its tokens, and the tool creates it and its folder readable by their owner alone where the system has such a mode.
  An older version wrote the whole environment into these files and could leave one behind: every command that works on a record first removes each such file it finds under `local/runs/`.
  Records one `run` event: the commit (`HEAD`), `dirty` (uncommitted changes existed), exit code, seconds, the last 40 lines of output cut to 3000 characters.
  The full output goes to `local/runs/<R>.log`.
  Test outcomes: the check's command stays free; it may run the suite here, in a container, or fetch the results of a run made elsewhere.
  After the command ends, in the folder it ran in and before that folder is removed, the tool reads each test's outcome the way `checks.<name>.outcomes` names (4), and records every test with the run as `tests`: its name and `passed`, `failed` or `skipped`.
  The tool brings two readers, `junit` and `tap`, and uses neither unless the setting names it. A report that one of them reads is removed once its outcomes are read, so it is gone after the run; the record keeps only each test's name and outcome, not a failure's message or stack.
  The JUnit reader takes each `<testcase>`: one with `<failure>` or `<error>` failed, one with `<skipped>` was skipped, and one whose `status` or `result` attribute says so failed or was skipped; Surefire's `<flakyFailure>` and `<rerunFailure>` without a `<failure>` passed. A test's name is its `classname` and `name` joined by ` > `, or its `name` alone when the two are the same or there is no `classname`.
  The TAP reader takes each `ok` and `not ok` line, TAP 13 and 14; `# SKIP` and `# TODO` count as skipped. A subtest is named under its parent (`board > pin`), and the parent's own line is no test of its own.
  A project whose tool writes another report (TRX, CTRF, a JSON of its own) writes its own reader: `checks.<name>.outcomes command <command>`, a command that reads the report and prints one line per test, such as `failed board > pin`. It runs in the folder the check ran in, with the check's environment; any other line it prints is not read.
  A run records no outcomes, and one line that says why as `tests_note`, when no reader is set (`no test outcomes: check fast names no way to read them (checks.fast.outcomes)`), when the report is missing or older than the run, holds no test, or cannot be read, and when the reader's command fails or prints no line of a test. A run under `--cmd` and a probe's run read no outcomes. The exit code counts as before, whatever the outcomes say.
  `--test "<name>"`, given once for each test, runs only the named tests through the check's `checks.<name>.only` command (4): the names, each quoted for the shell the check runs in, take the place of `{tests}`. A check without that command refuses it, and so does a name that is not a configured check. The run is recorded under the check's name with `asked`, the tests it was asked for, and its outcomes are read the same way. It is not a run of the whole check: it meets no criterion that asks for the check and files no defect when it is red; it does settle a criterion that names those tests (6.3).
  An `exclusive` check waits for the machine-wide lock (a lock directory in the system temporary directory) and says while it waits.
  The command that runs the check waits for the lock and hands it to the process that runs the check's command, so the lock stays held while the check runs even when the command that started it is killed.
  If that process cannot take the lock over, the check does not run: it records red with the reason in its output.
  A check with `retries` reruns after red; red then green on one commit records `flaky: true` and files one defect card with the tag `flaky` for that check, unless one is open.
  A red result of a check that ran across a gap in the engine's rounds is not one: the check runs again (11.4).
  With `--cmd` the name must not be the name of a configured check: such a run is ad hoc, it is recorded and it satisfies no criterion.
  In a batch's worktree the tool removes the untracked files that its own check and probe runs made there (it compares the list before and after), so a run never leaves the worktree unfit for the next report.
  It never removes anything in a checkout the owner works in.
  A check of a batch runs in a folder of its own, not in the worker's checkout: a copy of the batch's commit with its changed files copied in, made for the run and removed when the run ends, even when it fails or is stopped. The check never writes into the worker's checkout, and what the worker wrote there stays as it is.
  Prints `R12 fast green · 41 s · abc1234` or `R12 fast RED (exit 1) · 41 s · abc1234`, then `asked for: <names>` for a run of chosen tests, then, when the check names a reader, the outcomes as `show` gives them, then the tail on red and `full output: minions log R12`. A check that its time limit cuts off runs once more. If that run is cut off too, the line reads `R12 fast not run: stopped at its time limit · 41 s · abc1234`.
  `--detach` starts the command in the background and returns at once; any later command notices the end and records `run.end`.
  A detached run whose process is gone without a result is recorded as `lost`.
  A detached run records the commit at its start and at its end; when they differ it proves nothing.
- `runs`: the runs still going and the last ten.
  `show R12` gives, after the command and where it ran, `tests: 41 passed · 2 failed · 3 skipped` and one line `  failed: <name>` for each failed test, or the run's `tests_note`; `--json` gives `asked`, every test with its outcome as `tests`, their `counts` and `tests_note`.
  `log <R|A> [--tail <n>] [--grep <pattern>] [--raw] [--all]`. For a run, the output ends with the same lines as `show` gives, each after `minions: `; `--json` adds `tests`, `counts` and `tests_note` to the lines. For a running agent whose T3 thread has run on past its first run, the log ends with that run: its ordinal, the thread's status and its newest words (11.2).
- `report <B> [-|--file <path>]` (the inbox when neither is given) with

```json
{ "cards": { "21": { "state": "done", "proof": "tests/board.test.js: 'pin survives Back'", "changelog": { "group": "fixed", "line": "A pin on the board stays after Back." } },
             "22": "done",
             "25": { "state": "stuck", "note": "needs a decision: which price the bundle shows, the list or the discount?" } },
  "landing_message": "Show the pin after Back\n\nThe board keeps a pinned card in place when you come back.",
  "commits": { "21": ["<commit>"], "22": ["<commit>", "<commit>"] },
  "not_covered": "what the proof does not show",
  "test_rewrites": [ { "test": "…", "file": "…", "old": "…", "new": "…" } ],
  "test_accounts": [ { "test": "…", "renamed": "…" }, { "test": "…", "gone": "<the part that retires or changes its criterion>" } ],
  "probe_twins": [ { "replaces": "P7", "cmd": "node {probes}/B3/<file>", "files": ["<path>"], "at": "<commit>", "why": "…" } ],
  "withdraw_twins": [ "P5" ],
  "found": [ { "title": "…", "plain": "<for the owner>", "why": "…", "kind": "defect", "area": "ui/board", "probe": "<command>", "refs": ["<system>:<key>"], "requirement": 12,
               "breaks": { "requirement": 12, "quote": "…" } },
             { "title": "…", "plain": "<for the owner>", "why": "…", "adds_to": 17, "beyond": true } ],
  "exhibits": [ { "card": 21, "path": "shots/pin.png", "caption": "the pin after Back" } ],
  "notes": { "ui/board": "3 to 5 lines for the next worker in this area" } }
```

  Short form: `report <B> --done all [--note "…"]`.
  `landing_message` is the message of the commit that lands the batch (7.7, step 3), written by the repository's own rules as a pull request's title and description would be; it is one string, and the latest report that gives one is used.
  `commits` says which card each commit of the batch's branch serves, any card of the board, also one reported stuck, waiting or left out; a commit named must be on the branch since the batch started, and one named for no card serves every card the report gives as done. The tool records it on the report and keeps an earlier report's attribution of a commit this one does not name, so it learns which commit serves which card from its record, never from a commit message (work a card left on the branch, work another batch brought, a mixed revert, the requirements a landing reaches). A commit message that starts with a card number, or carries the trailers of a landing, is still read for batches that reported before the record kept `commits`.
  `not_covered` says what the worker's proof does not show; the tool keeps it with the batch's last report.
  The reviewer's brief lists it under `What the tool saw` as `Not covered, as the worker said: <text>` (8.2) for each batch its review covers; nothing else reads it, and it blocks nothing.
  `run --not-covered "<text>"` keeps the same kind of text on the run's record (3.4).
  A report is taken only from where the batch lives: any folder of the checkout that is its worktree, whether the tool made it or the batch adopted it.
  A batch opened with `--here` is reported from its place, the target checkout, or the record's folder when that is a plain folder.
  From anywhere else `report` is refused, `--root` or not, with where the batch lives (`B3 lives in <worktree>, on branch <branch>: its report is taken only from there`), and nothing is recorded.
  The tool: refuses when the worktree has uncommitted changes (`try:` names them); refuses when `test_rewrites` is not a list of objects that each hold `test`, `file`, `old` and `new` as one string; reads a merging batch's tests from its diff (a test file's declarations by name, a named test by its name in the test files it changed) and refuses: a test the branch adds that stands on no [run] criterion its done cards serve (the criteria of the requirements they stand under, the criterion a defect breaks, and their own), with the move to take it out and file it as an idea (a `found` entry with `test` is filed as an idea and names nothing it breaks); a test it adds, unless a criterion its cards serve names it exactly (`[run] test: <name>`), when its cards serve several such criteria and the card's `tests` (`["<test>"]` for its one criterion, or `{"<card>.<n>": ["<test>"]}`) does not say which; a [run] criterion of a requirement a card brings into force (it builds it, cutting is finished, and every other card cut from it is done or lands with it) that names no test; a named test its branch takes out that `test_accounts` does not name, or names as renamed to a name no file holds, or as gone while no change the batch builds retires or changes its criterion; the tests placed are named on their criteria when the criterion's check reads each test's outcome, and a renamed test follows on its criterion in the landing's write; a named test of a requirement the batch does not serve that its branch edits sends the batch to a review before it lands; refuses a `probe_twins` entry that is not well formed or whose twin is not red at its `at` and green on the tip (6.4; under a tag that `twins.unproven` lists, the red run is not made and the twin is recorded as not proven); refuses a `withdraw_twins` that is not a list of probe labels, or names a probe the batch holds no twin of, names one twice, or names one that this report also replaces under `probe_twins` (6.4); refuses when `found` is not a list or one of its entries is not well formed: each is an object with a `title` and a `plain` line (6.1); `why`, `plain`, `area` and `probe` are one string each; `class`, `kind` and `difficulty` are values a card takes (6.1); `tags` is one string, read as one tag, or a list of strings; each line of `criteria` is a string; `refs` (or `ref`) is one reference or a list of them, each `<system>:<key>` (6.7); `from` and `related` name cards, as one string or a list (the entry comes from the batch already, so `from` takes no other label), and every card they name exists; `doc` is one string of markdown of at most 20 000 characters; `requirement` names a card that is a requirement; `adds_to` names a card that exists, is not dropped, is not landed, declared done or delivered (its work is finished and nobody works it again, so the entry is a card of its own) and is not a card of this batch, and goes with no `probe` (a defect one command shows is a card of its own); each entry names and quotes what it breaks, or carries `"beyond": true`, as a finding of a verdict does (7.6); refuses when a `found` entry carries a tag that does not exist (6.5); refuses a `stuck` card whose note is missing or holds fewer than three words, since that note becomes the question to the lead; refuses a card's `changelog` that is not `{group, line}` (or `"<group>: <line>"`, or null for none) with a group of the changelog (7.2) and a line with words, or that would change a line that went out with a version; refuses a merging batch whose commits, from where it parted from the target to its tip, change `CHANGELOG.md`, unless its tip holds the file as the target holds it now (it took the target's file back) or a `release` was written in its checkout: `B3 edits CHANGELOG.md, and a batch does not: a card's line for the changelog goes on the card, in the report ("changelog": {"group": "fixed", "line": "…"}), and the release writes CHANGELOG.md once from the cards it carries; nothing is recorded`, with `do: take the change to CHANGELOG.md out of <branch> (git checkout <target> -- CHANGELOG.md, then commit), put the line on the card in the report, report again`.
  It also refuses a report that leaves out an answer to a change of criteria, title or why that sent the batch back (6.3): a changed criteria list is answered with `criteria`, a changed title or why with `wording`, each saying how the work meets it now.
  A refused report records nothing.
  A card's `changelog` replaces its line; a report that gives none keeps the line it has.
  Then it records the report; adds each `found` entry with `adds_to` to that card instead of filing one (`added to 17: <title>`; `show 17` gives `added by a finding of B3 (w3): <title>: <why>`, the brief of a worker or a reviewer of card 17 gives `added by a finding of B3: <title>: <why>` under its head line, the board state carries it in the card's `findings` and the page's card shows it under `Added by findings`); files every other `found` entry as a card `from` this batch (with its probe, when given and red), with the `area` it names and no area when it names none, never the area of the batch's cards, and cut from the requirement it names (`from_cards`, 6.1), so the requirement is not delivered while the finding is open; copies each exhibit; stores each note (a note replaces the older note of that area; at most 600 characters: a longer note is refused and nothing is recorded); returns missing cards to Ready with their note, and turns each `stuck` note into a question `--to lead` that blocks that card.
  A `stuck` card stays in its batch (a defect reported with `"reproduced": false` goes back to Ready instead, to wait for a probe that shows its fault, unless no card of the batch is done and the batch holds committed work of its own: then every stuck card stays in the batch, so that the work is not dropped), and the batch waits for the answer with its branch, its checkout and the work of its other cards: the report records a `batch.fail` of kind `question` (no attempt, not counted as a return), prints `card 12 waits in B3 on a question to the lead; after the answer a worker continues it in <worktree>, on branch <branch>` and `B3 waits for the answer, with its branch and checkout; nothing lands before the next report. Your part is done.`, and stops there: no probe runs and nothing lands.
  While a question holds a card of it, the batch gives up its `wip` slot, so other ready cards start meanwhile; while every card of it still open waits on an answer, it gives up its area too, and holds the area again as soon as one of those answers comes in; it is not stale, `next` shows `B3 waits: card 12 waits on the answer to Q4; its worker continues in the same checkout after the answer`, and the engine starts no worker on it.
  After the answer the engine starts a worker in the same batch, at no attempt, as for a batch that came back, once a `wip` slot is free and before any new card is dispatched; its brief shows, under `What came back`, each question on its cards since the stop with its answer, and the commits made before the stop under `Already done here`.
  A stuck card whose question in this batch is answered, and which a later report stops again with `"reproduced": false`, is not asked about again, so a card nobody can reproduce does not raise a lead and a worker round after round: no question is written, the card goes back to Ready to wait for a probe that shows its fault (`card 12 back in Ready, still unreproduced after the answer to Q4: it waits there for a probe that shows its fault, and B3's committed work goes on without it`), and the batch's committed work lands with the card still open: its commits are not sent back as the work of a card that left, the review the card's class requires still applies, and a batch left with no other card goes on to its checks and its landing instead of ending. Until that batch has landed, been cancelled or been reverted, no new batch takes the card: a dispatch of it is refused with `card 12 is blocked by B3, which lands its work with the card back in Ready`.
  A `waiting` card waits for a card its record names as still open (the lead names it with `edit <card> --after <card>`): no question is written, and the card goes back to Ready to wait for that card (`card 12 back in Ready, waits for card 9, and B3's committed work goes on without it`); its commits are not sent back as the work of a card that left, and the batch lands with it the way the work of a card ruled to land does above. A card reported `waiting` that names no open card is refused with `it waits for no card`, and nothing is recorded.
  A card the owner takes out of the batch (`cancel`) still goes back to Ready.
  A report that leaves the batch with no card ends the batch as `cancel` would, so its area and its slot are free, unless it holds committed work of a card ruled to land as above.
  Then:
  - runs every probe of the batch's cards in the worktree, except one this report replaces (6.4); a probe that still fails sends the batch back: `B3 back to you: P4 still fails` and the tail;
  - when a review before landing is required and none has passed: `B3 reported: waits for a review. Your part is done.` The console sees the review among its moves; the worker is not told how to open one;
  - otherwise, when the engine lands (`land.auto` on, `deliver` local, the engine on and driven by a server or the hub on this machine): `B3 reported: the engine lands it with the other batches that are ready. Your part is done.`, or, while a question holds one of its cards, `B3 reported: card 21 is held by Q4; the engine lands it after the answer. Your part is done.`.
    The report waits for no landing; the engine lands the batch (7.7, Landing together);
  - otherwise, when `land.auto` is on, lands (7.7) and prints the result;
  - otherwise `B3 reported: ready to land (minions land B3)`.

### 7.6 Reviews

`review <B> [--reviewer <name>] [--model "<text>"]` reviews one batch before it lands.
A batch of a repository with no checkout here (7.4) is refused, also when its review is open already (`no checkout of <name> here: B2 cannot be reviewed on this machine`, with the move `repo add <name> <its folder>`), and `next` offers that move instead of the review.
`review --debt [--area <a>] [--repo <name>] …` reviews the debt: the batches that landed since the last debt review of that repository (and area) and still need a review (6.6), and the cards outside them that wait for a look (6.6).
It opens for those cards alone too, and its first line counts them after the batches: `V2 open: the debt of 1 batch (3 cards, 120 lines) and 2 cards outside them that wait for a look`.
The look counts for the work as it was finished when the review opened: a card finished again after that waits for the next one.

- The reviewer's name must differ from the worker of every batch in scope, and from whoever finished a card that a debt review takes outside its batches.
  Default `r<no>`.
  `review` is refused when the call comes from the worktree of a batch in scope, or from a caller that is the worker of one: a worker does not open the review of its own work, by batch or by debt.
- Batch scope: `from` the batch base, `to` the reported tip, in the batch worktree.
  A second or later review of the same batch starts where the previous one ended: `from` is the tip the previous review judged, or the tip that passed on probes alone (below).
  After `changes` it is a **delta round**; after an `approve` or a pass on probes it is a full review of the new commits (below).
- When the batch has merged the target since `from` (the move a conflict asks for), the scope leaves out what the target brought, so the reviewer judges only this batch's change.
  When `from` is the base, it becomes the target commit the batch merged last.
  Otherwise the tool lets git merge that target commit into `from`, keeps the conflicted files with their markers, and records that merge as `from`, kept under the ref `refs/keep/<16 hex digits>` until the batch lands or is cancelled: the diff then shows how the worker resolved the conflict and what it committed after.
  The brief says which target commit the scope leaves out.
  A reported tip that the target already contains (a batch worked in place commits on the target itself) merged nothing in: its scope stays as it is.
- Debt scope: `from` the `to` of the last debt review (else the commit the first batch started from), `to` the target's tip (with `deliver pr` the fetched `<remote>/<target>`, 7.7.1).
  The tool creates a detached worktree at `to` for the reviewer and removes it after the verdict.
- Only a review that did not approve spends a round: an open one and one that asked for changes.
  A review beyond `rounds` spent rounds on one batch is refused: `B3 has had 2 rounds: hand it to another worker (minions takeover B3 …) or ask the owner`.
  A review of new commits after a pass on probes (below) is not refused for it.
  A review's number of round is the rounds spent before it, plus one.
- Prints a spawn prompt in the same form as `dispatch`, with a one-time code of twelve characters: `… run: minions brief V2 --code k3f9qa7m2x1d. …`.
  The record keeps only a hash of the code, salted with the review's id.
  The brief prints the verdict command with the code, and `verdict` is refused without it.
  A worker shares the worktree and can read the record; the code is what keeps it from handing in the verdict on its own work.
- The engine hands the code to the process that starts the reviewer, never to a file of the record: the agent's file under `local/agents/` holds the prompt with a stand-in where the code goes, and that process puts the code in when it starts the agent.
  It also passes it in the environment variable `MINIONS_REVIEW_CODE`, which `brief` and `verdict` read when no `--code` is given.
  With the default `runner.reviewer.session` (`local`) the prompt carries neither `--code` nor `--root`: the code then appears in no file of the record, in no stored command line and in no log.
  The engine makes a new code only when it starts a reviewer process, and it never replaces the code of a review that was opened by hand.
- The code keeps a worker from handing in the verdict on its own work in the ordinary course.
  It is not a defence against sabotage: agents and the owner are one user of the machine, and a worker that plants code to read a reviewer's environment, the process list or a shared temporary directory can get it.
  The tool keeps the code out of the record's files and out of the commands it runs itself, and goes no further.
- With `runner.reviewer.session` set to `remote` the reviewer runs in another program's session and gets none of the engine's environment.
  The prompt then carries the code and, when the record's path holds only the characters 2.1 allows in a prompt, the record's root: `You are a Minions reviewer. Run: minions brief V2 --code k3f9qa7m2x1d --root /home/me/repo. …`, and the brief prints the verdict command with both.
  When the path holds another character (a space, an apostrophe) the prompt carries no `--root`: a reviewer whose record is the main checkout of the repository it starts in finds it from its checkout, and any other gets `--record <id>` (11).
  A remote prompt carries the code: the platform that runs the session keeps that prompt, and a template that hands the prompt on standard input (11.1, as `runner preset t3` does) keeps the code out of every command line too.
  The code is still in no file of the record.
- With the engine on and no reviewer runner, a review the policy needs is not opened by the engine: it stays among the console's moves.

`verdict <V> [-|--file <path>]` (the inbox when neither is given) with

```json
{ "findings": [ { "title": "Back loses the pin", "plain": "Going back to a part shows another part as chosen, so you work on the wrong one without noticing.",
                  "why": "a user who goes back sees the wrong part selected",
                  "where": "src/board/history.js:88", "blocks": true,
                  "probe": "node {probes}/V2-k3f9a0qz/back-pin.mjs", "about": 21, "kind": "defect", "difficulty": "hard",
                  "breaks": { "card": 21, "quote": "going back keeps the part that was chosen" } } ],
  "covered": "what was read and probed", "not_covered": "what was not looked at", "drift": [] }
```

Every finding with a title carries `plain` (6.1): any finding can become a card.
A verdict with a finding without one is refused before any probe runs, and records nothing.
A finding's `difficulty`, when given, is one a card takes (`mechanical`, `ordinary`, `hard` or `hardest`); another value is refused the same way.

Every finding names what it breaks and quotes it, or says it breaks nothing written; a `found` entry of a report the same (7.5):
- `"breaks": {"card": <n>, "quote": "…"}`: a criterion of an accepted card; `"criterion": <k>` names which one, and without it the tool finds the criterion that holds the quote.
- `"breaks": {"requirement": <n>, "quote": "…"}`: a requirement that is not dropped; the quote is in its title, its line for the owner, a criterion or its document.
- `"breaks": {"owner": "D<n>" or "Q<n>", "quote": "…"}`: the owner's words in a decision that rests on them (its words or its rule), or in his answer to a question.
- `"beyond": true`: it breaks nothing written.
- `"argues": {…}`, in the same three forms as `breaks`, in its place: it says what is written there is wrong.

A finding that falls under a pruning in force names it, `"pruned": "X<n>"`; it still names what it breaks or that it is beyond. It is closed there and counted (`prune.knock`), no card is filed, its probe is not run, and the answer says `"<title>" falls under X1 (<what is out>): closed there, no card and no question · X1 knocked on 3 times`. One that names a pruning that is not there or not in force, or that also `blocks` or adds to a card other than a proposal, is refused and nothing is recorded.
A finding that is `beyond` or `argues` and names no pruning is closed the same way under the nearest pruning in force over the branch its proposal would hang on (6.2), or over the proposal it comes back to. A finding that names what it breaks and no pruning is never closed by itself: the tool cannot tell whether a defect falls under a pruning's words.
A finding that is `beyond` or `argues` may carry `"stops": <n>`: the card the owner ordered that cannot be finished without deciding it; the card is accepted, not a requirement, not dropped and not finished.
A finding that `breaks` something carries no `stops`.
Such a finding is a proposed requirement under its branch, no work and no question by itself (6.2); the answer says `31 proposed as a requirement under requirement 12 (2 proposals there): no work and no question by itself`, or `<title>: it came back, added to proposal 31 (2 times)`, and `proposal 31 goes to the owner, since it came back 3 times` when it reaches him.
`show` gives `argues with requirement 12: "…"` and `proposal: …`, and `--json` gives `argues` and `proposal` (`times`, `asks`).

The quote is compared without case, runs of white space, curly quotes or a leading or trailing ellipsis, and holds at least three words unless it is the whole of what it quotes.
A finding that does neither, gives both, names something that is not there or quotes words that are not in it is refused before any probe runs, and records nothing; the refusal says what to add (`finding 1 ("…"): it names nothing it breaks; quote what it breaks: …`).
The card filed for it carries the quote (`show` gives `breaks criterion 1 of card 21: "<quote>"`, `breaks requirement 12: "…"`, `breaks the owner's words in D5: "…"`, or `beyond: it breaks nothing written`; `--json` gives `breaks` or `beyond: true`), and so does a finding added to a card (`added by a finding of V2 (r2): <title> · breaks …`).

A finding may add to a card that exists (`adds_to`) instead of filing one, as a `found` entry of a report does (7.5): the card exists, is not dropped, is not landed, declared done or delivered, is not in the scope of the review, and the finding carries no `probe` and does not have `blocks: true`.
Otherwise the verdict is refused before any probe runs, and records nothing.
The finding is recorded on that card (`added to 17: <title>`; `show 17` gives `added by a finding of V2 (r2): <title>: <why> · where: <where>`), no card is filed for it, and `show V2` lists it with `→ added to card 17`.

The reviewer does not choose a verdict word.
The tool computes it:

1. For each finding with `blocks: true` and a probe, the tool registers the probe (6.4) in the review worktree.
   A failing probe confirms the finding, unless the finding is beyond what is written or argues with it: such a finding is a proposed requirement and blocks nothing, with or without a probe (6.2).
   A passing probe turns it into an ordinary finding and the answer says so.
2. A finding with `blocks: true` and no probe is confirmed only when the scope is one batch that holds a critical card or replaces a probe of its own card (6.4).
   Elsewhere it becomes an ordinary finding and the answer says so.
3. Batch scope: confirmed findings → verdict `changes`: the batch goes back to its worker, the probes attach to the card in `about` (the first card of the batch when none is named), and the worker's brief lists the findings.
   No confirmed finding → `approve`: the answer starts `V2 approve: B3`, and the batch lands if `land.auto` is on.
   When the landing is refused, the verdict still stands and exits 0: the answer says why, as `report` does (`B3 approved, not landed: …`, then `next: …`).
4. Debt scope: verdict `findings`.
   Nothing goes back.
   The covered batches leave the debt.
5. Every finding that is not a confirmed blocker of a batch and adds to no card becomes a card (under `closed` intake it waits in `ideas`, 6.2).
   A finding that is not confirmed goes into Ready by itself only when it names what it breaks and its probe fails now (6.2); otherwise it waits in `ideas` for the lead (8.4), and a rule of the owner's that accepts it (`--accepts`) or the `open` intake still lets it in.
   A finding that is `beyond` or `argues` is filed as a proposed requirement instead (6.2).
   A finding may carry its own `done` lines (criteria); one that carries neither such a line nor a probe gets the criterion `[see] resolved: <the finding's title>`, so the card is shaped and can be worked without anyone shaping it first.
   The same holds for the `found` entries of a worker's report.
   The card is filed like this: `kind` as given (`defect` by default, `idea` for suggestions), `difficulty` as given (`ordinary` by default), `from` this review, `caused_by` the card in `about`, in that card's area, so that it is batched with its neighbours and collisions are checked.
   A `found` entry of a report that names no area is filed with none (7.5).
   A confirmed blocking finding of a debt review becomes a defect card with the tag `blocker`, at the top of Ready, carrying its probe and the release tags of the card it is about, so the engine takes it with that release.
   `about` names a card in the review's scope; a finding that names a card outside it is filed as charged to none.
   A blocker that 6.2 does not let in (the intake is closed, or it is charged to a card that was itself let in as a defect) waits in `ideas`, first in what waits on the owner, marked as holding the release.
6. With `review.clears` on, the brief lists under `What the tool saw` every change to what protects in the review's range that is not cleared (9), with its label: for a batch review, what the batch changes from its base to the reported tip, leaving out what the target brought, and its conflict markers when they sent it back, and the new sentences of README.md (the product description) and the standing checks its report registered for cards the batch does not carry; for a debt review, the flags of every landed batch of its repository (and area) and every retired probe of its cards, except those cleared and those a doubt still holds.
   The list is kept on the review when it opens.
   A debt review may open for that list alone, when no batch is in the debt.
   The verdict judges each under `flags`: `{"flag": "B3", "clear": "<why the change is right>"}` or `{"flag": "B3", "doubt": "<one plain line for the owner>"}`.
   A verdict that leaves one unjudged, names one not listed, judges one twice, gives both or neither, or has a doubt that does not stand as plain text (6.1) is refused before any probe runs, and records nothing.
   A cleared flag leaves the count of `health` and is listed there as looked at by that reviewer in that review, with its reason (`B3 looked at: r2 cleared it in V2, said: …`); a batch review's clearance holds only when the batch lands from the tip it judged, and clearing conflict markers lets the next landing take them as they are.
   Each doubt opens a lead call `doubt` (8.4): the lead asks the owner one question in the five parts, whether to keep the change or file the card that restores what protected, and closes the call with `minions lead <L> --asked <Q> --note "…"`, nothing else.
   The flag stays open until he answers; his answer settles it (`B3 looked at: the owner answered Q4: …`).
   When his answer to a doubt about a change in place to a standing probe picks no act of its options, the change is kept: it is marked fine as his `fine` marks it, and the probe's text is registered. Picking the act that restores what protected files the card that puts the recorded text back.
   His `fine` on a doubted flag settles it too: it closes the doubt's lead call if it is still open, and answers the question the call asked, if he has not answered it, with `the owner said the change is fine`, so it leaves his list.
   The answer ends `· cleared B3` and `· doubts P2 to the lead (L5)`; `show V2` says what became of each (`protection B3: cleared, said: …`).
   With `review.clears` off, nothing of this happens, and a review opened while it was off lists nothing.
7. Each entry of `drift` goes to the lead, not to the owner.
   The reviewer writes it as a question the owner could be asked, an object: `{"question": "…?", "context": "…", "options": ["<choice> => <what it leads to>", …], "recommend": <n>, "because": "…"}` with `"meanwhile": <n>` (the option things stay with) or `"nothing_waits": true`.
   An entry holds no card.
   Each part is written for him (6.1): a verdict with an entry that lacks a part, or has one that does not stand, is refused before any probe runs, and records nothing; the refusal names the entry and the part.
   The verdict keeps the entries on the review and opens one lead call `drift` for each (8.4); its answer ends `· <k> drift entries to the lead (L1 L2)`.
   It asks the owner nothing.
   The lead closes such a call with `minions lead <L> --note "<why>"` and exactly one of `--left` (the tool records the ruling `Drift seen by <V>, left as it is: <question> Why: <note>` with scope `once`), `--card <n>` (the card filed for the fix) or `--asked <Q>` (the question to the owner the lead asked); without one of them it is refused.
   `show <V>` prints each entry with what became of it: `drift: <question> → waits for the lead (L1)`, `→ left as it is (D5, L1): <note>`, `→ filed as card 12 (L1): <note>`, or `→ asked the owner as Q3, not answered yet (L1): <note>` (`answered: <answer>` once he has).
   A question asked this way names the review in `show` and `list questions`.
8. `[see]` criteria of the cards in scope are satisfied, except on cards that a confirmed blocking finding is about.
   Such a card's `[see]` criteria are satisfied when the batch lands after every confirmed finding about it had a probe and those probes pass, or after a delta round with no confirmed finding.
   After a debt review, they are satisfied when the blocker card filed for that finding is done.

After `changes`, the worker fixes and reports again (7.5).
When every confirmed finding had a probe and every probe passes, the batch needs no further review: it passes on its probes at the tip of the first report after the verdict that its probes did not send back.
A confirmed finding without a probe needs a delta round.
A batch that replaces a probe (6.4) passes only while a reviewer has approved that replacement as it stands: otherwise it waits for a review of the replacement and of every commit since the last review, also on a batch that has spent its `rounds`.

A pass on probes, like an `approve` below, covers that tip and nothing after it.
When the batch comes back after it (a red landing, a conflict) and its worker reports again with new commits, it waits for a full review of the commits since that tip, also on a batch that has spent its `rounds`.
The brief says `V1 asked for changes, every confirmed finding had a probe, and the batch passed them at <commit>; it came back and its worker committed again. Judge the commits since <commit> in full: anything in them may block.` A report again on the same tip keeps the pass.

An `approve` covers the tip it judged, and nothing after it.
When the batch comes back after an approval (a red landing, a conflict) and its worker reports again with new commits, the approval no longer holds: the batch waits for a review of those commits before it lands.
That review spends no round, so a batch that keeps coming back for conflicts while the target moves is never stuck behind `rounds`.
It is not a delta round either, since no finding is open: its brief says `V2 approved this batch at <commit>; it came back and its worker committed again. Judge the commits since <commit> in full: anything in them may block.` and keeps rules 1 to 5 (8.2).
A report again on the same tip keeps the approval.

### 7.7 Landing

`land <B> [--commit <commit>]`; `land --here <cards> [--since <commit>]`; `revert <B> --why "…" [--commit <commit>] [--message "<the revert commit's message>"]`; `revert <B> --closed --why "…"`; `pr <B> <address>`; `pr <B> --closed --why "…"`.

A batch that has a worktree lands in that worktree, so the target is never touched by work that has not passed:

1. Refused when the batch is not reported, or a required review has not passed on the reported tip (7.6); the refusal names the move.
2. Takes the landing lock of the repository: a lock directory `minions-land.lock` in its common git directory, so loops that share a repository land one at a time.
   Then, for a batch that a card left for another batch (3.3), and for a card that the batch never held and no batch left: when its reported tip carries a commit of such a card that the target does not hold and no later commit of the branch reverts (a commit, not a merge, whose subject starts with the card's number), the batch goes back to its worker at once, before any merge or check: `batch.fail` of kind `left`, `B3 back to you: card 12 went to B4, and its work is still on this branch: abc1234 12: <subject>; take it out (git revert --no-edit abc1234), commit, report again; main was not touched`, and for a card never in the batch `card 12 is not in this batch, and its work is still on this branch: …`. A commit of the batch this one stands on (7.7.1) is part of its base, not of its work, and is never taken out.
   The card's work lands with the batch that carries the card now, never twice.
3. In the batch's worktree: refused, with nothing recorded, while it holds uncommitted changes (a tracked file changed, or a file git neither tracks nor ignores), since they would be checked with the work and lost with the worktree: `B3 not landed: its worktree <folder> has uncommitted changes in <files>, and the landing is checked there on a clean tree`.
   Then it checks out the target's tip detached and joins the batch's reported tip to it (the commit its last report recorded, not whatever the branch holds now) the way `land.join` says (4): `merge` with `git merge --no-ff` and the message the last report gave as `landing_message`, else git's own `Merge branch '<branch>'` (with ` into <target>` unless the target is `main` or `master`); `squash` with one commit of that message that holds the batch's change; `ff` with the reported tip itself when it stands on the target's tip, else with the batch's commits rebased onto it.
   No landing message carries a trailer, a label, the loop or a card number: the record keeps which commit serves which card (the report's `commits`, 7.3) and, for `ff`, maps each rebased commit to the one it came from by its patch.
   The result is the commit `M`; the target's branch has not moved.
   On a conflict the merge is abandoned, the worktree goes back to the batch's branch, a `batch.fail` of kind `conflict` names the files and the target's tip, and the answer is `B3 back to you: conflict with <target> in <files>: merge <target> into your branch, resolve, commit, report again`.
   When `M` changes `CHANGELOG.md` against the target's tip and no `release` was written in the batch's checkout (7.2), it goes back with kind `changelog`, before any check runs: `B3 back to you: B3 edits CHANGELOG.md, and a batch does not: …; <target> was not touched`, and a second line says how to take the change out.
   When `M` adds lines that `git diff --check` calls leftover conflict markers, it goes back the same way with kind `markers`, before any check runs.
   A `<<<<<<<` or `>>>>>>>` line always counts; a `=======` line counts only between the two, so a title underlined with seven `=` signs is not a marker: `B3 back to you: conflict markers in <file:line, …>: resolve them, commit, report again; <target> was not touched`, and a second line says that when the markers are meant to be there (a test fixture of a merge tool, a document that shows a whole conflict), the owner decides: `minions fine B3 --words "…"` lets them land.
   While the batch waits that way, its markers count as a protection change (9), the engine starts no worker for it (11.1), and it is one of the things that wait on the owner: in the `on the owner` line of `next`, in `owner` and on the page among what waits on him.
   When the markers are leftovers, `takeover` sends the batch to a fresh worker, whose brief says which markers to remove.
   Once the owner has cleared them, the next landing takes markers in the files he cleared as they are and records them among the landing's protection changes as `conflict markers the owner cleared: <file:line, …>`, which needs no second `fine`; markers in any other file still send the batch back.
4. Runs there, on `M`, every check set to run before a landing (`checks.<name>.when landing`, in the order the board was given them; the first red one ends it), the probes of the batch's own cards, the twins it brings, and the standing probes when they run before every landing (`probes.when landing`), and records the runs.
   The tree is clean by construction, so what they prove is exact.
   These runs are recorded with `where: landing` and count as proof only once the batch has landed at that commit.
   Any red: the worktree goes back to the batch's branch (what the check changed in tracked files is discarded), a `batch.fail` of kind `red` (the check), `probe` (a probe of the batch's own cards) or `guard` (a standing probe) is recorded, and the answer carries the tail.
   Nothing has to be undone on the target.
   A check, or a standing probe, that its time limit stops twice reads **not run**, which is neither green nor red: nothing is charged to the batch and nothing is recorded as a failure.
   The batch is not landed and not sent back: main is not touched, no attempt is used, and the batch waits, shown as waiting with the reason (`B3 waits: fast not run, stopped at its time limit twice; main was not touched; the check runs again at the next landing`), until a landing runs the check again.
   A gate that reads not run records nothing and files nothing, and runs the check again at its next pass (Gates on an interval).

   When a landing check or a standing probe is red on `M` and the batch's reported tip is not already in the target, the tool runs each such red check once more, on the target's own tip, recorded with `where: target`; each is tried there as it is met, before the next check runs on `M`.
   Green there: the batch broke it, and it goes back as above.
   Red there too, or unable to run there (git cannot check the tip out, or the check cannot start: its setup fails, not its assertion): the target is broken by itself, and the batch is charged nothing for it.
   No `batch.fail` of kind `red` or `guard` is recorded for it, so it uses no attempt.
   The tool files a defect card `from` that red run (the intake lets it into Ready, 6.2), or takes the open defect filed for that check before, records a `batch.fail` of kind `known` that names the check (`check` or `probe`), the card and the target's tip, and goes on: the batch lands when every other check is green, and the answer adds `B3 not charged for fast: it is red on main by itself too (R12); filed 40 …; it holds no landing until it is green on main again` (`card 40 fixes it already` when the defect was there).
   When that red run lists the outcome of each test, each failed test that a requirement's or card's `[run]` criterion names gets a card of its own instead, behind every criterion that names it, and the check gets its own card only for a failed test nobody names, which it lists, or when no failed test is listed at all (6.1, One card per red or gone test); the known card is then the check's own, else the first test's card, and a test whose card is still open files nothing (`cards 41 42 hold tests of it already`).
   From then on the check is **known and being fixed**: at every landing in that repository it still runs, but its red charges nobody and is not run again on the target, and the landing line says so (`fast red, known (R14)`, then `not charged, known red on main and being fixed: fast (card 40 fixes it)`).
   It holds no landing, and a batch that waits for the engine with that check red at its reported tip counts as green there (Landing together, below); `next` shows it (`known red, being fixed, holding no landing: fast (card 40 fixes it) on main`), `board --json` lists it under `known`, and every worker's, visitor's and reviewer's brief names it under `Red on the target, known and being fixed` (8.1, 8.2), so what it fails on the target is not charged to them.
   Known does not mean blind: when the red run names its failing tests (lines such as `not ok …`, `✖ …`, `FAIL …`, `--- FAIL: …`, `FAILED …`; timings, numbering and paths left out), a failing test that the target's own last red run of that check does not name is the batch's: the target's tip is run once more when that run was not on it (`where: target`), and a failure that is still not there charges the batch as any red would (`landing check fast RED (R15): it is known red on main, but fails more here than on main (R14): not ok saves the board`).
   When either run names no failing test, nothing tells the two apart, and the red charges nobody as above.
   The one exception is the batch that carries the card that fixes it: for that batch the check guards as any other, and its brief leaves it out of that section; but when every failure left in its run fails on the target too and none is one the defect was filed for, the target took it from elsewhere since, and the batch lands, its answer saying so (`not charged for what still fails in fast: it fails on main too (R16) and is not what card 40 fixes: not ok …`); the check stays red on the target, and the next landing that meets it files it anew.
   A check an interval gate found red and filed (Gates on an interval, below) is known the same way, and a check known at a landing is known to the gates too, so neither files it twice.
   A known check guards again as soon as it is green on the target: a green run of it on the target (where `target`) or at a landing that landed, or when its card has landed, is done, dropped or put away.
   A record made before this kept such a fact as a `batch.fail` of kind `waits` for the landing check; it reads as `known` for that check.
5. Green: the target moves to `M`.
   Where the target's branch is checked out, by `git merge --ff-only M` in that checkout; that leaves the owner's uncommitted work alone and fails only when it overlaps the landing.
   Then the batch stays reported with kind `busy`, `M` is kept under the ref `refs/keep/<16 hex digits>`, the worktree goes back to the batch's branch, `land` exits 1, and the next `land` repeats only this step when the target has not moved.
   Where the branch is checked out nowhere, the tool moves it.
6. Records `batch.land` with `M`, the changed-line count and the protection changes (9).
   Removes the worktree and the branch.
   When the branch holds commits made after the report, they did not land: the landing merges the reported tip only, and the tool removes the worktree and the branch anyway. It keeps the commits made after the report under one ref of the record, which points at the newest of them (`refs/keep/<16 hex digits>`), and the answer names it (`removed the worktree and the branch <branch>; 1 commit on <branch> came after the report and did not land, and is kept under refs/keep/<16 hex digits>`). The same holds when the landing is recorded after a stop (below).
   A landing that ran nothing in the worktree (a busy landing finished, one recorded after a stop, one found in a pull request's target on the tree that was checked) can meet uncommitted changes there: the worktree and the branch stay, and the answer says so (`uncommitted changes in <worktree> did not land (<files>); the branch and the worktree stay`).
   Prints `B3 landed at abc1234 · fast green in 41 s (R14) · probes 63/63 · cards 21 22 done, 25 back in Ready`.
   Then, when `deliver` is local, every other reported batch of that repository that the new tip puts in conflict goes back at once, not at its own landing, whether it waits for its turn, for a review or for its check.
   The tool merges the new tip with each batch's reported tip in memory (`git merge-tree`), so no checkout is touched, its uncommitted changes and its branch included; a batch that changes the same files without a conflict stays reported, since its own landing merges clean.
   Each one in conflict records a `batch.fail` of kind `conflict` naming the files and the new tip, the same failure a landing conflict records, so it is no attempt and its brief says to merge the target; the answer adds `B4 back to its worker: B3 put it in conflict with <target> in <files> while it waited to land: merge <target> into its branch, resolve, commit, report again`.
   Left alone: a batch held by a question, standing on another open batch, left without the batch it stands on, worked in place, on another machine, busy, or itself being landed.
7. When the debt is now over a threshold, or a card has waited for a look longer than `checkpoint.look`, adds `debt 16 cards, 2300 lines: review due (minions review --debt)`.

A stop at any point leaves the target either before the landing, or at `M` with green runs recorded.
Before the target moves, the tool records `batch.landing` with `M`, the target's tip it was joined to, the commits of each card and, for a group, the other batches of the group.
Every command that takes the landing lock first looks at the target's tip: when it is the `M` a reported batch's `batch.landing` named and no `batch.land` follows, it records the landing with the green run at it; when the green run checked a group (below), the group's other batches are recorded with it, oldest first.
A merge commit with this loop's trailers and no `batch.land`, as landings made before the record kept `batch.landing` carry, is recorded the same way, the group's other batches being the merges under it on the target's first parents.
A merge commit of another loop is that loop's to record.

**Landing together.**
With the engine on, `land.auto` on and `deliver` local, the engine lands the reported batches (11.1, step 2b).
When two or more of one repository are ready, it takes the landing lock without waiting and lands them as one candidate.
In a worktree of its own at the target's tip, named `<loop>-landing-<token>` with a new token each time, under the `worktrees` pattern, it joins each batch's reported tip on the one before it, in report order, as step 3 does.
A batch whose merge conflicts or leaves conflict markers stays out of the candidate, and so does one that `land` would refuse or treat apart: one that waits for a review or a question, stands on another open batch, has a twin, left work of a card on its branch, is busy, holds uncommitted changes or has no worktree.
The landing check and the probes run once, on the last merge, recorded with `where: landing` and `group` naming the batches.
Green: the target moves to the last merge, and each batch records its own `batch.land` with its merge commit, `checked` the last merge, its own protection changes, and the same run.
The answer is `B1 B2 B3 landed together at abc1234 · fast green in 41 s (R14) · probes 63/63`, then each batch's line of step 6.
Red: nothing is charged and the target is not touched (`B1 B2 B3 together: landing check fast RED (R14); main was not touched; they land one at a time`).
Then every batch left out of a green candidate, or every batch of a red one, lands alone as `land` does, in report order, so a red group lands its good batches and sends back the one that breaks it, with its own red run.
A batch reported while the candidate is checked is not in it; it lands on a later tick.
A batch that came back for a landing conflict and is reported again lands alone, before the others of its repository: the one that conflicted most often first, then in report order.
While it is reported, the engine lands no batch later in that order that changes a file it conflicted on (every file its conflicts named): that one waits (`B3 waits: B1 came back for a conflict in <file> and lands first`), and what changes none of those files lands as above.
This holds also while the first one waits for its review, and when it reports while the others are checked: their green result is then put aside, nothing is charged, and they land on a later tick (`B3 green, not landed: B1 came back for a conflict in <file> and lands first`; a group says `B3 B4 together: green, not landed: …, and B3 changes that file too`).
It keeps nobody waiting when it cannot move by itself: a question holds it, uncommitted changes in the target's checkout block it, its landing was refused, its checkout is on another machine, its review is stalled, or it has used its `rounds`.
`land` by hand does not wait for it.
A reported batch that waits only for the engine to land it, and whose landing check is green at its reported tip (a run in its own worktree at that commit), holds neither its `wip` slot nor its area.
Without the engine, or with the engine driven on another machine, a report lands as above.

A batch opened with `--here` has no worktree: it lands by recording the range from its base to the current HEAD and running the landing check and the probes in place.
The tracked files must have no uncommitted change; otherwise the batch stays reported with kind `busy`.
Conflict markers in the range send it back with kind `markers`, unless the owner has cleared them as above.
A red result is recorded and nothing is reset.

`land --here <cards> [--since <commit>]` attaches work that already sits on the target to cards in one move: it opens a batch in place whose base is `--since` (default: the newest commit the board already knows: the last landing, else the commit of `init`) and lands it at once.
It refuses a card that an open question holds.

When the folder of a batch's worktree is gone and its branch is intact, `land` makes the worktree again.

`revert <B>` is built the same way as a landing, in a detached worktree the tool makes for it and removes after: the revert commit (`git revert -m 1` for a merge; for a squash or a rebase, the change from where the landing started to its commit taken back), the landing check and the probes on it, then the target moves to it as in step 5.
The revert commit's message is the one `--message` gives, written by the repository's own rules, else git's own: `Revert "<the landing's subject>"` and `This reverts commit <the landing>.`; it carries no trailer, label or card number.
A batch that brought no commit of its own (6.4) is reverted in the record only, after the probes it brings back pass on the target's tip, whatever `probes.when` says: `B3 reverted in the record, since it brought no commit of its own; cards 21 back in Ready`.
A probe that fails there refuses the revert, and nothing is recorded.
A batch on a branch whose commits were on the target before it landed has no merge of its own there; when the tool cannot tell its commits from the rest of the target, `revert` refuses, names what stands between them and touches nothing.
It records `batch.revert` and returns the cards to Ready.
A probe that the batch's twin replaced comes back on guard, and the twin leaves guard, when the twin retired that probe (6.4).
The owner's staged and unstaged work is never part of it.
With `deliver pr` the revert moves nothing: it waits on a branch of its own for a pull request, and the cards go back to Ready only once the fetched target holds it (7.7.1, item 7).

**Gates on an interval.**
A check or the standing probes set to a number N (4) is an interval gate: it runs on the target's tip, beside the landings, once N landings have come since its last run, and also when no reported batch is left to land (none waits that needs no review, no answer and no fix of a red target) and a landing since its last run is not checked yet.
The engine runs it in its landing thread after the landings of a pass (11.1, step 2b); without the engine, or with the engine on another machine, `land` and a report that lands run it after their landing.
It runs in a folder of its own at the tip, named `<loop>-gate-<name>-<token>` under the `worktrees` pattern, removed after with its dev containers; its runs are recorded with `where: target`, and the record holds one `gate` event for each run.
Green: `the standing probes (every 5 landings) at abc1234 after 5 landings: green 306/306`, or `check full (every 3 landings) at abc1234 after 3 landings: green (R40)`.
Its standing probes run at once, as many as the machine has cores less one, and a new one starts only while the machine's load is under its cores; an exclusive one alone (6.4); a red probe does not end the run, so the gate knows each one that is red. The sweep takes the landing lock only to make and to end its folder, so a landing goes on while the probes run.
The probes of finished cards that wait for a green run on the target (6.4) run with it.
Red stops no landing.
For each red part (the check, or each red probe) that no open defect of an earlier run fixes yet, the engine halves the landings since the last commit of the target that part was seen green at (a landing's run or a run on the target): it runs the red parts in the middle, and goes on in the older half when one is red there, in the newer one when none is, until one landing is left, the first where it is red. Parts still red that were green there broke at a later landing, and they are halved again the same way.
It files a defect at the top of Ready, charged (`caused_by`) to the cards of the batch that landed there and found in that red run, so that it is taken like any defect of commissioned work: `Standing probe P42 of card 300 is red on main since B460 landed`, which carries P42's command as its own probe, so its fix lands only once that command passes; or `Check full is red on main since B460 landed`, done when `[run:full] full is green on main`.
When the red run of a check lists the outcome of each test, each failed test a criterion names gets its own card, behind every criterion that names it, and the check's own defect is filed only for a failed test nobody names, which it lists, or when no failed test is listed (6.1): `B460 landed and broke check full: filed card 821 for its test "s > tax" at the top of Ready; landings go on`, or `card 821 holds its test "s > tax" already` while that card is open.
A red probe's defect stands behind what the cards the probe guards stand behind (6.1).
When no run of a part is known green on the target, the defect names no landing.
`B460 landed and broke P42: filed card 820 at the top of Ready; landings go on`.
While that card is open, the part is known and being fixed: a later run that finds it red files nothing (`known and being fixed: P42 by card 820`), and every worker's and reviewer's brief but the one that carries the card names it under `Red on the target, known and being fixed` (8.1, 8.2), so it is charged to nobody else.
The release gate (`gate`) runs every gate whatever its setting, and a red one holds the release.
After its checks it lists the delivered requirements to re-prove (6.1), each with the landing that reached it and what it waits for (`to re-prove: 2, each changed by a landing after it was delivered`), and they hold the release (`2 delivered requirements to re-prove`); with the runs at the tip of their tests (and, for a criterion agreed before tests of their own, of its check) it proves again the `[run]` criteria of every delivered requirement, adding no run of a check for them, and lists one whose test or check is red there as no longer proven, which holds the release too (`1 delivered requirement no longer proven`); it also lists each requirement with a `[run]` criterion that has no test of its own, which holds nothing by itself.

### 7.7.1 Delivery through pull requests

With `deliver pr` (the owner's words, 4.1) the work reaches the target through pull requests on the remote, and the tool does not move the target.
The tool never pushes work and never calls a forge (the one push it makes is a shared record's own, 7.12): the worker's agent pushes its branch and opens the pull request with its own means, and tells the tool the address.
What the tool keeps is the proof: a batch lands only when the tool, after fetching the target, finds the batch's work in it.
Batches opened with `--here` and boards without a repository land as above.

In this mode the target is `<remote>/<target>` as the tool fetches it (`git fetch <remote> +refs/heads/<target>:refs/remotes/<remote>/<target>`, `<remote>` from `deliver.remote`), not the local branch `<target>`: the tool neither reads nor moves that branch here, except for a batch opened with `--here`, which works on the branch checked out where it is.
Every move that starts from the target or looks at what it holds fetches first and takes the fetched tip:
- a new batch (`dispatch`, `--bring` too) starts from it, and its worker is told to branch from `origin/main`, by the brief, by the prompt and by a runner's `{ref}`;
- the scope of a batch review leaves out what `origin/main` brought when the worker merged it in (7.6);
- a debt review opens on it: its `to` and the reviewer's worktree are the fetched tip, so the work that landed through pull requests is in the range and in the checkout;
- a landing looks for the batch's work in it (item 4), and a revert is made on it (item 7).
  When the fetch fails, `dispatch` and `review --debt` go on from the copy fetched before and say so (`git could not fetch main from origin (…): B5 starts from origin/main as fetched before, at abc1234`), and are refused when there is none; `land` and `revert` are refused, since what they decide rests on what the remote holds now.
  A remote that does not answer at all is also a hold (11.4).
  Checks the owner runs in the checkout of `<target>` (`run`, the checks and the standing probes `gate` runs at the tip, side work in `health`) read that checkout's branch: they are runs made there, and the owner pulls it.
  So `gate` fetches too and is not ready while `<target>` does not hold the fetched `<remote>/<target>`: `main at abc1234 does not hold origin/main at def5678, where the work lands: pull it in the checkout of main, then minions gate there`, with the reason `main behind origin/main`.
  When the fetch fails it judges against the copy fetched before and says so.

1. On a report (or `land`, when `land.auto` is off) the tool fetches the target from `deliver.remote` (`git fetch <remote> +refs/heads/<target>:refs/remotes/<remote>/<target>`) and does steps 1 to 4 above in the batch's worktree against that fetched tip: the merge `M`, the markers, the landing check and the probes, a check red on the target by itself.
   A conflict and a red result send the batch back as above, with the remote target named (`B3 back to you: conflict with origin/main in …: merge origin/main into your branch, resolve, commit, report again`).
   When the fetched target holds the reported tip already at that first check (the pull request was merged before it, or `land <B> --commit <commit>` names a commit that brought it), nothing waits for a pull request: the tool goes on as in item 4, and since `M` was never made, it runs the landing check and the probes on the commit found, in the batch's worktree (refused while that holds uncommitted changes, 7.7 step 3): `origin/main held its work before the tool checked it: checked on abc1234, where its work is`.
   Red sends the batch back as in item 4; green lands it on those runs.
2. Green moves nothing.
   The tool records `batch.green` with `M`, keeps `M` under `refs/keep/<16 hex digits>`, puts the worktree back on the batch's branch and answers `B3 green on origin/main at abc1234 · fast green in 41 s (R14) · probes 63/63 · nothing moved: it lands when the tool finds its work in origin/main`, then `it waits for its pull request: open one into main and record it: minions pr B3 <address>`.
   The batch stays reported and waits for its pull request: it gives up its `wip` slot and counts against `pr.open` (item 10); `next` shows it with the move `minions pr B3 <address>`, and with the engine on a caretaking visit opens it (item 10).
3. `pr <B> <address> [--base <branch>]` records `batch.pr` with the branch the pull request goes into.
   It is refused on a board with `deliver local`, and on a batch with no green check at its reported tip.
   The address is one word, kept as given.
   The base is the target unless given; for a batch that stands on another that has not landed, it is that batch's branch unless given.
   Any other base is refused and records nothing (`B4 not recorded: its pull request goes into develop, and work lands only in main …`), with the move to point the pull request at the right branch.
   A batch whose pull request is recorded waits for its merge, not for a living agent: the record holds its state and caretaking visits look after it (item 10); who merges it is its repository's `merge.by` (item 11), and with `owner` the views count it as a merge that waits on him (7.3).
   From then on the batch and its cards show as in a pull request, with the address: in `next` (the move is `minions land B3`), in `show`, in `board --json` (`pr` on the batch and on each of its cards) and on the page.
4. `land <B>` fetches the target again and looks for the batch's work in it:
   - by ancestry: the reported tip is in the fetched target.
     The landing is recorded at the first commit of the target's first-parent line that holds it (the merge commit, or the tip itself after a fast-forward);
   - after a squash or a rebase: `land <B> --commit <commit>` names the commit that brought the work.
     It counts when that commit is in the fetched target, when merging the reported tip into it changes nothing (it holds the batch's change to the batch's files) and when merging the reported tip into its first parent would change something (the commit brought it, not an earlier one).
     Anything else is refused and records nothing: `B3 not landed: abc1234 does not bring B3's change to page.txt, style.txt: what it holds there is not what was reported and checked at def5678`.
     What reached the target must be what was checked, so three more things are looked at before anything is recorded:
   - Commits after the report.
     The tool takes the head of the batch's branch, and the head of the branch of the same name on `deliver.remote` when there is one (fetched into a ref it removes after).
     When such a head carries more than `M` and the fetched target holds its change, by ancestry or as rebased copies, the landing is refused, whichever way the forge merged (a merge commit, a fast-forward, a rebase, a squash): `B3 not landed: the pull request carries 1 commit made after the report, and origin/main holds them; the landing check never ran on what origin/main holds`.
     The worker brings those commits into its branch and reports again; the new tip is checked and then lands.
     Commits after the report that the target does not hold stop nothing, and the answer says they did not land.
     A merge after the report that brings only the target into the branch (two parents, one of them a commit of the fetched target that does not hold the reported tip, and git's own merge of the two gives its tree: the forge's Update branch, or the worker merging the target in) is not counted, nor are the target's commits it brings: what it brings reaches the target anyway, and the two checks below look at the commit found.
     Nor is a head that is a rebased copy of exactly the reported change (the forge's Update with rebase): its commits that differ from the reported ones by patch lie below the first rebased copy, on the target, and merging the reported tip into the commit the copies stand on gives the head's tree.
   - The commit found brings exactly the reported tip's change: merging the reported tip into its first parent gives its tree (the reported tip itself passes as it is).
     A merge commit with a different resolution, or a squash with more in it, is refused the same way.
   - The target that moved.
     When the commit found has another tree than `M` (the pull request was merged onto a newer target), the tool runs the landing check and the probes again on that commit, in the batch's worktree, refused while it holds uncommitted changes as in step 3.
     Red: `B3 back to you: origin/main holds its work at abc1234, on a target that moved since the check, and there landing check fast RED (R15): fix it on your branch, commit, report again`, a `batch.fail` as in step 4.
     Green: the landing rests on those runs.
     A batch whose checkout is on another clone of a shared board lands here too, once the fetched target holds its work: the engine of the driving clone and `land` look for it the same way, fetching the batch's pushed branch when the reported tip is not here.
     A re-check on a moved target runs in a worktree the tool makes and removes.
     Uncommitted changes in that checkout are not seen from here, and the checkout and its branch stay where they are until the clone that opened the batch syncs: that sync, seeing the landing, removes them as a landing there would have (`B3 landed from another clone: its checkout <worktree> and branch <branch> removed here`).
     When the checkout holds uncommitted changes or the branch holds commits made after the report, both stay, and every sync there names them with what holds them and the git commands that remove them.
     A batch that was never green on the target is still checked and landed only on the clone that opened it.
     A stack merged from the top down: when the pull request of a batch that stands on this one (item 8) was merged into this batch's branch and this branch then into the target, the commits of that batch (landed, or reported and green at its reported tip; never one that was cancelled, reverted or sent back), and the forge's clean merge of them are not counted as made after the report, and the commit found may bring this batch's change together with that batch's.
     What the tool cannot see: a commit added on the forge to a branch of another name, or to one deleted after the merge, that the forge fast-forwards or rebases into the target after the batch's own commits.
     In the target it looks like any later work, and the tool does not tell them apart without the forge.
   - The target still holds it.
     When a later commit on the target's first-parent line left a file of the landing as it was before it, and no commit after that one brought the landing's files back as they were (after a squash or a rebase, merging the reported tip into the fetched target counts as bringing them back when it changes nothing), the landing is refused and records nothing: `B3 not landed: abc1234 brought its work into origin/main, and def5678 took it out again (page.txt): origin/main does not hold it`.
     Later commits that change those files further stop nothing.
     Found: the tool records `batch.land` with that commit and `checked` set to `M` (left out when the landing rests on the runs on the commit itself), and goes on as in steps 6 and 7.
     The changed lines and the protection changes are those of `M` over the target it was made on; when that target held the work already, or `M` was never made, those of the commit found over its first parent (the batch's change, as the check above proved), and after a fast-forward those of the reported tip over the batch's base.
     The runs on `M` count as the landing's proof.
     Not found: `B3 not landed: origin/main at abc1234 does not hold its work yet (<address>)` with the moves for a merge and for a squash or a rebase; nothing is recorded.
5. `pr <B> --closed --why "…"` records a `batch.fail` of kind `closed`: the batch goes back to its worker as any return does and spends an attempt, and its pull request is forgotten.
   Once it is green again, a new address is recorded.
6. A target that moved is the worker's to merge in, and it is not an attempt: the worker merges the fetched target into its branch, commits and reports again.
   A batch that is green and waits for its pull request takes a report again when its worktree holds a new tip; the tool checks it as in item 1, and a recorded pull request stays recorded.
   A report again on the same tip is refused.
7. `revert <B>` of a batch that landed through a pull request moves nothing either: the tool never pushes, so a revert, like the work, reaches the target through a pull request, and the record follows what the tool finds in the fetched target.
   - Made: the tool fetches the target and, in a worktree it removes after, on a new branch named by the `branches` setting, with `{name}` `revert-<slug of the first card's title>`, from the fetched tip, takes back the batch's own change with git's three-way merge, commits it with the message of a local revert (above), and runs the landing check and the probes on it.
     The batch's own change is what the tool's own merge brought when the batch landed by itself (before the board went to `deliver pr`: from that merge's first parent to it); otherwise from where the reported tip meets the target it was checked on, to that tip; and when the reported tip is gone from the repository, from the first parent of the merge commit it landed at to that commit.
     Green: records `batch.reverting` with the commit and the branch, keeps the branch and answers `B3 revert made at abc1234 on branch revert-<slug>, on origin/main at def5678 · fast green (R9) · nothing moved: cards 21 22 stay landed until origin/main holds the revert`, then `it waits for its pull request: push revert-<slug> and open one into main; when it is merged: minions revert B3; after a squash or a rebase, name the commit that brought it: minions revert B3 --commit <commit>`.
     The batch stays landed and its cards stay where they are, so nothing is handed out again on top of the work still in the target; `show` and `next` name the waiting revert with the move `minions revert B3`.
     Refused, with nothing recorded and no branch kept: a red result, a conflict, and a fetched target that no longer holds the landing.
   - Found: `revert <B>` again fetches and looks for the revert as `land` looks for work: by ancestry (recorded at the first commit of the target's first-parent line that holds it), or `--commit <commit>` names a commit of the fetched target that holds it (merging the revert into it changes nothing).
     Then it records `batch.revert` with that commit and `checked` set to the revert commit when they differ, the probes change as 6.4 says, the cards go back to Ready, the local branch is deleted, and the answer is `B3 reverted at abc1234 · found in origin/main: the revert def5678 is in origin/main · cards 21 22 back in Ready`.
     The probes it brings back then run on the fetched target's tip; a red one is not a refusal, since the target holds the revert already: it is recorded as known red (`batch.fail` of kind `known`) with a defect that carries the probe's command and names the undo, as 6.4 says.
     Not found: `B3 not reverted yet: origin/main at abc1234 does not hold its revert def5678 (branch …)` with the moves; nothing is recorded.
   - Closed: `revert <B> --closed --why "…"` records `batch.unreverting`, which forgets the waiting revert, and deletes its local branch.
     The batch stays landed, and a later `revert <B>` makes the revert anew from the fetched target.
     Refused when no revert waits and when the fetched target already holds it.

8. **One request, and pull requests that stand on one another.**
   A pull request serves one request: the owner's rules put the ticket's key first in its title.
   So with `deliver pr` a batch holds cards of one request: every card carries the same tags (`blocker` and `flaky` set aside, 6.5) and the same outside reference it goes out under (6.7; a card with several and none chosen counts them all).
   `dispatch` of a mix is refused with the split it proposes, and records nothing: `with deliver pr a batch is one pull request, and a pull request serves one request: these cards are of 2 (cards 1 2: tag auth, reference jira:A-1; card 3: tag reports)`, then `do: dispatch them apart: minions dispatch 1 2, then minions dispatch 3`.
   `next` and the engine never propose a mix.
   A batch opened with `--here` lands by itself and is not held to this.
   The work goes in small portions, so a pull request may stand on another that is open.
   A batch is in an open pull request when it is reported, green at its reported tip and its pull request is recorded.
   A new batch stands on such a batch, `B3`, when its cards wait `after` cards of `B3` and on nothing else, or when its area is held only by batches in open pull requests and `B3` is the top of their stack (no open batch stands on it).
   It never stands on two: cards that would stand on two stacks are refused with that said.
   The stack, `B3` and every open batch below it, plus the new one, holds at most `pr.depth` batches; one more is refused (`area pages waits on B3's pull request <address>, and a batch on it would make a stack of 3: pr.depth is 2`).
   When the stack comes from a card's `after`, the refusal names it (`card 2 waits after card 1, in B3's pull request <address>, …`).
   An area whose top batch is still at work, or green without a recorded pull request, stays held as before.
   `--force` past either refusal never drops what the cards wait on: the new batch still stands on the pull request that holds it, past `pr.depth` when it must.
   The batch that stands on `B3` records `on: B3` in `batch.open`, and `on_tip`, the reported tip of `B3` it starts from.
   It starts from `B3`'s reported tip: its worktree is made there, or, with `--bring`, its worker branches from `B3`'s branch, which the prompt, the brief and a runner's `{ref}` name.
   `dispatch` says so (`B4 stands on B3, which waits in its pull request <address>: it starts from <branch> at abc1234, and its own pull request goes into <branch>`), and its brief has a section `What it stands on` with `B3`'s cards and pull request, that this batch's pull request goes into `B3`'s branch and is recorded with `--base <branch>`, and that `B3`'s pull request is merged first.
   Its report is checked as any other: the tool merges its reported tip, which holds `B3`'s work, into the fetched target.
   While `B3` is open, a report whose tip does not hold `B3`'s reported tip is refused and records nothing (`B4 not taken: it stands on B3, and its branch does not hold B3's reported tip abc1234: B3 was reported again since this batch stood on it at def5678`, with the move to merge `B3`'s branch in); a report that holds it records it as `on_tip` in `batch.report`.
   When `B3` is reported again at a new tip, each reported batch on an older tip goes back to its worker, at no attempt (`batch.fail` of kind `below`): `B3`'s answer says so (`B4 stood on B3 at def5678 and goes back to its worker: it merges <branch> at abc1234 into <its branch> and reports again`), and `show <B>` (`stands on B3 at def5678, an older state: B3 was reported again at abc1234`), `next` and its brief show it; one still at work is shown the same way.
   The batch on `B3` never lands before `B3`: its landing is refused and records nothing while `B3` is open (`B4 not landed: it stands on B3, which has not landed yet: <address> is merged and B3 lands first`), and the engine lands `B3` first when it finds both.
   Its review starts from its base, so it judges only its own commits.
   When it lands, its changed lines and protection changes are those of its own change: from its base to its reported tip, when the target it was checked on did not hold `B3`'s work.
   When `B3` lands, the tool says what each batch on it must now merge in, in the landing's answer and in that batch's brief: `B4 stood on B3, which landed at abc1234: merge origin/main into <branch> (git fetch origin, then git merge origin/main), commit, report again; its pull request now goes into main`, and, when its pull request is recorded, how to record it again with `--base main` if the forge did not point it there by itself.
   When `B3` landed as new commits (a squash or a rebase: its reported tip is not an ancestor of the commit it landed at), a merge of the target would keep `B3`'s own commits on the upper branch, and its pull request would bring `B3`'s work back as it was before it landed.
   The answer and the brief then give the exact rebase instead: `B4 stood on B3, which landed at abc1234 as new commits (a squash or a rebase), so B3's own commits on <branch> are not in origin/main: never merge origin/main in, rebase instead: git fetch origin, then git rebase --onto origin/main <on_tip> <branch>, which keeps only its own commits, then git push --force-with-lease origin <branch>; report again …`.
   A batch on `B3` that waits reported, in its own pull request, goes back to its worker at that landing, at no attempt (`batch.fail` of kind `below`, with the rebase), and the answer says so (`B4 goes back to its worker: its pull request would bring B3's commits from before the squash, so it is rebased and reported again before it can be merged`): nobody merges its pull request with `B3`'s old commits.
   On its report after `B3` landed, the tool fetches the target and refuses a tip that carries a commit of `B3` (from `B3`'s base to `on_tip`) the target does not hold (`B4 not taken: its change against origin/main is not only its own: it carries 1 commit of B3 (abc1234) that origin/main does not hold, …`, with the rebase as the move); a rebased report records as its new `base` where its tip meets the target, so its review, its changed lines and its protection changes are its own change.
   When `B3` is cancelled, or reverted after it landed, the batch on it still holds `B3`'s work, which nobody will review or count.
   Such a batch is not taken: its `report`, `pr` and `land` are refused and record nothing (`B4 not taken: it stands on B3, which was cancelled, so its branch holds B3's work, which nobody will review or count and which would reach origin/main with it; cancel it, and its cards go back to Ready to start again from origin/main`), with the move `cancel B4 --why "…"`.
   `cancel B3` names every batch on it with that move, `next` offers it to the console, its brief tells its worker to stop, and the engine starts no worker or reviewer on it.
9. **The engine finds merged pull requests.**
   On every tick with the engine on (11.1, step 2), for each batch in an open pull request, the engine fetches the target of its repository (at most once per 15 s for a repository) and looks for the batch's work, as `land` does (item 4): by ancestry, or, after a squash or a rebase, among the commits of the target's first-parent line since the target the batch was checked on, oldest first, for the first that holds the reported tip's change and whose first parent does not; that commit is then named to the landing as `--commit` would name it, so the same tests apply to it, the exact change among them.
   Found, it lands the batch (`auto` in `batch.land`) and says what the landing said; a landing that is refused (more than the reported change, commits after the report) is said once for each tip of the target and records nothing.
   Not found, it records and says nothing.
   A landing lock held by another command is left for the next tick.
10. **Caretaking visits.**
    Nobody holds a pull request's state in a living agent: the record does.
    A batch that waits for its pull request (reported, green at its reported tip, its pull request recorded or not) holds no `wip` slot and no worker; it counts against `pr.open`, and while `pr.open` batches wait, `next` proposes and the engine dispatches nothing new; `next` says so instead of the dispatch it would offer (`cards 2 3 stay in Ready: 1 pull request waits to be merged (B1) and pr.open is 1: nothing new starts until one lands`, with the move `owner`).
    With the engine on, the engine starts a short **visit** for such a batch: an agent of role `visit`, started by the worker runner in the batch's worktree under the batch's worker name, with the prompt `You look after the pull request of a Minions batch. Run: minions visit B3. Do what it prints. End with the one line the tool gives you.` (with `--root` as for a worker).
    `visit <B>` prints its brief (8.6).
    A platform that makes a checkout of its own for every thread (T3 Code's `--worktree {ref}`) starts the visit there, while the brief sends it to the batch's worktree: the engine gives each visit a key in its prompt (`minions visit B3 --key <key>`, kept in `agent.start`), and when `visit <B> --key <key>` runs in another checkout of the same repository, not the main one and no batch's, while the visit agent with that key runs, the tool records it; `visit` without the key, or with another, records nothing (`visit.checkout` with the agent, the path and its branch), and when that visit ends it removes the checkout and its branch, unless the checkout holds uncommitted changes or its branch commits that neither the batch's branch nor its reported tip holds: then both stay and the tool says so.
    A visit looks once, acts, records what it saw and ends.
    It is never an attempt (it is not a worker), it holds no slot, and a batch that waits for its pull request is never stale.
    The engine starts one when no agent runs on the batch and:
    - a card joined the batch from a remark since the last report and since the last visit started (item 12), or a platform woke it since the last visit started (`pr <B> --wake [--why "…"]`, recorded as `pr.wake`); otherwise
    - `pr.visit` minutes have passed since the last visit started (or none started yet; while the pull request waits on someone and the looks since the last report found it unchanged, the period doubles with each such look up to `pr.visit.max`, and `show <B>` says the period it runs on), and: its pull request is not recorded yet (the visit opens it); or a card that joined it is not reported yet; or, with `pr.status` set, the tool's last look is newer than the last visit and found a gate red, a remark not filed yet, or, when its worker merges it, that it can be merged; or, without `pr.status`, the pull request does not wait only on the owner's merge (7.3).
      A pull request that waits only on the owner's merge needs no visit: it is listed under what he does himself (7.3), and only a wake brings a visit to it.
      What a visit saw it records last: `pr <B> --seen --gates green|red|pending [--remark <address>]… --mergeable yes|no [--note "…"]`, one `--remark` for each remark not resolved, as `pr.seen` with the time; the answer repeats the look, names the remarks not filed yet and says who merges it.
      `--seen` is refused for a batch that does not wait for its pull request or has none recorded.
      Without `pr.status` what a visit recorded is shown as said by the agent, with its age (`said by w3 12 minutes ago: gates green · 1 remark · cannot be merged yet`).
      `pr.status`, when the owner set it, is a command that answers a pull request's state.
      On every round the engine runs it for each batch whose pull request is recorded, when the tool has not looked within `pr.visit` minutes or a wake came after its last look, in the repository's checkout, by the shell, with `MINIONS_PR_URL`, `MINIONS_PR_BRANCH` and `MINIONS_PR_BASE` set.
      It must print one JSON object `{"gates": "green|red|pending", "remarks": ["<address>", …], "mergeable": true|false}`; the tool records it as `pr.seen` with `tool: true`, shown as `seen by the tool (pr.status)`, and a visit then starts only for what that look asks for.
      An exit code other than 0, or an answer it does not read, records no look: the tool records `pr.blind` with what the command said, tries again after `pr.visit` minutes or a wake, and until it answers the batch is cared for as without `pr.status` (visits every `pr.visit` minutes).
      `show <B>`, the visit's brief, `owner`, the page and `next` (a move for the owner: `pr <B> --look`) say it: `the tool cannot look: pr.status ended with 4: gh: authentication required (first 2 hours ago, last 5 minutes ago); visits look after it every pr.visit minutes until it answers`.
      `pr <B> --look` runs it by hand.
      Without the engine a session makes the same visits by hand with `visit <B>` and any helper; the visits do not need T3.
      A platform that can watch a pull request (T3 Code's watch, a webhook of the forge) adds only the wake: `docs/platforms.md` says how.
11. **Who merges.**
    Each repository of the board says who merges its pull requests: `merge.by` for the record's own repository and `merge.by.<name>` for one `repo add` named, `owner` (the default) or `worker`.
    It is a protection (4.1): only the owner's words change it.
    `repo add`, `config`, `show <B>`, the visit's brief and `board --json` (`mergeBy` on the batch) show it.
    The tool still never calls the forge.
    - With `worker`, the visit's brief says: merge only when the forge reports that the pull request can be merged (every required check green, every required approval given, no conflict), by the forge's own merge with the method the repository requires; never bypass a rule of the forge; then `land <B>` (with `--commit` after a squash or a rebase), which lands the batch only when the tool finds the work in the fetched target, as in item 4.
      A pull request that goes into the branch of a batch it stands on (item 8) is never merged before that batch has landed: its brief says so instead, and with `pr.status` no visit starts for its being mergeable.
      The same holds while a question holds one of its cards (or a card of a batch it stands on): step 6 says `Never merge it: card <n> is held by Q<n> ("<question>"), and nothing it holds is merged before the answer`, and no visit starts for its being mergeable.
    - With `owner`, the visit's brief says: never merge it; when the forge reports that it can be merged, record that with `--seen … --mergeable yes` and stop.
      The owner's digest and the page then list it under what he does himself, with the address (7.3), and the engine finds the merge as in item 9.
12. **Remarks.**
    A visit never writes under the pull request: no comment, reply, review, resolved or closed thread, and no closing of the pull request; the owner answers people.
    For each remark not filed yet it files, once and with the remark's address, either a proposed fix, `add "<title>" --plain "…" --c "…" --from <B> --remark <address>` (a card with `remark`), or a task of the owner's, a question in its five parts (3.4) with the answer it proposes as the option it recommends, `ask "<what the person asks>?" --context "…" --option "<choice> => <what it leads to>"… --recommend <n> --because "…" --meanwhile <n>|--nothing-waits --from <B> --remark <address>` (a question to the owner with `remark`).
    `--remark` is refused without a batch in `--from`, or when that batch has no pull request (it lands by itself, or is not open).
    A remark counts as filed once a card or a question carries its address; the brief lists the ones filed already, and `--remark` with an address filed already is refused and records nothing: `the remark <address> is filed already, as card 23: a remark is filed once`.
    A card that came from a remark joins the batch of that pull request when the owner lets it in: by `accept`, or by a decision of his that accepts it (`--accepts "from:remark"`, 6.2), or at filing under the rules of 6.2.
    The tool records `batch.join` while that batch is open, and answers `card 23 joins B3, in its pull request <address>: it came from the remark <address>; its worker commits the fix and reports again`.
    The card is then in the batch: it is in Doing, it is listed under that pull request in `show <B>`, `owner`, `board --json` (`joined`) and on the page, and the next visit starts at once: it fixes the card, commits, pushes and reports again with every card, and the pull request stays recorded (item 6).
    No other batch is opened for it, so the fix never waits for the landing of the batch that needs it.
    When the pull request is merged before the card was reported, the batch lands without it: the card goes back to Ready (`it joined the pull request after the last report, and the pull request was merged without it`).

**Rewriting old landings.**
`scrub [--repo <name>] [--dry] --words "…"` rewrites the commits of a repository's target that no remote holds yet, from the earliest start of a batch there (for the record's own repository, the commit of `init`), so that none carries the board's trailers or a card number: a landing gets the message a landing gets now (7.7, step 3), a revert made before as `Revert B<n>: …` gets git's own revert message naming the rewritten landing, and any other commit loses its leading card numbers, its `Minions-` lines and the names of the tool's branches.
The files of every commit stay as they were, and so do authors, committers and dates.
It takes the landing lock, refuses while an open batch starts or ends inside what it would rewrite, moves the target to the rewritten tip (in its checkout, keeping the owner's staged and unstaged work) and records `history.rewrite` with the map of old commits to new, so every landing, report and card that named an old commit names the new one.
It answers `rewrote <n> commits of <target>: <n> landings, <n> reverts, <n> commits with card numbers or the board's lines; <target> is at <commit> (was <commit>), with the same files; the record names the new commits`, and names any other branch that still holds the old commits.
`--dry` needs no words and changes nothing: `would rewrite <n> commits of <target> from <commit>: …`, or `nothing to rewrite: …`.

### 7.8 Closing work that has no commits

- `done <cards> --note "…"`: declares cards done.
  For work that leaves no commit in a repository.
  The card then follows 6.1: its `[run]` criteria still need a run and its `[see]` criteria still need someone else's `see`.
- `carry <card> --carrier "<thread or agent>" --progress <path>`: a card in Ready that no batch holds, such as requirement work a console's child thread does, is in work by that carrier, whose progress is written in that file (kept as an absolute path).
  The card stands in Doing: no batch takes it (`dispatch` refuses it), `show` says `in work: carried outside a batch by <carrier>, progress in <path>`, `next` gives a line `in work outside a batch: card <n> (<title>), carried by <carrier>, progress in <path>` and counts it on its cards line (`(1 carried outside one)`), `owner` lists it under `in work outside a batch:` (`--json`: `carried`), `board` lists it under DOING, the board state gives it under `columns.carried`, and the hub's summary of the board under `turn.carried`; the board page shows it in work with its carrier.
  Carrying it again names a new carrier or file; `done <card> --note "…"` closes it as for any card, and `carry <card> --off --why "…"` puts it back in Ready. A card in a batch, a requirement and the owner's own task are refused.
- `see <cards> --note "<what you looked at>"`: the caller, who must be neither the worker of the card's batch nor the one who declared the card done, accepts the `[see]` criteria.
  On a requirement the caller must not have worked or declared done any card cut from it (`w1 built card 14 of requirement 12: someone else looks`).
- `tick <card or tag> [<n>] --words "…"`: the owner's tick, on criterion `n` or on every `[owner]` criterion.
  On a requirement without `n` it delivers it (6.1); it is refused while the requirement waits for his agreement or changed since agreed.
- `tick --select <selector> --words "…"`: ticks every requirement the selector covers as one act of his. The answer names them (`ticked as one act of yours, 3 cards of the selector "kind:requirement area:billing": 1 2 3`). The record holds one tick with the sentence and the cards, which his words list shows once, and that tick delivers each requirement. The tool refuses the whole selector when one requirement it reaches waits for his agreement or changed since agreed, and records nothing. With `state:agreed` in the selector, the tool ticks the agreed ones and names the others as left out (`left out, not agreed: requirement 5 changed since agreed: agree it again first`). The tool refuses a term that means nothing (`colour:red`). A list of cards (`tick 1,2` or `tick 1-2`) makes one act too: the tool records nothing when a card in it cannot be ticked, and it refuses a criterion number with the list.
- `cut <requirement> --finished --note "…"` / `cut <requirement> --open --why "…"`: marks cutting an agreed requirement finished, or takes the mark back (6.1).
  On a requirement a change is on its way to, and with `cut C<n>`, it marks cutting that change finished or open; marked finished after its last card landed, it brings the change into force in that write (6.1).
- `confirm <cards> --note "<what you compared>"`: someone who did not work the card confirms that a card built to the earlier text of a requirement holds to the text as it reads now (6.1).
- `show <card>` prints, under `decisions about it:`, every decision scoped to that card or to a card it came from, the ones in force first, each with who made it, the owner's words when it is his, and `ended by D<n>` once ended.
  `show B<n>` prints `built under:` with the decisions and questions of its `built`; `show D<n>` and `show Q<n>` print the batches built under them.
- `return <card> --words "…"`: the owner says "not this": the card goes back to Ready, at the top, with his words as a decision scoped to that card.
  A requirement he returns only when it is delivered: it goes back to agreed, his tick and the mark that cutting it is finished are taken back, and its own criteria are proven again after the return (`12 not delivered: back in agreed, …`).

### 7.9 Housekeeping

`renumber [--take --words "…"]`, `stop <A>` (stops one agent's process tree; its commits stay and the batch goes to its next attempt; an agent that another machine started is neither stopped nor signalled here, and the answer says where it runs: `<A> runs on <machine>, so this machine cannot stop it`), `stop [--soft] --words "…"` (the owner's soft stop: `pause` with `soft` is recorded, the engine starts nothing and lands nothing, and every agent of this machine at work is asked to end at its next safe point: a T3 agent by a message into its thread (`t3 thread send <thread> -`), and every agent of the board by a line on standard error of each command it runs while the board stops; its end reads `paused` and uses up no attempt; the board reads "stopping" while one of them still runs, then "stopped"), `stop --hard --words "…"` and `pause --words "…"` (the owner's hard stop: an agent that runs as a step of a T3 workflow is stopped at once, its workflow run cancelled with the runner's stop command; an agent on a plain T3 thread, which T3's command line cannot interrupt, is sent the soft stop's message as well and is told by a stop line on standard error at its next Minions command, or ends at the end of its turn; its checkout and its work stay as they are, its end reads `paused` and uses up no attempt; the stop is in the record, so it holds across a restart of the machine), `start --words "…"` and `resume --words "…"` (each agent a stop ended is resumed in its own T3 thread as after a restart (11.2), with a message that it was stopped and goes on with its brief, under the same number and attempt (`agent.resume` with `again`); only a batch whose agent's thread is gone gets a new agent, in its own checkout, whose brief says where the last one stopped: its last commit and the changes it left uncommitted), `tidy [--dry | --check]` (removes the checkouts and branches of finished batches; `--check` removes nothing, lists what ended work left on this machine and exits 1 while any of it remains), `fine <label>` (the owner looked at a protection change of that batch or key and it is fine; the flag clears; on a batch that came back for conflict markers, those markers may land), `close [--summary "…"]` (refused while a batch is open; in local mode it prints the final `stats` and removes `.minions/`; in shared mode it appends `close` and every later write is refused), `doctor` (node and git versions, the record's mode, the writer id, the target checkout, stale locks, worktrees and branches of batches that no longer exist, a server or agents recorded as running whose process is gone), `help [<command>]`, `--version`.

### 7.10 Handing cards to another board

Two boards that cannot reach each other hand work over in one file that a person or a script carries.
The tool writes the file and reads it; it opens no connection.

- `send <cards> --to <file>`: writes the cards into one JSON file: their title, why, plain line, done-when lines, class, difficulty, kind, area, tags, repository name, references and the one the card goes out under (`out`), document, whether it is the owner's own task (`for`), what it needs (`needs`), where its result goes (`result`, `merge` when it says nothing, and `on`), links (`after`, `caused_by`, `from_cards`, `related`) and exhibits, each file inside as base64.
  A linked card that is not sent is named by number and title.
  Probes stay: a probe is a command, and the tool runs no command that arrived in a file.
  The file also holds this board's id and its goal, which the other board shows as its name.
  The same cards give the same bytes.
  `send` of cards records `card.sent` for each one that could still be started here (not landed, done or dropped, not a requirement or the owner's own task): this board holds it, so `next` and the engine do not propose it, and `dispatch` refuses it.
  `show` says where it went.
  A batch it is already in goes on, and `land --here`, which records work already done, takes it.
  Results taken back do not lift the hold, because work done there would then be started again here.
  `send --back <cards>` lifts it, and so does `return`.
  `send --results` records nothing.
  A file that exists is written over only when it is a handover file.
  An exhibit that is not on this machine is named and left out.
- `take <file>` reads `for`, `needs`, `result` and `on` with the limits a card has (6.1) and refuses the file, recording nothing, when one is out of them; it files them as they came, so the owner's own task taken without his words is proposed there, and a card that needs what that machine does not reach waits there.
  The cards a file of results brings back as found carry them the same way.
  A file written before these keys reads as a merging card for a worker.
- `take <file>` on the other board files each card with `origin` (its board and its id there), by `board:<id>` unless the call carries the owner's words.
  A card taken is a new card like any other: it waits in `ideas`, or this board's own rules let it in (6.2; `--accepts "by:board*"` lets in what other boards send).
  It keeps no tag that this board lacks (without the owner's words) and no repository that this board does not know, and the card says what it arrived without.
  Links among the cards sent, and to cards taken earlier, are made here.
  A card that this board already holds is left as it is; exhibits it has not seen are added.
- `send --results <cards|all> --to <file>` on the board that took them: for each card the id it has on the sending board, its column here, its proof and note, its done-when lines with where each stands, and the exhibits attached here.
  With them go the cards found while working them: a card that came from one of them or was caused by one of them, and, when it is charged to no card, one that came from a batch, a review or a run that held one of them.
  `all` means every card that came from another board.
  One file answers one board.
- `take <file>` on the board that sent the cards: for each card it records `card.said` and adds the exhibits.
  What the other board says is **recorded as said**: it shows on the card (`show`, the page), and it satisfies no criterion, moves no card and counts in no review.
  A found card is filed like a taken one, linked to the cards it was found on, and this board's rules decide whether it is let in.
  A file written before the one already recorded (`at_n`) changes no state.
- **The label that matches cards** is the board's id (`init.loop`) with the id of the event that created the card (3.3), never the card's number, so `renumber` on either side changes nothing.
- A card that comes back to the board it started on is recognised and not filed twice.
  When the other board gets back a card it had found and sent, it records `card.origin`, and that card's results can go to the sender.
- `take` refuses a file the board wrote itself, a results file that answers another board, and a file that is not in the format (version 1); a refused file records nothing.
  Taking the same file twice records nothing the second time.

### 7.11 Bringing a Jarl loop over

`import jarl <loop folder> [--dry] [--kind <jarl kind>=<card kind>]… [--ref <system>=<pattern>]… --words "…"`

It reads a Jarl loop of record format 4 (the line `Format: 4` in `.jarl/goal.md`, written by Jarl 6.3 and 6.4) from the folder that holds `.jarl/`, or from `.jarl/` itself.
It never writes into the loop.
A loop of another format is refused, and so is a folder with no loop.
The import is the owner's act and needs his words; `--dry` needs none, records nothing and prints in numbers what a run would file.

- **Issues become cards.**
  An issue's status is read from the loop's log, which Jarl keeps as the record, and from its header when the log has no move of it.
  A status that closes the record (`done`) makes the card done, with the reason of its last move as the note.
  A finished status that settles the issues after it (`dropped`) drops the card; a finished one that does not (`deferred`) puts it away.
  Every other status, `in-progress` too, leaves the card open.
- **Agreed or an idea.**
  An open card is accepted under the import's words only when the loop holds the owner's agreement to the issue: he filed it, he ticked one of its lines and did not take the tick back, or a ruling of his waives its review.
  A ruling of his that only settles it is no agreement, because it may as well turn the issue down, and the import does not read a yes or a no from its text.
  For the same reason such a ruling takes back what he did before it (filing, a tick, a waiver), and only a tick or a waiver after it counts; the order is the order of the loop's log, and the output names each issue filed as an idea for this.
  Every other card comes in as an idea, whatever the intake and the decisions that accept cards say.
- **The owner's sign-off lines.**
  Each acceptance line marked `[owner]` becomes an `[owner]` criterion of the card, with its material and its check, so the card is not done without his tick.
  They are read under `## Acceptance`, or under the heading the loop's profile names for it.
  A done card gets none.
  A tick the loop holds on such a line is not carried over: the board asks for his own.
  The other acceptance lines stay in the card's document only.
- **Kind.**
  `--kind` maps a kind of the loop to a kind of card, one pair per flag or several separated by commas: `--kind gap=requirement,research=idea`.
  Without a pair, `bug` becomes `defect` and every other kind `task`.
  The output names the mapping used.
- **The rest of the card.**
  The title is the issue's title, the why its Why section, and the document the whole issue file after its title, cut at 20 000 characters with a line that says where the whole text is.
  The tier sets the difficulty (light mechanical, standard ordinary, strong hard).
  Priority orders the new cards.
  `After` becomes the card's wait and `Parent` the card it came from, when those issues are in the loop.
- **Tags and references.**
  `--ref <system>=<pattern>` turns each tag that matches the pattern (a regular expression) into a reference `<system>:<key>`, the key being the first group of the match, or the whole match without one.
  A tag that becomes a reference is not kept as a tag.
  The other tags stay tags, and a new one starts under the import's words.
- **Rulings become decisions,** in the order of the loop's `decisions.md`.
  A decision keeps who ruled.
  A ruling of the owner carries his words when the loop kept them, and the import's words otherwise.
  A ruling the loop marks as superseded is replaced by the decision of the ruling that superseded it, unless the loop took that supersession back.
- **Scope.**
  `loop` becomes `all`.
  A role becomes a role: `worker` and `reviewer` as they are, every other role `lead`; roles joined by `or` reach each of them.
  `tag <t>` becomes `tag:<t>`, and `issue <n>` the card of that issue, also several joined by `or`; `until issue <n> closes` ends the decision with that card.
  As in Jarl, any closed status ends it.
  A rule whose issue is closed already ended in the loop: it is filed with the scope `once` and listed as reaching nobody.
  One that ends later is not in force while its card is done, dropped or put away, whether the loop or the board closed it.
  Everything else has no scope on the board: `history`, a ruling with no scope, `slice`, `moment`, `kind`, `tier`, `files`, `repo`, and `or` between other selectors.
  Such a ruling is filed with the scope `once`, its text ending with the scope it had in the loop, and the output lists it at the end as reaching nobody, with why.
  A ruling that ends on a date still to come, or today (in UTC, as Jarl counts the day), is filed in force with an end date, and the output says so.
  Jarl holds a rule through the day it names, and a decision stops at the start of its date (`decide --until`), so the decision's date is the day after the loop's.
  One whose date has passed ended in the loop: it is filed with the scope `once` and listed as reaching nobody.
- **A second run** files what is new and brings the cards it filed before up to date.
  Each card and decision keeps where it came from (`imported`: the issue's key, the ruling's date and slug), and each card what the loop said about its issue (`source`), so a change in the loop is told from a change on the board.
  What changed in the loop since is brought over: the state (done, dropped, deferred, reopened), the title, why, document, kind, difficulty, tags and references, `After` and `Parent`, and the `[owner]` lines.
  Tags are added and removed one by one, so those given on the board stay.
  A title, why, document, kind, difficulty or state that the board changed as well is left as the board has it, and so is the state of a card whose work the board landed; the output names each.
  A card in an open batch is left whole until a later run.
  A sign-off line is not removed from a card that holds ticks.
  A new agreement accepts an idea.
  Agreement the loop no longer holds (a tick taken back, a settling ruling) puts an open card away.
  A card filed before `source` was kept is compared with what its first event holds; its state is then brought over only from open to closed.
  Decisions are compared with the loop too.
  When the loop gives a ruling in force on the board another scope or another end date, the decision is filed again as a new one that replaces it, and so is one that ended on its date when the loop now names a later one.
  When the loop takes back the supersession that ended a decision, that decision is filed again as a new one that replaces nothing.
  The output names each.
  A decision the owner ended on the board stays ended.
- **The table.**
  Every run writes `.minions/Jarl import.md`: each issue of the loop with its key, title, card, column and references, and each ruling with its decision and scope.

### 7.12 Carrying a shared record

`sync` carries a shared record (3.1) between clones of the git repository its folder is in.
It is refused for a local record and for a repository with no remote.
It is refused too when that repository is one the board works on, registered with `repo add`: a code repository carries no sign of the board, so its record travels only through a repository the board does not work on, such as a workspace (`the record is not synced: it sits in <folder>, the repository <name> the board works on, and a repository the board works on never carries its record`).
`init --shared` says so: it names the repository the record travels through as one the board does not work on, never a code repository it changes, and points at `repo add` for those.
The remote is the one the checked-out branch follows, else `origin`, else the only one.

The record travels on a line of its own: the branch `minions-record/<loop>` on the remote, `refs/minions-record/<loop>` in each clone.
The line holds `events/<writer>.jsonl` of every clone (sync carries every event file the record's `events/` holds, so a folder git tracked loses none when its events stop being tracked), and under `files/<sha256>` the files the record names by their content: each probe file (`probe.add` names it with its SHA-256), each picture attached on this clone (`exhibit` carries `sha`), and each run log made on this clone (`run` and `run.end` carry `log`, the SHA-256 of the log), each up to 4 MiB.
A file is named by its content, so two clones never write one file differently.
A file leaves the line once everything that names it is older than `sync.keep` days (30): a probe file when its probe was retired that long ago; a picture when it and the end of its card (done or dropped) are that old; a run log when its run ended that long ago and its batch is not open.
Sync takes it off after it has taken in the other clones' events.
Copies already in a clone stay there, and the history of the line keeps the content.
Sync never touches the working copy of the repository, its index or its branches: no checkout, no pull, no rebase there.
The one thing it removes is the checkout and branch the tool made for a batch that another clone landed (7.7.1).

1. It fetches the remote's line and joins it with this clone's: the union of the files.
   Each clone writes only its own file, so a file on both sides is the same file with more lines on one side, and the join takes the longer one.
   When neither side holds the other, two clones wrote one file: sync stops loudly with `sync stopped: two clones wrote events/<writer>.jsonl differently; the working copy of <repository> is untouched`.
2. It adds this clone's own events to its file on the line, event by event: an event the line holds already is left as it is, a new one goes after the others.
   The file in the folder may have lost events since (another session's `git stash`, `git restore` or `git reset` takes it back to its committed state); the line keeps them.
   Only an event whose id the line holds with other content means two clones wrote one file.
   It commits the result onto the line with git's plumbing, a merge commit when both sides moved.
3. It writes every event file of the line, this clone's own included, into `local/shared/events/`, each by a rename, so a reader never sees a file shrink, and every `files/<sha256>` it does not have into `local/shared/files/`.
   A picture, a run log or a probe file that this clone does not hold as the record names it is read from there: the page serves the picture (`exhibit/<file>?v=<sha256>`), `log` and the page show the log, and a probe whose files are not in `.minions/probes/` as registered runs from a copy of them under `local/shared/probes/` (a probe's files are the files its command names under `{probes}` and every file under `.minions/probes/` that one of them imports with a relative path, `./` or `../`, followed through those files in turn; a change to any of them is a change to the probe), so it runs on any clone without a commit of its files.
   That folder is outside git, so no git command of another session reaches it.
   The record the tool reads is the folder's `events/` and that copy together, every event once by its id, so a new event takes an id after every one the clone has written, wherever it is kept.
4. When two clones gave one number to two things other than cards, it renumbers as `renumber` does and commits that too, so both clones read the same numbers once their lines meet.
   In the clone that drives the board it gives a number to everything filed elsewhere under a label (3.3) and prints `numbered: gaia-1 → 12, Bgaia-b1 → B7`; it never renumbers a card.
5. It pushes the line only when the owner allowed it for this record with `set sync.push true --words "…"`.
   Without that it says what waits: `1 record commit on minions-record/<loop> waits to be pushed to origin: pushing the record is the owner's (minions set sync.push true --words "…")`.
   When the push is refused and the remote's line has moved since the fetch, another clone pushed first: it fetches, joins and pushes again, up to five times.
   A refusal with the line where it was is a failure.
6. When it stops (two clones wrote one file, the fetch or the push fails, any other git command fails), `local/sync.json` keeps since when the record stands unsynced.
   While it does, `next` shows `record unsynced since <time>: <why>     → minions sync`, `owner` shows `the record stands unsynced since <time>: <why>`, and the board page shows `Record unsynced since <time>` under the engine.
   The next sync that goes through clears it.

It prints one line: `sync: record committed on minions-record/<loop> at abc1234 · took in 2 commits from origin · pushed to origin`.
The folder of the record itself, with its `.gitignore` and `loop`, is committed to the repository once, by whoever starts the board, so that other clones know the board.
They read it after their first sync, which needs the line on the remote; before that it stops with `<remote> holds no minions-record/<loop> yet`.
A record whose events git still tracks, from before the folder ignored them, works as before, and a sync that leaves nothing waiting prints how to stop tracking them.
Sync runs git in the C locale and tells a missing line from a failure by `git ls-remote --exit-code`, so a git that speaks another language behaves the same.
Its fetch does not write `FETCH_HEAD`, which another session's `git pull` reads between its fetch and its merge.
One sync runs at a time in a clone (`local/sync.lock`): a second one waits for the first and then runs.

The hub runs `sync` for each shared record it holds every `--sync-every` seconds (60 by default; 0 turns it off), in a process of its own, one at a time for each record, so a slow remote never holds its pages.
Such a sync has five minutes: a git call to the remote gets no more than what is left of them, and git never asks for a password there (`GIT_TERMINAL_PROMPT=0`).
A sync that runs out of time stops as any other, with `the sync gave no answer within 300 s and was stopped`; if it does not end by itself 15 seconds later, the hub stops it and everything it started and records the same.
The next period tries again.
A sync that stops shows on that board as above.
Without the hub, the owner's own timer calls it, for example a cron line `*/5 * * * * cd "<the board's folder>" && minions sync`.
