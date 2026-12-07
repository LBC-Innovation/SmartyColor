# Print locally at Walgreens: testing notes

Spike branch `spike/walgreens-local-print`. Migration 0065 is applied to production (2026-12-07).

## Turning it on locally

- It's a per-account switch, like Story book and Word Search: Admin → Customers → open the account → turn on **Print locally (Walgreens)**. Reload the studio afterwards so the account picks it up.
- Without `WALGREENS_API_KEY` and `WALGREENS_AFF_ID` the store search returns "Sample Store 1–3". That is expected.
- Hide the option for everyone at once: set `book.walgreens_local` to not billable (or $0) on /admin/pricing.

## Page limit: 75 sheets, 73 of them yours

Walgreens binds up to 75 single-sided sheets. Our file always adds 2 (color front cover, color back cover), so the inside holds **73 pages**. Everything below counts toward the 73:

| What | Pages it adds |
| --- | --- |
| Each coloring page | 1 (single-sided, no blank backs) |
| Seek and find front page | 1 per 50 hidden items (`SEEK_ITEMS_PER_FRONT_PAGE`), usually 1 |
| Word Search answer keys | 1 per 6 puzzles (`WORD_KEYS_PER_PAGE`) |
| Blank or lined pages you insert | 1 each |
| Gift note, when there is one | 1 |

Example: 60 coloring pages + 1 seek front page + 12 word-search puzzles (2 key pages) = 63 inside, 65 sheets.

Over the limit, the Walgreens card in the format picker is greyed out with "Walgreens binds up to 73 pages plus the covers, you have N", and the checkout blocks with the same reason.

## Where it shows up

- `/studio/new`: "Print locally at Walgreens" card. It starts an album like "Print as you go"; that album's book order then opens with Walgreens chosen (remembered in this browser only).
- Book order panel: Walgreens card, "Pickup store" step, instructions screen, "Download and continue to Walgreens".
- My orders: labelled "Print locally"; the order page shows the store, the instructions and the hand-off button.
- Admin: "Walgreens pickup" label and "Pickup store" row in the order drawer.

## Things to look at while testing

- Paper type to recommend (instructions currently say "pick either paper Walgreens offers").
- Whether "photo department" stores (`phi` filter) match stores that do Document Printing.
- The white edge stores leave around the full-bleed front cover.
- The Store Locator response has an `sdp` (same-day pickup) flag per store, which we don't use yet.
