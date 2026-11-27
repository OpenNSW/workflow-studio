# Design: <title>

Issue: #<number> · Round: 1

## Summary

The chosen approach in three sentences.

## Alternatives considered

| Option | How it works | Cost | Risk | Reversible? |
| ------ | ------------ | ---- | ---- | ----------- |
| A      |              |      |      |             |
| B      |              |      |      |             |

Chosen: A, because ...

## Ownership

Which module owns each new responsibility (domain model, workspace I/O, canvas, inspector, plugin catalogue, local server).

## Interfaces and contracts

- Artifact files: which files are read and written, with paths and the exact fields touched. Any sidecar files and their shape.
- Local API: endpoints, methods, request/response bodies, status codes (if the design has a local server).
- TypeScript: new or changed exported types, functions and components (signatures and props).
- New dependencies, with why each one.

## Data model

The in-memory model, how it maps to the files, and how unknown fields are kept.

## Sequence

The main path as numbered steps, from the user action to the saved file.

## Failure modes

| What fails | What the user sees | What the studio does |
| ---------- | ------------------ | -------------------- |

## Reuse

Existing modules, components and libraries this design uses instead of writing new ones (file paths).

## Assumptions

Everything the design takes for granted that the spec didn't say. Each one is something the reviewer of this design should confirm.

## Mapping to acceptance tests

| Test ID | Covered by (component/step) |
| ------- | --------------------------- |
