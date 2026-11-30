// Acceptance tests for #5 (edit workflows), ui layer: creating a workflow from the workspace screen. The app runs over a
// memory store wrapped by spyStore, which records every applyChange; only the StudioClient is faked.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { parseEditorMeta } from '@/domain/editorMeta'
import {
  drawnEdges,
  drawnNodes,
  findCanvas,
  inspector,
  loadFixture,
  renderOpenedApp,
  textOf,
  waitForNodes,
} from '@/test/acceptance/canvasApp'
import { MANIFEST } from '@/test/acceptance/fixtureFiles'
import { spyStore } from '@/test/acceptance/spyStore'
import { turnOnEdit } from '@/test/acceptance/editMode'
import { writtenPaths, writtenText } from '@/test/acceptance/editorApp'

const NEW_WF = 'npqs/npqs-new-flow/workflow.json'
const NEW_LAYOUT = 'npqs/npqs-new-flow/.layout/workflow.layout'

describe('AT-6: create a workflow', () => {
  it('AT-6: npqs-new-flow, level task, default path: one change with the workflow, its layout and its row', async () => {
    const { store: inner, files } = await loadFixture('workspace-npqs')
    const { store, calls } = spyStore(inner)
    const { user } = await renderOpenedApp(store, 'npqs')

    turnOnEdit()
    await user.click(await screen.findByRole('button', { name: 'New workflow' }))
    const dialog = await screen.findByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('Bundle'), 'npqs')
    await user.type(within(dialog).getByLabelText('Workflow id'), 'npqs-new-flow')
    await user.click(within(dialog).getByRole('radio', { name: 'Task' }))
    expect(within(dialog).getByLabelText<HTMLInputElement>('Path').value).toBe('npqs-new-flow/workflow.json')
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))

    await waitFor(() => expect(calls).toHaveLength(1))
    expect(writtenPaths(calls[0])).toEqual([MANIFEST, NEW_LAYOUT, NEW_WF].sort())

    const wf = JSON.parse(writtenText(calls[0], NEW_WF)) as Record<string, unknown>
    expect(wf.id).toBe('npqs-new-flow')
    expect(wf.nodes).toEqual([
      { id: 'start', type: 'START' },
      { id: 'end', type: 'END' },
    ])
    expect(wf.edges).toEqual([{ id: 'e1', source_id: 'start', target_id: 'end' }])

    const layout = parseEditorMeta(writtenText(calls[0], NEW_LAYOUT))
    expect(layout?.level).toBe('task')
    expect([...layout!.nodes.keys()].sort()).toEqual(['end', 'start'])

    const before = JSON.parse(files[MANIFEST]) as { artifacts: unknown[] }
    expect(before.artifacts).toHaveLength(9)
    const manifestText = writtenText(calls[0], MANIFEST)
    const after = JSON.parse(manifestText) as { artifacts: unknown[] }
    expect(after.artifacts).toEqual([
      ...before.artifacts,
      { id: 'npqs-new-flow', kind: 'workflow', version: '', path: 'npqs-new-flow/workflow.json' },
    ])
    // The 9 existing rows are byte-identical: the old text, up to its last row, starts the new text.
    const lastRowEnd = files[MANIFEST].lastIndexOf('}', files[MANIFEST].lastIndexOf(']'))
    expect(manifestText.slice(0, lastRowEnd + 1)).toBe(files[MANIFEST].slice(0, lastRowEnd + 1))

    const canvas = await findCanvas()
    await waitForNodes(canvas, 'START start')
    expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).toEqual(['START start', 'END end'])
    expect(drawnEdges(canvas).map((e) => e.getAttribute('aria-label'))).toEqual(['edge e1'])
    await waitFor(() => expect(textOf(inspector())).toMatch(/level\W*task(?: workflow)?\W*\(?pinned\)?/i))
    expect(textOf(inspector())).toContain(NEW_WF)
  }, 30_000)
})
