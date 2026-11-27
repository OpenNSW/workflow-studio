# Agent pipeline

Workflow Studio is built ticket by ticket through a pipeline of role agents, with one human gate at the design.

```text
you: spec.md + tests.md
  → architect (Opus): design.md, 2–3 alternatives
  → design-critic (Opus, fresh context): critique-N.md   ↺ one revision round
  → YOU: approve the design            ← the one manual gate
  → qa (Sonnet): acceptance tests, committed, failing
  → engineer (Sonnet, own worktree, can't touch acceptance tests)
  → gates.sh (acceptance untouched, lint, types, tests, format, build)
  → reviewer (Sonnet, fresh context): review-N.md        ↺ up to 3 rounds
  → debt reviewer (Opus, fresh context): debt-review-N.md ↺ engineer fixes until SOUND
  → YOU: sign off on the debt reviewer's summary          ← the second manual gate
  → draft PR
```

- **Design is the part you keep.** Look hardest at what's hard to reverse: the artifact model, the saved file format, the plugin descriptor and workspace file access.
- **Separate contexts.** The critic and the reviewer see only files, never the architect's or the engineer's reasoning.
- **QA owns "done".** Acceptance tests are committed before the code. The guard hook and the gates stop the engineer from weakening them.
- **Debt is reviewed separately.** The general reviewer checks correctness. The debt reviewer checks that every design decision landed as decided and still holds, and hunts shortcuts and debt that will cost later. Accepted debt needs an issue.
- **Shortcuts must be visible.** `TODO(#issue): why — proper fix` plus a line in `build-notes.md`. An undeclared one fails review.

## Where things live

| Path                                      | What                                                                   | In Git |
| ----------------------------------------- | ---------------------------------------------------------------------- | ------ |
| `.claude/agents/`                         | The five roles: prompt, model, tools                                   | yes    |
| `.claude/skills/trial/SKILL.md`           | The `/trial` command                                                   | yes    |
| `.claude/hooks/guard-acceptance-tests.sh` | Blocks the engineer from editing acceptance tests and ticket documents | yes    |
| `.agent-trial/gates.sh`                   | Gates run after each engineer round                                    | yes    |
| `.agent-trial/checklists/`, `templates/`  | What the critic and reviewer check; ticket templates                   | yes    |
| `.agent-trial/tickets/`, `log.csv`        | One folder per ticket; every pipeline event                            | no     |

Add a checklist rule each time a bug escapes.

## Commands

```text
/trial new 3 feat workspace-artifact-model
  … fill in spec.md and tests.md …
/trial design 3
/trial approve 3 <minutes> <problems-critic-missed>
/trial build 3       # QA, engineer, gates, reviewer, debt reviewer
/trial signoff 3     # after reading the debt reviewer's summary
/trial pr 3          # asks before pushing; opens a draft PR
/trial merged 3 <review-minutes>
/trial report
```

## Before the first ticket on a machine

1. Open this repo in Claude Code and accept **trust this folder**, or the engineer's guard hook won't run.
2. Run `/agents` and check all six roles are listed; check `/trial` autocompletes.
3. `gh auth status`, `pnpm --version` (12.16+), `jq --version`.
4. Smoke-test the gates on a clean tree: `.agent-trial/gates.sh "$PWD" HEAD`. Every line should say PASS or INFO.

## Naming

Acceptance tests are `*.acceptance.test.ts(x)` beside the code; their fixtures go under `test/fixtures/acceptance/`. The guard and the gates protect only those patterns. Worktrees live under `.claude/worktrees/trial-<issue>`.
