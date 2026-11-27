# Fixture sources

Byte-identical copies from `OpenNSW/one-trade-artifacts` at commit `8ac83a47224d0163ab6cd1387909ff13589a0af3`
(`/Users/nayana/Work/one-trade-artifacts`). The workspace root is this directory, with two bundles: `npqs/` and `tnsw/`.

`npqs/` is a byte copy of `test/fixtures/acceptance/workspace-npqs/npqs/` (see that fixture's `SOURCES.md`; its files
are copies of the same paths in the source's `npqs/` bundle, and its `npqs/manifest.json` holds their 9 rows).

| Fixture path | Source path |
| --- | --- |
| `tnsw/npqs/4-0b-visual_sample_draw_at_site/workflow.json` | `tnsw/npqs/4-0b-visual_sample_draw_at_site/workflow.json` |
| `tnsw/npqs/4-0b-visual_sample_draw_at_site/task_template.json` | `tnsw/npqs/4-0b-visual_sample_draw_at_site/task_template.json` |
| `tnsw/npqs/4-0b-visual_sample_draw_at_site/officer_draw.json` | `tnsw/npqs/4-0b-visual_sample_draw_at_site/officer_draw.json` |

`tnsw/manifest.json` is not a copy: it holds exactly the 3 rows of these files, taken from the source
`tnsw/manifest.json` in its order and written as `JSON.stringify(..., null, 2)` plus a newline (the source's style).

`officer_draw.json` is an `EXTERNAL_REVIEW` step (`npqs-visual-sample-draw--officer-draw`) with
`service_id: "npqs"` and `service_workflow_id: "npqs_visual_sample_draw"`, which resolves to
`npqs/npqs_visual_sample_draw/workflow.json` in the other bundle.
