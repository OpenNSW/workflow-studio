import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { ShellContent, ShellHost } from '@/canvas/CanvasShell'
import type { PanelTab } from '@/ui/SidePanel'

const task: PanelTab = { id: 'task', label: 'Task', content: <button type="button">Edit</button> }

function View({ loaded }: { loaded: boolean }) {
  const [tab, setTab] = useState<'task' | 'selection'>('task')
  return (
    <Theme>
      <ShellHost loading={<p>Loading</p>} tabs={[task]} tab={tab} onTabChange={(t) => setTab(t as 'task')}>
        {loaded && (
          <ShellContent
            parts={{
              canvas: <p>Canvas</p>,
              tabs: [task, { id: 'selection', label: 'Selection', content: <p>Fields</p> }],
              toolbar: <p>Toolbar</p>,
            }}
          />
        )}
      </ShellHost>
    </Theme>
  )
}

describe('ShellHost', () => {
  it('shows the loading canvas and the given tabs, then the view’s canvas, toolbar and tabs', () => {
    const { rerender } = render(<View loaded={false} />)
    expect(screen.getByText('Loading')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Selection' })).toBeNull()
    rerender(<View loaded />)
    expect(screen.getByText('Canvas')).toBeInTheDocument()
    expect(screen.getByText('Toolbar')).toBeInTheDocument()
    expect(screen.queryByText('Loading')).toBeNull()
    expect(screen.getByRole('tab', { name: 'Selection' })).toBeInTheDocument()
  })

  it('keeps the panel’s buttons mounted when the view has loaded', () => {
    const { rerender } = render(<View loaded={false} />)
    const before = screen.getByRole('button', { name: 'Edit' })
    rerender(<View loaded />)
    expect(screen.getByRole('button', { name: 'Edit' })).toBe(before)
  })

  it('goes back to the loading canvas when the view goes away', async () => {
    const { rerender } = render(<View loaded />)
    expect(screen.getByText('Canvas')).toBeInTheDocument()
    rerender(<View loaded={false} />)
    expect(await screen.findByText('Loading')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Edit' }))
  })
})
