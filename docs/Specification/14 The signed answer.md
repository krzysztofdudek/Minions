## 14. The signed answer

The exact form of `signed`, for the page that signs and the board that checks. Another program, Front Desk, signs by this text and is held to the same examples, `tests/data/Signed examples.json`, good and bad ones of everything below. So its names, words, fields and orders change only by an agreement with that program, with an example for each change. "Part 5" is 14.5, and so on.
What the tool does with it today: 3.5. The commands that keep the list of keys: 14.9 and `people` in 7.2. No command takes a signed answer yet, and nothing reads `doubts.json`.

### 14.1 The four signed texts

Each is one object. Every field is there, and `null` stands where there is nothing. No text is empty. A text with a field missing or a field more is `unreadable`; a newer `form` is `unknown-form` (part 6).

**An answer, `minions says 1`**

| Field | Holds |
|---|---|
| `form` | `"minions says 1"` |
| `board` | the key of the board |
| `item`, `kind` | as in `owner --json` |
| `print` | `1:` and 64 small hex digits |
| `pick` | a whole number from 1, or `null` |
| `words` | the exact words, or `null` |
| `files` | a list, `[]` when empty. Each file is `{ sha256, bytes, type, name, says, goes_out }`: `sha256` in 64 small hex digits, `says` a text or `null`, `goes_out` always `false`. A file whose kind the browser does not know has the type `application/octet-stream` |
| `person` | the name as in `people.json`, letter for letter |
| `key` | the id of the passkey, also when a session signs |
| `at` | the moment of the answer |

An answer has a pick, words or a file. One with none of the three says nothing and is `unreadable`. Putting a question off and taking an answer back are no answers and are not signed in this form.

**The opening of a session, `minions opens 1`:** `form`, `person`, `key` (the id of the passkey), `session` (the public key of the session, the same characters as `session.public` in part 2), `from`, `until`.

**A key that vouches, `minions key 1`:** `form`, `person`, `key` (the id of the new key), `public` (SHA-256 of the DER bytes of its public key, 64 small hex digits), `site` and `pages` (exactly as in the entry, the pages in the same order), `by` (the id of the key that vouches), `at`. This is `vouched` without `signed`. A new address therefore needs a new finger.

**The end of a key, `minions end 1`:** `form`, `person`, `key` (the id of the key that ends), `by` (the id of the key that signs), `at`. It names no board: one finger ends the key on every board, also on one that gets the text later. `by` may be `key` itself, for one key from a cloud lies on several devices.

**A moment** is UTC with whole seconds, `2031-03-10T09:12:41Z`, always 20 characters, and one that exists: no 30 February, no hour 24, no second 60. `at`, `from` and `until` come from the clock of the computer that will run `say`, never from the phone.

### 14.2 `signed`

```json
{ "key": "…",
  "proof": { "authenticatorData": "…", "clientDataJSON": "…", "signature": "…" },
  "session": null }
```

| Field | Holds | Encoding |
|---|---|---|
| `key` | id of the passkey, `credential.id` | base64url |
| `proof.authenticatorData` | the bytes as the browser gave them, at least 37 | base64url |
| `proof.clientDataJSON` | the same, never written anew | base64url |
| `proof.signature` | the signature of the passkey: DER for P-256, the plain bytes for RSA | base64url |
| `session` | `null` for a finger; for a session the object below | |
| `session.public` | the public key of the session: a point on the curve P-256, 65 bytes, the first one 4 (`exportKey('raw')`) | base64url |
| `session.from`, `session.until` | as in the opening | moment |
| `session.signature` | 64 bytes, r and s, as WebCrypto gives them; not DER | base64url |

No field may be missing, and no value is empty. **base64url** is without `=`, and only the spelling an encoder would give counts: decoded and encoded again, it must be the same characters.

- **Finger:** `session` is `null`, and `proof` signs the answer, or `vouched` or `ended` without `signed`.
- **Session:** `proof` signs the opening, and `session.signature` signs the answer: ECDSA P-256 with SHA-256 over the bytes of its canonical text.

The signed texts are not kept. The checker builds them from the entry, with `key` out of `signed` and form 1. `signed` holds no number, so a later form has to write its own there.

**The file for `say --signed`** is `{ "text": { … }, "signed": { … } }`, with `text` the answer of part 1. Where `text` differs from the call, the code is `bad-call`; a newer `form` is told first.

### 14.3 Canonical JSON

RFC 8785, cut down to what we use. No space or line break stands outside a text. The fields of every object, also of inner ones, are sorted by name, by UTF-16 units (`sort()` in JavaScript). Lists keep their order. A number is whole, from 0 to 9007199254740991, written in plain digits; any other number is refused, also minus nought. `null`, `true` and `false` are written so. In a text only these are escaped: `"` and `\` with a backslash; backspace, tab, line feed, form feed and carriage return as `\b \t \n \f \r`; every other character below U+0020 as `\u00xx` with small hex digits. Everything else stands as itself, also `/`, U+007F and all letters outside ASCII. Nothing is normalized: an accented letter written as one character or as two gives two different texts. A broken surrogate, in a text or in a name, is refused before anything is signed. The result is turned into bytes as UTF-8, without a mark at the beginning.

Whoever checks says `unreadable` to a value that is refused here. It looks at values as `JSON.parse` gives them: `1.0` in a file is the number 1, and of a name that stands twice in one object the last one counts.

### 14.4 The challenge

The challenge is the SHA-256 of the canonical bytes, 32 bytes, given to `navigator.credentials.get`. In `clientDataJSON` it stands as base64url and is compared as text. The passkey signs `authenticatorData` followed by the SHA-256 of the bytes of `clientDataJSON`. The page asks with `userVerification: "required"` and `rpId` equal to `site`.

### 14.5 Public keys

Each key of a person is one entry in `people.json`. All its fields but `vouched` and `ended` are always there:

| Field | Holds |
|---|---|
| `id` | the id of the passkey, in base64url |
| `public` | the key as SubjectPublicKeyInfo in DER, in base64url: what `getPublicKey()` gives in the browser |
| `site` | the name the passkey belongs to, without a port (`example.com`) |
| `pages` | a list of at least one origin (`https://desk.example.com:8443`) |
| `from` | the moment the key was added |
| `until` | `null`, or the commit of the record with which the key ended |
| `vouched` | the text of `minions key 1` with `signed` beside its fields. A first key has no such field; it is never `null` |
| `ended` | who ended the key. It is there exactly when `until` is not `null`, and is never `null` itself |

`ended` has one of two shapes:

- **With a finger:** the text of `minions end 1` with `signed` beside its fields, like `vouched`.
- **On the person's word:** `{ "words", "at", "on" }`: the exact words, the moment, and the name of the computer where the command ran. It has no `form` and no `signed`, so nobody can take it for the person's signature.

**`until` alone ends a key.** The checker of an answer does not look at `ended`, only at `until`. A bad, missing or newer `ended` brings no key back and makes no old answer unreadable. The command `people` tells of a bad `ended`, and the key stays ended. An entry that ended before this field existed has none and stays as it is.

**`people.json` lies only in a repository that the members of the board alone can read,** never in a public one. It holds a person's words and the name of a computer beside the addresses of the pages. `people add`, `digits` and `end` refuse to write into a repository they know to be public.

`site` and `pages` are spelled as a browser spells them, also in `vouched`: small letters, no slash at the end, the port only when it is not the usual one. Any other spelling is `unreadable`. Whether `site` fits the pages is not checked, for the browser sees to it.

**The kind of the key decides the algorithm;** no field names it. The kind is read from the DER itself, so the word does not depend on what a library knows.

| Key | |
|---|---|
| P-256, long form, exactly 91 bytes | allowed: ECDSA with SHA-256 |
| RSA from 2048 bits | allowed: PKCS #1 v1.5 with SHA-256, for Windows Hello |
| everything else: Ed25519, other curves, shorter RSA | `refused-algorithm` |

`refused-algorithm` is only for a key of another kind, a curve with another name, or an RSA key that is too short. `unreadable` are bytes that are no key and an allowed key in another spelling: a short point, a point off the curve, any curve with its numbers written out in place of its name. The DER is exactly as an encoder writes it: a SEQUENCE over all the bytes, in it the SEQUENCE that begins with the name of the kind, and one BIT STRING, every length in its shortest form and nothing after it. This much is looked at in a key of any kind, before the kind itself.

The page offers `-7` and `-257` when a key is made. A session is always P-256.

### The 20 digits of a first key

They are made from the canonical text `{ "form": "minions digits 1", "person", "key", "public", "site", "pages" }`, with the fields as in `minions key 1`. Its SHA-256, all 32 bytes, is read as one whole number, the first byte the highest. The digits are its remainder after division by 10^20, with noughts in front up to 20. They are shown in five groups of four, `3447 7640 7652 7131 4412`; typed, the spaces may be missing. An entry that is `unreadable`, `refused-algorithm` or `id-taken` (part 6) gets that word and no digits.

Whoever compares the digits of a first key takes `site` and `pages` with it, and a computer that has seen them once treats any other as a first key again. This holds only because the digits cover both: digits of the public key alone would stay the same when somebody adds a page.

### 14.6 What is checked, in this order

The first check that fails gives the word. The checker needs no clock and no network. Every word but `good` and `unknown-form` is the code `bad-signature` of `say`; the word goes into `why`.

| | Check | Word |
|---|---|---|
| 0 | `form` is `minions says` with the number 1, not another. Nothing else is looked at, not even whether `signed` is there | `unknown-form` |
| 1 | form of the text and of `signed`, as in parts 1 and 2, with the point of a session | `unreadable` |
| 2 | `key` in the text is `key` in `signed` | `mismatch` |
| 3 | the person has this key among the keys that count | `unknown-key` |
| 4 | the entry of the key has every field of part 5, each spelled as said there, and no other. `ended` is not looked at | `unreadable` |
| 5 | its public key, part 5 | `unreadable` or `refused-algorithm` |
| 6 | `clientDataJSON` is UTF-8 and a JSON object, not a list. A mark at its beginning is passed over | `unreadable` |
| 7 | its `type` is `webauthn.get` | `wrong-kind` |
| 8 | its `challenge` is that of the text | `other-text` |
| 9 | its `origin` is one of the key's `pages`, character for character; `crossOrigin` is absent or `false`, not `null` | `wrong-page` |
| 10 | the first 32 bytes of `authenticatorData` are the SHA-256 of `site` | `wrong-site` |
| 11 | presence (bit 1) and verification (bit 4) are both set | `not-verified` |
| 12 | the signature of the passkey | `wrong-signature` |

A person's name and the id of a key each stand once in `people.json`. When the name in the text or the id in `signed` stands there twice, also under two people, check 3 says `unreadable`: nobody can tell which one is meant.

For a session, checks 8 to 12 are about its opening. Then:

| | Check | Word |
|---|---|---|
| 13 | `until` is at most 7200 seconds after `from` | `session-too-long` |
| 14 | `at` lies between `from` and `until`; both ends count. In a session that ends before it begins no moment does | `outside-session` |
| 15 | the signature of the session | `wrong-session-signature` |

**The checker answers** with the word and, for `good`, also with the strength (`finger` or `session`) and the page (`origin`). The page is for `doubts.json`. Minions asks for no strength. Front Desk refuses a session for what is `permanent` and for a text to agree.

**A new key** (`vouched`) is checked so. "Keys that count" are those that counted before it.

| | Check | Word |
|---|---|---|
| 0 | `form` in `vouched`, if there is one, is `minions key` with the number 1, not another | `unknown-form` |
| 1 | form of the entry, part 5, and of `vouched` | `unreadable` |
| 2 | public key of the new key, part 5 | `unreadable` or `refused-algorithm` |
| 3 | its id stands in no other entry of `people.json`: not under the same person, not under another, and not in an entry that has ended | `id-taken` |
| 4 | there is a `vouched` | `not-vouched`: a first key, which waits for its 20 digits |
| 5 | `person`, `key`, `public`, `site` and `pages` fit the entry it stands beside, `by` is `signed.key` | `mismatch` |
| 6 | `by` is not the new key itself | `unknown-key` |
| 7 | `session` is `null` | `finger-needed` |
| 8 | checks 3 to 12 above, for the key in `by` | the same words |

An entry with the same id is no other entry, but this one written anew, when three things hold: it stands under the same person, it has the same `public`, and it has not ended or has the same `until`. When the id stands twice already, it is taken.

**An address is changed** by writing the entry anew in its place, with the same id and public key and the new `pages`. Another key of the person vouches for it. **A first key changes its address by new digits alone:** it stays without `vouched` and is compared again on each computer. If a key that it once vouched for vouched for it, the two would hold each other up, and a computer that reads the file for the first time would find no first key. An address that is no longer used stays in `pages`, or the answers signed there would be refused.

**The end of a key** is checked so, before it is written:

| | Check | Word |
|---|---|---|
| 0 | `form` is `minions end` with the number 1, not another | `unknown-form` |
| 1 | form of the text and of `signed`, parts 1 and 2 | `unreadable` |
| 2 | `person` is the one whose key is to end, `by` is `signed.key` | `mismatch` |
| 3 | the person has the key that ends, in the whole list. Of its entry only `id` and `until` are looked at, so a key vouched for in a newer form can be ended too | `unknown-key`, or `unreadable` when the id stands twice or `until` is missing |
| 4 | its `until` is `null` | `already-ended` |
| 5 | `session` is `null` | `finger-needed` |
| 6 | `by` is among the person's keys that count, with an entry as in part 5 | `unknown-key` or `unreadable` |
| 7 | another key of the person counts, beside the one that ends | `last-key` |
| 8 | checks 5 to 12 of an answer, for the key in `by` | the same words |

The last key that counts ends only on the person's word to the lead.

**What an ending could be misused for.** Used again, it is `already-ended`: an ended id never comes back, so `at` needs no window and nothing is worked out from it. For another person or key it is `mismatch`. As an answer or a vouching it is `unreadable`, and its signature under one of them is `other-text`. Two things stay. Whoever holds one key that counts can end all the others, and a changed page can collect an ending and use it later. Neither brings a key in or signs an answer. Against both helps the person's word to the lead, which ends also the last key; then the person adds a new one.

**`ended` in an entry** is read afterwards by the command `people`, to say who ended the key. The word is about `ended` alone; the key stays ended whatever it is.

| | Check | Word |
|---|---|---|
| 0 | form of the entry, part 5, with no `ended` beside an `until` of `null` | `unreadable` |
| 1 | `form` in `ended`, if there is one, is `minions end` with the number 1, not another | `unknown-form` |
| 2 | `ended` is there and does not hold the person's words | `not-signed` |
| 3 | form of the text and of `signed` | `unreadable` |
| 4 | `person` and `key` fit the entry, `by` is `signed.key` | `mismatch` |
| 5 | `session` is `null` | `finger-needed` |
| 6 | checks 3 to 12 of an answer, for the key in `by`, which may have ended since | the same words |

#### A newer form

A page may get its update before a board. So `form` is looked at before everything else, also before unknown fields. It is `unknown-form` when it is exactly the name that belongs there, one space and a whole number from 1, of any length, without a nought in front, and the checker does not know that number: `minions says 2` for an answer, `minions key 2` in `vouched`, `minions end 2` for the end of a key. Everything else that is wrong with `form` is `unreadable`: another name, also one that belongs elsewhere, `minions says 02`, no form.

- **An answer.** `say` refuses with a code of its own, `unknown-form`, and has written nothing. This holds for everything, also for what cannot be undone. `answered` still goes before it. The page sends the same answer without `--signed`, with the same print, pick, words, files, person and moment. It stands as "not signed".
- **The opening of a session** has no `form` in `signed`, so a checker cannot see its number. `minions says 1` always goes with `minions opens 1`. A new form of the opening therefore comes only with a new number of the answer, and then the answer is `unknown-form`. A newer opening under an answer of form 1 is `other-text`: a fault of the page.
- **A key that vouches.** Nothing is sent again and nothing is written. The key does not count until the board has its update, and an answer signed with it is `unknown-key` there until then, so the page sends it without `--signed`. The other keys count as before.
- **The end of a key.** `end` refuses a newer text and writes nothing. In an entry that has ended, a newer `ended` changes nothing: the key is ended.

**What stays outside the checker:** which keys count (first keys, the signature in `vouched`, `until`, the history of `people.json`), whether `at` is still to come, whether the call fits the text, and doubts about the page.

**What the caller hands over:**

- **For an answer,** only the keys that count. It also leaves out a key whose `vouched` has a newer form; one left in is `unreadable`.
- **For a new key and for the digits,** the whole of `people.json`, with the keys that have ended. In a shorter list the checker cannot see that an id is taken. It then cannot tell either whether the key in `by` counts, so the caller asks that first.
- **For the end of a key,** two lists: the whole of `people.json`, and the same with only the keys that count. From the whole list alone the checker cannot see the last key, for a key that has not ended may still wait for its digits. In the examples the second list is `counting`.
- **For `ended` in an entry,** the whole of `people.json`.

**What falls to the command that writes `people.json`:** the checker sees no history. So an entry that has ended is never written over and never taken out, or the key of a lost phone could come back. An entry written anew takes the place of the old one and never stands beside it. A first key never gets a `vouched`.

**What falls to the command `end`:** it writes `until` and `ended` together, in the entry as it stands. `until` is the commit at the tip of the record when the command runs, never something from the text. It makes both lists from the newest `people.json`, just before it writes, and again when another write came between. Otherwise two keys that end each other at the same time would both go, and none would be left.

### 14.7 Questions a builder will ask

- **A field it does not know.** In the texts, in `signed` with its parts, in `vouched`, in an ending and in the entry of a key it is `unreadable`. Only what stands inside `ended` never makes an entry unreadable. A new field comes with a new number of the form, or an older program would pass over one that takes a right away. Only in `clientDataJSON` are unknown fields passed over, because browsers add them. Fields of `said` outside the text (`read`, `taken`, …) are not looked at.
- **Presence and verification.** Always both: for a finger, an opening, a vouching, an ending. Answers inside a session need no new touch.
- **Two pages under one name.** Both count when both stand in `pages` of that key. `site` has no port and is the same for both.
- **A key kept by a cloud** is as good as any. Its counter always says 0, so no counter is checked. The marks of a copy (bits 8 and 16) and all other bits are passed over.
- **One answer can have several valid signatures.** Never compare two answers by their signatures.
- **One finger opens a session for all boards.** The opening names no board; each answer does.

### 14.8 A limit

A changed page can have a session signed for a later date and use it when the page is right again, outside the window of `doubts.json`. Front Desk never takes a session for something `permanent` or a text to agree, and an ordinary answer in doubt works anyway, so what is lost is the mark "not signed". A finger can be prepared the same way, for a question that already stands; there only the message to the lead's thread before `used` shows it.

### 14.9 The list of keys, and which of them count

The private key never lies on the computer that serves the page. It is a passkey in the person's phone or computer, behind their face or finger, and the page and the boards know only the public half: agents have an administrator's rights on that computer, so a key lying there would sign for them.

The public halves stand in `.minions/people.json`, an ordinary file of the repository the board lies in and never a part of the record, since any agent can push to the record's branch:

```json
{ "form": 1,
  "people": [{ "name": "…", "keys": [{ "id": "…", "public": "…", "site": "…", "pages": ["https://…"], "from": "…", "until": null }] }] }
```

- It is as strong as the protection of its branch on the host, and no stronger. In a team it changes only through a pull request.
- **A first key counts on a computer once its 20 digits were compared there.** Six digits would be too few: a second key with the same six is made in half a minute. The first key of a person is as strong as the access to the computer on which its digits are typed.
- **A new key of a known person counts when a key of theirs that already counts has signed it** (`vouched`). Then no digits are compared on each computer again. With a signature that does not fit it does not count, and `people` says so.
- **A key that vouched and has ended** takes with it only what it vouched for after its end. "After" is read from the history of `people.json`, never from `at`: the newer key stays when its entry was in the file before the change that ended the other. That history goes on when the folder of the board gets another name.
- **A key that once ended never counts again,** also when a later list holds it without its end or does not hold it any more. An accident, such as a revert, brings no key back in silence: `people` tells of it.
- **`until` names a commit of the record:** only answers among its ancestors count. A date proves nothing, since git takes any date.
- **A list no one can read** as people, each with a list of keys, is told as `unreadable`. It is never taken for an empty one and never written over.

| Case | What holds |
|---|---|
| Lost phone | A passkey kept by a cloud is one key on all devices of its person. The phone leaves that account; if that is not certain, the key ends and the person makes a new one |
| All devices lost | A new first key, by its 20 digits on each computer. Old answers stay good |
| Somebody leaves | Their keys end |
| An agent writes words in a person's name | Possible; they show as not signed |
| A board in a public repository | It has no keys, and every answer there stands as not signed |

The commands, all with `--json`:

| Command | What it does |
|---|---|
| `people` | the people and their keys; whether each counts on this computer, and why not: `waits-for-digits`, `ended`, or the word of the checker. Also which commit of the list this computer has, so that a page says "ended" only when every computer has it. It fetches the newest list first, for 5 s at most and without asking anybody for a password; `fetched` says whether it could, `why` why not, `fetched_at` when the list was last brought |
| `people add --file <file>` | takes `{ "person", "entry" }`. With `vouched` it checks the signature and that the key in `by` counts; without, it writes a first key that waits for its digits. A new address goes the same way |
| `people digits "<person>" "<20 digits>"` | compares them with every key of that person that waits for its digits, and says which one it took; else `digits-differ` |
| `people end <id>` | with `--signed <file>`, the text `minions end 1` with `signed` beside its fields, or with `--words "…"` |

Each reads the whole list first, with the keys that have ended. A refusal is exit code 1 with the word, and nothing is written. The change goes in the way the repository takes changes, and the answer says which: through a pull request a key goes on counting until it is merged.
