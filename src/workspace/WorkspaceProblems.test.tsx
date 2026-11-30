import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import type { WorkspaceProblemItem, WorkspaceProblemSummary } from '@/domain/workspaceProblems'
import { WorkspaceProblems } from '@/workspace/WorkspaceProblems'

const artifact = (id: string): Artifact => ({
  ref: { bundle: 'b', kind: 'workflow', id, version: '' },
  path: `b/${id}.json`,
  rowPath: `${id}.json`,
  model: null,
  loadError: null,
  warnings: [],
  problems: [],
  source: null,
})

const item = (severity: 'error' | 'warning', id: string, text = 'bad'): WorkspaceProblemItem => ({
  severity,
  bundle: 'b',
  artifact: artifact(id),
  path: `b/${id}.json`,
  text,
})

function show(summary: WorkspaceProblemSummary, onOpen = vi.fn()) {
  render(
    <Theme>
      <WorkspaceProblems summary={summary} onOpen={onOpen} />
    </Theme>,
  )
  return onOpen
}

describe('WorkspaceProblems', () => {
  it('renders nothing when nothing is wrong', () => {
    show({ errors: 0, warnings: 0, items: [] })
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('counts what failed to load, names each file and opens it on a click without repeating the error', async () => {
    const broken = item('error', 'x', 'unexpected end of file')
    const onOpen = show({ errors: 1, warnings: 0, items: [broken] })
    const section = screen.getByRole('region', { name: 'Problems in this workspace' })
    expect(section).toHaveTextContent('1 artifact failed to load')
    expect(section).not.toHaveTextContent('unexpected end of file')
    await userEvent.setup().click(within(section).getByRole('button', { name: 'b/x.json (workflow x)' }))
    expect(onOpen).toHaveBeenCalledWith(broken)
  })

  it('pluralises, counts warnings, and says manifest for a problem with no artifact', () => {
    show({
      errors: 2,
      warnings: 1,
      items: [
        item('error', 'a'),
        { severity: 'error', bundle: 'b', artifact: null, path: 'b/manifest.json', text: 'bad' },
        item('warning', 'c'),
      ],
    })
    expect(screen.getByRole('region')).toHaveTextContent('2 artifacts failed to load · 1 warning')
    expect(screen.getByRole('button', { name: 'b/manifest.json (manifest)' })).toBeInTheDocument()
  })

  it('shows only warnings in amber without a load-failure count', () => {
    show({ errors: 0, warnings: 2, items: [item('warning', 'a'), item('warning', 'b')] })
    expect(screen.getByRole('region')).toHaveTextContent('2 warnings')
    expect(screen.getByRole('region')).not.toHaveTextContent('failed to load')
  })

  it('keeps the first items in view and puts the rest behind a disclosure', () => {
    const items = Array.from({ length: 12 }, (_, i) => item('error', `f${i}`))
    show({ errors: 12, warnings: 0, items })
    expect(screen.getByText('Show 4 more')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { hidden: true })).toHaveLength(12)
  })

  it('names an artifact with no id', () => {
    const noId = item('error', '')
    show({ errors: 1, warnings: 0, items: [noId] })
    expect(screen.getByRole('button', { name: 'b/.json (workflow (no id))' })).toBeInTheDocument()
  })
})
