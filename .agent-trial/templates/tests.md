# Acceptance tests: <title>

Each case becomes one executable test written by the QA agent before any code exists. The engineer agent can't edit them.

Give each case a stable ID. Say where it should run: `unit` (Vitest beside a module), `ui` (Vitest + Testing Library on a rendered component), or `server` (Vitest against the local workspace API with a temp directory).

## AT-1: <short name>

- Layer: unit | ui | server
- Given:
- When:
- Then:

## AT-2: <short name>

- Layer:
- Given:
- When:
- Then:

## Must not happen

Negative cases: a path outside the workspace is refused, an invalid workflow is not saved silently, an unknown field in a loaded artifact is not dropped, ...

## AT-N1: <short name>

- Layer:
- Given:
- When:
- Then:
