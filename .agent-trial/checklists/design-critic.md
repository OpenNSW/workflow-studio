# Design critic checklist

Every finding is either **BLOCKING** (the design is wrong or will force a rewrite later) or **NOTE** (worth fixing, won't hurt if it isn't). Cite the checklist item and the design section.

## Fit to the spec

1. Does the design produce the spec's outcome, and nothing beyond its scope?
2. Is every acceptance test mapped to a part of the design? Is any test impossible to satisfy with this design?
3. Is every open question in the spec answered or explicitly sent back to the human?
4. Are the listed assumptions true? Check the code and `docs/domain.md`. An unstated assumption you find is BLOCKING.

## Artifact fidelity (hard to reverse — look closest here)

5. Does every artifact format the design reads or writes match `docs/domain.md` and the real files in `../one-trade-artifacts`? Check field names, required fields and enums against the source, not the doc alone.
6. Lossless round trip: are unknown fields kept, and is key order and formatting stable enough that a no-op save produces no diff (or a diff the design names and justifies)?
7. Is editor-only data (positions, view state) kept out of the files TNSW loads?
8. Validation: are TNSW's load-time rules mirrored, from the code that enforces them (cite it)? Is there a rule TNSW enforces that the design misses?

## Model and layering

9. Is the domain model (types, parse, validate, serialize) free of React and of the storage mechanism, so it can be tested alone?
10. Is the canvas state derived from the domain model, rather than a second source of truth that can drift?
11. Plugins: is every plugin-specific behaviour driven by a descriptor, with no component branching on a plugin name? Could a custom plugin use the same path?
12. Does it duplicate an existing module or component? Search before accepting "new".
13. Does it add a dependency? Is it maintained, sized sensibly, and needed — or would a small module do?

## Workspace and files

14. Can anything read or write outside the workspace directory (path traversal, symlinks, absolute paths in artifact references)?
15. Two tabs or an outside editor changing the same file: what happens? Is a save ever silently lost?
16. Every failure (missing dir, bad JSON, permission denied, disk full) has a row in the failure table and something the user sees.

## UX

17. Can the main tasks be done with the keyboard as well as the mouse? Are canvas elements labelled for screen readers and tests?
18. Does it stay responsive on the largest real workflow in `../one-trade-artifacts`? Name that workflow and its node count.

## Testability

19. Can each new module and component be tested beside it, covering the main path, error paths and edge cases?
