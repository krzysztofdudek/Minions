#!/bin/sh
set -eu

case "${1:-}" in
  ''|*[!0-9]*) echo "usage: scripts/demo.sh <port> [<allow-host>]" >&2; exit 2 ;;
esac
port=$1
allow=${2:-}

here=$(cd "$(dirname "$0")/.." && pwd)
cli="$here/skills/minions/scripts/minions.mjs"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
repo="$tmp/brindle"
wts="$tmp/worktrees"
mkdir -p "$repo" "$wts"
export MINIONS_WORKTREES="$wts/{name}"

git -C "$repo" init -q -b main
git -C "$repo" config user.name Demo
git -C "$repo" config user.email demo@example.com
git -C "$repo" config commit.gpgsign false
cd "$repo"

commit() {
  git -C "$1" add -A
  git -C "$1" commit -q -m "$2"
}

work() {
  mkdir -p "$(dirname "$1/$2")"
  printf '%s\n' "$3" > "$1/$2"
  git -C "$1" add -A
  git -C "$1" commit -q -m "$4"
}

m() {
  node "$cli" "$@" --root "$repo"
}

NO=
card() {
  out=$(m add "$@")
  NO=$(printf '%s\n' "$out" | awk '/^[0-9]+ /{ print $1; exit }')
  case "$NO" in ''|*[!0-9]*) echo "no card number in: $out" >&2; exit 1 ;; esac
}

printf '# Brindle\n\nAn invoicing desktop app for small firms.\n' > README.md
printf '{ "name": "brindle", "version": "0.1.0" }\n' > package.json
commit "$repo" "Start Brindle"
mkdir -p src
printf 'export const sample = { lines: [{ qty: 2, price: 40 }], vat: 0.23 };\n' > src/invoice.js
commit "$repo" "Add the invoice model"
printf 'export const clients = [];\n' > src/clients.js
commit "$repo" "Add the client list"
mkdir -p tests
printf "test('a line adds up', () => {})\ntest('tax is added once', () => {})\ntest('rounding keeps two decimals', () => {})\n" > tests/totals.test.js
commit "$repo" "Add tests for the totals"

m init "Brindle is an invoicing desktop app for small firms. It has to send its first invoice to a paying client this quarter." --words "Brindle has to send its first invoice to a paying client this quarter." --check "fast=node -e 0" --mode balanced >/dev/null

m tag invoicing --title "Invoice numbers and totals" --c "[run] a two-line invoice adds up with its tax" --words "The totals come first: a wrong total costs a client." >/dev/null
m tag preview --title "The invoice preview" --c "[see] the preview reads like a paper invoice" --words "The preview is what the client sees." >/dev/null
m tag clients --title "Client records" --c "[see] a client can be found in under ten seconds" --words "Clients are the firm's whole book." >/dev/null
m tag ux-later --title "Later: export polish" --c "[see] an exported spreadsheet opens with clean columns" --words "Not before the first paying client." >/dev/null
m tag ux-later --park --why "after the first paying client" --words "Park it until the first paying client." >/dev/null

m decide "Amounts show two decimals and the currency code, never a bare sign" --scope worker --words "Two decimals, and the code next to every amount." >/dev/null
m decide "Do not change the tax rules without asking me first" --boundary --scope all --words "Ask me before any change to the tax rules." >/dev/null

card "Totals live in one module" --why "The preview and the PDF must agree on every total." --probe "test -f src/totals.js" --area invoices --tag invoicing --words "The totals come from one module."
A=$NO
card "Invoice numbers run in order" --c "[run] the second invoice gets the number after the first" --area invoices --tag invoicing --ref jira:BRN-12 --words "No gaps in the numbers."
B=$NO
card "The preview shows the invoice header" --c "[owner] the owner signs off the layout of the header" --area preview --tag preview --words "The header is the first thing the client reads."
C=$NO
card "Clients can be searched by name" --c "[see] search finds a client by part of the name" --area clients --tag clients --words "Search by any part of the name."
D=$NO
card "Export an invoice as PDF" --c "[run] the export writes a PDF that opens" --area export --tag reports --words "A PDF the client can open."
card "VAT numbers are checked" --c "[run] an invalid VAT number is refused" --area clients --tag clients --ref jira:BRN-14 --ref meet:2026-11-28-kickoff --words "No invoice goes to a wrong VAT number."
card "Overdue reminders" --c "[see] the reminder reads like a plain letter" --area reminders --tag reports --words "Plain words, no threats."
card "Currency shows next to every amount" --c "[see] each amount in the preview shows its currency code" --area preview --tag preview --words "Never a bare number."
card "Tax rate per product" --c "[run] a product at 5 percent tax adds 5 percent to its line" --area invoices --tag invoicing --ref jira:BRN-12 --words "Each product has its own rate."
card "Onboarding asks for the company name" --c "[see] the first screen asks for the company name" --area onboarding --tag onboarding --words "The company name comes first."
card "Send the invoice by e-mail" --c "[see] the e-mail carries the PDF" --area mail --tag reports --words "The invoice goes out from Brindle itself."
J=$NO
card "Bank details in the footer" --area invoices --tag invoicing --words "The bank account is printed on every invoice."
card "The invoice date defaults to today" --c "[run] a new invoice is dated today" --area invoices --tag invoicing --words "Today, unless I change it."
card "The client summary lists unpaid invoices first" --c "[see] unpaid invoices come first in the summary" --area clients --tag clients --words "Unpaid first."

card "Offer a dark theme for the preview" --kind idea --by w2 --why "The preview is bright at night." --plain "Late at night the invoice preview is a white glare. Without a dark version, checking invoices after hours tires the eyes."
card "Show the tax split on the client summary" --kind idea --by r1 --why "summary.js sums gross only; the split is in invoice.js" --plain "The client summary shows only one total. When a client asks how much of it was tax, you have to open each invoice."
card "Let the firm pick its invoice number format" --kind idea --by w2 --ref jira:BRN-12 --plain "Every invoice number looks the same in every firm. A firm that already numbers its invoices its own way cannot keep doing so."
card "Keep a log of every exported PDF" --kind idea --by r1 --plain "Nothing records which invoices were exported. If a client says they never got one, you cannot check."

card "Brindle has a name and an icon" --done --note "agreed at the first meeting" --tag onboarding --words "Brindle it is."
card "The invoice model keeps net and gross apart" --done --note "src/invoice.js since the first commit" --tag invoicing --words "Net and gross are two numbers."

card "Export the clients as a spreadsheet" --c "[see] an exported spreadsheet opens with clean columns" --tag ux-later --words "Later."
card "Pretty print the export log" --tag ux-later --words "Later."

card "Import clients from a spreadsheet" --c "[run] an import of ten clients lists ten clients" --area clients --tag clients --words "Import later."
P1=$NO
card "Several users on one firm account" --c "[see] two users see their own drafts" --area accounts --tag onboarding --words "One user for now."
P2=$NO
m defer "$P1" "$P2" --why "not before the first paying client" --words "Not now." >/dev/null

card "Multi-currency invoices" --c "[run] an invoice in euros and dollars" --area invoices --tag invoicing --words "One currency first."
X=$NO
m drop "$X" --why "Brindle bills in one currency at first" --words "One currency, for now." >/dev/null

m ask "Which mail service sends the invoices?" --context "Invoices go out by e-mail. The built-in sender works today; the firm's own mail server needs its address and password first." --option "the built-in one => invoices go out at once, from a shared sender address" --option "the firm's own server => invoices come from the firm's own address, once its details are set" --recommend 2 --because "customers trust mail from the firm's own address" --blocks "$J" --to owner >/dev/null
m ask "Should a credit note keep the number of the invoice it corrects?" --context "A credit note corrects an invoice that was already sent, and both are kept for the tax office." --option "keep the original number => the two are easy to match, but one number stands on two papers" --option "give the credit note a new number => every paper has a number of its own" --recommend 2 --because "numbers that never repeat are what a tax office expects" --meanwhile 2 --to owner >/dev/null

out=$(m dispatch "$A" "$B" "$C" --json)
wt=$(printf '%s\n' "$out" | sed -n 's/.*"worktree":"\([^"]*\)".*/\1/p')
work "$wt" src/totals.js 'export const total = (lines, vat) => lines.reduce((sum, l) => sum + l.qty * l.price, 0) * (1 + vat);' "$A: the totals come from one module"
work "$wt" tests/totals.test.js "test('a line adds up', () => {})" "$A: one test covers the totals module"
work "$wt" src/numbering.js 'export const next = (last) => last + 1;' "$B: invoice numbers run in order"
(cd "$wt" && m report B1 --done all --note "totals and numbering are in src/" >/dev/null)

cat > "$tmp/invoice-preview.html" <<'HTML'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Brindle: invoice preview</title>
<style>
  body { margin: 0; padding: 32px; background: #f4f1ea; font-family: system-ui, sans-serif; color: #1d1b16; }
  .page { max-width: 720px; margin: 0 auto; background: #fff; padding: 40px 48px; box-shadow: 0 1px 3px rgba(0,0,0,.15); }
  header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #1d1b16; padding-bottom: 16px; }
  h1 { font-size: 22px; margin: 0; letter-spacing: .02em; }
  .meta { font-size: 13px; color: #5b564c; text-align: right; line-height: 1.6; }
  .bill { font-size: 14px; margin: 20px 0 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 24px; font-size: 14px; }
  th, td { padding: 8px 6px; border-bottom: 1px solid #e3ded2; text-align: left; }
  th:not(:first-child), td:not(:first-child) { text-align: right; }
  .totals { margin-top: 20px; margin-left: auto; width: 260px; font-size: 14px; }
  .totals div { display: flex; justify-content: space-between; padding: 4px 0; }
  .totals .due { font-weight: 600; border-top: 2px solid #1d1b16; margin-top: 6px; padding-top: 8px; }
  footer { margin-top: 40px; font-size: 12px; color: #5b564c; }
</style>
</head>
<body>
<div class="page">
  <header>
    <h1>Invoice 2026-014</h1>
    <div class="meta">Alder Street Demo Ltd<br>Issued 4 Dec 2026<br>Due 18 Dec 2026</div>
  </header>
  <p class="bill">Bill to: Birch Joinery, 12 Mill Lane</p>
  <table>
    <thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Amount</th></tr></thead>
    <tbody>
      <tr><td>Oak door, 80 cm</td><td>2</td><td>EUR 240.00</td><td>EUR 480.00</td></tr>
      <tr><td>Fitting and delivery</td><td>1</td><td>EUR 60.00</td><td>EUR 60.00</td></tr>
    </tbody>
  </table>
  <div class="totals">
    <div><span>Net</span><span>EUR 540.00</span></div>
    <div><span>VAT 23%</span><span>EUR 124.20</span></div>
    <div class="due"><span>Total due</span><span>EUR 664.20</span></div>
  </div>
  <footer>Bank: 00 0000 0000 0000 0000 0000 0000 · Thank you for the order.</footer>
</div>
</body>
</html>
HTML
m exhibit "$C" "$tmp/invoice-preview.html" --caption "The invoice header and totals at their real size" --by w1 >/dev/null

out=$(m dispatch "$D" --json)
wt=$(printf '%s\n' "$out" | sed -n 's/.*"worktree":"\([^"]*\)".*/\1/p')
work "$wt" src/clients-search.js 'export const search = (clients, text) => clients.filter((c) => c.name.toLowerCase().includes(text.toLowerCase()));' "$D: search finds clients by part of the name"

cat > "$tmp/agent.mjs" <<'JS'
const say = (text) => [{ type: 'assistant', message: { content: [{ type: 'text', text }] } }];
let calls = 0;
const use = (name, input, output) => {
  const id = `toolu_demo_${++calls}`;
  return [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: output }] } },
  ];
};
const bash = (command, output) => use('Bash', { command }, output);
const start = [
  [{ type: 'system', subtype: 'init', cwd: process.cwd(), tools: ['Bash', 'Read', 'Edit'] }],
  say('I will read the brief and the cards of the batch first.'),
  bash('minions brief B2', '# Worker brief · batch B2\n1 card in clients'),
  bash('git status --short', ''),
  bash('ls src', 'clients.js  clients-search.js  invoice.js  numbering.js  totals.js'),
  use('Read', { file_path: 'src/clients.js' }, 'export const clients = [];'),
  say('The search has to match any part of the name, in any case.'),
  bash('node --test', 'tests 10 of 12 passed\nnot ok 11 - search finds Joinery from "join"\nnot ok 12 - search ignores the case of the name'),
  use('Grep', { pattern: 'includes', path: 'src' }, 'src/clients-search.js: c.name.includes(text)'),
  use('Edit', { file_path: 'src/clients-search.js' }, 'The file has been updated.'),
  say('Both sides are lower-cased before the match now.'),
  bash('node --test', 'tests 12 of 12 passed'),
  bash('git add -A', ''),
  bash('git commit -m "search by any part of the name"', '1 file changed'),
  say('Checking the empty list: no client, no match, no error.'),
  say('Checking a name with a hyphen: Birch-Oak Joinery.'),
  say('Checking a name with spaces around it.'),
];
const steps = [
  say('The search goes through src/clients-search.js.'),
  use('Edit', { file_path: 'src/clients-search.js' }, 'The file has been updated.'),
  bash('node --test', 'tests 12 of 12 passed'),
  say('Checking a name with an accent: Łódź Joinery.'),
  bash('minions run fast', 'minions · R7 fast green · 1 s'),
  [{ type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } }],
  say('Writing the report for the batch.'),
];
const print = (lines) => lines.forEach((l) => console.log(JSON.stringify(l)));
start.forEach(print);
let i = 0;
const tick = () => {
  print(steps[i % steps.length]);
  i += 1;
  if (i < 400) setTimeout(tick, 2500 + Math.floor(Math.random() * 2500));
};
tick();
JS
m set wip 2 >/dev/null
m set runner.worker.cmd "node \"$tmp/agent.mjs\" {prompt}" --words "A stand-in worker for the demo: it only prints lines." >/dev/null
m set runner.worker.output claude-stream --words "Read the stand-in's lines as a stream." >/dev/null

echo "board: $repo"
if [ -n "$allow" ]; then
  set -- --allow-host "$allow"
else
  set --
fi
# the engine's agents run detached, so they outlive the server unless they are stopped after it
stop_agents() {
  m board --json | node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { for (const a of JSON.parse(s).agents) if (a.alive) console.log(a.label); })' | while read -r a; do
    m stop "$a" --words "The demo board is closing." >/dev/null || true
  done
}
m set engine.tags invoicing --words "Invoicing first: a wrong total costs a client." >/dev/null
node "$cli" serve --port "$port" --host 0.0.0.0 --root "$repo" --drive --words "Drive the demo board." "$@" &
pid=$!
close() {
  trap '' INT TERM
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  stop_agents || true
  rm -rf "$tmp"
}
trap close EXIT
trap 'exit 0' INT TERM
wait "$pid"
