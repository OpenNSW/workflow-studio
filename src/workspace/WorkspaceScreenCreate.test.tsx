import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { WorkspaceScreen } from '@/workspace/WorkspaceScreen'

async function show(files: Record<string, string>, onCreated?: () => void) {
  const store = createMemoryStore(files)
  const opened: OpenedWorkspace = { root: '/r', selectedBundle: null, store, workspace: await openWorkspace(store) }
  const client = { open: vi.fn(), create: vi.fn() } as unknown as StudioClient
  render(
    <Theme>
      <WorkspaceScreen client={client} opened={opened} onCreated={onCreated} />
    </Theme>,
  )
}

describe('WorkspaceScreen New workflow', () => {
  const FILES = { 'a/manifest.json': JSON.stringify({ artifacts: [] }) }

  it('opens the dialog from its button', async () => {
    await show(FILES, vi.fn())
    // The header's button and the empty bundle's own.
    const [header] = screen.getAllByRole('button', { name: 'New workflow' })
    await userEvent.setup().click(header)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('has no button when the parent doesn’t take created workflows, and a disabled one with no usable bundle', async () => {
    await show(FILES)
    expect(screen.queryByRole('button', { name: 'New workflow' })).toBeNull()
  })

  it('disables the button when no bundle has a manifest that loaded', async () => {
    await show({ 'a/manifest.json': '{' }, vi.fn())
    expect(screen.getByRole('button', { name: 'New workflow' })).toBeDisabled()
  })
})
