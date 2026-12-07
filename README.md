# Workflow Studio

A visual editor for OpenNSW workflow artifacts. Pick a workspace directory, then create and edit workflows, task templates and render configs on a canvas. The studio saves them as files in that directory, in the format TNSW loads.

```sh
pnpm install
pnpm dev
```

`pnpm dev` and `pnpm preview` print a link such as `http://localhost:5173/#token=…`. Open that link: the token in it lets the page call the studio's local file API, and the page removes it from the address bar. Set `STUDIO_WORKSPACE=/path/to/one-trade-artifacts` to have the link pre-fill the workspace path. The API answers only this machine, so it stays off when the server is started with `--host` or https.

- `AGENTS.md`: the repo's rules, for people and agents.
- `docs/domain.md`: the OpenNSW artifact formats the studio reads and writes.
- `.agent-trial/README.md`: how tickets are built by the agent pipeline.
