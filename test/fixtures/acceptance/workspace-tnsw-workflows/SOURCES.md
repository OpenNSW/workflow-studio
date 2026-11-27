# Fixture sources

Byte-identical copies from `OpenNSW/one-trade-artifacts` at commit `8ac83a47224d0163ab6cd1387909ff13589a0af3`
(`/Users/nayana/Work/one-trade-artifacts`). The workspace root is this directory; the bundle is `tnsw/`, and every file
sits at its real path in that bundle.

Copied: every artifact of kind `workflow` (112) and `task_template` (92) listed in the source `tnsw/manifest.json`, from
`tnsw/<path>` to `tnsw/<path>` here. The task templates are what tells a macro workflow (its TASK nodes start task
templates) from a task workflow (a task template names it as its `workflow_id`). Every other kind is left out, so the
templates' other references (render configs, subtask templates, forms) dangle.

`tnsw/manifest.json` is not a copy: it holds exactly the 204 rows of those files, taken from the source
`tnsw/manifest.json` in its order and written as `JSON.stringify({ artifacts }, null, 2)` plus a newline.

With these files the bundle has 20 macro workflows, in process folders customs 6, npqs 5, cda 3, slpa 3, trade 1,
fcau 1 and sltb 1, and 92 task workflows.
