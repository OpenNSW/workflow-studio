// Acceptance tests for #21a: problems are visible on the workspace screen (AT-10), and the summary behind it.
// Fixtures: test/fixtures/acceptance/workspace-npqs (bundle npqs) and workspace-npqs-apply (bundle tnsw), see SOURCES.md
// in each, loaded together into one memory store so the workspace has two bundles; tnsw's workflow.json is truncated so
// it fails to load. Only the StudioClient is faked.
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace, type Workspace } from '@/domain/workspace'
import { workspaceProblems } from '@/domain/workspaceProblems'
import { renderOpenedApp, textOf } from '@/test/acceptance/canvasApp'
import { trail } from '@/test/acceptance/drilldownApp'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'

const UI = 30_000
const BROKEN = 'tnsw/npqs/1-apply/workflow.json'
const BROKEN_ID = 'npqs-apply-phyto-cert'

function twoBundles(breakIt: boolean): Record<string, string> {
  const files = { ...fixtureFiles('workspace-npqs'), ...fixtureFiles('workspace-npqs-apply') }
  if (breakIt) files[BROKEN] = files[BROKEN].split('\n').slice(0, 8).join('\n')
  return files
}

async function open(breakIt: boolean): Promise<{ workspace: Workspace; store: ReturnType<typeof createMemoryStore> }> {
  const store = createMemoryStore(twoBundles(breakIt))
  return { store, workspace: await openWorkspace(store) }
}

const summary = (): HTMLElement | null => screen.queryByRole('region', { name: 'Problems in this workspace' })

describe('AT-10: problems are visible', () => {
  it(
    'AT-10: one artifact that fails to load inside a collapsed bundle is named at the top and opens on click',
    async () => {
      const { store, workspace } = await open(true)
      const broken = findArtifact(workspace, { bundle: 'tnsw', kind: 'workflow', id: BROKEN_ID })!
      expect(broken.loadError).toBeTruthy()

      const { user } = await renderOpenedApp(store, 'npqs')
      const tnsw = screen.getByText('tnsw').closest('[data-bundle]')
      expect(tnsw, 'the tnsw bundle').not.toBeNull()
      expect(tnsw!.getAttribute('aria-current')).not.toBe('true')

      const chip = screen.getByRole('button', { name: /^\d+ problems?$/ })
      await user.click(chip)
      const section = await waitFor(() => {
        const s = summary()
        expect(s).not.toBeNull()
        return s!
      })
      const bundles = screen.getByText('npqs').closest('[data-bundle]')!
      expect(chip.compareDocumentPosition(bundles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(textOf(section)).toMatch(/\b(1|one) artifact failed to load\b/i)
      expect(textOf(section)).not.toContain(broken.loadError!.message)
      const openBroken = within(section).getByRole('button', {
        name: new RegExp(`npqs/1-apply/workflow\\.json \\(workflow ${BROKEN_ID}\\)$`),
      })
      expect(within(section).getAllByRole('button')).toHaveLength(1)

      await user.click(openBroken)
      const alert = await screen.findByRole('alert')
      expect(textOf(alert)).toContain(broken.loadError!.message)
      expect(trail()).toMatch(new RegExp(`${BROKEN_ID}$`))
      expect(screen.queryByRole('region', { name: 'Workflow canvas' })).toBeNull()
    },
    UI,
  )

  it(
    'AT-10: a workspace where everything loads shows no problem summary',
    async () => {
      const { store } = await open(false)
      await renderOpenedApp(store, 'npqs')
      await waitFor(() => expect(screen.getByText('tnsw')).toBeInTheDocument())
      expect(summary()).toBeNull()
      expect(screen.queryByRole('region', { name: 'Workflow canvas' })).toBeNull()
    },
    UI,
  )
})

describe('Design: workspaceProblems', () => {
  it('counts the load error, names its bundle and artifact, and lists errors first', async () => {
    const { workspace } = await open(true)
    const broken = findArtifact(workspace, { bundle: 'tnsw', kind: 'workflow', id: BROKEN_ID })!
    const s = workspaceProblems(workspace)
    expect(s.errors).toBe(1)
    expect(s.items.filter((i) => i.severity === 'error')).toEqual([
      expect.objectContaining({ severity: 'error', bundle: 'tnsw', artifact: broken, path: broken.path }),
    ])
    expect(s.items[0].severity).toBe('error')
    expect(s.warnings).toBe(s.items.filter((i) => i.severity === 'warning').length)
    expect(s.items.length).toBe(s.errors + s.warnings)
  })

  it('a workspace where everything loads has no errors', async () => {
    const { workspace } = await open(false)
    const s = workspaceProblems(workspace)
    expect(s.errors).toBe(0)
    expect(s.items.filter((i) => i.severity === 'error')).toEqual([])
  })

  it('a manifest that doesn’t parse is an error of its bundle with no artifact', async () => {
    const files = twoBundles(false)
    files['tnsw/manifest.json'] = '{ "artifacts": ['
    const workspace = await openWorkspace(createMemoryStore(files))
    const s = workspaceProblems(workspace)
    expect(s.errors).toBeGreaterThanOrEqual(1)
    expect(s.items).toContainEqual(expect.objectContaining({ severity: 'error', bundle: 'tnsw', artifact: null }))
  })
})
