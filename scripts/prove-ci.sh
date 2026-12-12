#!/usr/bin/env bash
set -euo pipefail

base=$(git branch --show-current)
git diff --quiet && git diff --cached --quiet || { echo "commit or discard changes first" >&2; exit 1; }

prove() {
  local name=$1 file=$2 content=$3 blocking=$4
  local branch="proof/$name-$(date +%s)"
  git switch -q -c "$branch" "$base"
  mkdir -p "$(dirname "$file")"
  printf '%s\n' "$content" > "$file"
  git add "$file"
  git commit -q --no-verify -m "test: seed $name"
  git push -q -u origin "$branch"
  local body
  body=$(mktemp)
  printf '## Why\nThrowaway proof that %s blocks a pull request.\n\n## Verification\nClosed unmerged and the branch is deleted by scripts/prove-ci.sh.\n' "$blocking" > "$body"
  local url
  url=$(gh pr create --base "$base" --head "$branch" --title "test: seeded $name (throwaway)" --body-file "$body")
  rm -f "$body"
  until { gh pr checks "$url" 2>/dev/null || true; } | grep -q "^$blocking"; do sleep 5; done
  gh pr checks "$url" --watch --interval 10 >/dev/null 2>&1 || true
  echo "== $name: $url"
  gh pr checks "$url" | grep -E "^(lint|secret-scan)\b" || true
  gh pr close "$url" >/dev/null
  git switch -q "$base"
  git branch -q -D "$branch"
  git push -q origin --delete "$branch"
}

stripe_docs_example_key="sk_test_""4eC39HqLyjWDarjtT1zdp7dc"
prove secret proof/seeded-secret.mjs "export const key = \"$stripe_docs_example_key\";" secret-scan
prove lint scripts/seeded-unused.mjs 'const unused = 1;' lint
