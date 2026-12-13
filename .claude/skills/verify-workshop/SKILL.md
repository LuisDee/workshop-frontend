---
name: verify-workshop
description: Launch the built workshop page, drive it in a real headless browser on a desktop and on the phone matrix, and keep evidence under evidence/. Use before claiming a visual, motion or payment change works, or when asked to run, screenshot or check the page.
---

# verify-workshop

Run every command from the repo root, with the Node version in `.nvmrc`. Stop at the first step that fails and report it.

Never Read a full-size screenshot into a session. A subagent looks at it and answers in words, or you scale a contact sheet to 1000 px wide (`sips --resampleWidth 1000 in.png --out out.png`) and view that. Phone screenshots are small enough to read one at a time.

## Launch

1. Run `npm run doctor`. Read the Doctor section for what each failure means.
2. Pick the port: the number in the `port` line (`port 4321 is free` or `use 62505 instead`). Save it, because each shell call starts fresh.
3. Build and serve in the background (replace `4321` with your port). `--ignore-lock` lets this run beside a preview another session started. Never stop a preview you did not start.

```sh
mkdir -p evidence
echo 4321 > evidence/server.port
npm run build
nohup node_modules/.bin/astro preview --port "$(cat evidence/server.port)" --host 127.0.0.1 --ignore-lock > evidence/server.log 2>&1 &
echo $! > evidence/server.pid
until curl -sf "http://127.0.0.1:$(cat evidence/server.port)/" > /dev/null; do sleep 1; done
```

If the wait loop runs over 60 seconds, read `evidence/server.log`, go to Cleanup, report.

## Doctor

`npm run doctor` prints `PASS|FAIL  name  detail` and, under each FAIL, `fix: <command>`. Run the fix, then run doctor again.

- `node` FAIL: wrong Node for `.nvmrc`. Switch with `fnm use` or `nvm use` if one is installed. Do not install Node or any system tool. If neither exists, go on and say so in the report.
- `dependencies`: run the printed fix.
- `playwright browsers`: Chromium or WebKit is missing, which happens on a fresh machine or after Playwright is upgraded (2026-12-12). Run the printed fix line, then doctor again. Without it, `drive.mjs` prints `browser missing, run npm run doctor and its fix line` and exits 1. Doctor with an empty browser folder prints, verbatim:

  ```
  FAIL  playwright browsers  missing chromium, webkit
        fix: npx playwright install chromium webkit
  ```

  That output came from `PLAYWRIGHT_BROWSERS_PATH=<empty folder> npm run doctor` (exit 1).

- `offline mode`: run `export OFFLINE=true` in the same shell, or start the site with `npm run dev:offline`.
- `no live stripe key`: stop. Unset the named variable. Never print its value.
- `port`: always PASS. If busy it names a free port to use.
- `gitleaks`: only needed for `npm run secret-scan`. Not needed to drive the page.
- `ffmpeg`: only needed for `npm run media` and the media journey.

## Drive

`drive.mjs` loads `/` once per profile and checks what a visitor sees. The profiles come from `profiles.mjs`, which reads `IPHONES`, `ANDROIDS` and `IN_APP_HEIGHT_CUT` in `scripts/phones.mjs` and Playwright's `devices[...]`. Nothing types a phone size (AGENTS.md rule 12).

```sh
node .claude/skills/verify-workshop/drive.mjs --origin "http://127.0.0.1:$(cat evidence/server.port)" --target desktop
node .claude/skills/verify-workshop/drive.mjs --origin "http://127.0.0.1:$(cat evidence/server.port)" --target phones
```

`--target` is `desktop`, `phones` or `all` (the default). `--out` changes the evidence folder (default `evidence`).

| Profiles | Engine |
| --- | --- |
| `desktop-chromium-1440` | Chromium, 1440x900 |
| `phone-iphone-17e`, `phone-iphone-17`, `phone-iphone-17-pro-max` | WebKit |
| the same three with `-in-app` (page area `IN_APP_HEIGHT_CUT` shorter) | WebKit |
| `phone-galaxy-s24` | Chromium |

Per profile it checks that the `h1` is not empty and equals the page title, that `[data-testid=buy-link]` is visible and is an `<a href>`, that `document.documentElement.scrollWidth` is at most the profile's configured width, that the console and page show no error, and that no request leaves the origin. It prints one `PASS` or `FAIL` line per profile and exits 0 only if every profile passes.

A pass means the page fits the Playwright page area. It does not mean Mobile Safari or Instagram (see `docs/decisions/phone-testing.md`).

For any other feature, open its file under `.claude/skills/verify-workshop/features/` and run its journey.

## Evidence

Keep these under `evidence/` after Cleanup:

- `drive.json` (a row per profile; a run replaces only the rows of the profiles it ran) and `drive-<profile>.png` (viewport screenshot, one per profile)
- `verify.json` (from `npm run verify`, when you ran it)
- `server.log`, `server.port`
- `filmstrips/<scene>-<width>.png` (from `npm run filmstrip`)
- `scene.txt`, `lab.json`, `lab-<variant>-<profile>.png`, `lab-run.txt`, `lab-server.log`, `media-check.txt`, `media-run.txt`, `doctor-missing-browsers.txt` (the feature files name the command that writes each)

`evidence/` is ignored by git. Name the files you used in your report.

## Cleanup

Run this even when a step failed. It stops only what this run started:

```sh
PORT="$(cat evidence/server.port)"
kill "$(cat evidence/server.pid)" 2>/dev/null; rm -f evidence/server.pid
[ -f evidence/lab-server.pid ] && kill "$(cat evidence/lab-server.pid)" 2>/dev/null; rm -f evidence/lab-server.pid
sleep 1
if curl -sf "http://127.0.0.1:$PORT/" > /dev/null; then echo "port $PORT STILL BUSY"; else echo "port $PORT free"; fi
```

`astro preview` starts a child process. If the port still answers, find the holder with `lsof -ti tcp:$PORT`, check with `ps -p <pid> -o command` that it is the preview from this checkout and that you started it, then kill that pid. A preview from another session or another worktree is not yours. `npm run dev` in `lab/` can leave `vite` running the same way. Delete nothing under `evidence/`.

## Feature map

There is one file per feature under `.claude/skills/verify-workshop/features/`. Run `npm run features:index` to list them with their summaries. Each has the four sections `Sub-features`, `How to get to it (user POV)`, `Driving it with <harness>`, `Gotchas`. Open the file for what you changed, run its journey, and name its evidence in your report. A change a visitor can see or do adds or updates its own feature file, which starts with a `summary:` line, and edits no shared index. The `features-index` gate fails a file without one (AGENTS.md rule 13).
