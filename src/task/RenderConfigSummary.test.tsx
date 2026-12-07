import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact } from '@/domain/workspace'
import { RenderConfigSummary } from '@/task/RenderConfigSummary'
import { taskWorkspace } from '@/test/taskWorkspace'

async function setup(config?: object, id = 'tt:render') {
  const { workspace } = await taskWorkspace((files) => {
    if (config !== undefined) files['b/render.json'] = JSON.stringify(config)
  })
  const renderConfig = findArtifact(workspace, { bundle: 'b', kind: 'generic_template', id }) as Artifact
  render(
    <Theme>
      <RenderConfigSummary workspace={workspace} index={buildReferenceIndex(workspace)} renderConfig={renderConfig} />
    </Theme>,
  )
  return screen.getByRole('region', { name: 'Render config' })
}

describe('RenderConfigSummary', () => {
  it('shows the title and a section with its linked template', async () => {
    const panel = await setup()
    expect(panel.textContent).toContain('Render')
    const section = within(panel).getByRole('listitem', { name: 'main' })
    expect(section.textContent).toContain('FORM')
    expect(section.textContent).toMatch(/resolved\s*·\s*generic_template\s*·\s*b\/form\.json/)
    expect(section.textContent).toContain('no handles')
  })

  it('shows files, visibility, handles and states', async () => {
    const panel = await setup({
      id: 'tt:render',
      files: ['a.b', 'c'],
      sections: {
        s: {
          templateId: 'nope',
          visibleWhen: { states: ['A'], requireDataKey: 'k', requireClaim: 'role:x', extra: 1 },
          handles: [{ command: 'go', label: 'Go', element: 'primary_action', tip: 'x' }, 'odd'],
        },
      },
      states: { A: { actions: [{ command: 'go' }, 4], order: { $ref: '#/layouts/l' } }, B: 7 },
    })
    const text = panel.textContent ?? ''
    expect(text).toContain('a.b')
    expect(text).toContain('not found: template nope in bundle b')
    expect(text).toContain('visible in: ["A"]')
    expect(text).toContain('needs data key')
    expect(text).toContain('needs claim')
    expect(text).toContain('Go')
    expect(text).toContain('primary_action')
    expect(text).toContain('odd')
    expect(text).toContain('actions')
    expect(text).toContain('order {"$ref": "#/layouts/l"}')
    expect(within(panel).getByText('B')).toBeInTheDocument()
  })

  it('shows sections, states and files of the wrong shape as JSON', async () => {
    const panel = await setup({ files: 'x', sections: 'all', states: [1] })
    expect(panel.textContent).toContain('all')
    expect(panel.textContent).toContain('[1]')
  })

  it('shows a section that is not an object, and a visibleWhen or handles of the wrong shape, as JSON', async () => {
    const panel = await setup({ sections: { s: 5, t: { visibleWhen: 'always', handles: 'all' } } })
    expect(within(panel).getByRole('listitem', { name: 's' }).textContent).toContain('5')
    expect(within(panel).getByRole('listitem', { name: 't' }).textContent).toContain('always')
  })

  it('says a generic template that isn’t a render config is not one, and shows it as JSON', async () => {
    const panel = await setup(undefined, 'tt:form')
    expect(panel.textContent).toContain('tt:form is not a render config')
    expect(panel.textContent).toContain('{"type": "object"}')
    expect(within(panel).queryByRole('listitem')).not.toBeInTheDocument()
  })
})

describe('RenderConfigSummary warnings', () => {
  it('shows the warnings of the render config file', async () => {
    const panel = await setup({ id: 'another-id', sections: {} })
    expect(panel.textContent).toContain('another-id')
  })
})

describe('RenderConfigSummary edit', () => {
  async function withEdit(onEdit: (() => void) | undefined, config?: object) {
    const { workspace } = await taskWorkspace((files) => {
      if (config !== undefined) files['b/render.json'] = JSON.stringify(config)
    })
    const renderConfig = findArtifact(workspace, { bundle: 'b', kind: 'generic_template', id: 'tt:render' }) as Artifact
    render(
      <Theme>
        <RenderConfigSummary
          workspace={workspace}
          index={buildReferenceIndex(workspace)}
          renderConfig={renderConfig}
          onEdit={onEdit}
        />
      </Theme>,
    )
    return screen.getByRole('region', { name: 'Render config' })
  }

  it('has an "Edit render config" button that calls onEdit', async () => {
    const onEdit = vi.fn()
    const panel = await withEdit(onEdit)
    await userEvent.setup().click(within(panel).getByRole('button', { name: 'Edit render config' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

  it('has no edit button without onEdit', async () => {
    expect(within(await withEdit(undefined)).queryByRole('button', { name: 'Edit render config' })).toBeNull()
  })
})

describe('RenderConfigSummary layout', () => {
  it('heads the summary with the render config’s title and its id once, with no title row', async () => {
    const panel = await setup()
    expect(within(panel).getByRole('heading', { name: 'Render' })).toBeInTheDocument()
    expect(within(panel).getAllByText('tt:render')).toHaveLength(1)
    expect([...panel.querySelectorAll('.rt-DataListLabel')].map((l) => l.textContent)).not.toContain('title')
  })

  it('heads a section with its title and a projector badge, and offers a labelled "Preview form" on a FORM section', async () => {
    const panel = await setup({
      id: 'tt:render',
      title: 'Render',
      sections: { main: { title: 'Your application', templateId: 'tt:form', projector: 'FORM', dataKey: 'k' } },
    })
    const section = within(panel).getByRole('listitem', { name: 'main' })
    expect(within(section).getByText('Your application')).toHaveAttribute('title', 'Section main')
    expect(within(section).getByText('FORM').closest('.rt-Badge')).not.toBeNull()
    const preview = within(section).getByRole('button', { name: 'Preview form tt:form' })
    expect(preview).toHaveTextContent('Preview form')
    expect(preview.querySelector('svg')).not.toBeNull()
  })

  it('keeps a section’s data key, visibility and buttons in closed details that say what they hold', async () => {
    const panel = await setup({
      id: 'tt:render',
      sections: { s: { dataKey: 'k', visibleWhen: { states: ['A'] }, handles: [{ command: 'go', label: 'Go' }] } },
    })
    const details = within(panel).getByRole('listitem', { name: 's' }).querySelector('details')!
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')).toHaveTextContent('Details · data key · shown when · 1 button')
  })
})
