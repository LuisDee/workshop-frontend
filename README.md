# Workshop Frontend

A one-page site for a dance teacher. Visitors buy entry to a workshop, book a private lesson, or get in touch.

- `PLAN.md` is the task list, with the open questions and the defaults used until they are answered.
- `AGENTS.md` holds the rules every agent follows in this repo.
- `.mcp.json` and `.claude/settings.json` install the agent tooling for this project only: Astro docs, Context7, Stripe, Cloudflare and GSAP.

To build, use Node 22.23.4 or later, then run `npm ci && npm run build`. `npm run preview` serves the build locally.

For local secret scanning in the pre-commit hook, run `brew install gitleaks`. Without it the hook prints a notice and CI still scans.

## Checking a change

- `npm run verify` runs every gate that CI runs, keeps going after a failure, and writes `evidence/verify.json`.
- `npm run doctor` says whether this machine is ready to drive the page: Node, dependencies, browsers, port, offline mode, no live Stripe key.
- `npm run sabotage` breaks the page in named ways (`scripts/sabotage/`, one patch per file) in throwaway copies and fails unless the end-to-end suite catches each one. `--only <name>` runs one patch.
- To add a gate, add one file `scripts/gates/NN-<name>.mjs` that default-exports `{ name, script, setup?, changes? }`, and its npm script. Files load in file name order, so pick a number that puts the gate where it should run. A file that fails to load or has a bad shape stops the run. CI picks it up from the same list.
- To add a seeded fault for `check-the-checks`, add one file `scripts/faults/checks/<slug>.mjs` that default-exports an object with a `kind` (`mutation`, `command`, `type`, `format`, `lint`, `rule`, `script`, `sync` or `hook`) and the fields that kind needs. A `mutation` fault lists its `changes`, one or more files each with `content` or an `edit`; `scripts/lib/fault-registry.mjs` lists them. Seeded gate faults go one per file in `scripts/faults/gates/` and `scripts/faults/phones/`. Shared seed helpers live in `scripts/lib/fault-seeds.mjs` and `scripts/lib/gate-seeds.mjs`. A file that fails to load, has a bad shape or repeats a name stops the run, and `tests/unit/faults-registry.test.ts` pins the required faults by name.
- To add a lint rule block, add one file `eslint/blocks/NN-<name>.mjs` that default-exports one config object or an array of them. Blocks load in file name order and later blocks override earlier ones, so the number matters. Shared constants live in `eslint/shared.mjs`.

## Continuous integration

Every pull request and every push to `main` runs each gate in `scripts/gates/` as its own job: lint, format check, typecheck, the check-the-checks and check-the-gates proofs, build, tests, incremental mutation testing, the flake repeat of changed specs, a dependency audit, Lighthouse budgets, sabotage and a gitleaks secret scan (`.github/workflows/ci.yml`). No job is filtered by path: a gate with a `changes` list in the manifest still reports on every pull request, and passes in seconds saying why when nothing it watches changed (`node scripts/gates.mjs has-work <gate>`). `npm install` also installs the pre-commit hook (`lefthook.yml`) that runs gitleaks, eslint and prettier on staged files.

- Audit policy: a finding at high or critical fails the `audit` gate whether or not a fix exists, unless `.nsprc` lists its id with a note and an expiry within 30 days. Dev tooling is in scope. Moderate and low findings are reported, not gated.
- Lighthouse budgets and how they were measured are in `docs/decisions/lighthouse-budgets.md`. `node scripts/lighthouse-variance.mjs` re-measures them (30 separate runs by default); set `LHCI_PORT` to run beside another preview.
