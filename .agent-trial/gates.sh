#!/usr/bin/env bash
# Automated gates for one trial ticket. Run by the orchestrator after each
# engineer round, never by the engineer.
#   usage: .agent-trial/gates.sh <worktree> <qa-commit-sha>
# Exits non-zero if any gate fails. Prints a summary the orchestrator pastes
# into the next engineer round.
set -uo pipefail

wt=${1:?worktree path}
qa=${2:?QA commit sha}
cd "$wt" || exit 2

fail=0
pass() { echo "PASS  $1"; }
bad() { echo "FAIL  $1"; fail=1; }
info() { echo "INFO  $1"; }

base=$(git merge-base HEAD origin/main)

# 1. Acceptance tests untouched since QA committed them.
touched=$( (git diff --name-only "$qa"; git ls-files --others --exclude-standard) |
	grep -iE 'acceptance[^/]*\.test\.tsx?$|(^|/)test/fixtures/.*acceptance[^/]*$' || true)
if [[ -n "$touched" ]]; then
	bad "acceptance tests changed after the QA commit: $(tr '\n' ' ' <<<"$touched")"
else
	pass "acceptance tests untouched"
fi

# 2. Lint, types, tests, format and build, repo-wide.
[[ -d node_modules ]] || pnpm install --frozen-lockfile >/dev/null 2>&1
out=$(mktemp)
for step in lint type-check test format:check build; do
	if pnpm "$step" >"$out" 2>&1; then
		pass "pnpm $step"
	else
		bad "pnpm $step"
		tail -60 "$out"
	fi
done
rm -f "$out"

# 3. New dependencies, for the reviewer to match against the design.
deps=$(git diff "$base" -- package.json | grep -E '^\+\s+"[@a-z]' | sed 's/^+ *//' || true)
[[ -n "$deps" ]] && info "package.json additions: $(tr '\n' ' ' <<<"$deps")"

# 4. Debt and size, reported for the log.
todo_delta=$(git diff "$base" -- . ':!*.md' | grep -E '^\+.*TODO\(#' | wc -l | tr -d ' ')
size=$(git diff --shortstat "$base" | sed 's/^ *//')
info "new TODO(#) markers: $todo_delta"
info "diff vs origin/main: ${size:-none}"
lines=$(git diff --numstat "$base" -- . ':!pnpm-lock.yaml' | awk '{s+=$1+$2} END {print s+0}')
[[ $lines -gt 600 ]] && info "over 600 changed lines — consider splitting"

exit $fail
