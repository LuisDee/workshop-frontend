# Workshop Frontend

A one-page site for a dance teacher. Visitors buy entry to a workshop, book a private lesson, or get in touch.

- `PLAN.md` is the task list, with the open questions and the defaults used until they are answered.
- `AGENTS.md` holds the rules every agent follows in this repo.
- `.mcp.json` and `.claude/settings.json` install the agent tooling for this project only: Astro docs, Context7, Stripe, Cloudflare and GSAP.

To build, use Node 22.23.4 or later, then run `npm ci && npm run build`. `npm run preview` serves the build locally.
