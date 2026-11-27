// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), with render.json truncated so one artifact
// carries a load error. The listing is the real domain's openWorkspace over the memory store; only the StudioClient
// (the edge to the local API) is faked.
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import { WorkspaceScreen } from '@/workspace/WorkspaceScreen'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'

const RENDER = 'npqs/npqs_visual_sample_draw/render.json'
const ROOT = '/home/author/one-trade-artifacts'

async function fixtureListing(): Promise<OpenedWorkspace> {
  const files = fixtureFiles()
  files[RENDER] = files[RENDER].split('\n').slice(0, 6).join('\n')
  const store = createMemoryStore(files)
  const workspace = await openWorkspace(store)
  return { root: ROOT, selectedBundle: 'npqs', store, workspace }
}

function itemOf(el: HTMLElement): HTMLElement {
  const item = el.closest<HTMLElement>('li, tr, [role="listitem"], [role="row"]')
  expect(item, `list item around ${el.textContent ?? ''}`).not.toBeNull()
  return item!
}

describe('AT-10: the workspace screen shows bundles and artifacts', () => {
  it('AT-10: bundle npqs with a heading per kind and each artifact id; the load error shows next to its artifact', async () => {
    const opened = await fixtureListing()
    const artifacts = opened.workspace.bundles[0].artifacts
    const broken = artifacts.filter((a) => a.loadError)
    expect(broken).toHaveLength(1)
    const errorMessage = broken[0].loadError!.message

    const client: StudioClient = {
      open: vi.fn(() => Promise.resolve(opened)),
      create: vi.fn(() => Promise.reject(new Error('create is not part of AT-10'))),
    }
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} initialPath={`${ROOT}/npqs`} />)

    await user.click(screen.getByRole('button', { name: /^open\b/i }))

    await waitFor(() => expect(client.open).toHaveBeenCalledWith(`${ROOT}/npqs`))
    expect(await screen.findByText('npqs')).toBeInTheDocument()

    for (const kind of ['workflow', 'task_template', 'subtask_template', 'generic_template']) {
      expect(screen.getByRole('heading', { name: new RegExp(`^${kind}(\\s|\\(|$)`) })).toBeInTheDocument()
    }

    for (const a of artifacts) {
      const item = itemOf(screen.getByText(a.ref.id))
      if (a.loadError) expect(item).toHaveTextContent(errorMessage)
      else expect(item).not.toHaveTextContent(errorMessage)
    }
  })
})
