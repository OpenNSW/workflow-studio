# Repository Guidelines

## What this is

Workflow Studio is a visual editor for OpenNSW workflow artifacts: workflows, task templates, render configs and forms. A user picks a workspace directory, then creates and edits artifacts on a canvas. The studio saves them as files in that directory, in the same format `OpenNSW/one-trade-artifacts` releases and TNSW loads.

`docs/domain.md` is the reference for every artifact format, node type, gateway rule and plugin. Read it before you design or change anything that reads or writes an artifact. Its sources are `OpenNSW/core` (`taskflow/`, `platform/`) and `OpenNSW/one-trade-artifacts`. If they're checked out next to this repo (`../core`, `../one-trade-artifacts`), treat them as read-only references. When the doc and the code disagree, the code wins: fix the doc in the same PR.

## Product rules

- **Files TNSW accepts.** Every file the studio writes must load in TNSW unchanged. Don't add fields that TNSW doesn't read to artifact files. Keep editor-only data (node positions, viewport, collapsed state) in sidecar files that TNSW ignores.
- **Lossless round trip.** Opening an artifact and saving it without edits must not drop or change any field, including fields the studio doesn't understand yet. Keep unknown fields and write them back as they were.
- **Plugins are data.** The studio knows each task type or plugin from a descriptor: its name, config fields, inputs and outputs. Core's generic plugins ship as built-in descriptors, and a workspace can add custom ones the same way. No component branches on a plugin name.
- **Local first.** The workspace is a directory on this machine. Nothing reads or writes outside it, and nothing leaves the machine. Saving to a remote backend can come later, through the same workspace interface.
- **Valid before saved.** Check a workflow against TNSW's load-time rules before saving it. Show what's wrong and where on the canvas. Never silently save a file TNSW would reject.

## Project structure

- `src/`: the React app. Tests sit beside the code they cover.
- `docs/`: `domain.md` (artifact formats) and design notes.
- `.claude/`, `.agent-trial/`: the agent pipeline (see `.agent-trial/README.md`).

Add new top-level directories through a design, not ad hoc.

## Build, test and development commands

Use Node.js 24.15+ and pnpm 12.16+.

- `pnpm install`, then `pnpm dev` to run the studio.
- `pnpm lint`, `pnpm type-check`, `pnpm test`, `pnpm format:check` and `pnpm build` must all pass before a PR. CI runs them all.

## Coding style and naming

Follow `.editorconfig`: two spaces for TypeScript, JSON and YAML. Prettier uses single quotes, no semicolons and trailing commas. Use PascalCase React components and `useX` hook names. Import through the `@/` alias, not long relative paths. Use Radix Themes for UI primitives and Tailwind for layout. Keep the domain model (artifact types, parsing, validation, serialization) free of React so it can be tested and reused on its own.

Write comments about the code as it is now, not about how it got there. Don't mention earlier behaviour, renames, or the issues and PRs that changed it, and don't use words like "now", "no longer" or "used to". A reference to an open issue for planned work belongs in a `TODO(#NNN)` comment. State the reason in a comment. Don't justify code by pointing to a precedent ("as X does").

Don't add a dependency that a design hasn't named.

## Testing

Use Vitest (import from `vitest`, no globals) and Testing Library. Every change that adds or changes behaviour comes with tests in the same PR. Each new or changed function, module or component gets a test beside it (`*.test.ts(x)`) covering the main path, error paths and edge cases. Round-trip tests run against real artifacts copied into test fixtures, with the source path recorded. A change that can't be tested this way (styling only) says why in the PR's Testing section.

## Commits and pull requests

Name branches `<type>/<issue>-<short-slug>`, using the issue the work closes. Create the issue first if there's none. Use Conventional Commits, e.g. `feat(canvas): connect nodes with edges`, and mark breaking changes with `!`. PR titles follow the same format. Open PRs as drafts. Fill in `.github/pull_request_template.md`, with screenshots for UI changes.
