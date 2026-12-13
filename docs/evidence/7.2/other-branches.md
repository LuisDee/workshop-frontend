# The accessibility harness run on other branches

Run on 2026-12-13 in scratch worktrees, with `tests/e2e/a11y-support.ts` and `tests/e2e/accessibility.spec.ts` copied in unchanged. The only edit in each worktree was exporting `coverOf` in `tests/e2e/fixtures.ts`, which this branch also does. No branch's own files were changed.

Command: `npx playwright test tests/e2e/accessibility.spec.ts --project=offline-desktop --project=phone-iphone-17`

## E4 front page (`task/3.1g-e4-front-page`, ee60e2b)

Axe: zero violations on every built page, both projects. Text over video: measured with no failure. Keyboard walk fails:

- Desktop and phone: the intro `<video>` is covered by `section.copy.lead` at a sample point (524,799 on desktop, 53,604 on phone).
- Desktop and phone: the "Sound on" button is covered by the `<video>` (796,79 on desktop, 229,50 on phone).
- Desktop: "Steph" and "Deja" show no pixel change between focused and blurred. Phone: "Buy now" and "Steph" the same.

The last group is unconfirmed. Chromium reports a `3px solid rgb(255, 255, 255)` outline on Steph and Deja, and WebKit reports `3px solid rgb(11, 9, 18)` on the "Buy now" link. A white or near-black mark on a surface of the same colour would be invisible, or the mark falls outside the screenshot clip. Check by eye.

## FAQ and policy pages (`task/5.7-faq-policy-pages`, PR 69)

Axe reports `target-size` on `/`, `/faq/`, `/privacy/`, `/refund/` and `/terms/`, both projects. The targets are the mailto link, `a[href="https://wa.me/15555550100"]` and two Instagram links in the contact list. `main` fixed the same fault for its `Contact` component in this branch (24 px minimum size and padding), so the branch needs that rule on its contact links.

The phone keyboard walk fails: "Steph" is covered by another `<a>` at 41,382.
