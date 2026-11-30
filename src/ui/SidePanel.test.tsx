import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import {
  PANEL_DEFAULT_WIDTH,
  PANEL_MAX_SHARE,
  PANEL_MIN_WIDTH,
  SidePanel,
  panelWidth,
  type PanelTab,
  type PanelTabId,
} from '@/ui/SidePanel'

afterEach(() => {
  vi.restoreAllMocks()
})

const tab = (id: PanelTabId, label: string, count?: number): PanelTab => ({
  id,
  label,
  count,
  content: <p>{`${label} content`}</p>,
})

function Panel({ tabs, initial = tabs[0]?.id ?? 'selection' }: { tabs: PanelTab[]; initial?: PanelTabId }) {
  const [active, setActive] = useState<PanelTabId>(initial)
  return (
    <Theme>
      <SidePanel tabs={tabs} active={active} onActiveChange={setActive} />
    </Theme>
  )
}

describe('panelWidth', () => {
  it('uses the default, then clamps to the minimum and to a share of the container', () => {
    expect(panelWidth(null, 2000)).toBe(PANEL_DEFAULT_WIDTH)
    expect(panelWidth(50, 2000)).toBe(PANEL_MIN_WIDTH)
    expect(panelWidth(5000, 2000)).toBe(Math.floor(2000 * PANEL_MAX_SHARE))
  })

  it('lets the minimum win in a container too narrow for it', () => {
    expect(panelWidth(null, 400)).toBe(PANEL_MIN_WIDTH)
    expect(panelWidth(1000, 0)).toBe(PANEL_MIN_WIDTH)
  })
})

describe('SidePanel tabs', () => {
  const three = [tab('task', 'Task'), tab('selection', 'Selection'), tab('add', 'Add')]

  it('shows the active tab’s content only, and switches on a click', async () => {
    render(<Panel tabs={three} />)
    expect(screen.getByText('Task content')).toBeInTheDocument()
    expect(screen.queryByText('Selection content')).toBeNull()
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Selection' }))
    expect(screen.getByText('Selection content')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Selection' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      screen.getByRole('tab', { name: 'Selection' }).id,
    )
  })

  it('moves between tabs with the arrow keys, wrapping, and with Home and End', async () => {
    const user = userEvent.setup()
    render(<Panel tabs={three} />)
    screen.getByRole('tab', { name: 'Task' }).focus()
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'Add' })).toHaveFocus()
    expect(screen.getByText('Add content')).toBeInTheDocument()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Task' })).toHaveFocus()
    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { name: 'Add' })).toHaveFocus()
    await user.keyboard('{Home}')
    expect(screen.getByRole('tab', { name: 'Task' })).toHaveFocus()
    await user.keyboard('x')
    expect(screen.getByRole('tab', { name: 'Task' })).toHaveAttribute('aria-selected', 'true')
  })

  it('gives only the selected tab a place in the tab order', () => {
    render(<Panel tabs={three} initial="selection" />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '0', '-1'])
  })

  it('shows a count beside a tab that has one, and none for zero', () => {
    render(<Panel tabs={[tab('selection', 'Selection'), tab('problems', 'Problems', 3), tab('add', 'Add', 0)]} />)
    expect(within(screen.getByRole('tab', { name: /Problems/ })).getByText('3')).toBeInTheDocument()
    expect(within(screen.getByRole('tab', { name: /Add/ })).queryByText('0')).toBeNull()
  })

  it('names a lone Task tab, shows a lone Selection tab without a tab list, and nothing for no tabs', () => {
    const alone = render(<Panel tabs={[tab('task', 'Task')]} />)
    expect(screen.getByRole('tab', { name: 'Task' })).toBeInTheDocument()
    alone.unmount()
    const selection = render(<Panel tabs={[tab('selection', 'Selection')]} />)
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByText('Selection content')).toBeInTheDocument()
    selection.unmount()
    const none = render(<Panel tabs={[]} />)
    expect(none.container.textContent).toBe('')
    expect(screen.queryByRole('separator')).toBeNull()
  })

  it('is inert while asked to be', () => {
    render(
      <Theme>
        <SidePanel tabs={three} active="task" onActiveChange={() => {}} inert />
      </Theme>,
    )
    expect(screen.getByRole('tab', { name: 'Task' }).closest('[inert]')).not.toBeNull()
  })
})

describe('SidePanel width', () => {
  const two = [tab('task', 'Task'), tab('selection', 'Selection')]
  const width = () => Number(screen.getByRole('separator', { name: 'Resize panel' }).getAttribute('aria-valuenow'))

  it('reports its limits on the separator', () => {
    render(<Panel tabs={two} />)
    const separator = screen.getByRole('separator', { name: 'Resize panel' })
    expect(separator).toHaveAttribute('aria-valuemin', String(PANEL_MIN_WIDTH))
    expect(Number(separator.getAttribute('aria-valuemax'))).toBeGreaterThanOrEqual(PANEL_MIN_WIDTH)
  })

  it('ignores keys other than the arrows', async () => {
    render(<Panel tabs={two} />)
    screen.getByRole('separator', { name: 'Resize panel' }).focus()
    const before = width()
    await userEvent.setup().keyboard('a{ArrowUp}')
    expect(width()).toBe(before)
  })

  it('is resized by dragging the separator, within the limits, and keeps the width', () => {
    render(<Panel tabs={two} />)
    const separator = screen.getByRole('separator', { name: 'Resize panel' })
    const panel = separator.parentElement as HTMLElement
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1024, 768))
    fireEvent.pointerDown(separator, { clientX: 600 })
    fireEvent.pointerMove(window, { clientX: 1024 - 350 })
    expect(width()).toBe(350)
    fireEvent.pointerMove(window, { clientX: 1024 - 10 })
    expect(width()).toBe(PANEL_MIN_WIDTH)
    fireEvent.pointerUp(separator)
    expect(window.localStorage.getItem('workflow-studio.panelWidth')).toBe(String(PANEL_MIN_WIDTH))
    fireEvent.pointerMove(window, { clientX: 200 })
    expect(width()).toBe(PANEL_MIN_WIDTH)
  })

  it('keeps the width when the pointer is released away from the separator, or the drag is cancelled', () => {
    render(<Panel tabs={two} />)
    const separator = screen.getByRole('separator', { name: 'Resize panel' })
    const panel = separator.parentElement as HTMLElement
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1024, 768))
    fireEvent.pointerDown(separator)
    fireEvent.pointerMove(window, { clientX: 1024 - 360 })
    fireEvent.pointerUp(window)
    expect(window.localStorage.getItem('workflow-studio.panelWidth')).toBe('360')
    fireEvent.pointerDown(separator)
    fireEvent.pointerMove(window, { clientX: 1024 - 340 })
    fireEvent.pointerCancel(window)
    expect(window.localStorage.getItem('workflow-studio.panelWidth')).toBe('340')
  })

  it('works when browser storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    render(<Panel tabs={two} />)
    expect(width()).toBe(PANEL_DEFAULT_WIDTH)
    screen.getByRole('separator', { name: 'Resize panel' }).focus()
    await userEvent.setup().keyboard('{ArrowLeft}')
    expect(width()).toBe(PANEL_DEFAULT_WIDTH + 16)
  })
})
