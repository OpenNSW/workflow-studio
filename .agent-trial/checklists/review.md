# Code review checklist

Every finding is **BLOCKING** (must change before merge) or **NOTE**. Give the file and line, and say what breaks.

## Against the design

1. Drift: does the code do something the approved design doesn't say, or skip something it does? Every drift is BLOCKING unless the engineer declared it in `build-notes.md` with a reason, and the reason holds.
2. Reuse: did it use the modules the design named? Did it copy a helper that already exists?

## Correctness

3. Errors: every failure reaches the user with something they can act on; nothing swallowed; no empty `catch`.
4. Artifact fidelity: a no-op save is lossless; unknown fields survive; no editor-only field lands in an artifact file; field names match `docs/domain.md` and the real artifacts.
5. Workspace safety: every path is resolved inside the workspace; no traversal through `..`, absolute paths or symlinks.
6. State: canvas and inspector derive from the domain model; no second copy that can drift; React effects have correct dependencies and clean up.
7. Edge cases from the spec and the acceptance tests' "must not happen" section.

## Tests

8. Hollow tests: tests that pass without checking the behaviour (asserting only that it rendered, mocking the thing under test, testing the mock).
9. Every new or changed function, module and component has a test beside it covering main path, error paths and edge cases (AGENTS.md).
10. Acceptance tests weren't touched after the QA commit (the gate script checks; confirm it ran).

## Shortcuts

11. Undeclared shortcuts are BLOCKING. A declared shortcut is a `TODO(#NNN): <why> — <proper fix>` comment that names an open issue, plus a line in `build-notes.md`.
12. Patterns to reject: `any`, non-null assertions or `@ts-expect-error` to silence types; a component branching on a plugin name; a new package the design didn't name.

## Repo rules

13. Comments describe the code as it is: no "now", "no longer", "used to", no PR or issue history, no "like X does" precedent comments.
14. Prettier style, PascalCase components, `useX` hooks, `@/` imports.
15. UI: keyboard reachable, labelled controls, works in light and dark appearance.
