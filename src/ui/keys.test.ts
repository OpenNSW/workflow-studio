import { describe, expect, it } from 'vitest'
import { commandKeyAction, isHelpKey, isSearchKey, isTextEntry } from '@/ui/keys'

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

describe('isSearchKey', () => {
  it('is Mod+K anywhere, even in a text field', () => {
    const input = document.createElement('input')
    expect(isSearchKey(key('k', { metaKey: true }), document.body)).toBe(true)
    expect(isSearchKey(key('K', { ctrlKey: true }), input)).toBe(true)
    expect(isSearchKey(key('k', { metaKey: true, shiftKey: true }), document.body)).toBe(false)
    expect(isSearchKey(key('k', { metaKey: true, altKey: true }), document.body)).toBe(false)
    expect(isSearchKey(key('k'), document.body)).toBe(false)
  })

  it('is "/" only outside something the user types into, and without Mod', () => {
    expect(isSearchKey(key('/'), document.body)).toBe(true)
    expect(isSearchKey(key('/'), document.createElement('button'))).toBe(true)
    expect(isSearchKey(key('/'), document.createElement('textarea'))).toBe(false)
    expect(isSearchKey(key('/', { ctrlKey: true }), document.body)).toBe(false)
  })
})

describe('isHelpKey', () => {
  it('is "?" outside a text field', () => {
    expect(isHelpKey(key('?', { shiftKey: true }), document.body)).toBe(true)
  })

  it('leaves "?" to a text field', () => {
    expect(isHelpKey(key('?', { shiftKey: true }), document.createElement('input'))).toBe(false)
    expect(isHelpKey(key('?', { shiftKey: true }), document.createElement('textarea'))).toBe(false)
  })

  it('is not "?" with Ctrl, Meta or Alt, nor another key', () => {
    expect(isHelpKey(key('?', { shiftKey: true, ctrlKey: true }), document.body)).toBe(false)
    expect(isHelpKey(key('?', { shiftKey: true, metaKey: true }), document.body)).toBe(false)
    expect(isHelpKey(key('?', { shiftKey: true, altKey: true }), document.body)).toBe(false)
    expect(isHelpKey(key('/'), document.body)).toBe(false)
  })
})
