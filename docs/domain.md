# OpenNSW workflow artifacts: domain reference for Workflow Studio

This is the reference a Workflow Studio agent builds against. Every claim cites the file it
was read from. Paths use these roots:

| Prefix       | Local checkout                                                          | Revision read                                                                                                              |
| ------------ | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `core/`      | `/Users/nayana/Work/core` (OpenNSW/core)                                | `e926d5e` (core#427 head; `nsw-srilanka` pins `core/platform` to it, and `core` root to `8e4e7a003f80`, see `host/go.mod`) |
| `artifacts/` | `/Users/nayana/Work/one-trade-artifacts`                                | `8ac83a47`                                                                                                                 |
| `host/`      | `/Users/nayana/Work/nsw-srilanka` (TNSW, the host that loads artifacts) | working tree                                                                                                               |

When the docs in `core/taskflow/docs/` disagree with the Go code, this document follows the
code and says so.

---

## 0. The object graph in one picture

```
manifest.json  (one per bundle: tnsw/, npqs/, cda/, fcau/, sltb/, efc/)
  rows {id, kind, version, path}
      │
      ├─ kind "workflow"          ── macro workflow (case level): TASK.task_template_id ─► task_template
      │                              SPLIT_TASK ─► other workflows (by workflow id)
      ├─ kind "task_template"     ── workflow_id ─► workflow (task level, "step workflow")
      │                              render_config_id ─► generic_template (render.json)
      ├─ kind "workflow"          ── task-level workflow: TASK.task_template_id ─► subtask_template
      ├─ kind "subtask_template"  ── task_type ─► plugin registered in the host
      │                              plugin_properties (plugin-owned JSON)
      │                              extensions[] (authz, payload_schema, notification)
      ├─ kind "generic_template"  ── render.json | JSON Forms form | markdown template | email template
      ├─ kind "html_template"     ── .gohtml document template (HTML_DOCUMENT_GENERATOR)
      └─ kind "static_data"       ── {data:[{const,title,parents?}]} lookup lists
```

Two workflow levels use the same file format and the same `kind: "workflow"`
(`artifacts/CLAUDE.md`, "Artifact kinds"):

- **Macro / case-level workflow** (Temporal "parent", `core/workflow`). Its `TASK` nodes start
  a _task_ (`core/taskflow/orchestrator/manager.go` `StartTask`), so `task_template_id` names a
  `task_template`.
- **Task-level workflow** ("step workflow", "micro workflow"; `task_template.workflow_id`).
  Its `TASK` nodes start a _step_ (`StartTaskStep`), so `task_template_id` names a
  `subtask_template`. A task has exactly one active step at a time
  (`core/taskflow/README.md`, "Key invariants").

Nothing in a workflow file says which level it is. The level is implied by who references it
(see Open questions Q1).

---

## 1. Artifact repo layout, manifest, loading, IDs, versioning

### 1.1 Bundles

Every top-level folder of `artifacts/` with a `manifest.json` is a **bundle**: `tnsw`, `cda`,
`efc`, `fcau`, `npqs`, `sltb` (`artifacts/scripts/build_release.py`, `BUNDLES`). A deployment
loads exactly one bundle: TNSW loads `tnsw/` (`host/configs/config.example.yaml`,
`artifactLoader.github.basePath: tnsw`), an agency deployment loads its own `<agency>/`.
`schemas/` and `scripts/` are not bundles.

Artifact counts per bundle (from each `manifest.json`):

| Bundle | workflow | task_template | subtask_template | generic_template | static_data | html_template |
| ------ | -------- | ------------- | ---------------- | ---------------- | ----------- | ------------- |
| tnsw   | 112      | 92            | 189              | 377              | 19          | 2             |
| npqs   | 48       | 24            | 60               | 92               | 3           | 2             |
| cda    | 24       | 12            | 37               | 65               | 0           | 0             |
| fcau   | 24       | 12            | 30               | 57               | 0           | 0             |
| sltb   | 22       | 11            | 30               | 55               | 0           | 0             |
| efc    | 2        | 1             | 3                | 7                | 0           | 0             |

### 1.2 Folder conventions (`artifacts/CLAUDE.md`, "Two halves of every agency")

- `tnsw/<agency>/<agency>_workflow.json`: the agency's macro workflow (e.g.
  `tnsw/npqs/npqs_workflow.json`, `tnsw/sltb/sltb_workflow.json`). `tnsw/trade/trade_workflow.json`
  (id `trade-export`) is the consignment's root flow; the host starts it for every new
  consignment (`host/internal/consignment/router.go`, `defaultExportWorkflowTemplateID = "trade-export"`).
- `tnsw/<agency>/<N[a-z]>-<slug>/`: one **step folder** per macro `TASK` node, holding the
  task-level `workflow.json`, `task_template.json`, the `subtask_template` files, forms,
  `render.json` and markdown. Letter suffixes (`3a`, `3b`) mark sibling branches.
- `<agency>/<task-folder>/` (agency bundle): one folder per officer task: a macro
  `workflow.json` with one `TASK` node (the workflow TNSW starts via `EXTERNAL_REVIEW`),
  `task_template.json`, `review_workflow.json` (task level), step templates, forms, render.
- Multi-process agencies nest one level deeper under an arbitrary `<process-slug>/`
  (only CDA so far: `tnsw/cda/1-export-coconut-certificate-registration/`, `cda/...`).
- A file may live in another task's folder and be shared by id (e.g. NPQS
  `npqs_visual_sample_draw/render.json` shows `npqs-apply-phyto-cert--officer-view-form`, whose
  file is `npqs/npqs_application_review/userinput_jsonform.json`). Folder placement carries no
  meaning to the loader; only the manifest does.

File naming observed (not enforced): `workflow.json`, `review_workflow.json`,
`task_template.json`, `render.json`, `userinput.json`, `officer_review.json`,
`*_jsonform.json` (forms), `*_markdown.json` (markdown templates), `notification_email.json`,
`*.data.json` (static data), `*.gohtml` (HTML templates).

### 1.3 Manifest shape

`core/artifact/manifest.go` (`ManifestConfig`, `ManifestRow`):

```json
{
  "artifacts": [
    {
      "id": "trade-cha-selection-flow",
      "kind": "task_template",
      "version": "",
      "path": "trade/1-cha_selection/task_template.json"
    }
  ]
}
```

| Field       | Type          | Required | Notes                                                                                                                                                                                                                                                                                            |
| ----------- | ------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `artifacts` | array of rows | yes      |                                                                                                                                                                                                                                                                                                  |
| `id`        | string        | yes      | Referenced by other artifacts.                                                                                                                                                                                                                                                                   |
| `kind`      | string        | yes      | Open string; kinds in use: `workflow`, `task_template`, `subtask_template`, `generic_template`, `static_data`, `html_template`.                                                                                                                                                                  |
| `version`   | string        | no       | `""` for everything except `static_data`, which uses `"1"` (`tnsw/manifest.json`: 772 rows `""`, 19 rows `"1"`). A versioned row is fetched by explicit version outside a flow (`GetExplicit`) and must keep the same path in every manifest (`core/artifact/README.md`, "Versioned manifests"). |
| `path`      | string        | yes      | Relative to the bundle root (the loader's root).                                                                                                                                                                                                                                                 |

Rules (`core/artifact/manifest.go` `RegisterFromConfig`):

- `id`, `kind`, `path` are required; **two rows with the same `(id, kind, version)` fail the load**.
  (`artifacts/CLAUDE.md` says "the registry keeps only the last of two such rows"; that is
  stale for core `e926d5e`, which rejects it. The release builder also refuses duplicates:
  `artifacts/scripts/build_release.py` docstring.) Emit each `(id, kind, version)` once.
- The same `id` under different kinds is legal and common: `trade-cha-selection-flow` is both a
  `workflow` and a `task_template` (`artifacts/tnsw/manifest.json`). Resolve by `(id, kind)`.
- Agency manifests omit `"loader": "local"` (`artifacts/CLAUDE.md`); there is no per-row loader
  in core (`core/artifact/README.md`).
- Every artifact file must be listed in its bundle's manifest (`artifacts/.claude/skills/nsw-trade-flows/scripts/validate_artifacts.py` `check_unregistered_files`, `check_paths_exist`).

### 1.4 Discovery and loading

- A source holds `manifest_v1.json`, `manifest_v2.json`, … at the loader root; if
  `manifest_v1.json` is absent but `manifest.json` exists (a repo checkout), it loads as
  version 1 (`core/artifact/README.md`, "Versioned manifests"; `core/artifact/manifest.go`).
- Loaders: `local` (`Root`), `github` (`Owner`, `Repo`, `Ref`, `BasePath`, …), `s3`
  (`Bucket`, `Prefix`, …) (`core/artifact/README.md`, "Built-in loaders";
  `host/configs/config.example.yaml` `artifactLoader`).
- The host loads the set at startup (`host/internal/bootstrap/app.go` `initArtifacts`,
  `artifact.LoadSet`, optional pin `artifacts.manifestVersion`).
- Artifacts are fetched lazily by `(id, kind)` through `artifact.Latest`, then parsed by the
  kind's adapter (`core/artifact/adapter/*`). With a `manifest.json` working copy, files are
  re-read on every use, so a local edit shows on the next request
  (`core/artifact/README.md`; `host/docs/WORKFLOW_GUIDE.md` §6).
- **Nothing validates the whole graph at load.** `LoadSet` checks manifests only; each file is
  parsed when first used. A broken reference surfaces when a flow reaches it (see §7).

### 1.5 IDs and naming conventions

From `artifacts/CLAUDE.md` "Conventions" and observed files:

- kebab-case, scoped by agency/flow: `trade-cha-selection-flow`, `sltb-sample-draw--officer-review`.
- `--` separates a task prefix from a part: `<task>--user-input`, `<task>--form`,
  `<task>--notification`, `<task>--summary`.
- Render configs: `<task-template-id>:render` (`host/docs/WORKFLOW_GUIDE.md` §4).
- Agency macro workflows TNSW starts use snake_case ids: `npqs_visual_sample_draw`,
  `sltb_sample_draw` (they must match the agency config's `flows.clients` list:
  `host/configs/agency/npqs/config.yaml`).
- No version in ids, folders or file names (`artifacts/CLAUDE.md`).
- Node ids and edge ids inside a workflow are free-form strings (e.g. `start`, `e1`,
  `trade_1_cha_selection`, `e_approve`). Edge ids matter for `PARALLEL_SPLIT` merge order (§2.5).

### 1.6 Versioning and release

- The repo holds only current state. A release (`artifacts/scripts/build_release.py`) copies
  each listed file to a content-hashed name (`render.3fa9c1e07b2d4a61.json`) and writes
  `manifest_vN.json` with extra fields (`version`, `commit`, `released_at` at the top; `source`,
  `since` per row). Core reads only `id/kind/version/path` (`core/artifact/manifest.go`), so
  the extras are ignored.
- A flow records the manifest version it started on (`_manifest_version`) and resolves every
  template through it to the end (`core/workflow/dsl.go` `VarManifestVersion`;
  `core/taskflow/orchestrator/manager.go` `StartTask`).
- **Studio writes only the working-copy form** (`manifest.json` + plain file names). Never write
  `manifest_vN.json`.
- Backward compatibility rule for TNSW (from `host/AGENTS.md`): a deployment upgrades TNSW
  without changing artifacts, so the editor must not rely on host features newer than the
  deployment it targets (e.g. `x?!` "needs an nsw-srilanka release whose core understands it",
  `artifacts/CLAUDE.md`, "Data flow between steps").

---

## 2. Workflow definitions (`kind: "workflow"`)

Parsed by `core/artifact/adapter/workflowdef/workflowdef.go` with plain `json.Unmarshal` into
`engine.WorkflowDefinition` (`core/workflow/dsl.go`). Unknown fields are silently ignored;
the only parse-time check is a non-empty `id`.

### 2.1 Top level

| Field     | Type   | Required | Notes                                                                                                    |
| --------- | ------ | -------- | -------------------------------------------------------------------------------------------------------- |
| `id`      | string | yes      | Must equal the manifest row id.                                                                          |
| `name`    | string | no       | Shown as the flow's name in case views (`host/internal/caseflow/view.go`).                               |
| `version` | int    | no       | **Vestigial.** In the struct, read by nothing; present in 4 tnsw files. Manifest versioning replaced it. |
| `nodes`   | Node[] | yes      |                                                                                                          |
| `edges`   | Edge[] | yes      |                                                                                                          |

Observed extra top-level field `description` (5 tnsw files): ignored.

### 2.2 Node

`core/workflow/dsl.go` `Node`:

| Field              | Type              | Used by                             | Notes                                                                                                                                                                            |
| ------------------ | ----------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`               | string            | all                                 | Unique within the workflow.                                                                                                                                                      |
| `type`             | enum              | all                                 | `START`, `END`, `TASK`, `GATEWAY`, `SPLIT_TASK`, `TIMER`, `SIGNALING`. Anything else parks the node with `DEFINITION_ERROR` (`core/workflow/workflow.go` `dispatchNodeHandler`). |
| `gateway_type`     | enum              | GATEWAY                             | `EXCLUSIVE_SPLIT`, `EXCLUSIVE_JOIN`, `PARALLEL_SPLIT`, `PARALLEL_JOIN`, `BATCH_SPLIT`, `BATCH_JOIN`.                                                                             |
| `task_template_id` | string            | TASK, SPLIT_TASK (`SAME_TEMPLATE`)  | TASK: task_template (macro) or subtask_template (task level). SPLIT_TASK: a **workflow** id.                                                                                     |
| `input_mapping`    | map string→string | TASK, BATCH_SPLIT, SIGNALING (EMIT) | `{ "<source var path>[?\|?!]": "<destination path>" }`                                                                                                                           |
| `output_mapping`   | map string→string | TASK, BATCH_SPLIT, SIGNALING (WAIT) | `{ "<result path>[?\|?!]": "<workflow var path>" }`                                                                                                                              |
| `split_task`       | object            | SPLIT_TASK                          | §2.6                                                                                                                                                                             |
| `timer`            | object            | TIMER                               | §2.7                                                                                                                                                                             |
| `signaling`        | object            | SIGNALING                           | §2.8                                                                                                                                                                             |
| `batch_gateway`    | object            | BATCH_SPLIT                         | §2.5                                                                                                                                                                             |
| `batch_join`       | object            | BATCH_JOIN                          | §2.5                                                                                                                                                                             |
| `parallel_join`    | object            | PARALLEL_JOIN                       | §2.5                                                                                                                                                                             |

Fields seen in artifacts that core **ignores** (keep them round-trip, show as metadata):

- `name` on nodes (215 in tnsw macro files): display label only.
- `lane` on nodes (63, e.g. `"lane": "Trader/CHA"` in `tnsw/trade/trade_workflow.json`): no
  reader in core or host (grep of `host/internal`, `host/portals/apps/trader-app/src`).
- `end: {"outcome": "success"}` on an END node (`tnsw/trade/trade_workflow.json`): not in
  `Node`; no reader.

Counts in all bundles (grep of `"type": …`): TASK 565, END 241, START 232, GATEWAY 214
(EXCLUSIVE_SPLIT 138, BATCH_SPLIT 30, BATCH_JOIN 30, EXCLUSIVE_JOIN 12, PARALLEL_SPLIT 2,
PARALLEL_JOIN 2), SIGNALING 5, SPLIT_TASK 4, TIMER 0.

### 2.3 Edge

`core/workflow/dsl.go` `Edge`:

| Field       | Type   | Required | Notes                                                                                                                                       |
| ----------- | ------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`        | string | yes      | Unique within the workflow. Sorting key for parallel branches.                                                                              |
| `source_id` | string | yes      | Must name a node, else the workflow fails to start (`core/workflow/workflow.go` `GraphInterpreterWorkflow`).                                |
| `target_id` | string | yes      | Same.                                                                                                                                       |
| `condition` | string | no       | expr-lang expression (§2.9). Read only on edges out of `EXCLUSIVE_SPLIT`, `PARALLEL_SPLIT`, `BATCH_SPLIT`; ignored elsewhere. Empty = true. |

Cycles are allowed: an edge from a gateway back to an earlier TASK is the resubmission loop
(`artifacts/tnsw/npqs/1-apply/workflow.json` edge `e_needs_info` → `applicant_submission`). A
loop node is re-run as a new activation (new step / new task id; `core/taskflow/README.md`).

### 2.4 Node semantics (what the editor must enforce)

From `core/workflow/workflow.go` unless noted.

| Node                                       | Out-edges                                                  | Behaviour                                                                                                                                                                           |
| ------------------------------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `START`                                    | ≥1, only the first is followed                             | Exactly one should exist; the first `START` in `nodes` order is used (`findStartNode`). None → workflow fails "no START node found".                                                |
| `END`                                      | 0                                                          | Top-level workflow: fires the host's completion. Child workflows (split branches) just finish. A workflow may have several (`end_rejected`, `end`; `tnsw/sltb/sltb_workflow.json`). |
| `TASK`                                     | **only `outEdges[0]` is followed**; 0 means the path stops | Maps inputs, runs the task/step, waits if it suspends, maps outputs. Branching needs a GATEWAY after it.                                                                            |
| `GATEWAY EXCLUSIVE_SPLIT`                  | ≥1 with conditions                                         | Edges evaluated in **the order they appear in `edges`**; first true wins; none true → park `GATEWAY_CONDITION`.                                                                     |
| `GATEWAY EXCLUSIVE_JOIN`                   | exactly 1                                                  | Pass-through merge. Not required: loops in real files target TASK nodes directly.                                                                                                   |
| `GATEWAY PARALLEL_SPLIT` / `PARALLEL_JOIN` | split ≥1; join ≤1                                          | §2.5. Not allowed in a task-level workflow (§3.3).                                                                                                                                  |
| `GATEWAY BATCH_SPLIT` / `BATCH_JOIN`       | split ≥1; join exactly 1                                   | §2.5.                                                                                                                                                                               |
| `SPLIT_TASK`                               | 0 or 1, only the first is followed                         | §2.6. With none the node stops after its branches.                                                                                                                                  |
| `TIMER`                                    | exactly 1                                                  | §2.7.                                                                                                                                                                               |
| `SIGNALING`                                | exactly 1                                                  | §2.8.                                                                                                                                                                               |

### 2.5 Paired gateways (PARALLEL and BATCH)

Validated at workflow start by `ValidateBatchGateways` (`core/workflow/batch_validate.go`) and
`ValidateParallelGateways` (`core/workflow/parallel_validate.go`); a failure fails the
workflow start. These are the **only** whole-graph validations core runs (TODO in
`core/workflow/workflow.go` `GraphInterpreterWorkflow`).

Configs (`core/workflow/dsl.go`):

```json
{ "id": "lab_result_split", "type": "GATEWAY", "gateway_type": "BATCH_SPLIT",
  "batch_gateway": { "items_variable": "commodities", "id_field": "id" },
  "input_mapping": { "npqs.reference_number?": "npqs.reference_number" } }
{ "id": "lab_result_join", "type": "GATEWAY", "gateway_type": "BATCH_JOIN",
  "batch_join": { "gateway_node_id": "lab_result_split", "items_variable": "commodities", "id_field": "id" } }
```

(`artifacts/tnsw/npqs/npqs_workflow.json`)

| Field                                              | On            | Required                 | Default                                          |
| -------------------------------------------------- | ------------- | ------------------------ | ------------------------------------------------ |
| `batch_gateway.items_variable`                     | BATCH_SPLIT   | no                       | `_items`                                         |
| `batch_gateway.id_field`                           | BATCH_SPLIT   | no                       | `id`                                             |
| `batch_join.gateway_node_id`                       | BATCH_JOIN    | **yes**                  |                                                  |
| `batch_join.items_variable`, `batch_join.id_field` | BATCH_JOIN    | no; must match the split | `_items`, `id`                                   |
| `parallel_join.gateway_node_id`                    | PARALLEL_JOIN | **yes**                  |                                                  |
| `parallel_join.merge_by_id`                        | PARALLEL_JOIN | no                       | map top-level var → id field; no dots in the key |

Structural rules (both kinds, `validateGatewayRegion`):

- every split has exactly one join naming it, every join names an existing split;
- every path from the split reaches its join; no dead ends, no path to an END inside the
  region, no edge entering the region from outside, a nested split of the same kind keeps its
  join inside;
- BATCH_JOIN has exactly 1 out-edge; PARALLEL_JOIN at most 1.

BATCH_SPLIT specifics (`core/workflow/batch_gateway.go`, `core/workflow/README.md`):

- Items: list of objects with a unique non-empty **string** id field.
- Each item is routed by edge condition with `item` (the item) plus all workflow vars in scope;
  first matching edge wins. An edge with empty condition or `"true"` is the default branch.
  An item matching nothing with no default parks. One child workflow per used edge
  (partition), max 20 partitions, max nesting depth 4.
- The split's `input_mapping` (parent → child) is **all** a partition sees besides its items and
  `_`-prefixed engine vars; it cannot read or write the items variable or write a `_` name.
- The split's `output_mapping` (child → parent) collects a flat de-duplicated list from all
  partitions into the parent path; one source per destination; `?` accepted, means nothing.
- Mappings on a BATCH_JOIN are rejected.
- Items are merged back by id at the join.

PARALLEL_SPLIT specifics (`core/workflow/parallel_gateway.go`, `dsl.go` `ParallelJoinConfig`):

- Every out-edge whose condition is true runs as a child workflow on a deep copy of the vars;
  none true → skip straight to the join's out-edge.
- Branch order = ascending **edge id**; at the join, maps deep-merge, `merge_by_id` arrays merge
  per item, everything else last-writer (by edge-id order) wins. Renaming an edge id can change
  results.

### 2.6 SPLIT_TASK (dynamic fan-out to whole workflows)

`core/workflow/dsl.go` `SplitTaskConfig`, `core/workflow/dynamic_split.go`.

```json
{
  "id": "trade_4_trigger_flows",
  "type": "SPLIT_TASK",
  "name": "Trigger Agency Flows",
  "split_task": {
    "mode": "DIFFERENT_TEMPLATES",
    "items_variable": "trade.split_items",
    "results_variable": "trade.agency_results",
    "failure_mode": "COLLECT_ALL"
  }
}
```

(`artifacts/tnsw/trade/trade_workflow.json`)

| Field              | Type                                     | Required                                                                     | Notes                                                                                                                                       |
| ------------------ | ---------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`             | `SAME_TEMPLATE` \| `DIFFERENT_TEMPLATES` | not checked; an unknown value runs as `SAME_TEMPLATE` (the studio warns)     | `SAME_TEMPLATE` is marked Deprecated in favour of BATCH_SPLIT, but still used (`tnsw/sltb/sltb_workflow.json` node `customs_4_create_cdn`). |
| `items_variable`   | dot path                                 | yes                                                                          | List of `{template_id, branch_id, payload}` (`SplitTaskItem`).                                                                              |
| `results_variable` | dot path                                 | no                                                                           | Receives the list of each branch's final variables (or `{error, branch_id}`).                                                               |
| `failure_mode`     | `FAIL_FAST` \| `COLLECT_ALL`             | not checked; an unknown or empty value handles no failure (the studio warns) |                                                                                                                                             |
| `iteration_key`    | string                                   | no                                                                           | Default `_iter`.                                                                                                                            |

- `DIFFERENT_TEMPLATES`: each item's `template_id` is a **workflow id**, fetched through the
  host's definition handler (`host/internal/bootstrap/workflow_definitions.go`). In TNSW the
  items come from the `HSCODE_SPLIT_BUILDER` step, whose `plugin_properties.mappings` maps HS
  codes to workflow ids (`artifacts/tnsw/trade/3-prepare_split_items/transform.json`).
- `SAME_TEMPLATE`: the node's `task_template_id` is the workflow id; `branch_id` gets `-<index>` appended.
- A child starts with only engine vars: `_parent_workflow_id`, `_case_id`, `_manifest_version`,
  `_split_node_id`, `_branch_id`, and `<iteration_key>: {index, branch_id, input: <payload>}`.
  So a spawned agency flow reads its data at `_iter.input.<field>` (e.g. `_iter.input.company.name?`
  in `artifacts/tnsw/npqs/npqs_workflow.json`; documented in
  `artifacts/schemas/workflow-context.schema.json`).
- No `input_mapping`/`output_mapping` is read on SPLIT_TASK.
- The editor cannot know statically which workflows a `DIFFERENT_TEMPLATES` split starts; for
  TNSW it can read them from the HSCODE_SPLIT_BUILDER `mappings` values.

### 2.7 TIMER

`core/workflow/dsl.go` `TimerConfig`; `core/workflow/workflow.go` `handleTimerNode`.

| Field               | Type                                 | Required | Notes                                                                                                                               |
| ------------------- | ------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `timer.duration`    | Go duration string (`"30s"`, `"2h"`) | yes, > 0 |                                                                                                                                     |
| `timer.counter_key` | dot path                             | no       | Default `<node id>.iterations`; incremented before each wait, starts at 1; for bounding polling loops in a later gateway condition. |

No artifact uses TIMER today (the skill text in `artifacts/.claude/skills/nsw-trade-flows/SKILL.md`
mentions `tnsw/npqs/9-ephyto`, which no longer has one).

### 2.8 SIGNALING (sibling coordination inside a SPLIT_TASK)

`core/workflow/dsl.go` `SignalingConfig`; `core/workflow/signaling.go`; `core/workflow/README.md`.

```json
{
  "id": "customs_1_emit_cusdec",
  "type": "SIGNALING",
  "name": "Share the Assessed CusDec",
  "signaling": { "type": "EMIT", "signal_name": "cusdec_assessed" },
  "input_mapping": { "customs.userform": "cusdec", "customs.cusdec_number": "cusdec_number" }
}
```

(`artifacts/tnsw/sltb/sltb_workflow.json`)

| Field                   | Type             | Required  | Notes                                              |
| ----------------------- | ---------------- | --------- | -------------------------------------------------- |
| `signaling.type`        | `EMIT` \| `WAIT` | yes       |                                                    |
| `signaling.signal_name` | string           | yes       |                                                    |
| `signaling.payload`     | object           | no (EMIT) | Static payload; `input_mapping` adds fields to it. |

WAIT writes the received payload through its `output_mapping`. Relay is one hop: sibling
branches of the same SPLIT_TASK only. EMIT outside a split is a logged no-op. WAIT before EMIT
in a `SAME_TEMPLATE` split deadlocks (`core/workflow/README.md`, "Signaling Nodes").

### 2.9 Gateway conditions (expression language)

- Engine: `github.com/expr-lang/expr` v1.17.8 (`core/go.mod`), compiled with
  `expr.Env(<workflow variables map>)` and `expr.AsBool()` (`core/workflow/evaluator.go`).
- Environment: the **current workflow's variables** (the macro or task-level workflow the
  gateway is in), addressed by dot path (`reviewerform.review_outcome`). BATCH_SPLIT adds
  `item`. Engine vars (`_case_id`, `_iter`, …) are visible too.
- Because the env is the map itself, an identifier that is not a top-level key at evaluation
  time is likely a compile error (expr-lang's env checking; not tested here), which parks the
  gateway `GATEWAY_CONDITION`. A missing nested field of a present map reads as `nil`.
- Real forms (`grep '"condition"'` over the bundles):
  - equality on strings: `reviewerform.review_outcome == 'approve'`
  - booleans: `payment.paid == true`, `userform.cancel_cdn != true`
  - membership with nil: `npqs.certificate_replacement.decision in [nil, 'reject']`
  - predicates over lists: `any(npqs.treatment_items, .id == item.id && .treatment_supervision in ['with_supervision', 'with_pqs_supervision'])`, `none(...)`
  - the step's command: `command == 'verify'` (after `"__command": "command"` in an output_mapping).
- Authoring rule (`artifacts/CLAUDE.md`, "Data flow between steps"): match the accepted values,
  never a catch-all (`x in [nil, 'pass']`, not `x != 'fail'`), so an unexpected value parks
  rather than silently taking an edge. Boolean flags and loop-back conditions are the exception.

### 2.10 Variables and mappings

Mapping key grammar (`core/workflow/utils.go` `parseMappingKey`, `core/workflow/README.md`):

| Key suffix | Absent source                                                   |
| ---------- | --------------------------------------------------------------- |
| `x`        | required: node parks (`INPUT_MAPPING` / `OUTPUT_MAPPING`)       |
| `x?`       | skipped; destination keeps its value                            |
| `x?!`      | output_mapping: destination removed; input_mapping: same as `?` |

- **Direction.** Both maps are keyed by **source**: `input_mapping` = `{workflow var path: task input path}`;
  `output_mapping` = `{task result path: workflow var path}` (`core/workflow/dsl.go` comments).
- Both sides are dot paths; destinations nest (`maputil.SetNestedKey`), so several entries can
  build one object: `"userform": "submission"` plus `"reference_number": "submission.reference_number"`
  (`artifacts/CLAUDE.md` merge idiom).
- Because the map is keyed by source, one source maps to two destinations only via distinct
  keys, e.g. `"reference_number?": "reference_number"` and `"reference_number": "submission.reference_number"`
  (`artifacts/tnsw/npqs/4-0b-visual_sample_draw_at_site/workflow.json`). The editor's data model
  must allow this (store the raw key, not a parsed path, as the map key).
- Input mapping builds the inputs fresh each run, keys in sorted order.
- Output mapping is all-or-nothing; each destination is **replaced**, not merged
  (`core/workflow/workflow.go` `mapTaskOutputs`). Choose `?!` vs `?` per `artifacts/CLAUDE.md`.
- An empty `input_mapping` gives the task/step no inputs.
- `depends_on`: **does not exist** in core's DSL or in any artifact (grep). Ignore.

Where variables come from:

| Workflow                                      | Initial variables                                                                   | Source                                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `trade-export` (TNSW root)                    | `traderCompany` (the company record), `_case_id`, `_manifest_version`               | `host/internal/consignment/service.go` (`initialVars := map[string]any{"traderCompany": …}`) |
| Agency flow started by TNSW `EXTERNAL_REVIEW` | `taskId`, `consignmentId`, `notification` (the dispatched `input`), `callbackToken` | `host/internal/caseflow/client_handler.go`                                                   |
| Split child                                   | engine vars + `_iter`                                                               | §2.6                                                                                         |
| Task-level workflow                           | the macro TASK node's mapped inputs (nested), plus `_task_id`, `_manifest_version`  | `core/taskflow/orchestrator/manager.go` `StartTask`                                          |

Every top-level workflow also gets `_case_id` (defaults to its own workflow id;
`core/workflow/workflow.go`). Names starting `_` are engine-reserved; names starting `__`
are system keys stripped from stored submissions (`core/taskflow/orchestrator/manager.go`
`withoutSystemVars`).

What a node's result (the source side of `output_mapping`) contains:

| Node                                                                 | Result                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Macro TASK                                                           | The task-level workflow's **final variables** (all of them, including `_task_id`) (`HandleTaskCompletion` → `completion.FinalVariables`).                                                                                                                                                                                               |
| Task-level TASK, suspending plugin completed by a person or callback | The submitted payload **as sent**, plus `__command` (not namespaced) (`CompleteTaskStep` → `CompleteActivation(payload)`; `host/internal/tasks/http_handler.go` `decodeSubmission`). Hence `"__command": "command"` and `"sample_number": "reviewform.sample_number"` in `artifacts/npqs/npqs_visual_sample_draw/review_workflow.json`. |
| Task-level TASK, PAYMENT completed by the gateway                    | `{payment_status: "success"\|"fail", reference_number, amount, currency, __command: "submit"}` (`core/payment/service.go`; `core/platform/payment/task_completer.go`).                                                                                                                                                                  |
| Task-level TASK, synchronous plugin                                  | The step's data: its inputs (nested) plus whatever the plugin wrote, usually `{<output_namespace>: …}` (`StartTaskStep` returns `record.Data`). Hence `"refid.sample_number": "reviewform.sample_number"` in `artifacts/sltb/sltb_sample_draw/review_workflow.json`.                                                                    |
| BATCH_SPLIT                                                          | see §2.5                                                                                                                                                                                                                                                                                                                                |
| SIGNALING WAIT                                                       | the signal payload                                                                                                                                                                                                                                                                                                                      |

Park categories an admin sees (`core/workflow/park_category.go`): `INPUT_MAPPING`,
`OUTPUT_MAPPING`, `TASK_FAILURE`, `GATEWAY_CONDITION`, `SPLIT_DATA`, `CHILD_FAILURE`,
`DEFINITION_ERROR`, `ADMIN_FORCED`. Studio's validator should aim to rule out
`DEFINITION_ERROR` and static `INPUT_MAPPING` misses.

---

## 3. Task level: tasks, step workflows, steps

### 3.1 How a macro node links to its inside ("tap into a task")

```
macro TASK node .task_template_id ──► task_template (kind task_template)
   task_template.workflow_id      ──► workflow (task level)
       its TASK nodes .task_template_id ──► subtask_template (kind subtask_template)
            .task_type              ──► plugin in the host's registry
   task_template.render_config_id ──► generic_template (render.json)
       sections[*].templateId       ──► generic_template (form / markdown)
```

(`core/taskflow/docs/template-reference.md`, "How they connect";
`core/taskflow/orchestrator/manager.go` `StartTask`, `StartTaskStep`).

Crossing a deployment boundary (TNSW → agency): a tnsw `subtask_template` with
`task_type: "EXTERNAL_REVIEW"` names `plugin_properties.service_id` (the agency bundle folder,
e.g. `npqs`) and `service_workflow_id` (a `workflow` id in `<service_id>/manifest.json`). That
agency workflow is a macro workflow with one TASK whose task template's `review_workflow.json`
is the officer's step workflow (`artifacts/.claude/skills/nsw-trade-flows/SKILL.md`, "Mental
model"; check in `validate_artifacts.py` `check_external_review_linkage`). The editor should
offer "open the agency side" on such a step when the agency bundle is in the workspace. The
agency also only starts workflows its `flows.clients` lists (`host/configs/agency/<agency>/config.yaml`),
which lives in the host, not the artifacts.

The way back: the agency's last step is usually an `AUTH_API_CALL` to `service_id: "tnsw"`,
`path: "/api/v1/callbacks/{callbackToken}"` with inputs mapped to `payload.command` /
`payload.payload` (`artifacts/npqs/npqs_sample_draw/notify_decision.json`,
`artifacts/npqs/npqs_visual_sample_draw/review_workflow.json`). An agency step can also ask TNSW
for more info with an `EXTERNAL_REVIEW` reply (`reply_command`, `replyToken`; §6.2).

### 3.2 Task lifecycle states

A task record's `State` drives `render.json` (`visibleWhen.states`, `states.<STATE>`).

| State                               | Set by                                                                                          | Source                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `STARTING`                          | `StartTask`                                                                                     | `core/taskflow/orchestrator/manager.go`   |
| `STARTING_STEP`                     | step claimed, before plugin runs                                                                | `core/taskflow/store/db.go`               |
| `PENDING_USER`                      | `USER_INPUT` (or its `status_override`)                                                         | `core/taskflow/plugins/user_input.go`     |
| `QUEUED_EXTERNALLY`                 | `EXTERNAL_REVIEW`, `AUTH_API_CALL` (unless `retain_state`), `USER_INPUT` with `status_override` | `core/platform/tasktypes/*.go`            |
| `PENDING_PAYMENT`                   | `PAYMENT`                                                                                       | `core/platform/tasktypes/payment.go`      |
| `DISPATCHED`                        | core `API_CALL`                                                                                 | `core/taskflow/plugins/api_call.go`       |
| `NOTIFIED`                          | `NOTIFICATION`                                                                                  | `core/platform/tasktypes/notification.go` |
| `ADVANCING`                         | after a submission is accepted                                                                  | `core/taskflow/store/db.go`               |
| `COMPLETED`, `CANCELLED`, `ON_HOLD` | task end, admin cancel, admin park                                                              | `core/taskflow/store/db.go`               |

A plugin may set any string; custom host plugins may add states (e.g. via the SOAP interpreter).

### 3.3 Constraints on task-level workflows

A workflow runs at task level only when a task template's `workflow_id` names it: TNSW starts a
workflow on the task queue only through `StartTask`, and every other workflow's `TASK` nodes reach
`StartTask` as macro nodes (`host/internal/bootstrap/app.go`).

- **No `PARALLEL_SPLIT`**: `StartTask` rejects the task (permanent `InvalidConfig`)
  (`core/taskflow/orchestrator/manager.go`; `core/taskflow/README.md`, "no parallel paths").
- `BATCH_SPLIT`, `SPLIT_TASK`, `SIGNALING` inside a task workflow: not rejected by code, but
  they spawn child workflows that the single-step task record cannot track; no artifact does it
  (see Q4). Studio should forbid them at task level.
- `EXCLUSIVE_SPLIT` / `EXCLUSIVE_JOIN` and loops are fine (`artifacts/tnsw/npqs/1-apply/workflow.json`).

### 3.4 Step runtime ("guarded steps")

Runtime only, nothing to author, but it explains `output_namespace` and drafts
(`core/taskflow/orchestrator/manager.go`, `draft.go`; `core/taskflow/docs/architecture.md`):

- A step's data = its mapped inputs (nested). A person's submission replaces
  `data[<output_namespace>]` (system `__` keys stripped). No `output_namespace` → submission
  dropped with a warning.
- Every write to the task row is guarded by step id + seq, so stale callbacks get
  `ErrStaleStep` (409).
- `PRE_RESUME` extensions run before a submission is accepted (can reject); `POST_RESUME`
  extensions run async after.
- The host requires every completable step to declare an `authz` `PRE_RESUME` extension, or
  completion is refused (`host/internal/bootstrap/app.go` `taskManagerOptions` →
  `orchestrator.WithRequiredPreResumeExtensions("authz")`).

---

## 4. Task templates and step templates

### 4.1 `task_template`

`core/artifact/adapter/types/types.go` `TaskTemplate`; parse checks in
`core/artifact/adapter/tasktemplate/tasktemplate.go`.

```json
{
  "id": "trade-cha-selection-flow",
  "type": "APPLICATION",
  "workflow_id": "trade-cha-selection-flow",
  "render_config_id": "trade-cha-selection-flow:render",
  "read": { "roles": ["trader", "cha"] }
}
```

(`artifacts/tnsw/trade/1-cha_selection/task_template.json`)

| Field              | Type     | Required                       | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | -------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`               | string   | yes (parse fails otherwise)    | Referenced by macro TASK `task_template_id`.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `type`             | string   | doc says yes; not checked      | Category surfaced as the task's `task_type`. Seen: `APPLICATION`, `REVIEW`, others.                                                                                                                                                                                                                                                                                                                                                                                     |
| `workflow_id`      | string   | yes at `StartTask`             | A `workflow`. Often the same id as the task template.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `render_config_id` | string   | yes at `StartTask` (must load) | A `generic_template`; may live in another folder (`tnsw/npqs/4-0b-visual_sample_draw_at_site/task_template.json` → `npqs-sample-draw-at-site:render`).                                                                                                                                                                                                                                                                                                                  |
| `claimable`        | boolean  | no                             | Must be a JSON boolean; agency templates set `true`, tnsw omit it (`artifacts/CLAUDE.md`; CI `check_agency_authz.py`).                                                                                                                                                                                                                                                                                                                                                  |
| `read.roles`       | string[] | no to core; **required by CI** | Ordered precedence. No empty or null entry (parse fails). tnsw: `["trader","cha"]` or `["cha","trader"]`; agency: `["officer"]`. Must include every role any step's `authz` names (`check_agency_authz.py`). Names are catalog role names: the `catalog:` section of `host/configs/config.example.yaml` (TNSW) and of `host/configs/agency/<agency>/config.yaml` (`artifacts/CLAUDE.md` still names separate `catalog*.json` files, which no longer exist in the host). |

A task template that breaks one of these parse rules (an empty or null role, a `claimable` that
isn't a boolean or null) still opens in the studio: it loads with its model and a `problems` list,
which the task panel and the editor show. The studio won't write the file until each problem is
fixed.

Host startup check for agency client flows: the workflow listed in `flows.clients` must have
exactly one TASK node, whose task template has non-empty `read.roles` all in the catalog
(`host/internal/caseflow/config.go` `CheckWorkflows`, `Owner`).

### 4.2 `subtask_template` (step template)

`core/artifact/adapter/types/types.go` `StepTemplate`; parse checks in
`core/artifact/adapter/steptemplate/steptemplate.go`.

```json
{
  "id": "trade-cha-selection--user-input",
  "task_type": "USER_INPUT",
  "output_namespace": "traderinput",
  "plugin_properties": { "user_jsonforms_id": "trade-cha-selection--form" },
  "extensions": [
    { "id": "authz", "phase": "PRE_RESUME", "properties": { "PENDING_USER": { "submit": ["trader"] } } },
    {
      "id": "notification",
      "phase": "POST_RESUME",
      "properties": { "channel": "email", "template_id": "trade-cha-selection--notification" }
    },
    { "id": "payload_schema", "phase": "PRE_RESUME", "properties": { "form": "trade-cha-selection--form" } }
  ]
}
```

(`artifacts/tnsw/trade/1-cha_selection/userinput.json`)

| Field               | Type                        | Required                                                   | Notes                                                                                                                                                                                                                                                      |
| ------------------- | --------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | string                      | yes                                                        |                                                                                                                                                                                                                                                            |
| `task_type`         | string                      | yes (unregistered → permanent park at step start)          | The **plugin key**; JSON name kept for compatibility (TODO to rename to `plugin_type` in `types.go`). Unrelated to `task_template.type`.                                                                                                                   |
| `plugin_properties` | object                      | per plugin                                                 | Passed verbatim to the plugin (§6).                                                                                                                                                                                                                        |
| `output_namespace`  | string                      | for any step that takes a submission or writes output      | Top-level key in task data. Required with `draft`, and by `HTML_DOCUMENT_GENERATOR`.                                                                                                                                                                       |
| `extensions`        | `{id, phase, properties}`[] | no to core; `authz` required by host for completable steps | `phase`: `PRE_RESUME` \| `POST_RESUME`. An extension id the host does not register fails every PRE_RESUME submission (`runExtensions`).                                                                                                                    |
| `draft`             | `{command: string}`         | no                                                         | Enables `SaveDraft`; needs non-empty `command` and `output_namespace` (parse fails otherwise). Convention `{"command": "save_as_draft"}` with a render handle `"element": "draft_action"` (`artifacts/CLAUDE.md`, "Drafts never go through the workflow"). |

A step template that breaks a parse rule (`draft` without a non-empty `command` or
`output_namespace`, an `extensions` entry whose `id` or `phase` isn't a string) opens with
`problems` in the same way, and is written only once they are fixed.

`step_template` vs `subtask_template`: the kind string on disk is `subtask_template` (TODO to
rename in `steptemplate.go`). Write `subtask_template`.

### 4.3 Extensions registered by TNSW

`host/internal/bootstrap/app.go` `initTask`:

| id               | Phase         | `properties` shape                                                                                                                                                                                                                                                                    | Source                                                                                                                    |
| ---------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `authz`          | `PRE_RESUME`  | `{ "<STATE>": { "<command>": ["<logical name>", …] } }`, deny by default. Names: catalog roles (`trader`, `cha`, `officer`), a client name (`npqs`, `tnsw`), or `system` (the backend's own code; PAYMENT steps and webhook-completed USER_INPUT steps use `{"submit": ["system"]}`). | `host/internal/tasks/extensions/authz/authz.go`; rules in `artifacts/CLAUDE.md`, "Conventions"                            |
| `payload_schema` | `PRE_RESUME`  | `{ "form": "<generic_template id of a JSON Forms form>" }`                                                                                                                                                                                                                            | `core/platform/payloadschema/README.md`                                                                                   |
| `notification`   | `POST_RESUME` | `{ "channel": "email"\|"sms", "subject"?, "body"?, "html_body"?, "template_id"? }`; recipient is the submission's `notifyRecipient` field; template = generic_template `{subject, body, html_body}` rendered against task data                                                        | `host/internal/tasks/extensions/notify/notify.go`; example `artifacts/tnsw/trade/1-cha_selection/notification_email.json` |

---

## 5. Render configs and forms (`kind: "generic_template"`)

`generic_template` is any valid JSON (`core/artifact/adapter/generictemplate/generictemplate.go`
checks only `json.Valid`). Four shapes live under this kind; the editor tells them apart by
how they are referenced (or by shape):

| Shape                 | Recognised by                       | Referenced from                                                                                                                |
| --------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Render config         | `sections` object                   | `task_template.render_config_id`                                                                                               |
| JSON Forms form       | `schema` (+ `uiSchema`)             | render `sections.*.templateId` with `projector: FORM`; `payload_schema.properties.form`; `plugin_properties.user_jsonforms_id` |
| Markdown template     | `template` string (+ optional `id`) | render section with `projector: MARKDOWN`                                                                                      |
| Notification template | `subject` / `body` / `html_body`    | `notification` extension `template_id`                                                                                         |

### 5.1 Render config (`render.json`)

Read by core's zoneview renderer: `core/uiprojector/blueprint.go` (`Blueprint`,
`SectionBlueprint`, `VisibleWhen`) plus `core/taskflow/renderer/zoneview/zoneview.go`
(`TaskTemplateConfig`: `handles`, `layouts`, `states`). Field docs:
`host/docs/WORKFLOW_GUIDE.md` §4. The full config is resolved on every render through the task
template in the task's manifest version (`core/taskflow/renderconfig/renderconfig.go`); the
"Snapshot semantics" section of `core/taskflow/docs/template-reference.md` (bytes copied at
start) is stale.

```json
{
  "id": "trade-cha-selection-flow:render",
  "type": "APPLICATION",
  "title": "[Trade] Initialize Consignment",
  "sections": {
    "workspace": {
      "templateId": "trade-cha-selection--form",
      "projector": "FORM",
      "dataKey": "traderinput",
      "visibleWhen": { "states": ["PENDING_USER"], "requireClaim": "role:trader" },
      "handles": [{ "command": "submit", "label": "Save & Continue", "element": "primary_action" }]
    },
    "summary": {
      "templateId": "trade-cha-selection--summary",
      "title": "Consignment Initialized",
      "projector": "MARKDOWN",
      "dataKey": "traderinput",
      "visibleWhen": { "states": ["COMPLETED"] }
    }
  },
  "states": { "PENDING_USER": { "actions": [{ "command": "submit" }] } }
}
```

(`artifacts/tnsw/trade/1-cha_selection/render.json`)

| Path                          | Type                           | Notes                                                                                                                                                                                                             |
| ----------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                          | string                         | Convention `<task id>:render`.                                                                                                                                                                                    |
| `type`                        | string                         | Not read by core's renderer; the task's category comes from `task_template.type`. Observed `APPLICATION`, `REVIEW`, `PAYMENT`, `SYSTEM`, … (`host/docs/WORKFLOW_GUIDE.md`). See Q7.                               |
| `title`                       | string                         | Task title shown everywhere; fallback is the task template id (`host/internal/tasks/title.go`).                                                                                                                   |
| `files`                       | string[]                       | Paths in task data that hold stored files; grammar `name{[*]}{.name{[*]}}`, unique (`artifacts/schemas/render.schema.json`; `core/platform/filefields/README.md`).                                                |
| `sections.<key>`              | object                         | Key is the section id.                                                                                                                                                                                            |
| `.templateId`                 | string                         | generic_template id. Required (fetched for every visible section).                                                                                                                                                |
| `.projector`                  | string                         | `FORM`, `MARKDOWN`, `RAW` (core, `core/uiprojector/defaults.go`); `PAYMENT` (`core/platform/renderer`); host-only `SLPA_CONSOLIDATION`, `SLPA_SUNDRY` (`host/internal/bootstrap/app.go`). Unknown → render error. |
| `.dataKey`                    | string                         | **Top-level** key of task data handed to the projector; omitted = whole data map (`core/uiprojector/assembler.go`). Usually a step's `output_namespace` or an input destination (`submission`).                   |
| `.title`                      | string                         | Optional heading.                                                                                                                                                                                                 |
| `.visibleWhen.states`         | string[]                       | Case-insensitive match on task state.                                                                                                                                                                             |
| `.visibleWhen.requireDataKey` | string                         | Top-level key must exist and be non-null. Not a dotted path.                                                                                                                                                      |
| `.visibleWhen.requireClaim`   | string                         | Exact claim; TNSW produces only `role:<catalog role>` (`host/internal/tasks/readauthz/readauthz.go` `ClaimPrefix`); an unknown claim fails the render (500).                                                      |
| `.handles[]`                  | `{command, label, element?}`   | Buttons. `element` observed: `primary_action` (128), `secondary_action` (7), `draft_action` (13). No handles → read-only form.                                                                                    |
| `layouts.<name>`              | string[]                       | Order only: unknown names are ignored and sections it leaves out follow, sorted by key (`orderSlots`). A layout that isn't a permutation of all section keys works, and the studio warns.                         |
| `states.<STATE>.actions[]`    | `{command}`                    | Commands legal in that state; a handle shows only if its command is listed.                                                                                                                                       |
| `states.<STATE>.order`        | `{"$ref": "#/layouts/<name>"}` | Must name a defined layout or render fails.                                                                                                                                                                       |

**What a state shows, and in what order** (`core/taskflow/renderer/zoneview/renderer.go`
`orderSlots`): the sections visible in the state (no `visibleWhen`, or empty `states`, or the state
matches case-insensitively), the keys of `states.<STATE>.order` first in that order (unknown and
repeated keys skipped), then every other visible key sorted by byte order. File order never
matters. A handle shows only when its command is in `states.<STATE>.actions`; the `states` key is
looked up exactly, not case-insensitively. A `$ref` that isn't `#/layouts/<name>` of a defined list
fails the render of that state.

Coupling rules the editor should check:

- every handle `command` (other than a draft's) is the command the step's `authz` allows in
  that state, and is in `states.<STATE>.actions` (`check_agency_authz.py`, `check_payload_schema.py`);
- the FORM section with a button in the waiting state has `dataKey` == the step's
  `output_namespace`, and its `templateId` == the step's `payload_schema.form`
  (`check_payload_schema.py`);
- a draft step's handle uses `"element": "draft_action"`, its section `dataKey` is the step's
  namespace, and its command is an action of some state (`validate_artifacts.py` `check_drafts`).

### 5.2 JSON Forms form

Standard JSON Forms `{schema, uiSchema}` plus `id` and `title`
(`host/docs/WORKFLOW_GUIDE.md` §5; `core/uiprojector/projector.go` `FormProjector` passes
`schema`, `uiSchema` and the section data to the frontend as `{schema, uiSchema, data}`).

```json
{
  "id": "trade-cha-selection--form",
  "title": "Initialize Consignment",
  "schema": {
    "type": "object",
    "properties": {
      "consignment_name": { "title": "Consignment Name", "type": "string", "maxLength": 255 },
      "cha_company_id": {
        "title": "Select Customs House Agent",
        "type": "string",
        "x-search": { "service": "cha", "mode": "large-paginated-list", "displayTemplate": "{name}" }
      }
    },
    "required": ["consignment_name", "cha_company_id"]
  },
  "uiSchema": {
    "type": "VerticalLayout",
    "elements": [
      { "type": "Control", "scope": "#/properties/consignment_name" },
      { "type": "Control", "scope": "#/properties/cha_company_id", "options": { "placeholder": "Search for a CHA…" } }
    ]
  }
}
```

(`artifacts/tnsw/trade/1-cha_selection/userinput_jsonform.json`, trimmed)

- Binding: the form's data is `taskData[section.dataKey]`; a submission becomes
  `taskData[output_namespace]` and the step's result (top-level fields + `__command`). So the
  step's `output_mapping` keys are the form's property names (`"cha_company_id":
"traderinput.cha_company_id"`, `artifacts/tnsw/trade/1-cha_selection/workflow.json`).
- Prefill: map existing values into the namespace via `input_mapping`
  (`"notifyRecipient?": "traderinput.notifyRecipient"`); a form that reopens with its previous
  submission uses `"<ns>?": "<ns>"`.
- Server validation: draft-07 by default, Ajv-compatible formats; `readOnly` values must come
  back as stored (`core/platform/payloadschema/README.md`).
- uiSchema element types in use: `Control` 1569, `VerticalLayout` 228, `HorizontalLayout` 213,
  `Group` 134, `Category` 100, `Categorization` 18, `Label` 24; rules use JSON Forms
  `rule.condition {scope, schema}` (e.g. `artifacts/sltb/sltb_officer_review/officer_review_jsonform.json`).
- Formats in use: `file` 80, `date` 71, `radio` 18, `email` 6, `date-time` 2, `time` 1.
- Custom keywords (portal renderers; not JSON Schema): `x-search` 94 (`{service, mode,
displayTemplate, params?, dependsOn?}`; static data via `params`), `x-file` 78
  (`{accept: ".pdf,.png" | "*", maxFiles?}`, required on every file field by
  `artifacts/scripts/check_file_fields.py`), `x-xml` 11, `x-spreadsheet` 9, `x-evaluate` 9,
  `x-computed` 5, `x-template` 4, `x-text` 1. Their exact contracts live in the trader portal
  (`host/portals/apps/trader-app/src`), not read for this doc (Q6).

### 5.3 Markdown template

`{ "id"?: string, "template": "<Go text/template markdown>" }`, rendered against the section's
data (`core/uiprojector/projector.go` `MarkdownProjector`; a non-JSON file is used as the
template itself).

```json
{
  "id": "trade-cha-selection--summary",
  "template": "### Consignment Initialized\n\n* **Consignment Name**: {{.consignment_name}}"
}
```

(`artifacts/tnsw/trade/1-cha_selection/summary_jsonform.json`; note the misleading file name.)

File links must be `[label](files:{{.path}})` and the path listed in `files`
(`artifacts/CLAUDE.md`, "File fields").

### 5.4 Static data and HTML templates

- `static_data`: `{ "data": [ { "const": string, "title": string, "parents"?: string[] } ] }`,
  versioned rows (`"version": "1"`) (`artifacts/schemas/staticdata.schema.json`;
  `core/staticdata/staticdata.go` requires a `data` envelope).
- `html_template`: raw `.gohtml` (Go `html/template`), loaded as bytes
  (`core/artifact/adapter/htmltemplate/htmltemplate.go`); safety rules in
  `artifacts/.github/scripts/check_html_templates.py`; `{{ staticdata "<id>" "<version>" .x }}`
  rules in `check_static_data_refs.py`.

---

## 6. Plugins / task types

### 6.1 Plugin contract and registration

`core/taskflow/plugins/plugin.go`:

```go
type TaskPlugin interface { Execute(ctx PluginContext, config json.RawMessage) error }
type PluginContext struct { Context context.Context; Record *store.TaskRecord; Inputs map[string]any; OutputNamespace string }
func (r *Registry) Register(taskType string, p TaskPlugin) error // duplicate key → error
```

- `config` = the step's `plugin_properties`, raw. `Inputs` = the step's mapped inputs.
- Return `plugins.ErrSuspended` → step waits for a completion; `nil` → synchronous, result
  is `Record.Data`; `plugins.Permanent(type, err)` → parks at once; other errors → retried
  (`core/taskflow/plugins/errors.go`; up to 36 attempts, `core/workflow/workflow.go`).
- A host adds a task type with one `Register` call at startup. TNSW does it in
  `host/internal/bootstrap/app.go` (`registerTaskTypes`, `registerFlowPlugins`) and
  `host/internal/tasks/plugins/wiring.go` (`Register`). Extensions register the same way on
  `extensions.Registry` (`core/taskflow/extensions/extensions.go`).
- **There is no machine-readable descriptor.** The registry stores only `taskType → plugin`.
  Config structs are unexported Go types (`paymentConfig`, `externalReviewConfig`, …); their
  docs are Go comments and READMEs. No JSON Schema for `plugin_properties`, inputs, outputs or
  states exists anywhere in core, host or artifacts.

### 6.2 Generic task types (core)

`core/platform/tasktypes/README.md` and the files cited. "Sync" = returns nil;
"Suspends" = waits for a completion.

| `task_type`                                                                | Mode / state set                                | `plugin_properties`                                                                                                                                                                                                                  | Reserved inputs                                                                                                                                  | Writes / result                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `USER_INPUT` (`core/taskflow/plugins/user_input.go`)                       | Suspends, `PENDING_USER`                        | `status_override?: string` (e.g. `"QUEUED_EXTERNALLY"` for a webhook-completed wait, `artifacts/tnsw/customs/2-wait_payment/wait_payment.json`). `user_jsonforms_id` is **not read by the plugin** (only by CI scripts).             | none                                                                                                                                             | submission → `data[ns]`; result = payload + `__command`                                                                                                                                                                                                                           |
| `EXTERNAL_REVIEW` (`core/platform/tasktypes/external_review.go`)           | Suspends, `QUEUED_EXTERNALLY`                   | `service_id` (req), `path` (req to dispatch; `{caseId}` filled; TNSW uses `/api/v1/internal/cases/{caseId}/flows`), `service_workflow_id` (req to dispatch), `reply_command` (req to reply). `officer_jsonforms_id` is **not read**. | `submission` (if present, is the body's `input`; else all inputs), `replyToken` (non-empty → reply mode), `payload` (reply body, must be object) | POST `{workflowId, flowId, input, callbackToken, attributes?}`; reply POST `/api/v1/callbacks/{replyToken}` `{command: reply_command, payload: {...inputs, callbackToken}}`. Result = callback payload + `__command`; `callbackToken` in it is the other side's token for replies |
| `PAYMENT` (`core/platform/tasktypes/payment.go`)                           | Suspends, `PENDING_PAYMENT`                     | `org_id` (req), `service_id` (req), `currency` (req), `amount` (decimal string, req unless `amount` input), `reference?: {issuer, id_type, params?: {param: JSON Pointer}, values?: {param: literal}}`                               | `amount`, `selected_method`                                                                                                                      | result `{payment_status: success\|fail, reference_number, amount, currency}`                                                                                                                                                                                                      |
| `VALUE_WRITER` (`core/platform/tasktypes/valuewriter.go`)                  | Sync                                            | `writes: [{each?, path, from? \| template?, params?}]` (JSON Pointers; `0/` relative inside `each`)                                                                                                                                  | none                                                                                                                                             | copy of inputs with values written → `data[ns]`                                                                                                                                                                                                                                   |
| `REFID_GENERATOR` (`core/platform/tasktypes/refid.go`)                     | Sync                                            | `ids: [{each?, path, issuer, id_type, params?, overwrite?}]`; formats from host `refid` config                                                                                                                                       | none                                                                                                                                             | copy of inputs with ids → `data[ns]` (e.g. `refid.sample_number`)                                                                                                                                                                                                                 |
| `AUTH_API_CALL` (`core/platform/tasktypes/api_call.go`)                    | Sync, `QUEUED_EXTERNALLY` unless `retain_state` | `service_id` (req), `path` (req; `{name}` filled from inputs, missing → permanent), `method?` (default POST), `result_field?`, `retain_state?: bool`                                                                                 | `payload` (generic interpreter sends it as body, else all inputs)                                                                                | generic: `data[ns] = {response?}` or `{error}` (+ `result_field: bool`)                                                                                                                                                                                                           |
| `API_CALL` (`core/taskflow/plugins/api_call.go`)                           | Sync, `DISPATCHED`                              | `url` (req)                                                                                                                                                                                                                          | none                                                                                                                                             | POSTs the whole task data unauthenticated; registered by TNSW, used by no artifact                                                                                                                                                                                                |
| `HTML_DOCUMENT_GENERATOR` (`core/platform/tasktypes/html_document.go`)     | Sync                                            | `template_id` (req, an `html_template`), `filename?` (default `<template_id>.html`); `output_namespace` required                                                                                                                     | all inputs are template data                                                                                                                     | `data[ns] = {key, name, mime_type, size}`                                                                                                                                                                                                                                         |
| `REMOTE_FILE_ARCHIVER` (`core/platform/tasktypes/remote_file_archiver.go`) | Sync                                            | `service_id`, `source_input` (input name holding the URL), `mime_type`, `filename`                                                                                                                                                   | the named source input                                                                                                                           | `data[ns] = {key, name, mime_type, size}` or `{error}`                                                                                                                                                                                                                            |
| `NOTIFICATION` (`core/platform/tasktypes/notification.go`)                 | Sync, `NOTIFIED`                                | `channel`, `subject?`, `body?`, `html_body?`, `task_code?`                                                                                                                                                                           | `to` (req), `subject`, `body`, `html_body` override config                                                                                       | `data[ns] = {channel, to, status, task_code, sent_at?}`. **Not registered by TNSW** (not in `registerTaskTypes`); TNSW uses the `notification` extension instead.                                                                                                                 |
| `SOAP_CALL`-style (`core/taskflow/plugins/soap_call.go`)                   | Sync                                            | `service_id` (req), `operation`, `path?`, `soap_action?`                                                                                                                                                                             | interpreter-defined                                                                                                                              | interpreter-defined; core gives no fixed key, a host registers it under its own name (`NPQS_EPHYTO_HUB`)                                                                                                                                                                          |

Counts in artifacts: `USER_INPUT` 136, `EXTERNAL_REVIEW` 91, `AUTH_API_CALL` 61,
`REFID_GENERATOR` 15, `PAYMENT` 9, `HTML_DOCUMENT_GENERATOR` 6, `REMOTE_FILE_ARCHIVER` 4,
`VALUE_WRITER` 1.

### 6.3 Host (TNSW) custom task types

Registered in `host/internal/tasks/plugins/wiring.go` `Register` and
`host/internal/bootstrap/app.go` `registerFlowPlugins`. Most are `AUTH_API_CALL` with an
integration-specific interpreter, so their `plugin_properties` are `service_id`/`path`/… plus
whatever the interpreter reads from inputs; none has a descriptor:

`CUSTOMS_CUSDEC_DISPATCH`, `CUSTOMS_CUSDEC_VERIFY`, `CUSTOMS_CUSDEC_RETRIEVE`,
`CUSTOMS_CDN_DISPATCH`, `CUSTOMS_BOAT_NOTE_PREFILL`, `CUSTOMS_CASE_DECLARATION`,
`CUSTOMS_CDN_CANCEL`, `SLPA_ECDN_UPLOAD`, `SLPA_SERVICE_ORDER`, `SLPA_SUNDRY_ORDER`,
`SLPA_SUNDRY_SERVICES`, `SLPA_INVOICE_GENERATE`, `SLPA_CONSOLIDATION_FETCH`,
`SLPA_CONSOLIDATION_SAVE`, `SLPA_CONSOLIDATION_DELETE`, `SLPA_GATE_PASS`, `NPQS_EPHYTO_HUB`
(SOAP), `HSCODE_SPLIT_BUILDER`, `CDN_SPLIT_BUILDER`, `SLPA_CONTAINER_SPLIT_BUILDER`,
`SLPA_CONSOLIDATION_RESOLVE`, `CDN_RESULTS_COLLECTOR`, `CHA_PERSIST_WRITER`,
`SLPA_CASE_CONTAINERS`.

Studio must treat an unknown `task_type` as "opaque plugin": raw JSON editor for
`plugin_properties`, warn that the target host must register it.

### 6.4 Plugin descriptors

The studio describes each plugin by a descriptor file: built-ins for the generic task types in
§6.2, and `plugins/<TASK_TYPE>.json` in a workspace for host types. The format, the schema
subset, versioning and how to write one are in `docs/plugins.md`.

---

## 7. Validation: what TNSW accepts

### 7.1 JSON Schemas available

| File                                             | Validates                       | Notes                                                         |
| ------------------------------------------------ | ------------------------------- | ------------------------------------------------------------- |
| `artifacts/schemas/render.schema.json`           | `render.json`                   | **Only `files`** is checked.                                  |
| `artifacts/schemas/staticdata.schema.json`       | `*.data.json`                   | Full shape.                                                   |
| `artifacts/schemas/workflow-context.schema.json` | nothing (reference definitions) | Shapes of `traderCompany`/`company` and `cha` seed variables. |

No JSON Schema exists for workflows, task templates, subtask templates, manifests or forms
in core, host or artifacts. Studio should write its own from §§1–5.

### 7.2 Go-side checks, by when they run

Load / parse (`core/artifact/...`):

- manifest rows: `id`, `kind`, `path` non-empty; no duplicate `(id, kind, version)`; versions
  contiguous (`manifest.go`, `README.md`).
- workflow: valid JSON, non-empty `id` (`workflowdef.go`).
- task_template: non-empty `id`, no empty `read.roles` entry (`tasktemplate.go`).
- subtask_template: non-empty `id`; `draft` needs `command` and `output_namespace` (`steptemplate.go`).
- generic_template: valid JSON (`generictemplate.go`). static_data: object with `data` (`core/staticdata/staticdata.go`).

Host startup (`host/internal/caseflow/config.go` `CheckWorkflows`):

- every workflow in `flows.users` / `flows.clients` exists in the current manifest;
- each client flow has exactly one TASK; its task template has non-empty `read.roles`, all catalog roles.

Workflow start (`core/workflow/workflow.go`, `batch_validate.go`, `parallel_validate.go`):

- edges reference existing nodes; a START exists; batch/parallel pairing and region rules (§2.5).

Task start (`core/taskflow/orchestrator/manager.go` `StartTask`):

- task template, its workflow and its render config load; no PARALLEL_SPLIT in the task workflow.

Step start (`StartTaskStep`): step template loads; `task_type` registered.

Runtime (parks): TIMER/SIGNALING/START/JOIN edge counts, unknown node/gateway type,
missing required mapping sources, gateway expressions, split items shape (§2.4–2.8).

Submission: `authz` declared (host), `payload_schema` against the form, unknown extension id fails.

### 7.3 CI checks in `artifacts/` (mirror these to produce mergeable files)

| Script                                                                                | Rule summary                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/scripts/check_agency_authz.py`                                               | Every waiting step (`USER_INPUT`, `EXTERNAL_REVIEW`, `PAYMENT`) has `authz` for exactly its one waiting state and exactly the commands it can take; every role named is in the task's `read.roles`; every task template has `read.roles`; `claimable` is boolean.                      |
| `.github/scripts/check_payload_schema.py`                                             | A form step has one `payload_schema` whose `form` is the form its render shows with a button, in the waiting state, under `dataKey == output_namespace`, and equals `user_jsonforms_id` when set; non-person steps must not have it.                                                   |
| `scripts/check_file_fields.py` + `schemas/render.schema.json`                         | Every file path reaching a task's data (traced through mappings at both levels and across bundles) is in its render's `files` in the right shape (`[*]` for lists); file links use `files:`; every file field has `x-file.accept` of extensions or `*`, and lists have `maxFiles > 1`. |
| `.github/scripts/check_html_templates.py`                                             | `.gohtml` has no active content, no `{{ }}` in attributes or `<style>`.                                                                                                                                                                                                                |
| `.github/scripts/check_static_data_refs.py`                                           | `staticdata` calls name a listed id+version as quoted strings.                                                                                                                                                                                                                         |
| `.github/scripts/check_tea_customs_steps.py`                                          | Tea flow copies the Customs steps node for node (domain-specific).                                                                                                                                                                                                                     |
| `.claude/skills/nsw-trade-flows/scripts/validate_artifacts.py` (not CI; agent helper) | Paths exist; every file is listed; no duplicate rows; node/gateway vocabulary; TASK `task_template_id` resolves to a task_template or subtask_template; edges reference nodes; EXTERNAL_REVIEW `service_id`/`service_workflow_id` resolve; draft wiring.                               |

### 7.4 Recommended Studio validator (union of the above)

The rules the studio applies, each with the core or host function it mirrors, are in
`src/domain/validation/rules.ts`.

1. Manifest: unique `(id,kind,version)`; every path exists; every file listed; ids resolve by kind.
2. Workflow: one START; END reachable; every edge endpoint exists; known `type`/`gateway_type`;
   TASK/START/TIMER/SIGNALING/JOIN out-edge counts; conditions on split out-edges compile
   (expr-lang); batch/parallel pairing and regions; required config blocks present.
3. Level: a workflow referenced by `task_template.workflow_id` has TASK nodes pointing at
   `subtask_template`s and no PARALLEL/BATCH/SPLIT_TASK/SIGNALING; a macro workflow's TASK
   nodes point at `task_template`s.
4. Mappings: warn when a required input source is not produced by any upstream node or seed
   (best-effort data-flow over paths), and on `x` vs `x?` misuse; keep raw keys.
5. Templates: §4 required fields; `task_type` known (built-in or descriptor) else warn.
6. Render: §5.1 coupling rules; projector known; layouts are permutations; `$ref`s resolve.
7. CI rules of §7.3 (authz, payload_schema, file fields) where feasible.

---

## 8. End-to-end example: NPQS visual sample draw (agency bundle)

The smallest real flow with every level present: a macro workflow with one task, whose step
workflow has a form step and a callback step. TNSW starts it on the NPQS service from
`artifacts/tnsw/npqs/4-0b-visual_sample_draw_at_site/officer_draw.json`
(`EXTERNAL_REVIEW`, `service_workflow_id: "npqs_visual_sample_draw"`), and NPQS lists it in
`host/configs/agency/npqs/config.yaml` `flows.clients`.

Files (all in `artifacts/npqs/`, all rows in `artifacts/npqs/manifest.json`):

| #   | id                                           | kind                               | path                                                   |
| --- | -------------------------------------------- | ---------------------------------- | ------------------------------------------------------ |
| 1   | `npqs_visual_sample_draw`                    | workflow (macro)                   | `npqs_visual_sample_draw/workflow.json`                |
| 2   | `npqs-visual-sample-draw--review`            | task_template                      | `npqs_visual_sample_draw/task_template.json`           |
| 3   | `npqs-visual-sample-draw--review-workflow`   | workflow (task level)              | `npqs_visual_sample_draw/review_workflow.json`         |
| 4   | `npqs-visual-sample-draw--officer-review`    | subtask_template                   | `npqs_visual_sample_draw/officer_review.json`          |
| 5   | `npqs-visual-sample-draw--officer-draw-form` | generic_template (form)            | `npqs_visual_sample_draw/officer_review_jsonform.json` |
| 6   | `npqs-visual-sample-draw--review:render`     | generic_template (render)          | `npqs_visual_sample_draw/render.json`                  |
| 7   | `npqs-sample-draw--notify-decision`          | subtask_template (shared)          | `npqs_sample_draw/notify_decision.json`                |
| 8   | `npqs-apply-phyto-cert--officer-view-form`   | generic_template (shared form)     | `npqs_application_review/userinput_jsonform.json`      |
| 9   | `npqs-sample-draw--submission-view`          | generic_template (shared markdown) | `npqs_sample_draw/submission_view_markdown.json`       |

1. Macro workflow: seed vars `taskId`, `consignmentId`, `notification`, `callbackToken` (§2.10).

```json
{
  "id": "npqs_visual_sample_draw",
  "name": "NPQS Draw Sample (Visual Inspection)",
  "nodes": [
    { "id": "start", "type": "START" },
    {
      "id": "review_application",
      "type": "TASK",
      "task_template_id": "npqs-visual-sample-draw--review",
      "input_mapping": {
        "callbackToken": "callbackToken",
        "notification?": "submission",
        "taskId": "taskId",
        "consignmentId": "consignmentId"
      }
    },
    { "id": "end", "type": "END" }
  ],
  "edges": [
    { "id": "e1", "source_id": "start", "target_id": "review_application" },
    { "id": "e2", "source_id": "review_application", "target_id": "end" }
  ]
}
```

2. Task template:

```json
{
  "id": "npqs-visual-sample-draw--review",
  "type": "APPLICATION",
  "workflow_id": "npqs-visual-sample-draw--review-workflow",
  "render_config_id": "npqs-visual-sample-draw--review:render",
  "claimable": true,
  "read": { "roles": ["officer"] }
}
```

3. Task-level workflow: the officer form, then the callback to TNSW.

```json
{
  "id": "npqs-visual-sample-draw--review-workflow",
  "nodes": [
    { "id": "start", "type": "START" },
    {
      "id": "userform",
      "type": "TASK",
      "task_template_id": "npqs-visual-sample-draw--officer-review",
      "input_mapping": { "submission?": "submission", "submission.reference_number": "reviewform.sample_number" },
      "output_mapping": {
        "__command": "command",
        "sample_number": "reviewform.sample_number",
        "draw_date?": "reviewform.draw_date"
      }
    },
    {
      "id": "api_call",
      "type": "TASK",
      "task_template_id": "npqs-sample-draw--notify-decision",
      "input_mapping": {
        "callbackToken": "callbackToken",
        "reviewform?": "reviewform",
        "submission?": "submission",
        "taskId": "taskId",
        "command": "payload.command",
        "reviewform": "payload.payload"
      }
    },
    { "id": "end", "type": "END" }
  ],
  "edges": [
    { "id": "e1", "source_id": "start", "target_id": "userform" },
    { "id": "e2", "source_id": "userform", "target_id": "api_call" },
    { "id": "e3", "source_id": "api_call", "target_id": "end" }
  ]
}
```

Data flow: the task workflow's vars are `{callbackToken, submission, taskId, consignmentId,
_task_id, _manifest_version}`. The form step gets `submission` and a pre-filled
`reviewform.sample_number`; the officer's submission returns `{sample_number, draw_date,
draw_comments, __command}`; the output mapping stores `command` and `reviewform.*`. The callback
step's inputs become `{callbackToken, taskId, reviewform, submission, payload: {command, payload: reviewform}}`;
`AUTH_API_CALL` fills `{callbackToken}` in the path and sends `payload` as the body, which
completes TNSW's waiting `EXTERNAL_REVIEW` step with `{sample_number, draw_date, …, __command}`,
read there by `"sample_number": "sample_number"` (`tnsw/npqs/4-0b-visual_sample_draw_at_site/workflow.json`).

4. Form step:

```json
{
  "id": "npqs-visual-sample-draw--officer-review",
  "task_type": "USER_INPUT",
  "output_namespace": "reviewform",
  "plugin_properties": { "user_jsonforms_id": "npqs-visual-sample-draw--officer-draw-form" },
  "extensions": [
    { "id": "authz", "phase": "PRE_RESUME", "properties": { "PENDING_USER": { "submit": ["officer"] } } },
    {
      "id": "payload_schema",
      "phase": "PRE_RESUME",
      "properties": { "form": "npqs-visual-sample-draw--officer-draw-form" }
    }
  ]
}
```

5. Form (trimmed): `sample_number` is `readOnly` (filled by the input mapping), `draw_date`
   (`format: date`) and `sample_number` required.

```json
{
  "id": "npqs-visual-sample-draw--officer-draw-form",
  "title": "Record Sample Drawn At Site (Visual Inspection)",
  "schema": {
    "type": "object",
    "required": ["sample_number", "draw_date"],
    "properties": {
      "sample_number": { "type": "string", "title": "Assigned Sample Number", "readOnly": true },
      "draw_date": { "type": "string", "format": "date", "title": "Date Sample Drawn" },
      "draw_comments": { "type": "string", "title": "Sample Collection Observations" }
    }
  },
  "uiSchema": {
    "type": "VerticalLayout",
    "elements": [
      { "type": "Control", "scope": "#/properties/sample_number" },
      { "type": "Control", "scope": "#/properties/draw_date" },
      { "type": "Control", "scope": "#/properties/draw_comments" }
    ]
  }
}
```

6. Render: read-only view of the submission, the form with a submit button (dataKey =
   namespace), and a status message while the callback step runs.

```json
{
  "id": "npqs-visual-sample-draw--review:render",
  "type": "APPLICATION",
  "title": "NPQS Draw Sample (Visual Inspection)",
  "files": ["submission.attachments[*].attachment_file_url"],
  "sections": {
    "submission_view": {
      "templateId": "npqs-apply-phyto-cert--officer-view-form",
      "title": "Submitted Application",
      "projector": "FORM",
      "dataKey": "submission"
    },
    "review_form": {
      "templateId": "npqs-visual-sample-draw--officer-draw-form",
      "title": "Officer Review",
      "projector": "FORM",
      "dataKey": "reviewform",
      "handles": [{ "command": "submit", "label": "Submit Review", "element": "primary_action" }]
    },
    "status_message": {
      "templateId": "npqs-sample-draw--submission-view",
      "title": "Review Status",
      "projector": "MARKDOWN",
      "visibleWhen": { "states": ["QUEUED_EXTERNALLY"] }
    }
  },
  "states": { "PENDING_USER": { "actions": [{ "command": "submit" }] } }
}
```

7. Callback step (shared):

```json
{
  "id": "npqs-sample-draw--notify-decision",
  "task_type": "AUTH_API_CALL",
  "output_namespace": "notifyresult",
  "plugin_properties": { "service_id": "tnsw", "path": "/api/v1/callbacks/{callbackToken}" }
}
```

8. Shared form `npqs-apply-phyto-cert--officer-view-form` (the trader's application, shown read-only because its section has no handles).
9. Shared markdown: `{ "id": "npqs-sample-draw--submission-view", "template": "This application has been dispatched for officer review (status: QUEUED_EXTERNALLY)." }`

Outside the artifacts, the flow needs: the NPQS deployment's `flows.clients` entry
(`{ id: npqs_visual_sample_draw, clients: [tnsw] }`), a `tnsw` service in its `remote` services
config for `AUTH_API_CALL`, and the `officer` role in the `catalog.roles` section of `host/configs/agency/npqs/config.yaml`.

A TNSW-only minimal task, for comparison: `artifacts/tnsw/trade/1-cha_selection/` (7 files:
`workflow.json`, `task_template.json`, `userinput.json`, `userinput_jsonform.json`,
`render.json`, `summary_jsonform.json`, `notification_email.json`) used by macro node
`trade_1_cha_selection` in `tnsw/trade/trade_workflow.json`.

---

## 9. Open questions

- **Q1. Workflow level is implicit. Decided: the host's rule, and let the user pin it.** A `workflow`
  file does not say whether it is macro or task level, so Studio reads it from the references and
  from a pin in its layout file (Q2). The first rule that applies wins:
  1. a `level` in the workflow's layout file (`macro` or `task`);
  2. a task template's `workflow_id` naming it (task level);
  3. otherwise macro.

  Every loaded workflow therefore has a level. A workflow that is not named by a task template but
  whose `TASK` nodes start step templates is macro, and its `TASK` nodes are reported until it is
  pinned as task level or linked from a task template. The level is never written into the artifact.

- **Q2. Where to keep editor metadata. Decided: a layout file beside the workflow.** The layout of
  `<bundle>/<dir>/workflow.json` is `<bundle>/<dir>/.layout/workflow.layout`. It isn't in the
  manifest and TNSW doesn't read it, so the released artifacts don't change. It is JSON, written
  with two-space indentation and a trailing newline, with this content: `schema`
  (`"workflow-studio/layout@1"`), an optional `level` (`macro` or `task`), `nodes` (one
  `{ "id", "x", "y" }` per positioned node, sorted by `id`; `x` and `y` are the node's centre in canvas pixels, whole numbers), `regions`
  (one `{ "split", "name" }` per region, sorted by `split`, the id of the region's split gateway; `name` is optional, an entry's members Studio doesn't know are kept when the split is renamed or its name is reset to the default, and a split has one entry), and any member Studio
  doesn't know, which it keeps. Members after `nodes` are written sorted by name, `regions` among them, so an older Studio that
  keeps `regions` as an unknown member writes the same bytes. A `regions` that isn't a list is kept as it is and region names are
  read-only. Which regions a viewer has collapsed is not stored here: it is browser state. A node that no longer exists in the
  workflow is dropped when the layout is saved, and a layout that would not change is not written.
- **Q3. Plugin descriptors. Answered.** The studio ships descriptors for core's generic task
  types and reads a workspace's own from `plugins/<TASK_TYPE>.json`; see `docs/plugins.md`. Host
  types (`CUSTOMS_*`, `SLPA_*`, builders) stay opaque until a workspace adds theirs.
- **Q4. Splits inside task-level workflows.** Only `PARALLEL_SPLIT` is rejected by code.
  Whether `BATCH_SPLIT`, `SPLIT_TASK`, `SIGNALING` or `TIMER` in a task workflow work is not
  documented; none is used. Studio should forbid splits there until confirmed; `TIMER` likely
  works (no child workflow) but is unverified.
- **Q5. Expression environment checks.** Whether a condition naming a top-level variable that
  is absent fails to compile (park) or evaluates to nil depends on expr-lang's `Env(map)`
  behaviour; not tested here. Studio's condition validator needs the exact behaviour.
- **Q6. Custom JSON Forms keywords and renderers** (`x-search`, `x-evaluate`, `x-computed`,
  `x-template`, `x-xml`, `x-spreadsheet`, `x-text`, `format: radio`, uiSchema `options`): their
  contracts live in the trader portal source, not read for this document.
- **Q7. Render config root `type`.** Not read by core's renderer; I found no host reader. Treat
  as informational until confirmed.
- **Q8. Vestigial plugin properties.** `user_jsonforms_id` (USER_INPUT) and
  `officer_jsonforms_id` (EXTERNAL_REVIEW) are read by no runtime code, but CI
  (`check_payload_schema.py`, `check_agency_authz.py`, `check_file_fields.py`) reads
  `user_jsonforms_id`. Keep emitting it for USER_INPUT form steps.
- **Q9. Duplicate manifest rows.** `artifacts/CLAUDE.md` says the last row wins; core `e926d5e`
  rejects the manifest. Which core the target deployment runs decides; Studio should never emit
  duplicates either way.
- **Q10. Cross-bundle workspaces.** EXTERNAL_REVIEW links tnsw → agency bundle by folder name
  (`service_id`). Studio's workspace must hold several bundles to follow links, and
  `flows.clients` (host config) is outside the workspace, so that link can't be validated.
- **Q11. Seed variables** of top-level flows are host code (`traderCompany`; `taskId`,
  `consignmentId`, `notification`, `callbackToken`), not declared in any artifact. Studio needs
  a per-entry-workflow seed list (possibly configured per workspace) to validate the first
  node's required inputs. `schemas/workflow-context.schema.json` covers only `company`/`cha`.
- **Q12. `failure_mode` default.** `SplitTaskConfig.FailureMode` has no default in code; an
  empty value behaves as neither `FAIL_FAST` nor `COLLECT_ALL` (branch failures are recorded but
  the node does not park). Core accepts it, so the studio warns and does not refuse the save.
- **Q13. Stale core docs.** `core/taskflow/docs/template-reference.md` still points to the old
  `go-temporal-workflow` repo, mentions inclusive gateways, and describes render-config
  snapshotting that the code no longer does; `core/taskflow/README.md` lists a `taskflow/types`
  package that is now `core/artifact/adapter/types`. Agents should prefer the Go sources cited here.
- **Q14. Notification extension recipient** is fixed to the submission's `notifyRecipient`
  field (TODO in `host/internal/tasks/extensions/notify/notify.go`); forms that want email
  notifications must carry that field.
