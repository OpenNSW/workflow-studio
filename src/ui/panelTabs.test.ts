import { describe, expect, it } from 'vitest'
import { parseStudioUrl } from '@/app/studioUrl'
import { PANEL_TAB_IDS } from '@/ui/panelTabs'

describe('PANEL_TAB_IDS', () => {
  it('lists every tab, and the address codec accepts each of them and nothing else', () => {
    for (const id of PANEL_TAB_IDS) {
      const parsed = parseStudioUrl({ search: '', hash: `#/b=b;w=w;tab=${id}` })
      expect(parsed.entries[0].tab).toBe(id)
    }
    expect(parseStudioUrl({ search: '', hash: '#/b=b;w=w;tab=nope' }).entries[0].tab).toBeUndefined()
  })
})
