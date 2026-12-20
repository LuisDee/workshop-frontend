---
summary: Covers `npm run attendees`, the read-only list of who paid from the hosted D1 record, its CSV, its exit codes and the refusal to write buyer data into the repository.
---

# Attendees command

`npm run attendees [slug] [--csv [path]]` prints who paid for one workshop from the hosted payment record. A visitor sees none of it. Sources: `scripts/attendees.mjs`, `src/record/attendees-cli.ts`, `src/record/attendees-render.ts`, `src/record/reader.ts`.

## Sub-features

- `attendees-list` a paid, part refunded, refunded and disputed buyer each print with name, email, Instagram handle, paid, refunded, state and session id. A twin event counts once. Another product on the account never prints as a place.
- `attendees-unmatched` money tied to no place of the workshop prints in its own block headed as money, below the places, and prints even when no place exists.
- `attendees-cannot-answer` a missing variable (named), a refused token, an unknown database, a record that is behind, no network, unreadable rows, an empty record and a record with no place each exit 1 with a plain message and never print an empty list. An unknown slug or a bad option exits 2 and lists the real slugs.
- `attendees-read-only` the reader has only `selectRows`, sends exactly one `SELECT`, refuses `;` and any write before the network call, and fails when the answer says the database changed.
- `attendees-csv` the file has a BOM, CRLF, a header and plain decimal amounts. A name with a comma, quote, newline, CR or a leading `=`, `+`, `-`, `@`, TAB or CR round-trips through an RFC 4180 parser, with one leading `'` where a formula could start.
- `attendees-paths` the default file is in Downloads with mode 0600. A path in any git checkout, a name starting with `..`, a symlink to anywhere, or a folder symlinked into the repository is refused with exit 2 before the record is read.
- `attendees-terminal` an escape sequence in a name never reaches the terminal.

## How to get to it (user POV)

- The owner runs `npm run attendees` on a laptop with the three names from `.env.example` set, and a Cloudflare token that holds only D1 Read.

## Driving it

Preconditions:

- No browser and no preview. The proof is the unit run and, once, the hosted sandbox database.

- **Spec.** `npx vitest run tests/unit/attendees-*.test.ts tests/unit/record-*.test.ts`. Exit 0. The tests use a real Miniflare D1, rows from the real webhook handler and a stubbed `fetch`.
- **Journey.** `ATTENDEES_DATABASE_ID` picks the database: `70ef8875-8128-41b0-a629-c0753504120a` is production (real attendees), `b7d94b57-f117-4ea5-87d1-f583d55077f3` is the sandbox (test payments); see the section Two databases in `docs/decisions/payment-record.md`. With the three variables set, run `npm run attendees`. While the database is empty it prints "The record is empty" on stderr and exits 1. Run it with no variables to see the missing names and exit 1, and `npm run attendees nope` to see exit 2.

Evidence: the spec run exit 0. The hosted sandbox run needs the owner's D1 Read token, which this task did not have.

## Gotchas

- `--csv` followed by a word that is a workshop slug reads the word as the slug. Give a path with a slash or a dot.
- Every Instagram handle starts with `@`, so the CSV holds `'@handle`.
- Payments made before task 6.16 carry no workshop label and do not list.
- Never run it with the token in a shared shell history. Put it in `.env`.
