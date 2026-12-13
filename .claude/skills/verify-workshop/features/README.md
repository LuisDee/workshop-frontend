# Workshop page verification map

This directory is the maintained source for verifying what a visitor sees and does on the workshop page, and the tools behind it. Read the index, run the matching journey, and name its evidence in your report.

## Baseline preconditions

- Node matches `.nvmrc` and `OFFLINE=true` is set. `npm run doctor` passes, or its failures are understood (see `SKILL.md`, Doctor).
- The page journeys run against a preview you started with `SKILL.md`, Launch, on `http://127.0.0.1:<port from evidence/server.port>`.
- Never stop a preview or dev server another session started. Use `--ignore-lock` and your own port.

## Driving conventions

- Run every command from the repo root. Take phone sizes from `scripts/phones.mjs` through `profiles.mjs`, never type one (AGENTS.md rule 12).
- Prefer `data-testid`, roles and accessible names over CSS selectors.
- Never Read a full-size screenshot. Scale a contact sheet to 1000 px or ask a subagent.

## Proof and skip reporting

- Report the command, its exit code and the file it wrote, as each feature's `Evidence` line does.
- A failing journey is reported as failing and recorded in that feature's `Gotchas`. Do not weaken it.
- Report an unreachable path with the command tried and the missing prerequisite.

## Features

The list is not kept here, so no two tasks edit the same lines. Run `npm run features:index`, or `grep '^summary:' .claude/skills/verify-workshop/features/*.md`.

A new feature file starts with `summary:` front matter and edits no shared file. The `features-index` gate fails a file without one.
