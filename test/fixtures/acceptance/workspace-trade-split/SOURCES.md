# Fixture sources

Byte-identical copies from `OpenNSW/one-trade-artifacts` at commit `8ac83a47224d0163ab6cd1387909ff13589a0af3`
(`/Users/nayana/Work/one-trade-artifacts`). The workspace root is this directory; the bundle is `tnsw/`, and every file
sits at its real path in that bundle.

| Fixture path | Source path |
| --- | --- |
| `tnsw/trade/3-prepare_split_items/render.json` | `tnsw/trade/3-prepare_split_items/render.json` |
| `tnsw/trade/3-prepare_split_items/task_template.json` | `tnsw/trade/3-prepare_split_items/task_template.json` |
| `tnsw/trade/3-prepare_split_items/transform.json` | `tnsw/trade/3-prepare_split_items/transform.json` |
| `tnsw/trade/3-prepare_split_items/workflow.json` | `tnsw/trade/3-prepare_split_items/workflow.json` |

`tnsw/manifest.json` is not a copy: it holds exactly the 4 rows of these files, taken from the source
`tnsw/manifest.json` in its order and written as `JSON.stringify(..., null, 2)` plus a newline (the source's style).

`transform.json` is step `trade-prepare-split-items--transform` with `task_type: "HSCODE_SPLIT_BUILDER"`, a host task
type with no built-in descriptor. Its `plugin_properties.mappings` lists 8 distinct workflow ids, none of which is in
this fixture; it also has a `replaces` member.
