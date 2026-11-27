# Fixture sources

Byte-identical copies from `OpenNSW/one-trade-artifacts` at commit `8ac83a47224d0163ab6cd1387909ff13589a0af3`
(`/Users/nayana/Work/one-trade-artifacts`). The workspace root is this directory; the bundle is `npqs/`.

| Fixture path | Source path |
| --- | --- |
| `npqs/npqs_visual_sample_draw/workflow.json` | `npqs/npqs_visual_sample_draw/workflow.json` |
| `npqs/npqs_visual_sample_draw/task_template.json` | `npqs/npqs_visual_sample_draw/task_template.json` |
| `npqs/npqs_visual_sample_draw/review_workflow.json` | `npqs/npqs_visual_sample_draw/review_workflow.json` |
| `npqs/npqs_visual_sample_draw/officer_review.json` | `npqs/npqs_visual_sample_draw/officer_review.json` |
| `npqs/npqs_visual_sample_draw/officer_review_jsonform.json` | `npqs/npqs_visual_sample_draw/officer_review_jsonform.json` |
| `npqs/npqs_visual_sample_draw/render.json` | `npqs/npqs_visual_sample_draw/render.json` |
| `npqs/npqs_sample_draw/notify_decision.json` | `npqs/npqs_sample_draw/notify_decision.json` |
| `npqs/npqs_application_review/userinput_jsonform.json` | `npqs/npqs_application_review/userinput_jsonform.json` |
| `npqs/npqs_sample_draw/submission_view_markdown.json` | `npqs/npqs_sample_draw/submission_view_markdown.json` |

`npqs/manifest.json` is not a copy: it holds exactly the 9 rows of these files, taken from the source
`npqs/manifest.json` and written as `JSON.stringify(..., null, 2)` plus a newline (the source's style).
