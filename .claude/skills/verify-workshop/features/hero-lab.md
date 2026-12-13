---
summary: Covers the three throwaway heroes in `lab/` on every profile.
---

# Hero lab

`lab/` is a throwaway Vite app with three hero designs for the workshop: A Stacked Poster, B Poster over film, C Ticket (`docs/design-lab/README.md`). Nothing in it ships. It is checked on phones because the lab once hid the dancers' faces behind the title on a real iPhone (2026-12-12).

## Sub-features

- `lab-variants` `/a.html`, `/b.html` and `/c.html` each show an `h1` reading the workshop title.
- `lab-freeze` `?freeze=0.5` holds the scrolled scene at 50% for screenshots.
- `lab-clip` variant B plays the clip named in `LAB_CLIP_PATH` and shows the still from `media/stills/` when none is set.
- `lab-phone` the title sits inside the first screen of every phone profile with no sideways scroll.

## How to get to it (user POV)

- Run `cd lab && npm install && npm run dev`, then open the URL Vite prints (`http://127.0.0.1:5199`) and choose a variant.
- Open a variant with `?freeze=0.5` to hold the scene.

## Driving it with lab.mjs

Preconditions:

- `lab/node_modules` exists (`cd lab && npm install` once). Copy `lab/.env.example` to `lab/.env` and keep `LAB_CLIP_PATH` pointing at a clip (`~/dev/workshop-fleet/media/source/mixkit-42444-1080.mp4`). Without it, B shows the still.
- Start the lab and read its port from the log, because Vite moves to the next port when 5199 is taken:

```sh
(cd lab && nohup npm run dev > ../evidence/lab-server.log 2>&1 & echo $! > ../evidence/lab-server.pid)
sleep 4; sed 's/\x1b\[[0-9;]*m//g' evidence/lab-server.log | grep Local
```

- **All variants, all profiles.** Run `node .claude/skills/verify-workshop/lab.mjs --origin http://127.0.0.1:<port> | tee evidence/lab-run.txt`. It uses the same profile table as `drive.mjs` (`--target desktop|phones|all`). It opens each variant with `?freeze=0.5` and checks the `h1` is non-empty and fully inside the first screen, nothing scrolls sideways, and no console error. 24 `PASS` lines, exit 0, and `evidence/lab.json` plus `evidence/lab-<variant>-<profile>.png`.
- **Look at one.** The screenshots are phone sized (390x619 for `phone-iphone-17e-in-app`) and safe to read one at a time. Check what sits behind the title, because the script cannot see faces.
- **Stop.** Run the Cleanup in `SKILL.md`. It stops the lab server it started.

Evidence: `lab.mjs --origin http://127.0.0.1:5200` exit 0, 24 `PASS`, wrote `evidence/lab.json`, `evidence/lab-run.txt` and 24 `evidence/lab-*.png`. `evidence/lab-b-phone-iphone-17e-in-app.png` shows the title over a dark frame of the dancers' legs and shoes, no faces, buy bar at the bottom. Run 2026-12-13.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `lab/` needed `npm install` (no `lab/node_modules`) and `cp lab/.env.example lab/.env`. `node .claude/skills/verify-workshop/lab.mjs --origin http://127.0.0.1:5199 --out <scratch>` exit 0, 24 `PASS`. The screenshots were not looked at. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- The lab server of another worktree can hold port 5199. Vite then prints `Port 5199 is in use, trying another one` and listens on 5200. Pass the printed URL to `--origin`. Do not stop a server you did not start.
- The h1 box check is a floor. It does not detect a face hidden by the title. A person looks at a phone screenshot of B.
- Facts in the lab pages are typed by hand (board note 2026-12-12). Do not compare them with `src/content/workshops/`.
- `lab/.env` is ignored by git. The clip file is not in git (`media/source/` is ignored). On a machine without it, B shows the still and the journey still passes.
- Console errors from a missing clip would fail the run. None appeared with the clip present.
