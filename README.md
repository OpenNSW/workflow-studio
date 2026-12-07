# Workflow Studio

A visual editor for OpenNSW workflow artifacts. Pick a workspace directory, then create and edit workflows, task templates and render configs on a canvas. The studio saves them as files in that directory, in the format TNSW loads.

```sh
pnpm install
pnpm dev
```

`pnpm dev` and `pnpm preview` print a link such as `http://localhost:5173/`. Open that link to use the studio; the page calls the studio's local file API on the same server. Set `STUDIO_WORKSPACE=/path/to/one-trade-artifacts` to have the link pre-fill the workspace path. The API answers only this machine, so it stays off when the server is started with `--host` or https.

## Using the studio

Most of the studio you can learn by clicking around. These parts you can't:

- **Saving writes files; it doesn't commit.** A save changes files in your clone of the artifacts repo. Review the diff and open a PR from there as usual.
- **Everything opens read-only.** Press **Edit** in the header to change anything. Turning Edit off with unsaved changes asks first.
- **Commit the `.layout` files.** Node positions are saved in `<dir>/.layout/<name>.layout` beside each workflow, so everyone sees the same layout.
- **Large workflows open as an overview.** Purple boxes are collapsed blocks: parts of the graph with one way in and one way out. Double-click a box, or select it and press Enter, to expand it. **Expand all** and **Collapse to overview** are above the canvas. Moving or adding nodes needs every block expanded.
- **Focus mode.** Select a node and press **F** to fade everything more than two steps away. **Esc** leaves it.
- **Ids are links.** A `task_template_id`, `workflow_id`, `render_config_id` or form id in the side panel opens the artifact it names. **Preview form** shows a form as a trader sees it.
- **Task types without a descriptor.** The studio checks a task's properties against a descriptor. Core's task types have one built in; for a host's own task types, add `plugins/<TASK_TYPE>.json` to the artifacts repo (see `docs/plugins.md`). Until then, those properties aren't checked.
- **Keyboard shortcuts.** Press **?** anywhere, or the **?** button in the header, for the full list.

## Docs

- `AGENTS.md`: the repo's rules, for people and agents.
- `docs/domain.md`: the OpenNSW artifact formats the studio reads and writes.
- `.agent-trial/README.md`: how tickets are built by the agent pipeline.
