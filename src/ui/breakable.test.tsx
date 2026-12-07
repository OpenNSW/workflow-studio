import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { breakable } from '@/ui/breakable'

const shown = (text: string) => render(<span>{breakable(text)}</span>).container.firstElementChild!

describe('breakable', () => {
  it('puts a break opportunity after each separator and keeps the text', () => {
    const el = shown('tnsw/npqs/render.json')
    expect(el.textContent).toBe('tnsw/npqs/render.json')
    expect(el.innerHTML).toBe('tnsw/<wbr>npqs/<wbr>render.<wbr>json')
  })

  it('breaks after : too, but not inside a name such as reference_number or an index such as [*]', () => {
    expect(shown('a_b-c:d[*]').innerHTML).toBe('a_b-c:<wbr>d[*]')
  })

  it('leaves text with no separator, or only a trailing one, as it is', () => {
    expect(shown('REVIEW').innerHTML).toBe('REVIEW')
    expect(shown('').innerHTML).toBe('')
    expect(shown('end.').innerHTML).toBe('end.')
  })
})
