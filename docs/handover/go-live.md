# Putting the real site up

The `Go live` job in GitHub Actions builds the site with the live Stripe key and deploys the production Worker to `stephxdeja.com` and `www.stephxdeja.com`. It is the only way the real site is deployed. A live key never reaches a laptop, so there is no command to run locally: `npm run go-live` refuses outside the job.

## Before the first run

1. Run the `Live set-up` job, so the live Stripe links exist. `Go live` checks them against the workshop file and stops when they differ.
2. Check the real database has every migration: `npx cf d1 migrations list 70ef8875-8128-41b0-a629-c0753504120a` lists none waiting. If it lists any, apply them with `npx cf d1 migrations apply 70ef8875-8128-41b0-a629-c0753504120a`.
3. Set the Worker's seven private settings in Cloudflare: `ACCESS_TEAM_DOMAIN`, `ACCESS_AUDIENCE`, `ACCESS_ALLOWED_EMAILS`, `EMAIL_MODE`, `EMAIL_FROM`, `RESEND_API_KEY`, `ORGANISER_EMAILS`. Use `npx cf workers secrets bulk-edit --worker workshop-frontend --file <file>` with a file only you can read, so no value appears in a process list. The file is the API request body: `{"secrets": {"NAME": {"name": "NAME", "text": "value", "type": "secret_text"}}}`, one entry per setting. Check with `npx cf workers secrets list --worker workshop-frontend`, which prints names only. `docs/handover/door-list.md` and `docs/decisions/email.md` say what each one holds. The organisers' addresses go here and never into the repository.
4. In the GitHub environment `live`, set the secret `STRIPE_LIVE_WORKER_KEY` to the restricted live key the Worker runs with. It needs what `docs/decisions/payment-record.md` lists for the webhook endpoint and reconciliation, and what `docs/decisions/early-bird.md` lists for the deadline. The job's first step checks the live links, so the key also needs read access to Coupons and Promotion Codes.
5. The domain must be free: no other DNS record or redirect rule may hold `stephxdeja.com` or `www.stephxdeja.com`. The deploy token cannot edit DNS, so remove them by hand.

## Running it

Actions, `Go live`, Run workflow, on `main`. Type `put the real site up`. Then approve the deployment to the `live` environment.

| Choice     | Value      | What it does                                                                                                                                       |
| ---------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sales`    | `closed`   | The page shows `On sale soon` where the Buy button goes. The Stripe links still work for anyone given one directly.                                |
| `sales`    | `open`     | The page shows the Buy button.                                                                                                                     |
| `endpoint` | `create`   | First run. Makes the Stripe webhook endpoint for the real site and puts its signing secret on the Worker.                                          |
| `endpoint` | `keep`     | Later runs. Leaves the endpoint and its secret as they are.                                                                                        |
| `endpoint` | `recreate` | Replaces the endpoint and its secret. Use it when a run made the endpoint and then failed, because Stripe shows a signing secret only once.        |

After any change to the workshop file, run `Live set-up` and then `Go live` straight after it, from the same commit. Between the two, the old Worker refuses to write to Stripe, so it moves no places and does not close the early link at the deadline. Do not start the pair close to the deadline.

Before you start the pair, check two things:

- `STRIPE_LIVE_SETUP_KEY` is still in the `live` environment. `docs/handover/live-setup.md` says to delete it after a run. Without it, `Live set-up` stops before it writes.
- You know whether the site is selling now. The form offers `closed` first, and a run with `closed` takes the Buy button off the page. If the site is selling, choose `sales` `open` and `endpoint` `keep`.

Opening sales is the same job again with `sales` set to `open` and `endpoint` set to `keep`.

The `live` environment's required reviewer and its main-only rule are the gate. GitHub keeps them free only while the repository is public; see `docs/handover/live-setup.md` before making it private.

While sales are closed, leave `CANARY_URL` unset. The canary expects a Buy button and would fail every hour.

## What it checks

- The live links match the workshop file (`npm run stripe:verify -- --live`).
- The key is a restricted live key of the pinned account.
- After the deploy, the Worker holds every secret it declares. The job fails and names the missing ones otherwise.
- `https://stephxdeja.com/api/record/status` answers with a record state. A new address can take a few minutes to get its certificate, so the job waits up to about five minutes.

The job itself uploads four settings with the deploy: the Stripe key, the webhook signing secret when it makes one, and `APP_ENV` and `STRIPE_ACCOUNT_ID`. The last two are secrets and not plain text because `cf` hands a text binding's value to every build, where it would override the build's own environment.

The job prints no key and no signing secret. Its scratch files are deleted when it ends.

## Not covered yet

- Migrations are applied by hand. A schema change needs step 2 again before the job.
- The structured data in the page says the workshop is in stock even while sales are closed.
- The production Worker also answers at its `workers.dev` address.

## Turning on corrected emails (task 6.42)

An organizer can correct a buyer's email on the customer's page in Stripe (`docs/handover/after-a-sale.md`, section 7). Do these in order.

Steps 1 and 2 write to a database, which needs write access to D1. The token that `after-a-sale.md` puts in `.env` has only **D1 Read**, and `cf` loads `.env` by itself and uses that token ahead of your own sign-in. So sign in once with `env CLOUDFLARE_API_TOKEN= npx cf auth login`, and start every `cf` command in these two steps with `env CLOUDFLARE_API_TOKEN=`. The empty value stops `cf` taking the token from `.env`.

1. Apply migration `0006_email_corrections.sql` to the sandbox database, then to the real one. These are the two commands of step 2 under "Before the first run": once with `b7d94b57-f117-4ea5-87d1-f583d55077f3` (`workshop-payments-sandbox`), once with `70ef8875-8128-41b0-a629-c0753504120a` (`workshop-payments`). The migration only adds two tables. The Worker that is live now keeps working.
2. One booking already got its confirmation by hand. Mark it before anyone edits that customer. Run `npm run attendees` and copy that buyer's `session`.

   The two commands here are only for a right address made of plain letters, digits and `. _ + - @`. The shell changes `$` and similar characters before the database sees them, and the database does not put accented letters in lower case. For any other address, stop and ask the owner.

   Run this, with the session and the right address in place of the two placeholders:

   ```
   env CLOUDFLARE_API_TOKEN= npx cf d1 query 70ef8875-8128-41b0-a629-c0753504120a --sql "INSERT INTO correction_log (session_id, address, seq, event, at, reason) VALUES ('<session id>', lower('<right address>'), 1, 'skipped', unixepoch(), 'sent-by-hand')"
   ```

   Type the address exactly as the organizer will type it in Stripe. Capital letters do not matter. Do not write the session or the address in any file in this repository.

   Then read the mark back. Type the right address again here, from where you got it, and do not copy it from the first command:

   ```
   env CLOUDFLARE_API_TOKEN= npx cf d1 query 70ef8875-8128-41b0-a629-c0753504120a --sql "SELECT count(DISTINCT c.session_id) AS marked, count(DISTINCT CASE WHEN c.address = lower('<right address>') THEN c.session_id END) AS same_address FROM correction_log c JOIN payment_events p ON p.session_id = c.session_id AND p.kind = 'payment' WHERE c.reason = 'sent-by-hand'"
   ```

   Both `marked` and `same_address` must be `1` before step 3. `marked` `0` means the session matches no paid booking. `same_address` `0` means the stored address is not the one you meant. In either case run the first command again with the right value. The wrong row stays and does nothing.
3. Run `Go live` with `endpoint` set to `keep`. While tickets are on sale, set `sales` to `open`: the form offers `closed` first, and a run with `closed` takes the Buy button off the live site.
4. After the next half-hour run, open `https://stephxdeja.com/api/record/status`. `complete` must be `true`. If it is `false`, some list did not finish, not always the new one. Open the Worker's logs in Cloudflare and find the `reconcile` line that names a `list`. `list` `customer-events` with `outcome` `permission` means the key cannot list customer events: give the live restricted key **Customers: Read**, then look again. Any other list or outcome is a different fault.
5. Ask the organizer to correct that one booking now. Within about half an hour the door list shows the right address and no email arrives. If the address does not change, the key cannot see the change. Give it **Customers: Read**.

Before you put an earlier version of the site back (a rollback), open `https://stephxdeja.com/api/record/status`. `emailsPending` must be `0`: if it is not, wait and look again. The earlier version knows nothing of corrections, so an email still waiting to be sent again would go to the old address. After a rollback the door list shows the old addresses too.

Later, and only if half an hour is too slow, run `Go live` once with `endpoint` set to `recreate`. Set `sales` as in step 3: `open` while tickets are on sale, or the Buy button leaves the live site. The webhook then hears the change in seconds.
