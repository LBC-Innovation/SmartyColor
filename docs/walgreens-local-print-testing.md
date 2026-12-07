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

## File size limit: 10 MB

Walgreens Document Printing refuses an upload over 10 MB. To fit, the Walgreens PDF stores each inside page as pure black and white (1-bit) at 300 PPI, and re-saves the front cover as a JPEG at quality 82.

| Book | Size |
| --- | --- |
| First test book, 16 pages, full-color pages (before this change) | 14.3 MB, refused |
| Same book, 1-bit pages | 2.2 MB (about 107 KB a page, cover about 0.5 MB) |
| Estimate for 73 pages | about 8.5 to 9.5 MB, depending on how busy the drawings are |

- If a finished PDF is still over 10 MB, the purchase is blocked before charging ("This book is too large for Walgreens to accept...", `FILE_TOO_LARGE`).
- Orders saved before this change are rebuilt the next time they're downloaded, and the smaller copy replaces the stored one.
- Still to check on paper: very light gray detail turns into pure black or white. The Seek and find front page and the word-search keys have small text, so look at those printed.

## Where it shows up

- `/studio/new`: "Print locally" card. It opens a dialog: choose a print partner (Walgreens is the only one), search by zip code, pick a store, Continue. That starts an album like "Print as you go", and its book order opens on Print locally with that store already chosen (remembered in this browser only).
- Book order panel: the "Print locally" format card opens the same dialog, and finishing it selects the format and the store. The "Print partner" step says "Find a local print partner" until a store is chosen, and has the same partner select and store search inline. Then the instructions screen and "Download and continue to Walgreens".
- My orders: labelled "Print locally"; the order page shows the store, the instructions and the hand-off button.
- Admin: "Print locally" label and "Pickup store" row in the order drawer.

## Things to look at while testing

- Paper type to recommend (instructions currently say "pick either paper Walgreens offers").
- Whether "photo department" stores (`phi` filter) match stores that do Document Printing.
- The white edge stores leave around the full-bleed front cover.
- The Store Locator response has an `sdp` (same-day pickup) flag per store, which we don't use yet.
