---
name: verify-workshop
description: Launch the built workshop page, drive it in a real headless browser, and keep evidence under evidence/. Use before claiming a visual, motion or payment change works, or when asked to run, screenshot or check the page.
---

# verify-workshop

Run every command from the repo root. Stop at the first step that fails and report it.

## Launch

1. Run `npm run doctor`. Read the Doctor section for what each failure means.
2. Pick the port: the number in the `port` line (`port 4321 is free` or `use 62505 instead`). Save it, because each shell call starts fresh.
3. Build and serve in the background (replace `4321` with your port):

```sh
mkdir -p evidence
echo 4321 > evidence/server.port
npm run build
nohup node_modules/.bin/astro preview --port "$(cat evidence/server.port)" --host 127.0.0.1 > evidence/server.log 2>&1 &
echo $! > evidence/server.pid
until curl -sf "http://127.0.0.1:$(cat evidence/server.port)/" > /dev/null; do sleep 1; done
```

If the wait loop runs over 60 seconds, read `evidence/server.log`, go to Cleanup, report.

## Doctor

`npm run doctor` prints `PASS|FAIL  name  detail` and, under each FAIL, `fix: <command>`. Run the fix, then run doctor again.

- `node` FAIL: wrong Node for `.nvmrc`. Switch with `nvm use` or `fnm use` if one is installed. Do not install Node or any system tool. If neither exists, go on and say so in the report.
- `dependencies`, `playwright browsers`: run the printed fix.
- `offline mode`: run `export OFFLINE=true` in the same shell, or start the site with `npm run dev:offline`.
- `no live stripe key`: stop. Unset the named variable. Never print its value.
- `port`: always PASS. If busy it names a free port to use.
- `gitleaks`: only needed for `npm run secret-scan`. Not needed to drive the page.

## Drive

Write and run this script. It drives the page the way a visitor does.

```sh
cat > evidence/drive.mjs <<'JS'
import { chromium } from '@playwright/test';
const base = `http://127.0.0.1:${process.env.PORT}`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
const external = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
page.on('request', (r) => r.url().startsWith(base) || r.url().startsWith('data:') || external.push(r.url()));
await page.goto(`${base}/`);
const h1 = await page.locator('h1').innerText();
await page.screenshot({ path: 'evidence/placeholder.png', fullPage: true });
await browser.close();
const result = { h1, errors, external };
console.log(JSON.stringify(result));
process.exit(h1 === 'Workshop' && !errors.length && !external.length ? 0 : 1);
JS
PORT="$(cat evidence/server.port)" node evidence/drive.mjs > evidence/drive.json; echo "drive exit $?"; cat evidence/drive.json
```

`drive exit 0` means the page passed. Then read `evidence/placeholder.png` and say what it shows. For a feature other than the placeholder, open its file under `.claude/skills/verify-workshop/features/` and check what it lists.

## Evidence

Keep exactly these under `evidence/` after Cleanup:

- `verify.json` (from `npm run verify`, when you ran it)
- `placeholder.png`
- `drive.json`
- `server.log`
- `server.port`

`evidence/` is ignored by git. Name these files in your report. Delete nothing in it.

## Cleanup

Run this even when a step failed:

```sh
PORT="$(cat evidence/server.port)"
kill "$(cat evidence/server.pid)" 2>/dev/null; rm -f evidence/server.pid
lsof -ti "tcp:$PORT" | xargs kill 2>/dev/null
sleep 1
if curl -sf "http://127.0.0.1:$PORT/" > /dev/null; then echo "port $PORT STILL BUSY"; else echo "port $PORT free"; fi
```

`astro preview` starts a child process, so the second line kills whatever still holds the port. If it prints `STILL BUSY`, run `lsof -ti tcp:$PORT | xargs kill -9` and check again. Then `rm -f evidence/drive.mjs`. Leave the Evidence files.

## Feature map

One file per feature in `.claude/skills/verify-workshop/features/`. Each lists what the page shows, the selectors, and what to check. Later tasks add a file each.

- `.claude/skills/verify-workshop/features/placeholder.md`: the placeholder page at `/`.
