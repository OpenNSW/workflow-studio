import { describe, expect, it } from 'vitest'
import { backTo, openView, type StudioView } from '@/workspace/viewStack'

const workspace: StudioView = { screen: 'workspace' }
const workflow: StudioView = { screen: 'workflow', ref: { bundle: 'b', kind: 'workflow', id: 'w', version: '' } }

describe('viewStack', () => {
  it('opens a view on top without changing the stack it was given', () => {
    const stack = [workspace]
    expect(openView(stack, workflow)).toEqual([workspace, workflow])
    expect(stack).toEqual([workspace])
  })

  it('goes back to the view at a depth, keeping it', () => {
    expect(backTo([workspace, workflow, workflow], 1)).toEqual([workspace, workflow])
    expect(backTo([workspace, workflow], 0)).toEqual([workspace])
  })

  it('keeps the first view for a depth below zero and the whole stack for one past the end', () => {
    expect(backTo([workspace, workflow], -3)).toEqual([workspace])
    expect(backTo([workspace, workflow], 9)).toEqual([workspace, workflow])
    expect(backTo([], 0)).toEqual([])
  })
})
