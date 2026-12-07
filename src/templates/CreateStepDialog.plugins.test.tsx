import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { WorkflowEditSeam } from '@/canvas/useWorkflowEditor'
import type { Artifact } from '@/domain/artifacts/types'
import { prepareChain } from '@/domain/change'
import type { JsonValue } from '@/domain/json/parse'
import type { CatalogueEntry } from '@/domain/plugins/catalogue'
import type { PropertySchema } from '@/domain/plugins/descriptor'
import { gateSave } from '@/domain/saveCheck'
import { createStepSteps } from '@/domain/templates/create'
import { askedProperties, blockingProperties, prefillProperties } from '@/domain/templates/step'
import { findArtifact } from '@/domain/workspace'
import { loadFixture } from '@/test/acceptance/canvasApp'
import { spyStore } from '@/test/acceptance/spyStore'
import { CreateStepDialog } from '@/templates/CreateDialogs'

const TASK_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const NO_PINS = { pins: new Map<string, 'macro' | 'task'>() }

async function workspaceWithLonelyNode() {
  const { store: memory, workspace } = await loadFixture('workspace-npqs', (files) => {
    const wf = JSON.parse(files[TASK_WF]) as { nodes: object[] }
    wf.nodes.push({ id: 'lonely', type: 'TASK', name: 'Lonely one' })
    files[TASK_WF] = JSON.stringify(wf, null, 2) + '\n'
  })
  const workflow = findArtifact(workspace, {
    bundle: 'npqs',
    kind: 'workflow',
    id: 'npqs-visual-sample-draw--review-workflow',
  }) as Artifact
  const nodeIndex =
    workflow.model?.kind === 'workflow' ? workflow.model.value.nodes.findIndex((n) => n.id === 'lonely') : -1
  return { memory, workspace, workflow, nodeIndex }
}

/** A value that satisfies `schema`: the first choice, the smallest list, the required members. */
function sample(schema: PropertySchema): JsonValue {
  if (schema.enum !== undefined) return schema.enum[0]
  switch (schema.type) {
    case 'boolean':
      return true
    case 'number':
    case 'integer':
      return 1
    case 'array':
      return schema.minItems ? [schema.items ? sample(schema.items) : 'x'] : []
    case 'object': {
      const out: { [k: string]: JsonValue } = {}
      for (const { name, schema: member } of schema.properties ?? []) {
        if (schema.required?.includes(name)) out[name] = sample(member)
      }
      return out
    }
    default:
      return 'x'
  }
}

/** The step's properties with each asked property given a sample value. */
function filled(entry: CatalogueEntry, asked: readonly string[]): JsonValue {
  const out = prefillProperties(entry)
  for (const name of asked) {
    const schema = entry.descriptor.properties.properties?.find((p) => p.name === name)?.schema ?? {}
    out[name] = sample(schema)
  }
  return out
}

describe('creating a step for every built-in plugin', () => {
  it('asks for what the plugin requires and the prefill does not give, and then the step passes the save check', async () => {
    const { workspace, workflow, nodeIndex } = await workspaceWithLonelyNode()
    const node = workflow.model?.kind === 'workflow' ? workflow.model.value.nodes[nodeIndex] : undefined
    if (node === undefined) throw new Error('no node')
    expect(workspace.plugins.entries.length).toBeGreaterThanOrEqual(10)
    for (const entry of workspace.plugins.entries) {
      const type = entry.descriptor.taskType
      const asked = askedProperties(entry, node)
      const bare = createStepSteps({
        bundle: 'npqs',
        id: `new-${type.toLowerCase()}`,
        path: `npqs_visual_sample_draw/new-${type}.json`,
        taskType: type,
        outputNamespace: 'ns',
        entry,
      })
      const refused = await prepareChain(workspace, bare).then(
        (parts) => {
          try {
            gateSave(parts, NO_PINS)
            return false
          } catch {
            return true
          }
        },
        () => true,
      )
      // The prefill alone is refused exactly when the dialog asks for something.
      expect(refused, `${type} prefill only, asked ${asked.join(',')}`).toBe(asked.length > 0)

      const properties = filled(entry, asked)
      expect(blockingProperties(entry, properties, node), type).toEqual([])
      const steps = createStepSteps({
        bundle: 'npqs',
        id: `new-${type.toLowerCase()}`,
        path: `npqs_visual_sample_draw/new-${type}.json`,
        taskType: type,
        outputNamespace: 'ns',
        entry,
        properties,
      })
      const parts = await prepareChain(workspace, steps)
      expect(() => gateSave(parts, NO_PINS), `${type} with its asked properties`).not.toThrow()
    }
  })
})

describe('CreateStepDialog asks for the required properties', () => {
  function open(workspace: Awaited<ReturnType<typeof workspaceWithLonelyNode>>) {
    const { store, calls } = spyStore(workspace.memory)
    const release = vi.fn()
    const seam: WorkflowEditSeam = {
      ref: { bundle: 'npqs', kind: 'workflow', id: 'w', version: '' },
      saveStepsWith: () => [],
      lock: () => release,
      commitSaved: vi.fn(),
    }
    const onCreated = vi.fn()
    render(
      <Theme>
        <CreateStepDialog
          workspace={workspace.workspace}
          workflow={workspace.workflow}
          nodeIndex={workspace.nodeIndex}
          seam={seam}
          store={store}
          onWorkspaceChange={() => undefined}
          onCreated={onCreated}
          onClose={() => undefined}
        />
      </Theme>,
    )
    return { calls, onCreated, user: userEvent.setup() }
  }
  const createButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Create' })

  it('keeps Create disabled until a PAYMENT step has its org_id, service_id and amount, then writes them', async () => {
    const { calls, onCreated, user } = open(await workspaceWithLonelyNode())
    await user.type(screen.getByLabelText('Task type'), 'PAYMENT')
    await waitFor(() => expect(screen.getByLabelText('org_id')).toBeInTheDocument())
    expect(createButton()).toBeDisabled()
    // Each value is typed once the dialog shows the previous one, so a redraw can't take the field from under the typing.
    await user.type(screen.getByLabelText('org_id'), 'org-1{Enter}')
    await waitFor(() => expect(screen.getByLabelText('org_id')).toHaveValue('org-1'))
    expect(createButton()).toBeDisabled()
    await user.type(screen.getByLabelText('service_id'), 'pay{Enter}')
    await waitFor(() => expect(screen.getByLabelText('service_id')).toHaveValue('pay'))
    // Nothing maps an amount into this node, so the plugin requires one.
    expect(createButton()).toBeDisabled()
    await user.click(screen.getByLabelText('amount'))
    await user.paste('10')
    await user.tab()
    await waitFor(() => expect(screen.getByLabelText('amount')).toHaveDisplayValue('10'))
    await user.type(screen.getByLabelText('Output namespace'), 'payment')
    await waitFor(() => expect(screen.getByLabelText('Output namespace')).toHaveValue('payment'))
    await waitFor(() => expect(createButton()).toBeEnabled())
    await user.click(createButton())
    // Creating checks the whole chain against the workspace, which takes longer than a field edit when the machine is busy.
    await waitFor(() => expect(calls).toHaveLength(1), { timeout: 5000 })
    const written = calls[0].writes.find((w) => w.path.endsWith('.json') && !w.path.endsWith('manifest.json'))
    const step = JSON.parse(written?.text ?? '{}') as { plugin_properties: Record<string, unknown> }
    expect(step.plugin_properties).toMatchObject({ org_id: 'org-1', service_id: 'pay', amount: 10 })
    await waitFor(() => expect(onCreated).toHaveBeenCalled(), { timeout: 5000 })
  }, 20_000)

  it('asks for nothing a plugin’s prefill gives, and shows no properties for a task type with no descriptor', async () => {
    const { user } = open(await workspaceWithLonelyNode())
    await user.type(screen.getByLabelText('Task type'), 'AUTH_API_CALL')
    expect(screen.queryByText('Required properties')).toBeNull()
    await user.clear(screen.getByLabelText('Task type'))
    await user.type(screen.getByLabelText('Task type'), 'UNHEARD_OF')
    expect(screen.queryByText('Required properties')).toBeNull()
    expect(createButton()).toBeEnabled()
  })

  it('asks again for the other plugin’s properties when the task type changes', async () => {
    const { user } = open(await workspaceWithLonelyNode())
    await user.type(screen.getByLabelText('Task type'), 'VALUE_WRITER')
    expect(await screen.findByLabelText('writes')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Task type'))
    await user.type(screen.getByLabelText('Task type'), 'NOTIFICATION')
    await waitFor(() => expect(screen.queryByLabelText('writes')).toBeNull())
    expect(screen.getByLabelText('channel')).toBeInTheDocument()
  })
})
