/** One row of the shortcuts sheet: the keys, each a list of keys pressed together, and what they do. */
export interface Shortcut {
  keys: readonly (readonly string[])[]
  does: string
}

export interface ShortcutGroup {
  title: string
  shortcuts: readonly Shortcut[]
}

/** `Mod` is ⌘ on a Mac and Ctrl elsewhere. */
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'Anywhere',
    shortcuts: [
      { keys: [['?']], does: 'Show these shortcuts' },
      { keys: [['/'], ['Mod', 'K']], does: 'Search the workspace (on the home page)' },
      { keys: [['Mod', 'S']], does: 'Save' },
      { keys: [['Mod', 'Z']], does: 'Undo' },
      {
        keys: [
          ['Shift', 'Mod', 'Z'],
          ['Ctrl', 'Y'],
        ],
        does: 'Redo',
      },
    ],
  },
  {
    title: 'Canvas',
    shortcuts: [
      { keys: [['←'], ['→'], ['↑'], ['↓']], does: 'Move to the nearest node that way' },
      {
        keys: [
          ['Shift', '→'],
          ['Shift', '←'],
        ],
        does: 'Move to an outgoing or incoming edge',
      },
      { keys: [['Home'], ['End']], does: 'Move to the first or last node' },
      { keys: [['Space']], does: 'Select' },
      { keys: [['Enter']], does: 'Select; on a selected task, open it; on a block, expand it' },
      { keys: [['F']], does: 'Focus mode: fade everything more than two steps from the selection' },
      { keys: [['Esc']], does: 'Clear the selection and leave focus mode' },
      { keys: [['Mod', 'F']], does: 'Find a node' },
      { keys: [['+'], ['-']], does: 'Zoom in or out' },
      { keys: [['0']], does: 'Fit the workflow to the screen' },
    ],
  },
  {
    title: 'Canvas, in Edit mode',
    shortcuts: [
      { keys: [['Alt', '←']], does: 'Move the node 10 px (any arrow)' },
      { keys: [['Alt', 'Shift', '←']], does: 'Move the node 50 px (any arrow)' },
      { keys: [['Delete'], ['Backspace']], does: 'Delete the node or edge' },
    ],
  },
]

/** The label for one key on this platform: `Mod` is ⌘ on a Mac and Ctrl elsewhere. */
export function keyLabel(key: string, mac: boolean): string {
  if (key === 'Mod') return mac ? '⌘' : 'Ctrl'
  if (key === 'Alt' && mac) return '⌥'
  return key
}
