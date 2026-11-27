# Debt review checklist

Every finding is **BLOCKING** (it will force a rewrite, a format or interface change, or the same fix in many places later; or it is an undeclared shortcut or a decision implemented differently from what was decided) or **NOTE**. Name the cost and when it lands.

## Decisions

1. Every design and spec decision is implemented as decided. A difference is BLOCKING unless `build-notes.md` declares it and the reason holds.
2. Every critic finding the design said it fixed is fixed in the code, with a test.
3. A decision that the code shows to be wrong is raised with the cost of changing it now versus later, not silently patched around.

## Boundaries and interfaces

4. Layering holds: the domain has no React and no storage mechanism, and the server and client stay behind their interfaces. Lint rules enforce it, not just convention.
5. Exported interfaces are as small as their callers need. An export added "for tests" or for one caller is a NOTE; an interface that a planned backend (#9 branch+PR, #10 GitHub) or a planned feature can't implement without a breaking change is BLOCKING.
6. No hidden coupling: no module reaches into another's internals, and no shared mutable state or aliasing between the model and its callers.
7. Formats on disk (artifacts, manifests, layout files) are versioned or have a clear evolution path. A format change later must not need a migration of every file.

## Shortcuts and duplication

8. No undeclared shortcut: special cases for one file or fixture, copied logic, swallowed errors, `any` or casts to silence types, magic numbers without a named reason.
9. No duplication of rules: one place for each rule (path rules, kind rules, format options). Two copies that can drift is BLOCKING.
10. No dead code, unused exports or speculative generality built for features nobody asked for.

## Errors and edge cases

11. Every failure has a typed error with a code the UI can act on. No raw `TypeError` escapes on bad input, and nothing fails silently.
12. Behaviour on bad or unexpected data (malformed files, unknown fields, nulls) is defined and tested, not accidental.

## Tests as an asset

13. Tests check behaviour through public APIs, so a refactor doesn't break them. Tests that pin internals are a NOTE.
14. The hard parts (the format engine, alignment, conflicts) have property-style or corpus tests, not only examples.
15. Test helpers and fixtures are reusable by the next tickets, not one-offs.

## Performance and scale

16. No quadratic or worse path on realistic input sizes (the largest real workflow, the largest bundle), or the cliff is measured and tracked by an issue.

## Readiness for what's next

17. Read the open issues. Name anything in this code that the next tickets (canvas, drill-down, plugins, editing, validation, branch+PR, hosted) will have to undo or work around.
18. Dependencies are pinned where output depends on them, and none is added without a reason.
