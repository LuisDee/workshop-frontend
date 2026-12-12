# Workshop Frontend: rules for agents

Goal: one page where a visitor buys entry to a dance workshop, books a private lesson, or contacts the teacher. The page must look and move like award-level work, and the payment must reach the right Stripe account every time.

The task list is `PLAN.md`. Take one task, finish it, prove it, open one pull request.

## Stack

Astro (static output), TypeScript strict, GSAP with Lenis for motion, Stripe Payment Links for payment, Cal.com for private lessons, Cloudflare for hosting. There is no database and no login.

## Rules that protect the money path

1. The buy control is a plain `<a href>` to Stripe. It works with JavaScript off, with GSAP broken, and before the video loads. No script may be needed to reach checkout.
2. Workshop facts (title, date, venue, price, currency, capacity) live once, in `src/content/workshops/`. The page, the structured data and the Stripe objects are all derived from that file. Never type a price or a date anywhere else.
3. Stripe objects are created and changed only by the sync script in `scripts/`. Do not create products, prices or links by hand in the Dashboard, and do not create them through the Stripe server tools. Use those tools to read and to work in the sandbox.
4. Live Stripe keys never touch a laptop or a preview deploy. Keys come from the environment, are parsed once at the boundary, and the build fails when the key mode does not match the environment.
5. No secret is committed. `.env.example` lists names only.

## Rules that protect the look

6. `DESIGN.md` is the contract for colour, type, spacing and motion. Change the contract first, then the code.
7. Content is visible without JavaScript. Motion code adds to a finished page. It never hides content that only a script can reveal.
8. Every motion has a reduced-motion version, and every scroll scene can be frozen at a fixed progress for screenshots.

## Rules for proving work

9. A task is done when `npm run verify` passes and the evidence the task names exists under `evidence/`. "It builds" is not proof.
10. Tests assert what a visitor or Stripe can observe. Do not assert internals, and never weaken a test to make it pass. If a test looks wrong, say so and stop.
11. Drive the real page in a real browser before you claim a visual or motion change works. Use the `verify-workshop` skill once task 2.9 has created it.

13. A task that adds or changes something a visitor can see or do adds or updates its file under `.claude/skills/verify-workshop/features/` and runs that journey once. The first three features after the skill was written added none (2026-12-12).

12. Phone checks use Playwright's device list on WebKit (`devices['iPhone 17']` and the like), which gives the page the height a phone browser really leaves it. Never type a phone size by hand: `390x844` is the whole screen, and on 2026-12-12 a hero that passed at that size hid the dancers' faces on the owner's phone.

## Where to look things up

Read current docs before writing from memory: the `astro-docs` server, Context7, the GSAP skills, the Stripe skills and the Cloudflare skills are installed for this project in `.mcp.json` and `.claude/settings.json`.

The owner's other repositories are not precedent for this one. Follow the field's current practice.

## Git

Conventional commits, lowercase (`feat(scope): subject`). No line that credits a model or a tool. One branch and one pull request per task.
