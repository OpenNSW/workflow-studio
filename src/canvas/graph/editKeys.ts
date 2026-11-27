export type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

export type EditKeyAction = { kind: 'move'; dx: number; dy: number } | { kind: 'delete' }

const ARROWS: Record<string, { x: number; y: number }> = {
  ArrowRight: { x: 1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowDown: { x: 0, y: 1 },
  ArrowUp: { x: 0, y: -1 },
}

const STEP = 10
const BIG_STEP = 50

/**
 * Alt+arrow moves 10 px and Alt+Shift+arrow 50 px; Delete and Backspace with no modifier delete. Plain arrows are not
 * edits: they move the focus.
 */
export function editKeyAction(e: KeyLike): EditKeyAction | null {
  if (e.altKey && !e.ctrlKey && !e.metaKey && Object.hasOwn(ARROWS, e.key)) {
    const step = e.shiftKey ? BIG_STEP : STEP
    const { x, y } = ARROWS[e.key]
    return { kind: 'move', dx: x * step, dy: y * step }
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    return { kind: 'delete' }
  }
  return null
}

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
