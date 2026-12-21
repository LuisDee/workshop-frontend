# The live set-up job

This page is for the owner. It describes the one-off GitHub job that creates the real products, prices and Payment Links in Steph's live Stripe account. Nobody runs it before launch day.

AGENTS.md rule 4 keeps live keys off laptops and previews, and rule 3 says Stripe objects are made only by the sync script. This job is the one place where the sync script runs against the live account. The key lives in GitHub and nowhere else.

## What the job does

The workflow is `.github/workflows/live-setup.yml`. Its only trigger is a manual start with one text box, `confirm`.

1. It starts only when `confirm` is exactly `create live links` and both the person who started it and the person who re-ran it are `LuisDee`. A re-run by anyone else ends at once too. Any other start ends at once. The job never asks for the `live` environment and never reads the secret.
2. The `live` environment holds the one secret, `STRIPE_LIVE_SETUP_KEY`. Its rules ask you to approve each run, and only `main` can use it.
3. The job checks out the repository and runs `npm ci`. Neither step can see the key.
4. `npm run stripe:verify -- --live` prints what differs between Stripe and the workshop file. On a fresh account it reports drift. The job carries on after drift (exit code 2) and stops on any other failure.
5. `npm run stripe:sync -- --live --apply` creates the products, prices and Payment Links.
6. `npm run stripe:verify -- --live` runs again. It must report `in sync`, or the job fails.

Every line the sync script prints passes through the key scrub before it reaches the log. The job has `contents: read` and nothing else. It uploads no artifact and uses no cache. Two runs never overlap.

## The account pin

`PINNED_ACCOUNTS.production` in `src/env/guard.ts` is `undefined` until launch. While it is unset, the first step fails before any call to Stripe, with this message:

> environment guard: rule "account-pinned" broken: no Stripe account is pinned for production yet, so it is refused until launch

Once the pin holds Steph's account id, the job also refuses a key that belongs to a different account.

## The order at launch

1. Steph sends her live Stripe account id. It starts with `acct_`.
2. The overseer sets `PINNED_ACCOUNTS.production` to that id in a change of its own, and merges it.
3. The overseer sets up the `live` environment in the repository settings, under **Environments**:
   - Deployment branches: **Selected branches**, only `main`.
   - Required reviewers: the owner.
   - One environment secret, `STRIPE_LIVE_SETUP_KEY`, left empty for now.
4. Steph creates a restricted live key in her Stripe Dashboard, under **Developers**, then **API keys**, then **Create restricted key**. The job needs read access to **Accounts** and write access to **Products**, **Prices**, **Payment Links**, **Coupons** and **Promotion Codes**, and no other permission. This is the set the sync script ran with in the sandbox (`docs/decisions/stripe.md`). She pastes the key into the `live` environment secret herself. She does not send it in a chat, an email or a file.
5. The owner opens the **Actions** tab, picks **Live set-up**, chooses **Run workflow** on `main`, types `create live links` and starts it. The owner then approves the run when GitHub asks.
6. The owner reads the result (below).
7. Steph or the owner deletes `STRIPE_LIVE_SETUP_KEY` from the `live` environment. Steph also revokes the restricted key in Stripe.

## How to read the result

Open the run and read the three Stripe steps.

- First verify: `drift: N fields differ from the workshop file` is expected. It lists what the sync will create.
- Sync: each line starting `applied` is one object made. The last lines print the buy link for each tier and `write calls: N`.
- Second verify: it must end with `in sync`. A green job means Stripe now matches the workshop file.

The failures you may meet:

- `no Stripe account is pinned for production yet`: step 2 of the order was skipped.
- `the key belongs to acct_..., but production is pinned to acct_...`: the key is from another account. Nothing was written.
- A permission error naming a Stripe permission: the restricted key lacks it. Add it in Stripe and start the job again. The sync converges, so a second run is safe.
- The job never appears to start: `confirm` was mistyped, or someone else started it. The run shows as skipped.

## Cost note

GitHub environments with protection rules (required reviewers, branch limits) are free only while the repository is public. This job runs before the repository goes private. Make the repository private only after step 7.
