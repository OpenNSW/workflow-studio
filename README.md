# Workflow Studio

A visual editor for OpenNSW workflow artifacts. Pick a workspace directory, then create and edit workflows, task templates and render configs on a canvas. The studio saves them as files in that directory, in the format TNSW loads.

```sh
pnpm install
pnpm dev
```

- `AGENTS.md`: the repo's rules, for people and agents.
- `docs/domain.md`: the OpenNSW artifact formats the studio reads and writes.
- `.agent-trial/README.md`: how tickets are built by the agent pipeline.
