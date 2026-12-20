# 2.27 nightly flake shards

## Same tests

`npx playwright test --list --repeat-each 20` lists 58200 tests, 20 repeats of 2910 tests (323 per browser project, 2 filmstrip, 1 sandbox).
The union of `--shard=1/20` to `20/20` with the weights from `node scripts/gates.mjs nightly-matrix` lists the same 58200 lines.
`tests-whole.txt.gz` is the sorted list. The sorted union of the 20 shards has the same bytes, and `cmp` prints nothing (sha256 starts `dc47e2512b818fc7` for both).
The check keeps its repeat count (20), its retries (0) and its projects. Only the cut changed.

## Why the old shards ran long

Run 50462611340 cut 8 shards of equal test count in config order, so each shard held whole projects.
Firefox costs about 0.56 s a test and the Galaxy project 0.19 s, so equal counts were far from equal time.
The 20 filmstrip runs cost about 80 to 110 s each, and the vitest files in a shard add 1 to 11 min.
Total work was about 380 shard minutes, so 8 shards could not reach 40 min even if level.

| Run 50462611340, 8 shards | Job minutes |
| --- | --- |
| 1 to 8 | 43.9, 52.3, 40.2, 47.8, 60.3 (cancelled), 48.1, 39.5, 51.5 |
| Sum | 383.5 |

## What changed

20 shards. `scripts/lib/flake.mjs` prices each project per test and each vitest file per run, and cuts the shards at equal cumulative cost.
The sizing job, which builds the pages, computes the weights once and passes them to each shard as `GATE_WEIGHTS`.
Playwright reads them as `PWTEST_SHARD_WEIGHTS`.
The cut counts only the tests Playwright does not skip statically, because Playwright scales the weights to that count.
Counting the 20 skipped sandbox runs had pushed all filmstrip runs into the last shard in run 50552491373 (56.9 min).

## After, two full runs started by hand on this branch

Both ran on commit 1dae0b4.

| Run | Slowest | Sum | Job minutes for shards 1 to 20 |
| --- | --- | --- | --- |
| [50563012623](https://github.com/LuisDee/workshop-frontend/actions/runs/50563012623) | 31.0 | 476.3 | 20.2, 27.7, 25.4, 20.6, 23.6, 26.6, 20.6, 19.4, 30.1, 28.8, 23.4, 31.0, 19.4, 20.2, 23.4, 22.8, 28.1, 24.1, 17.9, 23.0 |
| [50566130702](https://github.com/LuisDee/workshop-frontend/actions/runs/50566130702) | 32.8 | 498.9 | 20.2, 21.8, 31.3, 23.6, 24.5, 19.0, 20.7, 26.2, 30.4, 25.4, 29.5, 28.5, 24.2, 28.8, 32.8, 24.2, 26.2, 17.6, 18.1, 25.9 |

Every flake shard is green in both runs and the slowest is 32.8 min against the 40 min bar and the 60 min limit.

## Runs on the way

| Run | Shards | Result |
| --- | --- | --- |
| 50524769478 | 16, equal count | shard 3 took 50 min |
| 50530510612 | 16, weights per shard | all red, `--list` ran without a build |
| 50531371238 | 16 | shard 16 took 50.3 min (filmstrip priced wrong) |
| 50537250067 | 16 | shard 16 red in `tests/filmstrip/stability.spec.ts` (task 2.25), vitest time missing from the model |
| 50542416513 | 16 | shards 9, 10, 14, 16 took 38.6 to 43.6 min |
| 50547511687 | 16 | test counts in the model came from a listing with no build (4520 against 6280) |
| 50552491373 | 16 | shard 16 took 56.9 min, skipped sandbox runs counted |
| 50558668326 | 16 | shards 15 and 10 took 43.1 and 40.6 min, filmstrip runs measured 80 to 109 s |

## Red jobs that are not this task

`check-the-checks-mutants-1` fails on `main` too (task 2.29).
`check-the-checks-mutants-2` and `mutation-changed` also fail in these runs, on mutation scores of `src/` files this change does not touch.
