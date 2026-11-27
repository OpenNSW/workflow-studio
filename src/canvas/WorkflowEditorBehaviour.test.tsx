import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { parseEditorMeta, serializeEditorMeta } from '@/domain/editorMeta'
import { nodeSize } from '@/canvas/graph/layout'
import { centreOf, node, inspector } from '@/test/acceptance/canvasApp'
import {
  commitField,
  field,
  findField,
  openEditable,
  pressSave,
  selectNode,
  toolbarButton,
  writtenText,
} from '@/test/acceptance/editorApp'

const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const UI = 30_000

describe('WorkflowEditor behaviour', () => {
  it(
    'moves a node clear of its neighbours when an Alt+arrow run ends, before the layout is saved',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      const review = centreOf(node(canvas, 'TASK review_application'))
      node(canvas, 'END end').focus()
      for (let i = 0; i < 40 && centreOf(node(canvas, 'END end')).x > review.x + 40; i++) {
        await user.keyboard('{Alt>}{Shift>}{ArrowLeft}{/Shift}{/Alt}')
      }
      await waitFor(() => expect(centreOf(node(canvas, 'END end')).x).toBeLessThanOrEqual(review.x + 40))
      await pressSave(user)
      await waitFor(() => expect(calls).toHaveLength(1))
      const layout = parseEditorMeta(writtenText(calls[0], LAYOUT))!
      const end = layout.nodes.get('end')!
      const at = layout.nodes.get('review_application')!
      const [a, b] = [nodeSize('END'), nodeSize('TASK')]
      const apart =
        Math.abs(end.x - at.x) * 2 >= a.width + b.width + 24 || Math.abs(end.y - at.y) * 2 >= a.height + b.height + 24
      expect(apart).toBe(true)
    },
    UI,
  )

  it(
    'enables Save for a field with a draft, and the click commits the draft and saves it',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      await selectNode(user, canvas, 'TASK review_application')
      expect(toolbarButton('Save')).toBeDisabled()
      await user.type(await findField('Node name'), 'Reviewer')
      await waitFor(() => expect(toolbarButton('Save')).toBeEnabled())
      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(1))
      const saved = JSON.parse(writtenText(calls[0], 'npqs/npqs_visual_sample_draw/workflow.json')) as {
        nodes: { id: string; name?: string }[]
      }
      expect(saved.nodes.find((n) => n.id === 'review_application')?.name).toBe('Reviewer')
    },
    UI,
  )

  it(
    'says what was refused when Ctrl+S meets a draft that is refused, and saves nothing',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      await commitField(user, 'Workflow name', 'Edited')
      await selectNode(user, canvas, 'TASK review_application')
      await user.clear(await findField('Node id'))
      await pressSave(user)
      const alert = await screen.findByText(/Not saved: .*empty/)
      expect(alert).toBeInTheDocument()
      expect(calls).toHaveLength(0)
      expect(field('Node id')).toHaveAttribute('aria-invalid', 'true')
      expect(within(inspector()).getByLabelText('Node id')).toBeInTheDocument()
    },
    UI,
  )

  it(
    'does not record a move when an Alt+arrow run ends by an undo',
    async () => {
      const { user, canvas } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw', {
        edit: (files) => {
          // The stored layout already has END on top of review_application.
          files[LAYOUT] = serializeEditorMeta(
            {
              nodes: new Map([
                ['start', { x: 0, y: 0 }],
                ['review_application', { x: 300, y: 0 }],
                ['end', { x: 300, y: 10 }],
              ]),
            },
            ['start', 'review_application', 'end'],
          )
        },
      })
      node(canvas, 'END end').focus()
      await user.keyboard('{Alt>}{ArrowDown}{/Alt}')
      await waitFor(() => expect(toolbarButton('Undo')).toBeEnabled())
      await user.keyboard('{Control>}z{/Control}')
      await selectNode(user, canvas, 'START start')
      expect(toolbarButton('Undo')).toBeDisabled()
      expect(toolbarButton('Redo')).toBeEnabled()
    },
    UI,
  )
})
