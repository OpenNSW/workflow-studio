// Acceptance tests for #5 (edit workflows), unit layer: the editing keys. No fixture.
import { describe, expect, it } from 'vitest'
import { commandKeyAction, editKeyAction, isTextEntry } from '@/canvas/graph/editKeys'

const key = (k: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

describe('AT-D3: editKeyAction, commandKeyAction and isTextEntry', () => {
  it('AT-D3: Alt+arrow moves 10 px, Alt+Shift+arrow 50 px; plain arrows and Ctrl/Meta+Alt+arrow are not moves', () => {
    expect(editKeyAction(key('ArrowRight', { altKey: true }))).toEqual({ kind: 'move', dx: 10, dy: 0 })
    expect(editKeyAction(key('ArrowLeft', { altKey: true }))).toEqual({ kind: 'move', dx: -10, dy: 0 })
    expect(editKeyAction(key('ArrowDown', { altKey: true }))).toEqual({ kind: 'move', dx: 0, dy: 10 })
    expect(editKeyAction(key('ArrowUp', { altKey: true }))).toEqual({ kind: 'move', dx: 0, dy: -10 })
    expect(editKeyAction(key('ArrowUp', { altKey: true, shiftKey: true }))).toEqual({ kind: 'move', dx: 0, dy: -50 })
    expect(editKeyAction(key('ArrowRight', { altKey: true, shiftKey: true }))).toEqual({ kind: 'move', dx: 50, dy: 0 })
    for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) {
      expect(editKeyAction(key(k)), k).toBeNull()
      expect(editKeyAction(key(k, { shiftKey: true })), `Shift+${k}`).toBeNull()
      expect(editKeyAction(key(k, { altKey: true, ctrlKey: true })), `Ctrl+Alt+${k}`).toBeNull()
      expect(editKeyAction(key(k, { altKey: true, metaKey: true })), `Meta+Alt+${k}`).toBeNull()
    }
  })

  it('AT-D3: Delete and Backspace without modifiers delete; with a modifier they don’t', () => {
    expect(editKeyAction(key('Delete'))).toEqual({ kind: 'delete' })
    expect(editKeyAction(key('Backspace'))).toEqual({ kind: 'delete' })
    expect(editKeyAction(key('Delete', { ctrlKey: true }))).toBeNull()
    expect(editKeyAction(key('Backspace', { metaKey: true }))).toBeNull()
    expect(editKeyAction(key('Delete', { altKey: true }))).toBeNull()
    expect(editKeyAction(key('Delete', { shiftKey: true }))).toBeNull()
    expect(editKeyAction(key('x'))).toBeNull()
  })

  it('AT-D3: Mod+Z undoes; Shift+Mod+Z and Ctrl+Y redo; Mod+S saves; Alt held is none', () => {
    expect(commandKeyAction(key('z', { ctrlKey: true }))).toBe('undo')
    expect(commandKeyAction(key('z', { metaKey: true }))).toBe('undo')
    expect(commandKeyAction(key('z', { ctrlKey: true, shiftKey: true }))).toBe('redo')
    expect(commandKeyAction(key('Z', { ctrlKey: true, shiftKey: true }))).toBe('redo')
    expect(commandKeyAction(key('Z', { metaKey: true, shiftKey: true }))).toBe('redo')
    expect(commandKeyAction(key('y', { ctrlKey: true }))).toBe('redo')
    expect(commandKeyAction(key('s', { ctrlKey: true }))).toBe('save')
    expect(commandKeyAction(key('s', { metaKey: true }))).toBe('save')
    expect(commandKeyAction(key('z', { ctrlKey: true, altKey: true }))).toBeNull()
    expect(commandKeyAction(key('s', { metaKey: true, altKey: true }))).toBeNull()
    expect(commandKeyAction(key('z'))).toBeNull()
    expect(commandKeyAction(key('s'))).toBeNull()
    expect(commandKeyAction(key('x', { ctrlKey: true }))).toBeNull()
  })

  it('AT-D3: isTextEntry is true for inputs, textareas, selects and contenteditable elements only', () => {
    const editable = document.createElement('div')
    editable.contentEditable = 'true'
    document.body.append(editable)
    expect(isTextEntry(document.createElement('input'))).toBe(true)
    expect(isTextEntry(document.createElement('textarea'))).toBe(true)
    expect(isTextEntry(document.createElement('select'))).toBe(true)
    expect(isTextEntry(editable)).toBe(true)
    expect(isTextEntry(document.createElement('button'))).toBe(false)
    expect(isTextEntry(document.createElement('div'))).toBe(false)
    expect(isTextEntry(null)).toBe(false)
    editable.remove()
  })
})
