export type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

/** Mod+Z undoes; Shift+Mod+Z and Ctrl+Y redo; Mod+S saves. A key with Alt held is none. */
export function commandKeyAction(e: KeyLike): 'undo' | 'redo' | 'save' | null {
  if (e.altKey) return null
  const key = e.key.toLowerCase()
  if (e.ctrlKey && !e.metaKey && !e.shiftKey && key === 'y') return 'redo'
  if (!e.ctrlKey && !e.metaKey) return null
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo'
  if (key === 's' && !e.shiftKey) return 'save'
  return null
}

/** True for an element the user types into, which keeps the keys that edit its text. */
export function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true
  // jsdom has no isContentEditable, so the property and the attribute are read as well.
  const property = (target as HTMLElement).contentEditable
  const attribute = target.getAttribute('contenteditable')
  const on = (v: unknown) => v === 'true' || v === 'plaintext-only' || v === ''
  return (target as HTMLElement).isContentEditable === true || on(property) || on(attribute)
}

/** True for the keys that jump to search: Mod+K anywhere, and "/" when the focus isn't on something the user types into. */
export function isSearchKey(e: KeyLike, target: EventTarget | null): boolean {
  if (e.altKey) return false
  if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.shiftKey) return true
  return e.key === '/' && !e.metaKey && !e.ctrlKey && !isTextEntry(target)
}

/** True for "?", which opens the keyboard shortcuts, when the focus isn't on something the user types into. */
export function isHelpKey(e: KeyLike, target: EventTarget | null): boolean {
  return e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTextEntry(target)
}
