import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { Chips, EnumBadge, FieldList, Mono, NotSet, PanelObject, type FieldRow } from '@/canvas/inspectorParts'
import { setShowAllFields } from '@/ui/showAllFields'

const STORAGE_KEY = 'workflow-studio.showAllFields'

afterEach(() => {
  vi.restoreAllMocks()
  act(() => setShowAllFields(false))
})

function show(rows: FieldRow[], nested?: FieldRow[]) {
  return render(
    <Theme>
      <PanelObject label="Outer">
        <FieldList rows={rows} />
        {nested && (
          <PanelObject label="Inner">
            <FieldList rows={nested} />
          </PanelObject>
        )}
      </PanelObject>
    </Theme>,
  )
}

const RENDER_CONFIG: FieldRow = {
  label: 'Render config',
  hint: 'render_config_id',
  value: <Mono>npqs-review-docs:render</Mono>,
}

describe('FieldList', () => {
  it('shows the label alone, with the JSON key in its tooltip and read out after it', () => {
    show([RENDER_CONFIG])
    const label = document.querySelector<HTMLElement>('.rt-DataListLabel')!
    expect(label).toHaveAttribute('title', 'Render config · JSON key: render_config_id')
    const key = within(label).getByText('render_config_id')
    expect(key).toHaveClass('sr-only')
    // Nothing else on screen spells the key.
    const visible = [...label.querySelectorAll('span')].filter((s) => !s.classList.contains('sr-only'))
    expect(visible.map((s) => s.firstChild?.textContent)).toEqual(['Render config'])
  })

  it('has no key line for a row without a hint', () => {
    show([{ label: 'Bundle', value: 'tnsw' }])
    const label = document.querySelector<HTMLElement>('.rt-DataListLabel')!
    expect(label).not.toHaveAttribute('title')
    expect(label.querySelector('.sr-only')).toBeNull()
  })

  it('lays rows out by the panel’s width, through its container', () => {
    show([RENDER_CONFIG])
    expect(document.querySelector('.rt-DataListRoot')).toHaveClass('studio-fields')
  })
})

describe('empty optional fields', () => {
  const rows: FieldRow[] = [
    { label: 'Type', hint: 'type', value: <EnumBadge value="REVIEW" /> },
    { label: 'Claimable', hint: 'claimable', value: <NotSet />, unset: true },
  ]

  it('hides them behind "Show all fields", which reveals them and remembers the choice', async () => {
    show(rows)
    const claimable = screen.getByText('Claimable').closest('.rt-DataListItem')
    expect(claimable).not.toBeVisible()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Show all fields (1 empty)' }))
    expect(claimable).toBeVisible()
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('true')
    expect(screen.getByRole('button', { name: 'Hide empty fields' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Hide empty fields' }))
    expect(claimable).not.toBeVisible()
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('false')
  })

  it('starts with them shown when the viewer chose so before', () => {
    window.localStorage.setItem(STORAGE_KEY, 'true')
    show(rows)
    expect(screen.getByText('Claimable').closest('.rt-DataListItem')).toBeVisible()
  })

  it('still toggles when storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    show(rows)
    await userEvent.setup().click(screen.getByRole('button', { name: /^Show all fields/ }))
    expect(screen.getByText('Claimable').closest('.rt-DataListItem')).toBeVisible()
  })

  it('offers no toggle when nothing is hidden', () => {
    show([rows[0]])
    expect(screen.queryByRole('button', { name: /Show all fields/ })).toBeNull()
  })

  it('puts the toggle at the foot of the object whose field is empty, not of the object around it', () => {
    show([rows[0]], [rows[1]])
    const inner = screen.getByRole('region', { name: 'Inner' })
    const outer = screen.getByRole('region', { name: 'Outer' })
    expect(within(inner).getByRole('button', { name: /^Show all fields/ })).toBeInTheDocument()
    expect(within(outer).getAllByRole('button', { name: /^Show all fields/ })).toHaveLength(1)
  })
})

describe('values', () => {
  it('sets identifiers in monospace and enums as badges; prose stays proportional', () => {
    render(
      <Theme>
        <Mono>submission.additional_file_url[*]</Mono>
        <EnumBadge value="REVIEW" />
        <NotSet />
      </Theme>,
    )
    const code = screen.getByText(
      (_, el) => el?.tagName === 'CODE' && el.textContent === 'submission.additional_file_url[*]',
    )
    expect(code).toBeInTheDocument()
    expect(screen.getByText('REVIEW')).toHaveClass('rt-Badge')
    expect(screen.getByText('not set').closest('code')).toBeNull()
  })

  it('breaks a long identifier between its parts, keeping its text whole', () => {
    render(<Mono>submission.additional_file_url[*]</Mono>)
    const code = document.querySelector('code')!
    expect(code.textContent).toBe('submission.additional_file_url[*]')
    expect(code.querySelectorAll('wbr').length).toBeGreaterThan(0)
  })

  it('shows a list as chips, an empty list as none and anything else as written', () => {
    const { rerender } = render(<Chips values={['trader', 'cha']} label="Roles" />)
    const list = screen.getByRole('list', { name: 'Roles' })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['trader', 'cha'])
    rerender(<Chips values={[]} />)
    expect(screen.getByText('none')).toBeInTheDocument()
    rerender(<Chips values="x" />)
    expect(document.querySelector('code')?.textContent).toBe('x')
  })
})
