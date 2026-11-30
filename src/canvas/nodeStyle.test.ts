import { describe, expect, it } from 'vitest'
import { NODE_KIND_STYLE, nodePalette } from '@/canvas/nodeStyle'

describe('nodePalette', () => {
  it('tints START green and END gray, with the stroke at step 8', () => {
    expect(nodePalette(NODE_KIND_STYLE.START)).toMatchObject({ fill: 'var(--green-3)', stroke: 'var(--green-8)' })
    expect(nodePalette(NODE_KIND_STYLE.END)).toMatchObject({ fill: 'var(--gray-3)', stroke: 'var(--gray-8)' })
  })

  it('writes a tinted node’s text from step 12 of its own scale and its caption from step 11', () => {
    const palette = nodePalette(NODE_KIND_STYLE.TASK)
    expect(palette.fill).toBe('var(--indigo-3)')
    expect(palette.text).toBe('var(--indigo-12)')
    expect(palette.muted).toBe('var(--indigo-11)')
  })
})
