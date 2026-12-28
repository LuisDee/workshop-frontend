# The live set-up job

This page is for the owner. It describes the one-off GitHub job that creates the real products, prices and Payment Links in Steph's live Stripe account. Nobody runs it before launch day.

AGENTS.md rule 4 keeps live keys off laptops and previews, and rule 3 says Stripe objects are made only by the sync script. This job is the one place where the sync script runs against the live account. The key lives in GitHub and nowhere else.

## What the job does

The workflow is `.github/workflows/live-setup.yml`. Its only trigger is a manual start with one text box, `confirm`.

The job has two parts, `plan` and `apply`. Both use the `live` environment, so GitHub asks the owner to approve twice. The `plan` part writes nothing. The owner reads its log between the two approvals.

1. It starts only when `confirm` is exactly `create live links`, the run is on `main`, and both the person who started it and the person who re-ran it are `LuisDee`. A re-run by anyone else ends at once too. Any other start, including one from another branch, ends at once. Both parts carry this condition.
2. The `live` environment holds the one secret, `STRIPE_LIVE_SETUP_KEY`. Its rules ask you to approve each part of each run, and only `main` can use it.
3. `plan` checks out the repository and runs `npm ci`. Neither step can see the key.
4. `npm run stripe:verify -- --live` prints what differs between Stripe and the workshop file. On a fresh account it reports drift. The job carries on after drift (exit code 2) and stops on any other failure.
5. `npm run stripe:sync -- --live --archive-strays` (no `--apply`) is the dry run. It prints every write the sync would make, with ids and kinds only, the `will archive:` and `left alone:` lists, and one line, `plan digest: <64 hex characters>`. It writes nothing.
6. `plan` passes the digest to `apply` and prints it again.
7. You read the plan and approve `apply`.
8. `apply` runs the sync once, with `--apply` and the digest from `plan` (`--expect-digest`). It reads Stripe one time, works out the plan from that read, and compares the plan's digest with the one you read. If they differ, it stops before any write, archive included, and says `refused: the plan changed since the plan job`. Nothing was written. Start the job again and read the new plan. The command itself also refuses `--live --apply` with no `--expect-digest`, so a single run with a live key cannot skip the plan you saw.
9. When the digests match, the same run, on the same read of Stripe and at the same moment, creates the products, prices and Payment Links, then archives strays (below). There is no second plan between the check and the writes, so nothing can change in between.
10. `npm run stripe:verify -- --live` runs again. It must report `in sync`, or the job fails.

## The plan digest

The digest is a SHA-256 hash of the lines that say what the sync would write: one line for each create, change or deactivation of a product, price, coupon, promotion code or Payment Link, and one `will archive:` line for each stray. The lines are sorted and their spacing is normalised. The account check lines, the `left alone:` lines, the buy links and every timestamp are left out, so a change in any of those does not change the digest. Nothing in it is personal.

The digest is how the second approval stays tied to the plan you read. If anyone changes the account between the two approvals, or the workshop file changes, the plan changes, the hash differs and `apply` refuses. A deadline that passes between the two approvals counts: an early-bird price that has ended changes the plan, so `apply` refuses. A refusal costs nothing: it wrote nothing, and a new run starts from a new plan.

The sync step also archives leftovers, but only copies of our own workshops. It archives an active product that our sync did not make when its name equals the title of one of our workshops (capitals and spaces ignored), with its active prices and the Payment Links that use only those prices. A price that any other Payment Link still uses stays, and so does its product, and a link goes only when every price it uses goes. Those stay listed as `left alone`. It archives and never deletes.

It never archives anything else. A product, price or Payment Link that belongs to anything other than a workshop copy, every promotion code and every coupon stays as it is. The job prints each of them as `left alone: <id> <type>` (ids only; the types are product, price, link, promo and coupon). Check that list: it is the account's other business, and the job did not touch it.

The `plan` part prints the whole list as `will archive: <id> <type>`, one line per object, and `strays to archive: N`, without archiving. The `apply` part prints the same list again, ahead of every write, then archives and prints `archived: <id> <type>` for each, and `strays archived: N`. A second run finds nothing new.

The job refuses to start until the real site address is in `src/content/site.json` (`url`). Until then the file holds a placeholder, and the job stops before it writes anything with an error that names the host. It also refuses an address that is not `https`, one that ends in `.example`, `.test` or `.invalid`, `localhost`, any `workers.dev` address, any IP address (`127.0.0.1`, `10.x`, `::1`) and any host without a dot (`shop`). Buyers return to this address after they pay, so a wrong one would send them nowhere.

Before the sync, the job prints five account checks: the account id, whether charges are enabled, whether payouts are enabled, the business name and whether a bank is on file (yes, no, or `unknown (key cannot read it)` when the key has no right to read it). It prints nothing personal: no bank numbers, address, email, phone or owner details. Read these lines in the log before you approve the run and before you trust the result. A `no` does not stop the job; it is there for you to see. The key needs read access to **Accounts** for this, and the setup steps below already list it.

The job never changes the account's payment method settings. Link (Stripe's quick-pay button) is one of them, and it is a setting for every checkout Steph runs, not only these three links. Stripe offers no field on a Payment Link to hide it. So the job prints `link: left to the organiser (Dashboard > Settings > Payment methods)` and leaves it. If Steph wants Link off, she turns it off herself in her Dashboard under **Settings**, then **Payment methods**. The verify step shows that line as information. It is never counted as drift and never changes the result.

Every line the sync script prints passes through the key scrub before it reaches the log. The job has `contents: read` and nothing else. It uploads no artifact and uses no cache. Two runs never overlap.

## The account pin

`PINNED_ACCOUNTS.production` in `src/env/guard.ts` is `acct_1UotGCBgKkXm2pI9`, the organiser's live account. Every step refuses a key that belongs to any other account, including the sandbox, before it writes anything:

> the key belongs to acct_..., but production is pinned to acct_1UotGCBgKkXm2pI9

## The order at launch

1. The overseer checks that `src/env/guard.ts` holds the live account id on `main`.
2. The overseer sets up the `live` environment in the repository settings, under **Environments**:
   - Deployment branches: **Selected branches**, only `main`.
   - Required reviewers: the owner.
   - One environment secret, `STRIPE_LIVE_SETUP_KEY`, left empty for now.
3. Steph creates a restricted live key (it starts `rk_live_`; the job refuses a full secret key, `sk_live_`, and names only the prefix) in her Stripe Dashboard, under **Developers**, then **API keys**, then **Create restricted key**. The job needs read access to **Accounts** and write access to **Products**, **Prices**, **Payment Links** and **Promotion Codes**, and read access to **Coupons** (write is also fine; the sync script already needs it), and no other permission. The key needs no access to **Payment method configurations**. This is the set the sync script ran with in the sandbox (`docs/decisions/stripe.md`). She pastes the key into the `live` environment secret herself. She does not send it in a chat, an email or a file.
4. The owner opens the **Actions** tab, picks **Live set-up**, chooses **Run workflow** on `main`, types `create live links` and starts it. The owner then approves the run when GitHub asks.
5. The owner reads the result (below).
6. Steph or the owner deletes `STRIPE_LIVE_SETUP_KEY` from the `live` environment. Steph revokes the restricted key in Stripe only when `STRIPE_LIVE_WORKER_KEY` holds a different key. Since 2026-12-21 both secrets hold the same key, so revoking it would stop the live site's Stripe calls: leave it in place.

## How to read the result

Open the run. Read `plan` first, then decide whether to approve `apply`.

- `plan`, verify and dry run: the lines `account id`, `charges enabled`, `payouts enabled`, `business name` and `bank on file` come first and hold nothing personal. Read them before you approve. Charges and payouts should say `yes`, and a bank should be on file, or Steph is paid nothing.
- `plan`, verify: `drift: N fields differ from the workshop file` is expected. It lists what the sync will create.
- `plan`, dry run: the lines starting `+`, `~` and `-` are the writes the sync would make, the lines `will archive` and `left alone` are the strays, and `plan digest` is the hash. Read them all before you approve `apply`.
- `apply`, sync: each line starting `applied` is one object made, and each line starting `will archive`, `archived` or `left alone` is one object the job will archive, archived or left in place. The last lines print the buy link for each tier and `write calls: N`.
- `apply`, verify: it must end with `in sync`. A green job means Stripe now matches the workshop file.

The failures you may meet:

- `refused: the plan changed since the plan job`: the account or the workshop file changed between your two approvals. Nothing was written. Start the job again and read the new plan.

- `--live needs a restricted key (rk_live_), got sk_live_`: the secret holds a full key. Make a restricted key and replace it. Nothing was written.
- `--live needs the real https site address, but the site file has <host>`: put the real address in `src/content/site.json` on `main` first. Nothing was written.
- `the key belongs to acct_..., but production is pinned to acct_...`: the key is from another account. Nothing was written.
- A permission error naming a Stripe permission: the restricted key lacks it. Add it in Stripe and start the job again. The sync converges, so a second run is safe.
- The job never appears to start: `confirm` was mistyped, or someone else started it. The run shows as skipped.

## Cost note

GitHub environments with protection rules (required reviewers, branch limits) are free only while the repository is public. This job runs before the repository goes private. Make the repository private only after step 7.
