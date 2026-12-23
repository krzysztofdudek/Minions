import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonical, printOf } from '../../lib/print.mjs';

const SHOWN = {
  "short": "Old orders in the export",
  "text": "Should the export leave out orders older than two years?",
  "context": "The export takes four minutes, because it reads every order since 2019. Almost nobody opens the old ones.",
  "details": null,
  "options": [
    {
      "choice": "Leave them out",
      "code": null,
      "leads": "The export takes twenty seconds. Older orders stay in the archive.",
      "act": [
        "drop",
        "13@5e6f7a8b"
      ],
      "does": "drops card 13 (Make the export of old orders faster)",
      "recommended": "Nobody asked for an old order since March.",
      "preview": null
    },
    {
      "choice": "Keep all of them",
      "code": null,
      "leads": "The export stays slow until card 13 is done.",
      "act": null,
      "does": null,
      "recommended": null,
      "preview": null
    }
  ],
  "reach": {
    "scopes": [
      [
        "card:12"
      ]
    ],
    "says": "card 12"
  },
  "agree": null,
  "steps": null,
  "files": [],
  "links": [],
  "weight": 2,
  "stands": "Card 12 waits.",
  "stands_short": "the export",
  "meanwhile": "The other cards of the export go on.",
  "without": null,
  "permanent": false,
  "by": null
};

test('the print of what a person is shown is the one another program counts from the same values', () => {
  assert.equal(printOf('k7f3a90c2', 'Q804', 'question', '2026-12-23T09:58:10Z', SHOWN), '1:fa551357ef973792f685dc604c777a518376f8ce651b8a7d56628e8d97ba61fc');
});

test('canonical JSON orders keys by their code units and writes numbers and characters outside the basic plane as RFC 8785 does', () => {
  const astral = String.fromCodePoint(0x1f600);
  const high = String.fromCharCode(0xfb33);
  assert.equal(canonical({ [high]: 1, [astral]: 2, b: [1e21, 1e-7, -0, 4.5, 333333333.33333329], a: null }), `{"a":null,"b":[1e+21,1e-7,0,4.5,333333333.3333333],"${astral}":2,"${high}":1}`);
});
