# Fixture sources

Byte-identical copies from `OpenNSW/one-trade-artifacts` at commit `8ac83a47224d0163ab6cd1387909ff13589a0af3`
(`/Users/nayana/Work/one-trade-artifacts`). The workspace root is this directory; the bundle is `tnsw/`, and every file
sits at its real path in that bundle.

| Fixture path | Source path |
| --- | --- |
| `tnsw/npqs/1-apply/previous_feedback_jsonform.json` | `tnsw/npqs/1-apply/previous_feedback_jsonform.json` |
| `tnsw/npqs/1-apply/render.json` | `tnsw/npqs/1-apply/render.json` |
| `tnsw/npqs/1-apply/reviewerinput.json` | `tnsw/npqs/1-apply/reviewerinput.json` |
| `tnsw/npqs/1-apply/status_awaiting_jsonform.json` | `tnsw/npqs/1-apply/status_awaiting_jsonform.json` |
| `tnsw/npqs/1-apply/status_markdown.json` | `tnsw/npqs/1-apply/status_markdown.json` |
| `tnsw/npqs/1-apply/task_template.json` | `tnsw/npqs/1-apply/task_template.json` |
| `tnsw/npqs/1-apply/userinput.json` | `tnsw/npqs/1-apply/userinput.json` |
| `tnsw/npqs/1-apply/userinput_jsonform.json` | `tnsw/npqs/1-apply/userinput_jsonform.json` |
| `tnsw/npqs/1-apply/workflow.json` | `tnsw/npqs/1-apply/workflow.json` |

`tnsw/manifest.json` is not a copy: it holds exactly the 9 rows of these files, taken from the source
`tnsw/manifest.json` in its order and written as `JSON.stringify(..., null, 2)` plus a newline (the source's style).
