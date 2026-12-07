// Fixture: test/fixtures/acceptance/workspace-tnsw-macros (see SOURCES.md there), opened through the app over a memory
// store; only the StudioClient is faked. The broken-target case adds a workflow row and file to the store first.
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { findArtifact } from '@/domain/workspace'
import {
  breadcrumb,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
} from '@/test/acceptance/canvasApp'
import { crumbButton, trail, trailPattern } from '@/test/acceptance/drilldownApp'

const BROKEN_PATH = 'customs/cdn_branch_workflow.json'

describe('AT-10: SAME_TEMPLATE split opens its workflow; DIFFERENT_TEMPLATES says why it can’t', () => {
  it('AT-10: customs_4_create_cdn shows a not-found workflow link; trade_4_trigger_flows says run time and offers no open', async () => {
    const { store } = await loadFixture('workspace-tnsw-macros')
    const { user } = await renderOpenedApp(store, 'tnsw')
    let canvas = await openWorkflow(user, 'sltb-blendsheet-approval')
    await waitForNodes(canvas, 'SPLIT_TASK customs_4_create_cdn')
    await user.click(node(canvas, 'SPLIT_TASK customs_4_create_cdn'))
    let panel = inspector()
    await waitFor(() => expect(textOf(panel)).toContain('[Customs 4.0] Create CDNs'))
    let text = textOf(panel)
    expect(text).toMatch(/task_template_id\W[^]*customs-cdn-branch-flow/)
    expect(text).toMatch(/not found\W+workflow\W+customs-cdn-branch-flow\b/i)
    expect(within(panel).queryByRole('button', { name: /^open/i })).toBeNull()
    // Enter on the selected node opens nothing.
    node(canvas, 'SPLIT_TASK customs_4_create_cdn').focus()
    await user.keyboard('{Enter}')
    expect(trail()).toMatch(trailPattern(['tnsw', 'sltb-blendsheet-approval']))

    await user.click(crumbButton('tnsw'))
    canvas = await openWorkflow(user, 'trade-export')
    await waitForNodes(canvas, 'SPLIT_TASK trade_4_trigger_flows')
    await user.click(node(canvas, 'SPLIT_TASK trade_4_trigger_flows'))
    panel = inspector()
    await waitFor(() => expect(textOf(panel)).toContain('Trigger Agency Flows'))
    text = textOf(panel)
    expect(text).toMatch(/workflows[^]*known only at run time/i)
    expect(text).not.toMatch(/not found/i)
    expect(text).not.toContain('"mode"')
    expect(within(panel).queryByRole('button', { name: /^open/i })).toBeNull()
    await user.dblClick(node(canvas, 'SPLIT_TASK trade_4_trigger_flows'))
    expect(trail()).toMatch(trailPattern(['tnsw', 'trade-export']))
  }, 20_000)
})

describe('Decision: a broken SAME_TEMPLATE target opens #2’s load-error view', () => {
  it('Decision: customs-cdn-branch-flow that fails to load is shown broken, and double-click opens its load error', async () => {
    const { store, workspace } = await loadFixture('workspace-tnsw-macros', (files) => {
      const manifest = JSON.parse(files['tnsw/manifest.json']) as { artifacts: Record<string, string>[] }
      manifest.artifacts.push({ id: 'customs-cdn-branch-flow', kind: 'workflow', version: '', path: BROKEN_PATH })
      files['tnsw/manifest.json'] = JSON.stringify(manifest, null, 2) + '\n'
      files[`tnsw/${BROKEN_PATH}`] = '{\n  "id": "customs-cdn-branch-flow",\n  "nodes": [\n'
    })
    const broken = findArtifact(workspace, { bundle: 'tnsw', kind: 'workflow', id: 'customs-cdn-branch-flow' })
    expect(broken?.loadError).toBeTruthy()

    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'sltb-blendsheet-approval')
    await waitForNodes(canvas, 'SPLIT_TASK customs_4_create_cdn')
    await user.click(node(canvas, 'SPLIT_TASK customs_4_create_cdn'))
    const panel = inspector()
    await waitFor(() => expect(textOf(panel)).toMatch(/customs-cdn-branch-flow\b[^]*failed to load/i))
    expect(textOf(panel)).not.toMatch(/not found/i)

    await user.dblClick(node(canvas, 'SPLIT_TASK customs_4_create_cdn'))
    const alert = await screen.findByRole('alert', {}, { timeout: 3000 })
    expect(textOf(alert)).toContain(broken!.loadError!.message)
    expect(textOf(document.body)).toContain(`tnsw/${BROKEN_PATH}`)
    expect(screen.queryByRole('region', { name: 'Workflow canvas' })).not.toBeInTheDocument()
    expect(textOf(breadcrumb())).toMatch(
      trailPattern(['tnsw', 'sltb-blendsheet-approval', 'customs_4_create_cdn', 'customs-cdn-branch-flow']),
    )
    await user.click(crumbButton('sltb-blendsheet-approval'))
    await waitForNodes(
      await screen.findByRole('region', { name: 'Workflow canvas' }),
      'SPLIT_TASK customs_4_create_cdn',
    )
  }, 20_000)
})
