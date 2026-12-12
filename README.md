# Workshop Frontend

A one-page site for a dance teacher. Visitors buy entry to a workshop, book a private lesson, or get in touch.

- `PLAN.md` is the task list, with the open questions and the defaults used until they are answered.
- `AGENTS.md` holds the rules every agent follows in this repo.
- `.mcp.json` and `.claude/settings.json` install the agent tooling for this project only: Astro docs, Context7, Stripe, Cloudflare and GSAP.

To build, use Node 22.23.4 or later, then run `npm ci && npm run build`. `npm run preview` serves the build locally.

For local secret scanning in the pre-commit hook, run `brew install gitleaks`. Without it the hook prints a notice and CI still scans.

## Continuous integration

Every pull request and every push to `main` runs lint, format check, typecheck, the check-the-checks proof, build, tests and a gitleaks secret scan (`.github/workflows/ci.yml`). `npm install` also installs the pre-commit hook (`lefthook.yml`) that runs gitleaks, eslint and prettier on staged files.
