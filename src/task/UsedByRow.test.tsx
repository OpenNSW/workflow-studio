import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { usedBy } from '@/domain/drilldown'
import { buildReferenceIndex } from '@/domain/references'
import { UsedByRow } from '@/task/UsedByRow'
import { taskWorkspace } from '@/test/taskWorkspace'

async function setup(onOpen?: () => void) {
  const { workspace } = await taskWorkspace()
  const workflow = { bundle: 'b', kind: 'workflow', id: 'task-wf', version: '' }
  const [reference] = usedBy(buildReferenceIndex(workspace), workflow)
  render(
    <Theme>
      <UsedByRow workspace={workspace} reference={reference} onOpen={onOpen} />
    </Theme>,
  )
}

describe('UsedByRow', () => {
  it('shows the task template and its path', async () => {
    await setup()
    expect(document.body.textContent).toContain('tt')
    expect(document.body.textContent).toContain('b/tt.json')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('opens the task template with origin-free target on the button', async () => {
    const onOpen = vi.fn()
    await setup(onOpen)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open task tt' }))
    expect(onOpen).toHaveBeenCalledWith({ screen: 'task', bundle: 'b', templateId: 'tt', kinds: ['task_template'] })
  })
})
