import { describe, expect, it } from 'vitest'
import { commandKeyAction, isTextEntry } from '@/ui/keys'

const key = (k: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

describe('commandKeyAction', () => {
  it('maps the modifier keys to undo, redo and save, and ignores the rest', () => {
    expect(commandKeyAction(key('z', { metaKey: true }))).toBe('undo')
    expect(commandKeyAction(key('Z', { ctrlKey: true, shiftKey: true }))).toBe('redo')
    expect(commandKeyAction(key('y', { ctrlKey: true }))).toBe('redo')
    expect(commandKeyAction(key('s', { ctrlKey: true }))).toBe('save')
    expect(commandKeyAction(key('s', { ctrlKey: true, shiftKey: true }))).toBeNull()
    expect(commandKeyAction(key('y', { metaKey: true }))).toBeNull()
    expect(commandKeyAction(key('z', { ctrlKey: true, altKey: true }))).toBeNull()
  })
})

describe('isTextEntry', () => {
  it('is true for form controls and editable elements, false for the rest', () => {
    expect(isTextEntry(document.createElement('input'))).toBe(true)
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    expect(isTextEntry(editable)).toBe(true)
    expect(isTextEntry(document.createElement('button'))).toBe(false)
    expect(isTextEntry(window)).toBe(false)
  })
})
