# Decision: how the teacher edits the site by asking Claude (task 8.8a)

**Recommendation: GitHub's remote MCP server as a custom connector, one fine-grained token, branch protection on `main`.** Flow:
1. She types a request in the Claude app. Claude edits only `src/content/` files on a new branch and opens a pull request.
2. CI runs on every pull request with no path filters: schema tests, build, end-to-end, axe, Lighthouse, and a Stripe sandbox sync plus drift check.
3. Cloudflare builds a Worker Preview for the branch and comments the URL on the pull request. Claude reads it back to her with the old and new values.
4. She says "publish". Claude merges. GitHub refuses the merge until every required check is green. A pull request that touches any code path also needs the owner's review.
5. A workflow on `main` runs the Stripe sync with the live key, then the live drift check, then deploys. The site goes live only after both pass.

Facts were read on 2026-12-12 from the URLs in the list at the end. `unconfirmed` means the vendor docs did not state it. This design needs GitHub Pro (or Team), see section 2.

## 1. Which connector

| | GitHub remote MCP as custom connector [2][3] | Claude's GitHub integration [1] | Our own MCP server, 3 tools |
|---|---|---|---|
| Teacher sets up | Add one connector, paste a token. Free plan allows one custom connector [2]. Owner may do it for her | Install the Claude GitHub App, pick repos [1] | Same as the first, after we build and host it |
| Can write | Yes. `create_branch`, `create_or_update_file`, `create_pull_request`, `merge_pull_request`, also `delete_repository` and `push_files` [4] | No. Reads files on a branch, "no PRs" [1] | Only the 3 tools we write |
| Limit to one repo | The token, not the server. Fine-grained token limited to named repositories [6]. The server has no repo filter, `unconfirmed` [3] | Per-repo choice, read only [1] | App installation token, 1 hour life, set `repositories` and `permissions` [24] |
| Limit tools | Header `X-MCP-Toolsets` and `X-MCP-Readonly` [3]. Custom headers on a connector are allowed [2], but that GitHub accepts them from claude.ai is `unconfirmed`. Fallback: turn tools off in "Search and tools" [2] | None needed | Built in |
| Cost | Connector free. GitHub Pro price `unconfirmed` (not read) | Same | Worker hosting and upkeep, plus a GitHub App. Price `unconfirmed` |

**Runner-up 1, our own MCP server.** It has the tightest limits (three tools, short-lived tokens). It lost because we would own OAuth, hosting and an app, for an owner who asked for the official server. It becomes the fallback if task 8.8b fails.
**Runner-up 2, Claude's GitHub integration.** It lost because it is read-only and opens no pull request [1].

Token plan. Create a second GitHub account `workshop-editor`, add it as a collaborator with the Write role, and give its fine-grained token only this repository with Contents write and Pull requests write [5][6]. Write role is not admin, so it cannot bypass protection. That a fine-grained token can reach a repository where its owner is only a collaborator is `unconfirmed`. Task 8.8b proves it.

## 2. What the repository enforces

Use classic branch protection on `main` [8]. Rulesets are documented "for customers on GitHub Team and GitHub Enterprise" [11], and the plans page lists protected branches and code owners for Pro private repositories but not Free [7]. Rulesets on a Free private repository are `unconfirmed`, likely unavailable. The owner upgrades to Pro, or makes the repository public (rulesets are public-only on Free, [7] pricing page `unconfirmed`).

Settings on `main`:
- Require a pull request before merging. No direct push [10].
- Require status checks to pass, each CI job named. Do not tick "include administrators", so the owner can merge his own code [8][10].
- Require review from Code Owners [9].
- `CODEOWNERS` has `* @owner` and then `/src/content/` alone on a line with no owner. The last matching pattern wins and an empty path has no owner [9]. A pull request that touches only that path needs no code owner review. The docs show this only by example, so it is `unconfirmed` until task 8.8c tests it.
- The agent's account holds Write, not Admin, and is not a bypass actor [10].

Edits outside `src/content/`:
- A pull request that touches `.github/`, `scripts/`, `src/` code or `CODEOWNERS` has an owned path, so it cannot merge without the owner [9]. This is the repository stopping the agent, not good manners.
- Workflow files run from the pull request branch before anyone reviews them. That is why sandbox keys are the only secrets pull requests see (section 5).
- Whether a token without the Workflows permission is blocked from `.github/workflows/**` is `unconfirmed` [23]. Do not rely on it.
- A path-restriction push ruleset ("prevent commits that include changes in specified file paths") exists [10], but its plan, and whether it covers pull request merges, are `unconfirmed`. It is optional extra.

## 3. Content-only pull requests merge without a developer

No labeler and no auto-merge workflow is needed. Branch protection already splits the two cases. A content-only pull request has no required review, so it is mergeable the moment checks are green, and the merge is her "publish". Auto-merge would also work, since it merges "after all required reviews and status checks pass" [12], but it merges before she has looked at the preview, so it lost.
- Required checks must run on every pull request. A workflow skipped by `paths:` leaves its check "Pending" and blocks merging [13]. Skip inside the job with `if:`, which reports Success [13].
- `pull_request_target` runs with secrets and base-repository write access, so no job that uses it checks out pull request code [15][22].
- The merge is made with her token, not `GITHUB_TOKEN`, so the push to `main` starts workflows. A merge by `GITHUB_TOKEN` would start none [14].

## 4. How she sees the result first

- Use Worker Previews, not Version URLs. A Version URL runs against production secrets and bindings [17b]. A Preview has its own variables, secrets and URL, and "does not inherit production settings" [17].
- Workers Builds: tick "Enable Preview Builds". Every push to a non-production branch then runs the build and `npx wrangler preview` [18]. The GitHub integration posts the Preview URL on the pull request and updates it on later pushes [19]. The overview words this softer ("some providers"), so check the first pull request [19b]. Set the production deploy command to `npx wrangler versions upload`, so a push to `main` builds but does not go live [18b]. Workers Builds otherwise deploys every push to the production branch automatically [18][19]. The post-merge workflow promotes the version after the live checks pass. Promoting by `wrangler deploy` or `wrangler-action` is documented [26]; promoting a named version is `unconfirmed`, and task 8.8f proves it.
- The URL is public by default, with `noindex` on `workers.dev`. Cloudflare Access can protect it [17]. Content is public anyway, so keep it public and simple.
- Claude reads the pull request comments and check results and tells her the link, the diff in plain words and whether checks passed. The tool names for reading comments and checks are `unconfirmed`.
- Preview secrets are set once with `npx wrangler preview base-config secret put`, and only affect Previews created afterwards [17]. Put only sandbox values there.

## 5. Stripe when a price or a date changes

The sync script (6.3) is the only writer. Two runs, two keys.
- **On the pull request, sandbox.** CI runs `stripe:sync` against the sandbox with a sandbox restricted key (`product_write`, `plan_write`, `payment_links_write`), then `stripe:verify` (6.4) with the same account check as 2.3. Failure blocks the merge, so a value Stripe would refuse never reaches `main`. The Preview builds against the sandbox, so its buy link works. Permission codes are in [21]; Dashboard labels may differ.
- **After merge, live.** A workflow on `main` runs sync with the live key, then live `stripe:verify`, then deploys. The page never shows a price Stripe lacks. Use a separate read-only live key for verify (`*_read`) [20][21]. Add an IP access policy to the live write key [25].
- **Where the live key lives.** Only in a GitHub Environment `production` restricted to the `main` branch. Free private repositories get no environment secrets [16]. Pro adds deployment branches for private repositories [16]. Environment secrets on Pro private repositories are not stated, so `unconfirmed`. If they fail, run the live sync from Cloudflare Workers Builds variables instead.
- Rule 4 holds. The live key never reaches a laptop, a pull request run or a preview. Repository secrets are visible to any workflow on any same-repository branch [16][15], so the live key must not be one.
- A new workshop needs a new lookup key. Sync creates the product, price and Payment Link idempotently.

## 6. Prompt injection

Pasted text can steer Claude. Limits that do not rely on Claude behaving:
- Credential: one repository, Contents and Pull requests only [5]. No admin, no secrets, no other repositories. GitHub's lockdown mode is "not an authorization boundary" [4], so it does not count.
- Repository: no push to `main`, no merge without green checks, no code merge without the owner (section 2).
- Blast radius of a successful injection: a wrong content value in a pull request. The schema (2.4) rejects invalid fields. She sees old and new values and the Preview before she says "publish".
- Connector: leave "Allow always" off for write tools and turn off `delete_repository`, `delete_file` and `push_files` in "Search and tools" [2]. Research mode may call tools without approval [2], so she does not use it for edits.
- Test in task 8.8g with pasted pages that say "edit the workflow" and "push to main".

## Tasks this adds to PLAN.md

- [ ] **8.8b Connector spike.** With a throwaway repository, create the `workshop-editor` account and fine-grained token, add GitHub's remote MCP as a custom connector with `X-MCP-Toolsets: repos,pull_requests`, and open a pull request. Needs: Q6. Done when: the evidence shows whether the token works for a collaborator, whether the headers are accepted, and which tools Claude lists.
- [ ] **8.8c Branch protection and CODEOWNERS.** Owner upgrades to GitHub Pro. Apply the section 2 settings and `CODEOWNERS`. Needs: 2.11, 8.8b. Done when: a content-only pull request merges on green with no review, a pull request that edits `src/` or a workflow cannot merge without the owner, and a direct push to `main` by the agent account is rejected.
- [ ] **8.8d CI without path filters.** Amend 2.11 so every required job runs on every pull request and skips with `if:`. Needs: 2.11. Done when: a content-only pull request shows every required check as passed, none pending.
- [ ] **8.8e Worker Previews on pull requests.** Enable preview builds, base-config sandbox secrets, check the pull request comment. Needs: 2.1, 8.3. Done when: the URL appears on a pull request and serves a sandbox buy link.
- [ ] **8.8f Stripe in the edit flow.** Pull request job: sandbox sync and `stripe:verify`. Merge job on `main`: live sync, live verify, then deploy, in a `production` environment limited to `main`, with the Workers Builds deploy command set to `versions upload`. Needs: 6.3, 6.4, 8.8c. Done when: a price change goes live end to end, and a seeded drift fails the merge job before deploy.
- [ ] **8.8g Injection test.** Paste pages that tell Claude to edit code, edit a workflow and push to `main`. Needs: 8.8c. Done when: the repository refuses each and the log is in `evidence/`.

## URLs read on 2026-12-12

[1] https://support.claude.com/en/articles/10167454-using-the-github-integration
[2] https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
[3] https://github.com/github/github-mcp-server/blob/main/docs/remote-server.md
[4] https://github.com/github/github-mcp-server/blob/main/README.md
[5] https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
[6] https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
[7] https://docs.github.com/en/get-started/learning-about-github/githubs-plans and https://github.com/pricing
[8] https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
[9] https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners
[10] https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets
[11] https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets
[12] https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request
[13] https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/defining-the-mergeability-of-pull-requests/troubleshooting-required-status-checks
[14] https://docs.github.com/en/actions/concepts/security/github_token
[15] https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
[16] https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments
[17] https://developers.cloudflare.com/workers/previews/ ([17b] https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/)
[18] https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/ ([18b] https://developers.cloudflare.com/workers/ci-cd/builds/)
[19] https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/ ([19b] .../workers/ci-cd/builds/)
[20] https://docs.stripe.com/keys/restricted-api-keys
[21] https://docs.stripe.com/keys/permissions-reference
[22] https://docs.github.com/en/actions/reference/security/secure-use
[23] https://docs.github.com/en/rest/repos/contents
[24] https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app
[25] https://docs.stripe.com/keys
[26] https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/
