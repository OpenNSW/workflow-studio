import { describe, expect, it } from 'vitest'
import { keyLabel, SHORTCUT_GROUPS } from '@/ui/shortcuts'

describe('keyLabel', () => {
  it('shows Mod as ⌘ and Alt as ⌥ on a Mac', () => {
    expect(keyLabel('Mod', true)).toBe('⌘')
    expect(keyLabel('Alt', true)).toBe('⌥')
  })

  it('shows Mod as Ctrl and Alt as Alt elsewhere', () => {
    expect(keyLabel('Mod', false)).toBe('Ctrl')
    expect(keyLabel('Alt', false)).toBe('Alt')
  })

  it('leaves other keys as they are', () => {
    expect(keyLabel('F', true)).toBe('F')
  })
})

describe('SHORTCUT_GROUPS', () => {
  it('names each shortcut once, with at least one key', () => {
    const all = SHORTCUT_GROUPS.flatMap((g) => g.shortcuts)
    expect(new Set(all.map((s) => s.does)).size).toBe(all.length)
    for (const s of all) expect(s.keys.length).toBeGreaterThan(0)
  })
})
