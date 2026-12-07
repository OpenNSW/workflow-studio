# Fixture sources

Byte-identical copies from `OpenNSW/one-trade-artifacts` at commit `8ac83a47224d0163ab6cd1387909ff13589a0af3`
(`/Users/nayana/Work/one-trade-artifacts`). The workspace root is this directory; the bundle is `tnsw/`, and every file
sits at its real path in that bundle. The workflows' task template references dangle: the templates are not copied.

| Fixture path | Source path | Workflow id | Nodes / edges |
| --- | --- | --- | --- |
| `tnsw/npqs/npqs_workflow.json` | `tnsw/npqs/npqs_workflow.json` | `npqs-export-phytosanitary-reg` | 80 / 111 |
| `tnsw/sltb/sltb_workflow.json` | `tnsw/sltb/sltb_workflow.json` | `sltb-blendsheet-approval` | 41 / 48 |
| `tnsw/trade/trade_workflow.json` | `tnsw/trade/trade_workflow.json` | `trade-export` | 8 / 7 |

`tnsw/manifest.json` is not a copy: it holds exactly the 3 rows of these files, taken from the source
`tnsw/manifest.json` in its order and written as `JSON.stringify(..., null, 2)` plus a newline (the source's style).
