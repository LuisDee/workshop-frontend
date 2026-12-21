# The door list

This page is for the owner. It turns on a private page, `/admin/door-list`, that shows who paid. Only two email addresses can open it. Until you finish every step, the page stays closed and looks like a missing page.

Cloudflare Access is the lock. It asks a visitor for an email address, sends a code, and passes the visitor through only if the address is on the list. The site checks the list a second time, so both must agree (`docs/decisions/door-list.md`).

Read on 2026-12-20. Cloudflare's dashboard changes often. Where a page below did not name a button, this list says so.

## Checklist

- [ ] Step 1. Turn on Zero Trust on the free plan.
- [ ] Step 2. Add the one-time PIN sign-in method.
- [ ] Step 3. Add an Access application for the `/admin` path.
- [ ] Step 4. Allow exactly two addresses.
- [ ] Step 5. Copy the team domain and the audience tag.
- [ ] Step 6. Set three secrets on the Worker.
- [ ] Step 7. Open the page.

## Step 1. Turn on Zero Trust

1. In the Cloudflare dashboard, choose **Zero Trust**.
2. On the first screen, type a team name. Pick something short. It becomes your team domain, `https://<team>.cloudflareaccess.com`. You can read it again under **Zero Trust**, then **Settings**.
3. Choose the **Free** plan. Cloudflare asks for payment details and does not charge for the free plan.

Source: https://developers.cloudflare.com/cloudflare-one/setup/

## Step 2. Choose how people sign in

One-time PIN by email is the simplest. It needs no outside account.

1. Go to **Zero Trust**, then **Integrations**, then **Identity providers**.
2. Choose **Add new identity provider**, then **One-time PIN**.

Cloudflare sends a code only to an address that a policy allows. The code lasts 10 minutes and works once. If a mail filter opens links, it can use up the code. Ask for a new one.

Source: https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/

## Step 3. Add the application

1. Go to **Zero Trust**, then **Access controls**, then **Applications**.
2. Choose **Create new application**, then **Self-hosted and private**.
3. Choose **Add public hostname**. In **Domain**, pick the site's hostname, `<your site>`.
4. Protect the `/admin` path. Cloudflare's page names the protected places as hostname plus path, for example `<your site>/admin`. It does not show a path box in this form, so the exact field is unconfirmed. If the form has no path field, create the application, open it, and look for **Destinations**. Add `<your site>/admin` and `<your site>/admin/*`. A pattern has no hidden wildcard, so you need both.
5. Under **Access policies**, add the policy from step 4.
6. Under identity providers, tick **One-time PIN**.
7. Choose **Create**.

Source: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/

## Step 4. Allow exactly two addresses

Access denies everyone who does not match an Allow policy.

1. In the policy, set the action to **Allow**.
2. Add an **Include** rule with the selector **Emails**. Enter the first address.
3. Add a second **Include** rule with the selector **Emails** for the second address.
4. Add no other rule. No domain rule. No "Everyone".

Source: https://developers.cloudflare.com/cloudflare-one/access-controls/policies/. That page lists the fields. It does not give click steps for the policy form.

## Step 5. Copy two values

1. The team domain is `https://<team>.cloudflareaccess.com`, with the team name from step 1. Include `https://`. Leave off a trailing slash.
2. The audience tag: open the application from step 3 and choose **Edit**. Under **Additional settings**, copy the **Application Audience (AUD) Tag**. It is a long string of letters and numbers.

Source: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/

## Step 6. Set three secrets on the Worker

1. Go to **Workers & Pages**, open the site's Worker, then **Settings**.
2. Under **Variables and Secrets**, choose **Add**. Set the type to **Secret**.
3. Add these three, one at a time. The value is hidden after you save it.

| Name | Value |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | the team domain from step 5 |
| `ACCESS_AUDIENCE` | the audience tag from step 5 |
| `ACCESS_ALLOWED_EMAILS` | the two addresses, separated by a comma |

4. Choose **Deploy**. The secrets take effect only after the deploy.

Type the same two addresses as in step 4. Case does not matter.

Source: https://developers.cloudflare.com/workers/configuration/secrets/

## Step 7. Open the page

1. Open `https://<your site>/admin/door-list` in a browser.
2. Access shows its sign-in page. Type an allowed address and choose **Send login code**. Type the code from the email.
3. The door list opens. It shows each buyer's name, email address, Instagram handle, ticket, amount, time paid in Los Angeles time and state, with the places taken against the capacity. A booking with no email or no handle shows "not given".

2026-12-20: you asked for the email on the list ("jkust names na d emails and amount paid and ig handle if given and date"), so it is there.

You can also open `https://<your site>/admin`. Signed in, it sends you to the door list. Signed out, it shows the same missing page.

If nobody has paid, the page says so in one line. If the record or the workshop facts cannot be read, or the list cannot be built, it says so and answers with an error. It never shows half a list.

## On the sandbox preview

The sandbox preview takes the three door list settings from your password store, so a deploy does not leave the page closed.

- The settings live in the `pass` entry `cloudflare/workshop/door-list-access`. It holds one JSON object with the three names from step 6 as keys and text values.
- `npm run preview:deploy` reads that entry, adds its keys to the secrets it uploads next to the Stripe values, and deletes the file when it finishes. It never prints a value.
- The sandbox webhook signing secret is separate. `npm run stripe:endpoint -- --apply` stores it as one plain line, not JSON, in the `pass` entry `stripe/workshop/sandbox-webhook-secret`. The deploy reads the first line of that entry, when it exists, and uploads it as `STRIPE_WEBHOOK_SECRET`. If the entry is missing, the deploy prints a notice and goes on.
- To read other entries, set `PREVIEW_SETTINGS_ENTRIES` to a comma-separated list of `pass` entries. The list replaces both default entries (the door list entry above and the email entry), so name every entry you want read.
- A missing default entry is not an error. The deploy prints a notice that names what is missing, such as "door list not configured on this preview", and goes on. A missing entry that you named, or an entry that is not a JSON object of text values, stops the deploy before anything is deployed.
- A settings entry may carry only the names in the shared list in `scripts/lib/preview-settings.mjs`: the three names from step 6, the four email names and `STRIPE_WEBHOOK_SECRET`. Any other key stops the deploy and the message names the key. An entry can never replace the Stripe key, the Stripe account or the environment.

## When the page stays closed

Every failure looks the same from outside. It is the site's plain 404 page. This is on purpose, so a stranger learns nothing. You see the reason in the Worker's logs. Each refusal writes one code and nothing else.

| Code | What it means | What to check |
| --- | --- | --- |
| `not-configured` | One of the three secrets is missing, empty or misspelled. | Step 6. Did you choose **Deploy**? `ACCESS_TEAM_DOMAIN` must start with `https://`. In `ACCESS_ALLOWED_EMAILS`, leave no empty entry, such as a comma at the end. |
| `no-header` | The request had no Access token. | The application in step 3 does not cover `/admin/door-list`. |
| `malformed` | The token is not a valid token. | Rare. Sign out and in again. |
| `bad-signature` | The token does not match the team's keys. | Rare. Sign out and in again. |
| `unknown-key` | The token was signed with a key the team does not publish. | `ACCESS_TEAM_DOMAIN` points at the wrong team. |
| `bad-algorithm` | The token uses a method the site refuses. | Rare. Tell the editor. |
| `expired` | The sign-in has run out. | Reload and sign in again. |
| `wrong-audience` | The token is for another application. | `ACCESS_AUDIENCE` differs from the tag in step 5. |
| `wrong-issuer` | The token came from another team. | `ACCESS_TEAM_DOMAIN` names a different team than the one you signed in with. |
| `email-not-allowed` | The address signed in but is not on the site's list. | `ACCESS_ALLOWED_EMAILS`. |
| `keys-unreachable` | The site could not fetch the team's keys. | Wait a minute and reload. If it lasts, check the team domain for a typo. |
| `method` | The request was not a plain page load. | Nothing. Only GET and HEAD are served. |
| `no-email` | The token carries no email address. | Use a sign-in method that gives an email, such as the one-time PIN. |
| `claim-invalid` | A required field in the token is missing or wrong. | Rare. Sign out and in again. |

To read the log, open the Worker in the dashboard and choose **Observability**, then **Logs**. The exact menu name is unconfirmed.

## To close the page again

Delete `ACCESS_ALLOWED_EMAILS` and deploy. The page answers 404 at once.

## Sources

Read on 2026-12-20.

- https://developers.cloudflare.com/cloudflare-one/setup/
- https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/
- https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/
- https://developers.cloudflare.com/cloudflare-one/access-controls/policies/
- https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
- https://developers.cloudflare.com/workers/configuration/secrets/
