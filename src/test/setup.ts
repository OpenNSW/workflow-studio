import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
  // Each test starts at `/` with empty browser storage, since the studio keeps its place in the URL and per-viewer state
  // in localStorage. Tests in the node environment have neither.
  if (typeof window !== 'undefined') {
    window.history.replaceState(null, '', '/')
    window.localStorage.clear()
  }
})

// React Flow reads these browser APIs, which jsdom lacks. Its nodes carry fixed sizes, so nothing needs measuring.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
}

if (typeof globalThis.DOMMatrixReadOnly === 'undefined') {
  globalThis.DOMMatrixReadOnly = class {
    m22 = 1
  } as unknown as typeof DOMMatrixReadOnly
}

// Vitest's `window` is the Node global, which jsdom's event constructors reject as an event `view`. Mouse events get
// jsdom's own window as their view, which React Flow's pan and zoom (d3-drag) reads.
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window
if (jsdomWindow) {
  const NativeMouseEvent = globalThis.MouseEvent
  globalThis.MouseEvent = class extends NativeMouseEvent {
    constructor(type: string, init: MouseEventInit = {}) {
      super(type, { ...init, view: init.view === window ? jsdomWindow : init.view })
    }
  }
}
