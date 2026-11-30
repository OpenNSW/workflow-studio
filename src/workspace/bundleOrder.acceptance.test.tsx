// Acceptance tests for #21b AT-1: bundles with an entry macro (a macro workflow no other bundle links to) come first on
// the workspace screen, each group alphabetical.
// The workspace is built in memory from fixtures (see SOURCES.md in each):
// - test/fixtures/acceptance/workspace-tnsw-workflows (the real tnsw bundle's workflows and task templates);
// - plus tnsw/npqs/4-0b-visual_sample_draw_at_site/officer_draw.json from workspace-tnsw-npqs, with its
//   subtask_template row added to tnsw/manifest.json, which links tnsw into npqs's macro;
// - plus every npqs/* file from workspace-npqs;
// - plus cda/manifest.json = {"artifacts": []}, a bundle with no macro.
// Only the StudioClient is faked.
import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { buildReferenceIndex } from '@/domain/references'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, type Bundle, type Workspace } from '@/domain/workspace'
import { hasEntryMacro, orderBundles } from '@/workspace/workflowGroups'
import { renderOpenedApp } from '@/test/acceptance/canvasApp'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'

const UI = 30_000
const OFFICER_DRAW = 'tnsw/npqs/4-0b-visual_sample_draw_at_site/officer_draw.json'

interface ManifestRow {
  id: string
  kind: string
  version: string
  path: string
}

/** The AT-1 workspace's files; `link` adds officer_draw (tnsw → npqs), `cda` adds the empty cda bundle. */
function at1Files({ link = true, cda = true } = {}): Record<string, string> {
  const files = fixtureFiles('workspace-tnsw-workflows')
  if (link) {
    files[OFFICER_DRAW] = fixtureFiles('workspace-tnsw-npqs')[OFFICER_DRAW]
    const manifest = JSON.parse(files['tnsw/manifest.json']) as { artifacts: ManifestRow[] }
    manifest.artifacts.push({
      id: 'npqs-visual-sample-draw--officer-draw',
      kind: 'subtask_template',
      version: '',
      path: 'npqs/4-0b-visual_sample_draw_at_site/officer_draw.json',
    })
    files['tnsw/manifest.json'] = `${JSON.stringify(manifest, null, 2)}\n`
  }
  for (const [path, text] of Object.entries(fixtureFiles('workspace-npqs')))
    if (path.startsWith('npqs/')) files[path] = text
  if (cda) files['cda/manifest.json'] = '{"artifacts": []}\n'
  return files
}

async function at1Workspace(options?: { link?: boolean; cda?: boolean }): Promise<Workspace> {
  return openWorkspace(createMemoryStore(at1Files(options)))
}

function bundle(ws: Workspace, name: string) {
  const found = ws.bundles.find((b) => b.name === name)
  expect(found, `bundle ${name}`).toBeDefined()
  return found!
}

describe('AT-1 (unit): entry-macro bundles first', () => {
  it(
    'AT-1: tnsw has an entry macro; npqs’s macro is linked from tnsw, so it has none; cda has no macro',
    async () => {
      const ws = await at1Workspace()
      const index = buildReferenceIndex(ws)
      expect(hasEntryMacro(bundle(ws, 'tnsw'), index)).toBe(true)
      expect(hasEntryMacro(bundle(ws, 'npqs'), index)).toBe(false)
      expect(hasEntryMacro(bundle(ws, 'cda'), index)).toBe(false)
      expect(orderBundles(ws.bundles, index).map((b: Bundle) => b.name)).toEqual(['tnsw', 'cda', 'npqs'])
    },
    UI,
  )

  it(
    'AT-1: two entry-macro bundles sort by name, ahead of a bundle without one',
    async () => {
      const ws = await at1Workspace({ link: false })
      const index = buildReferenceIndex(ws)
      expect(hasEntryMacro(bundle(ws, 'npqs'), index)).toBe(true)
      expect(hasEntryMacro(bundle(ws, 'tnsw'), index)).toBe(true)
      expect(orderBundles(ws.bundles, index).map((b: Bundle) => b.name)).toEqual(['npqs', 'tnsw', 'cda'])
    },
    UI,
  )

  it(
    'AT-1: orderBundles doesn’t change the array it is given',
    async () => {
      const ws = await at1Workspace()
      const before = ws.bundles.map((b) => b.name)
      orderBundles(ws.bundles, buildReferenceIndex(ws))
      expect(ws.bundles.map((b) => b.name)).toEqual(before)
    },
    UI,
  )
})

describe('AT-1: the workspace screen lists entry-macro bundles first', () => {
  it(
    'AT-1: the [data-bundle] order is tnsw, cda, npqs',
    async () => {
      const store = createMemoryStore(at1Files())
      await renderOpenedApp(store, 'tnsw')
      const order = (): (string | null)[] =>
        [...document.querySelectorAll('[data-bundle]')].map((el) => el.getAttribute('data-bundle'))
      expect(order()).toEqual(['tnsw', 'cda', 'npqs'])
      // Each is a bundle section with its name as the heading.
      for (const el of document.querySelectorAll('[data-bundle]')) {
        expect(el.tagName).toBe('DETAILS')
        expect(el.querySelector('summary')?.textContent).toContain(el.getAttribute('data-bundle'))
      }
      expect(screen.getByRole('heading', { level: 2, name: /^tnsw/ })).toBeInTheDocument()
    },
    UI,
  )
})
