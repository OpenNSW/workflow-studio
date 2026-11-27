---
name: trial
description: Run the agent-trial pipeline for one ticket (architect → design critic → human design approval → QA → engineer → gates → reviewer → debt reviewer → human sign-off) and log the trial metrics. Use only when the user types /trial.
argument-hint: 'new <issue> <type> <slug> | design <issue> | approve <issue> <minutes> <problems-critic-missed> | build <issue> | signoff <issue> | pr <issue> | merged <issue> <review-minutes> | rework <issue> <note> | cap <issue> <note> | report'
disable-model-invocation: true
---

# Agent trial pipeline

Arguments: `$ARGUMENTS`

You are the orchestrator. You run the role subagents (`architect`, `design-critic`, `qa`, `engineer`, `reviewer`, `debt-reviewer`), pass files between them, run the gates and keep the log. You never write the design, tests or code yourself, and you never pass one agent's reasoning to another: only the files named below.

Paths, from the repo root (the main checkout):

- Ticket dir `T` = `.agent-trial/tickets/<issue>-<slug>/` (find it by the `<issue>-` prefix).
- `T/meta.env`: `issue`, `slug`, `branch`, `worktree`, `qa_commit`, `approved`, `signed_off`.
- Log: append rows to `.agent-trial/log.csv` as `<UTC timestamp>,<issue>,<event>,<value>,<note>`. Use `date -u +%FT%TZ`. Quote a note that contains a comma.

Pass every subagent absolute paths for `T` and the worktree.

## `new <issue> <type> <slug>`

1. Check that the issue exists: `gh issue view <issue> --json title,state`. `<type>` is a Conventional Commit type (feat, fix, refactor, chore).
2. Create `T`, copy `spec.md` and `tests.md` from `.agent-trial/templates/`, put the issue title into both, and write `meta.env` with `branch=<type>/<issue>-<slug>` and `worktree=<repo>/.claude/worktrees/trial-<issue>`.
3. Log `started`. Tell the user to fill in `T/spec.md` and `T/tests.md`, then run `/trial design <issue>`. Ask them to note how many minutes the spec and tests took; they pass it to `approve`.

## `design <issue>`

1. Refuse if `spec.md` or `tests.md` still has template placeholders (`<title>`, empty Given/When/Then).
2. Log `design_start`. Round r = 1.
3. Run `architect` with `T`. Then run `design-critic` with `T` and round r. Log `critic_blocking` with the BLOCKING count from `T/critique-r.md`.
4. If the verdict is BLOCKED and r < 2, set r = 2 and repeat step 3 (the architect reads the critique and revises).
5. Log `design_ready` with the round count. Show the user, briefly: the chosen option, the critic's "For the human" section, unresolved BLOCKING findings, and the architect's questions for the human. Tell them to read `T/design.md` (about 10 minutes, starting with the hard-to-reverse parts) and then either:
   - `/trial approve <issue> <minutes> <problems-the-critic-missed>`, or
   - edit `spec.md`/`tests.md` or leave notes at the top of `design.md`, then run `/trial design <issue>` again.

## `approve <issue> <minutes> <problems-critic-missed>`

`<minutes>` is the human's total time on spec, tests and design review. `<problems-critic-missed>` is the number of design problems the human found that the critic didn't. Set `approved=yes` in `meta.env`. Log `human_design_minutes` and `critic_missed`, then `approved`.

## `build <issue>`

Refuse unless `approved=yes`.

1. If the worktree doesn't exist: `git fetch origin main`, then `git worktree add <worktree> -b <branch> origin/main`, then `pnpm install --frozen-lockfile` in it.
2. If `qa_commit` is empty: log `qa_start`, then run `qa` with `T` and the worktree. Read `QA_COMMIT=<sha>` from its output, confirm that commit exists in the worktree and only touches files with `acceptance` in the name, save it to `meta.env`, and log `qa_done`.
3. Loop for rounds r = 1, 2, 3:
   a. Log `engineer_round` r. Run `engineer` with `T`, the worktree, r, and the previous round's gate output and BLOCKING review findings (copied out of the files, not summarised).
   b. If the engineer ends with `STUCK`, log `stuck` and stop: show the user its reason from `build-notes.md`.
   c. Run `.agent-trial/gates.sh <worktree> <qa_commit>`. Log `gates` with `pass` or `fail`. If it fails, carry the output to the next round and skip the review.
   d. If the gates pass, run `reviewer` with `T`, the worktree, r and the gate output. Log `review_blocking` with the BLOCKING count. If the verdict is APPROVE, leave the loop.
4. If round 3 ends without APPROVE, log `escalated` and stop: show the user the open findings.
5. **Debt review.** On APPROVE, loop for debt rounds d = 1, 2, 3:
   a. Run `debt-reviewer` with `T`, the worktree and d. Log `debt_blocking` with the BLOCKING count from `T/debt-review-d.md`. If the verdict is SOUND, leave the loop.
   b. Otherwise log `engineer_round` with the next round number and run `engineer` with the debt review's BLOCKING findings (copied out of the file). Then run the gates; on a failure, carry the output back to the engineer. When the gates pass, run `reviewer` again (correctness), then return to 5a.
   c. If debt round 3 ends without SOUND, log `escalated` and stop: show the user the open debt findings and ask whether to accept them as tracked debt.
6. On SOUND, log `ready_for_human`. Show the debt reviewer's "Summary for the human" first. Then show: `git diff --stat origin/main...HEAD`, the reviewer's "For the human" section, the drift table's "no" rows, declared shortcuts from `build-notes.md`, and the gate INFO lines. Sort the files into tiers: **must review** (artifact model, parsing and serialization, validation, workspace file access, plugin descriptors, `package.json`), **skim** (everything else), and pick one in five low-risk tickets for a full **spot-check**. Ask the user to time their review, then to run `/trial signoff <issue>` or to send back what to change.

If a subagent stops because of a usage limit, log `cap_hit` with the role and stop. Tell the user which stage to resume from; re-running `build` resumes, because the QA commit and worktree are kept.

## `signoff <issue>`

The human has read the debt reviewer's summary and accepts the code. Set `signed_off=yes` in `meta.env` and log `signed_off`. If they send changes back instead, run another engineer round with their notes, then the gates, `reviewer` and `debt-reviewer` again, as in `build` step 5.

## `pr <issue>`

Refuse unless `signed_off=yes`.
From the worktree, fill in `.github/pull_request_template.md` (Testing lists the acceptance test IDs and the gate results; add screenshots for UI changes). Ask the user before pushing, then open the PR as a draft with `gh pr create --draft`. Log `pr_opened` with the PR number.

## `merged <issue> <review-minutes>`

Log `human_review_minutes`, then `merged`. Offer to remove the worktree (`git worktree remove`), and remove it only if the user says yes.

## `rework <issue> <note>` and `cap <issue> <note>`

Log `rework` (a bug or fix found after merge that traces to this ticket) or `cap_hit`, with the note.

## `report`

Read `.agent-trial/log.csv` and print one row per ticket: human minutes (design + review), agent wall-clock time (from `design_start` to `ready_for_human`), critic BLOCKING findings, design problems the critic missed, gate failures, review rounds, caps hit, escalations, rework after merge, and merged yes/no. Then print the totals and cost per merged ticket at $200/month seat ÷ merged tickets this month. Also give the human minutes per merged ticket, the figure to compare against the junior's cost. Keep it to the table and three lines of reading. Don't speculate past the data.
