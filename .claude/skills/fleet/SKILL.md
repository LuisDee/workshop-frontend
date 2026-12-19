---
name: fleet
description: Run this repo's build as an overseer session with Sonnet panes. Launch panes, assign /start-task work, pass messages on the shared board, and gate pull requests on playbook evidence.
disable-model-invocation: true
---

# Fleet

One overseer session thinks, assigns, checks and merges. Sonnet panes in the same WezTerm window do the work,
each in its own git worktree, each task started with `/start-task` and a brief. Tools in this folder:

| Tool | What it does |
|---|---|
| `fleet` | `up <Name> <colour>` splits a pane, makes the worktree, starts Sonnet, runs `/color` and tints the background. `assign <Name> <task> <playbook> [waive]` clears the session and types `/start-task` with the brief. `say`, `look`, `paint`, `down`. |
| `board` | The shared message board. `post`, `read`, `wait`, `tail`, and `hook` for the pane hooks. |
| `fleet-check` | Run at each wake, or `fleet-check --wait` to sleep until a decision is needed. |
| `comply` | `report [Name]` lists what each pane has and has not done since its assignment. `gate` is the pane hook that refuses bad Agent calls and early pull requests. |

`pane-settings.json` wires `board hook` and `comply gate` into each pane with `claude --settings`.

## Set up

The tools run from a fleet home outside the repo, which also holds state, briefs and raw media:

    mkdir -p ~/dev/workshop-fleet/briefs
    for f in board comply fleet fleet-check pane-settings.json; do ln -sf "$PWD/.claude/skills/fleet/$f" ~/dev/workshop-fleet/$f; done

Run `fleet` from the overseer's own pane; new panes split inside that window. Gleipnir must be installed
(`~/dev/gleipnir`): `comply` reads each playbook's steps with Gleipnir's own parser, `tools/trial.py`.

## The loop

1. Write `briefs/<task>.md`: outcome, "Done when" as the whole bar, scope in and out. Under 40 lines. Rules that
   hold for every task live in the session-start note (`USAGE` in `board`), not in briefs.
2. `fleet up <Name> <colour>`, then `fleet assign <Name> <task> <playbook>`. Research tasks use `investigation`
   with the waiver `no-comments`. Code tasks use `feature` or `bug-fix`.
   Pick the task's principles from the index in the start-task hub and pass them as `+principle-...`: tests take
   test-behavior-not-implementation and prove-it-works; research takes find-the-idiom and attack-the-premise;
   boundaries and schemas take boundary-discipline and type-system-discipline; scripts that write take
   make-operations-idempotent; tooling takes build-the-lever and encode-lessons-in-structure.
3. `env BOARD_AS=Overseer board wait 3600` as a background command, by itself. It returns posts that are already
   unread, so do not run `board read` in the same background command: its output stays hidden until the wait
   ends, and a `done` once sat unseen for 13 minutes that way (2026-12-12).
   costs no tokens, and it ends when a pane posts to Overseer.
4. On `done`: `comply report <Name>`, then check the pull request yourself from a clean clone. Run what the brief's
   "Done when" says, check registry facts against the registry, read the diff. Merge only then. Panes never merge.
   Stop every server you start and confirm its port is free (`lsof -nP -iTCP:<port> -sTCP:LISTEN`): on 2026-12-12 a
   preview server left over from one check made the next pane's browser tests fail.
5. On `blocked`, `ask` or `idle`: `fleet look <Name>`, answer with `fleet say <Name> <text>`.
6. When a pane deviates, find why and change `comply`, `board` or the brief template so the next pane cannot.
   Add a test for the new rule in `test_comply.py` or `test_board.py`.

## Board rules

- One append-only file, one line per post: time, from, to, kind, task, text. Kinds: `claim done blocked ask answer note idle`.
- A post is 240 characters at most and points at evidence (path, commit, link). It never carries content.
- Each reader has a cursor. A read returns only unread posts addressed to that reader or to `all`.
- Delivery is by hook, on a tool call the pane was making anyway. A pane never polls. With nothing unread the
  hook prints nothing. Subagents are skipped so they cannot consume the pane's posts.
- A pane that stops with unread posts is held until it handles them. A pane that stops mid-task without a
  `done`, `blocked` or `ask` post is reported to Overseer as `idle`, once.
- `fleet say` posts and then types one word into the pane, which wakes an idle pane; the hook delivers the post.

## What the gate refuses

- An Agent call with no `subagent_type`, without the `worker.md` first line, or on a model above Sonnet.
- `gh pr create` until: the task's playbook and Opening a PR were read to the last line; a task list file
  exists in `state/tasklists/`; every skill and agent the playbook's steps name was opened or started;
  `comment-sicko` ran; a reviewer seat (`codex exec`, `agy --print`, or `claude -p ... --model opus`) ran; `npm run verify` ran after the last
  edit (once the script exists); the title is `type(scope): subject`; the body has only the worker.md headings.
- Seat order is Codex, then agy, then claude. Claude on Opus is the third seat, used only when Codex and agy both refuse, and the PR body says so (`Cross-review: claude (Opus), ...`).
- Draft pull requests, `gh pr merge`, a push to `main`, a force-push without a lease, and credit lines.
- The fifth field of an assignment (`fleet assign ... <a,+b>`) holds waivers and requirements. A bare name waives
  that skill. `+name` requires it: the pane must open that skill in full, and a conditional step naming it binds.
  The same `+name` works for any skill, and the gate refuses the pane's first edit until it has read that
  skill in full. A task that builds or widens a verification skill takes `+create-verification-skill` or
  `+maintain-verification-skill`; a formal check takes `+create-formal-verification-skill` and `+statechart`
  (the owner's instruction, 2026-12-12: read the matching skill fully before implementing it).
  Give every task the principles it should apply as `+principle-...`: a playbook names few, and Investigation
  names none, so without this a pane reads no principles at all (seen 2026-12-12 across 13 task runs).
  The gate refuses the first file change in the worktree until each required skill is open: with only the
  pull-request check, panes read their principles last, after the design was fixed (seen 2026-12-12, three of
  four panes 60 calls into a task with none read).

## State and roles (owner, 2026-12-13)

- State lives in files: `PLAN.md`, the board, and `~/dev/workshop-fleet/HANDOVER.md`, which the overseer
  rewrites at the end of every wake and reads at the start of the next. One wake is `~/dev/workshop-fleet/OVERSEER.md`.
- Review helpers run on Haiku. They run exactly the checks and break attempts listed and return, for a
  failure, the command and full raw output; for a pass, the command, exit code and last 20 lines. No
  summaries, no verdicts. The overseer makes every verdict.
- Pane helpers: `prior-art-scout` on Sonnet, `comment-sicko` on Haiku.
- The overseer does not build fleet tooling (board, gate, idle detector): it briefs a pane and reviews the
  pull request.
- Unproven until compared with `~/dev/workshop-fleet/baseline-2026-12-13.md` (task 2.16).

## Where the tokens go

Measured on 2026-12-13 from the transcripts (seven panes, their helpers and the overseer, about three hours):
429M cached-input tokens read, 11.6M written, 2.4M output. Every call re-reads the whole context, so the
spend is context size times number of calls.

- The overseer was the largest single reader (102M over 448 calls, about 230k of context per call) and runs
  the dearest model. Batch commands into one call, hand clean-clone checks of a pull request to a `sonnet`
  subagent that returns raw results, and ask the owner to compact at a quiet moment.
- Screenshots were the largest tool results by far (16 MB in one pane). An image stays in context and is
  re-read on every later call. `fleet assign` now tells each pane to look through a subagent or one small
  sheet.
- The playbook's helpers (scout, worker, comment pass, cross-review) cost about as much as the pane itself
  on a small task. Size tasks so that fixed cost is worth it: fewer, larger tasks beat many tiny ones.

At every wake run `comply report`: it prints playbook compliance and token use side by side for each pane,
with a `WASTE` line for images loaded into the pane's own context, an oversized tool result, a file read
four times or more, or a context peak over 250k. Act on a `WASTE` line the way you act on a `MISSING` one
(the owner's instruction, 2026-12-13).

## Keeping the overseer asleep

Each wake is one overseer turn at full context, which costs far more than the board's text (45 posts, 7 KB, in
the first hour). Three rules keep wakes for work only the overseer can do:

- `board post ... done` with a pull request link is refused unless that pull request is open, has no
  conflicts, and has green checks or a passing `npm run verify` receipt for its head merged with current `origin/main`
  (`scripts/receipt.mjs check`; a `verify` waiver in the assignment skips both and the post says `[verify waived]`). The pane gets the fix in the refusal and does it
  without the overseer. Before this, in one hour three `done` posts were for a pull request that was red (23),
  conflicting (24) or already merged (11), and each cost the overseer a turn to find out.
- `board wait` gathers: after the first post it keeps listening for `BOARD_QUIET` seconds (150) and returns
  them together. `ask` and `blocked` return at once.
- At every wake run `fleet-check`. A pane whose pull request you merged has nothing to do until you assign
  again: write its next brief before you merge. Never hide the output of `fleet say`: a note over 240
  characters is refused, and a silenced refusal left a pane idle for ten minutes (2026-12-12).
- Read the board before each wait, and review from CI plus one break attempt of your own. Do not rerun gates
  CI already ran on an up-to-date branch. When you need proof beyond CI, run `npm run receipt -- pr <n>`: it
  clones origin afresh, merges the pull request head with current `main` (exit 3 and the conflicting files when
  that fails), runs `npm ci` and the whole `npm run verify` there (no subset mode), and prints PASS or REFUSED
  with the reason, the gates that ran, whether the pane's own receipt matched, and the pull request body's
  cross-review line (or that it has none).

Panes rarely need each other: briefs carry the interfaces, and the `done` rule makes a pane find a moved
`main` by itself. Post to a pane directly only for a shared-file question the brief could not settle.

## What was measured (2026-12-12)

- A post made while a headless session was inside a tool call reached the model on that call's result, in the
  same number of turns as a run with no post (2 and 2). Input tokens were 92,080 with the post and 92,090
  without, so the post's cost is below run-to-run noise. A cross-session message to an idle session starts a
  new turn instead, which re-reads the whole context.
- 16 board tests and 17 gate tests pass: `python3 -m unittest test_board test_comply` in this folder. They cover
  200 concurrent posts with none lost or torn, and concurrent readers never receiving the same post.
- Six panes ran under it at once. The first two pull requests (tasks 1.1 and 2.1) reached the gate with every
  playbook step evidenced, and both held up when the overseer rebuilt and re-checked them from a clean clone.

## Known limits

- Panes have no task tool, so the task list is a file. The gate checks the file exists, not that ticks are true.
- The gate proves a skill was opened, not that it was followed. The overseer's own check of the result is the
  real proof.
- `/clear` on assign forgets the session colour, so `fleet assign` sets it again.
- Ponytail is switched off in panes (`pane-settings.json`): its least-code rule fights this repo's testing bar.
