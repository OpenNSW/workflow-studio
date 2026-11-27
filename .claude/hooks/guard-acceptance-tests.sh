#!/usr/bin/env bash
# PreToolUse hook for the engineer subagent. Blocks edits to acceptance tests
# (*acceptance*.test.ts(x), and files under test/fixtures/ whose path contains
# "acceptance") and to the ticket's spec, tests, design and reviews under
# .agent-trial/. The engineer may write only build-notes.md there. Exit 2
# blocks the call and shows stderr to the agent.
set -euo pipefail

input=$(cat)
tool=$(jq -r '.tool_name // ""' <<<"$input")

deny() {
	echo "Blocked by the agent-trial guard: $1" >&2
	echo "Acceptance tests and ticket documents belong to QA and the human. If a test or the spec looks wrong, stop and say so in build-notes.md instead of changing it." >&2
	exit 2
}

protected_path() {
	local p=$1 base
	base=$(basename "$p")
	if [[ "$p" == *"/.agent-trial/"* ]]; then
		[[ "$base" == "build-notes.md" ]] && return 1
		return 0
	fi
	shopt -s nocasematch
	[[ "$base" =~ acceptance.*(_test\.go|\.test\.tsx?)$ ]] && return 0
	[[ "$p" == */test/fixtures/* && "$p" == *acceptance* ]] && return 0
	return 1
}

case "$tool" in
Write | Edit | MultiEdit | NotebookEdit)
	path=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // ""' <<<"$input")
	if [[ -n "$path" ]] && protected_path "$path"; then
		deny "$tool on $path"
	fi
	;;
Bash)
	cmd=$(jq -r '.tool_input.command // ""' <<<"$input")
	shopt -s nocasematch
	if [[ "$cmd" == *acceptance* || "$cmd" == *".agent-trial"* ]]; then
		# Reading is fine; anything that writes, moves, deletes or restores is not.
		# Redirects to /dev/null and fd duplications (2>&1) don't write files.
		cmd=$(sed -E 's/[0-9]*>&[0-9]+//g; s/[0-9]*>+[[:space:]]*\/dev\/null//g' <<<"$cmd")
		if grep -Eq '(>|\btee\b|sed[[:space:]]+-i|perl[[:space:]]+-[a-z]*i|\bmv\b|\bcp\b|\brm\b|\btruncate\b|\bpatch\b|git[[:space:]]+(checkout|restore|apply|rm|mv|stash))' <<<"$cmd"; then
			deny "a shell command that writes to an acceptance test or ticket file"
		fi
	fi
	;;
esac
exit 0
