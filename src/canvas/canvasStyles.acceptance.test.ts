// Acceptance tests for #21b, unit layer: canvas colours (F20, F23). No fixture.
import { describe, expect, it } from 'vitest'
import { EDGE_COLOR } from '@/canvas/canvasModel'
import { NODE_KIND_STYLE, nodePalette } from '@/canvas/nodeStyle'

describe('F20 (unit): the edge colour is a token', () => {
  it('F20: EDGE_COLOR is a CSS variable, not a hex colour', () => {
    expect(EDGE_COLOR).not.toContain('#')
    expect(EDGE_COLOR).toBe('var(--gray-9)')
  })
})

describe('F23 (unit): START and END are tinted, not solid', () => {
  it('F23: START is --green-3 with a --green-8 stroke; END is --gray-3 with a --gray-8 stroke', () => {
    expect(NODE_KIND_STYLE.START.solid).toBe(false)
    expect(NODE_KIND_STYLE.END.solid).toBe(false)
    const start = nodePalette(NODE_KIND_STYLE.START)
    expect(start.fill).toBe('var(--green-3)')
    expect(start.stroke).toBe('var(--green-8)')
    const end = nodePalette(NODE_KIND_STYLE.END)
    expect(end.fill).toBe('var(--gray-3)')
    expect(end.stroke).toBe('var(--gray-8)')
  })

  it('F23: no palette is the solid gray one (fill --gray-12)', () => {
    for (const [kind, style] of Object.entries(NODE_KIND_STYLE))
      expect(nodePalette(style).fill, kind).not.toBe('var(--gray-12)')
  })
})
