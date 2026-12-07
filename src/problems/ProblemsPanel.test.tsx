import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { Problem } from '@/domain/validation/problem'
import { ProblemsButton } from '@/problems/ProblemsButton'
import { ProblemsPanel } from '@/problems/ProblemsPanel'
import { countLabel } from '@/problems/counts'
import { placeOf } from '@/problems/place'

const problem = (over: Partial<Problem>): Problem => ({
  severity: 'error',
  code: 'edge_missing_node',
  message: 'Edge "e2" ends at node "finish"',
  artifact: { bundle: 'b', kind: 'workflow', id: 'w', version: '' },
  path: 'b/w.json',
  pointer: '/edges/1/target_id',
  source: { repo: 'core', file: 'f', symbol: 's' },
  ...over,
})

const wrap = (ui: React.ReactNode) => <Theme>{ui}</Theme>

describe('countLabel', () => {
  it('reads No problems, an error count, or both counts', () => {
    expect(countLabel({ errors: 0, warnings: 0 })).toBe('No problems')
    expect(countLabel({ errors: 1, warnings: 0 })).toBe('1 error')
    expect(countLabel({ errors: 0, warnings: 3 })).toBe('3 warnings')
    expect(countLabel({ errors: 2, warnings: 1 })).toBe('2 errors, 1 warning')
  })
})

describe('placeOf', () => {
  it('names the node, the edge, the pointer or the whole file', () => {
    expect(placeOf(problem({ nodeId: 'n' }))).toBe('node n')
    expect(placeOf(problem({ edgeId: 'e' }))).toBe('edge e')
    expect(placeOf(problem({}))).toBe('/edges/1/target_id')
    expect(placeOf(problem({ pointer: '' }))).toBe('whole file')
  })
})

describe('ProblemsButton', () => {
  it('reads the count, says whether the problems show, and toggles', async () => {
    const onToggle = vi.fn()
    render(wrap(<ProblemsButton counts={{ errors: 1, warnings: 2 }} expanded onToggle={onToggle} />))
    const button = screen.getByRole('button', { name: '1 error, 2 warnings' })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    await userEvent.setup().click(button)
    expect(onToggle).toHaveBeenCalledOnce()
  })

  it('reads No problems with nothing to show', () => {
    render(wrap(<ProblemsButton counts={{ errors: 0, warnings: 0 }} expanded={false} onToggle={() => undefined} />))
    expect(screen.getByRole('button', { name: 'No problems' })).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('ProblemsPanel', () => {
  it('lists each problem as a button named by its severity, message, file and place', () => {
    render(
      wrap(
        <ProblemsPanel
          problems={[problem({ edgeId: 'e2' }), problem({ severity: 'warning', message: 'Careful', nodeId: 'n1' })]}
          onActivate={() => undefined}
        />,
      ),
    )
    expect(screen.getByRole('region', { name: 'Problems' })).toBeInTheDocument()
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual([
      'Error: Edge "e2" ends at node "finish" — b/w.json, edge e2',
      'Warning: Careful — b/w.json, node n1',
    ])
  })

  it('activates the problem that is clicked', async () => {
    const onActivate = vi.fn()
    const p = problem({ edgeId: 'e2' })
    render(wrap(<ProblemsPanel problems={[p]} onActivate={onActivate} />))
    await userEvent.setup().click(screen.getByRole('button'))
    expect(onActivate).toHaveBeenCalledWith(p)
  })

  it('moves focus to the highlighted problem', () => {
    const first = problem({ edgeId: 'e1', pointer: '/edges/0/id' })
    const second = problem({ edgeId: 'e2' })
    render(wrap(<ProblemsPanel problems={[first, second]} highlight={second} onActivate={() => undefined} />))
    expect(document.activeElement).toBe(screen.getAllByRole('button')[1])
  })

  it('says where a problem is that is not in the open file', () => {
    render(
      wrap(
        <ProblemsPanel problems={[problem({})]} note="That problem is in b/step.json." onActivate={() => undefined} />,
      ),
    )
    expect(screen.getByRole('status')).toHaveTextContent('That problem is in b/step.json.')
  })

  it('says there are no problems, or why the check could not run', () => {
    const { rerender } = render(wrap(<ProblemsPanel problems={[]} onActivate={() => undefined} />))
    expect(screen.getByText('No problems.')).toBeInTheDocument()
    rerender(wrap(<ProblemsPanel problems={[]} failure="boom" onActivate={() => undefined} />))
    expect(screen.getByRole('status')).toHaveTextContent('Checking failed: boom')
  })
})
