import { describe, expect, it } from 'vitest'
import { NODE_KIND_STYLE, nodePalette } from '@/canvas/nodeStyle'

describe('nodePalette', () => {
  it('writes a solid gray node’s text with the scale’s opposite end, so it reads in light and dark', () => {
    const palette = nodePalette(NODE_KIND_STYLE.END)
    expect(palette.fill).toBe('var(--gray-12)')
    expect(palette.text).toBe('var(--gray-1)')
    expect(palette.muted).toBe('var(--gray-4)')
  })

  it('writes the text of every other solid node white on the scale’s step 9', () => {
    const palette = nodePalette(NODE_KIND_STYLE.START)
    expect(palette.fill).toBe('var(--green-9)')
    expect(palette.text).toBe('white')
  })

  it('never pairs a solid fill with text from the same end of its scale', () => {
    for (const style of Object.values(NODE_KIND_STYLE)) {
      const { fill, text } = nodePalette(style)
      if (style.solid) expect(text === fill).toBe(false)
      if (style.solid && style.color === 'gray') expect(fill).toBe('var(--gray-12)')
    }
  })

  it('writes a tinted node’s text from step 12 of its own scale', () => {
    const palette = nodePalette(NODE_KIND_STYLE.TASK)
    expect(palette.fill).toBe('var(--indigo-3)')
    expect(palette.text).toBe('var(--indigo-12)')
  })
})
