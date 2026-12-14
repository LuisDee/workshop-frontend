# 2.24 phone check timing

Listed with `npx playwright test --list --reporter=json`, once whole and once as `--shard=1/5` to `5/5`, lines sorted with `LC_ALL=C sort`.
`diff tests-before.txt tests-after-5-shards.txt` prints nothing: 2036 tests, 11 projects, the same set.

Measured on a hosted run (workflow_dispatch, run 49211909774, 4 vCPU, 2 Playwright workers, one process at a time):

| Command | Wall |
| --- | --- |
| whole suite (`test:e2e`), one run | 1273 s |
| `--project=phone-iphone-17`, one run | 199 s |
| `--project=phone-galaxy-s24`, one run | 69 s |

The first fault ran the whole suite twice (baseline, seeded) in one job. That is about 2 x 1273 s, the limiter.
