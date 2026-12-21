# CI: which jobs skip on a pull request

Reference for `.github/workflows/ci.yml`.

## What skips

On a pull request, four jobs can skip when no changed file is one a browser sees:

- `check-the-phones`
- `lighthouse`
- `sabotage`
- the Playwright half of `test`. The `test` job runs `npm run test:unit` instead of `npm run test`, so the unit tests still run on every pull request.

A skipped job still starts, prints `SKIP no changed file is one a browser sees` and finishes green. Required checks and the fleet board read it as passed. The workflow has no `paths` filter, because a filter would leave the required checks pending.

## When

The job skips only when all of these hold:

1. The event is `pull_request`. The workflow passes it as `GATES_EVENT`.
2. The list of changed files is not empty.
3. Every changed file matches a glob in `BROWSER_FREE` and none in `BROWSER_DRIVERS`. Both lists are in `scripts/lib/browser-change.mjs`.

A file that matches no `BROWSER_FREE` glob counts as browser-visible. When unsure, the browsers run. So do these cases: the workflow file, `package.json`, `package-lock.json`, `src/pages/`, `src/content/`, `public/`, `tests/e2e/` and any script a browser job executes.

Markdown under `src/` and `.claude/skills/` is browser-visible. Other markdown, `docs/` and `evidence/` are not.

## Why

The free plan runs about 20 jobs at once. The browser and phone matrix is most of the cost of a pull request, and open pull requests queue behind each other. A change to scripts, the payment record, the email code or docs cannot change what a browser sees. Stripe code is not on that list, because the offline checkout page and the availability reader import `src/stripe/`.

## What never skips

`push` to `main`, `schedule` and `workflow_dispatch` run every job. `GATES_EVENT` is anything other than the literal `pull_request`, so the skip rule does not apply.

## Add a path

- A path that never changes what a browser sees: add a glob to `BROWSER_FREE`.
- A script that a browser job runs, or that decides which jobs run: add a glob to `BROWSER_DRIVERS`. It wins over `BROWSER_FREE`, because everything under `scripts/` is free by default.
- A new browser gate: add `withoutBrowser` to its file in `scripts/gates/`. The value is `'skip'`, or the name of an npm script that exists in `package.json`.

Then run `npx vitest run tests/unit/browser-change.test.ts`.

## Ask why a gate runs

```sh
GATES_EVENT=pull_request GATES_BASE=origin/main node scripts/gates.mjs why lighthouse
GATES_EVENT=pull_request GATES_BASE=origin/main node scripts/gates.mjs has-work lighthouse
```

`why` prints the reason. `has-work` prints `true` or `false`. Leave `GATES_EVENT` unset to see the answer for a push.
