// Helpers for #21a's acceptance tests: the side panel's tabs, the canvas viewport the DOM reports, a sized layout for
// jsdom (which lays nothing out), and a store whose saves wait until the test lets them finish.
import { expect, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import type { Change } from '@/domain/storage'
import { StudioError } from '@/domain/storage'
import type { MemoryStore } from '@/domain/memoryStore'
import { spyStore } from './spyStore'

/** A side-panel tab by its label. */
export function panelTab(name: 'Task' | 'Selection' | 'Add' | 'Problems'): HTMLElement {
  return screen.getByRole('tab', { name })
}

export function queryPanelTab(name: 'Task' | 'Selection' | 'Add' | 'Problems'): HTMLElement | null {
  return screen.queryByRole('tab', { name })
}

export function findPanelTab(name: 'Task' | 'Selection' | 'Add' | 'Problems'): Promise<HTMLElement> {
  return screen.findByRole('tab', { name }, { timeout: 3000 })
}

export const isSelectedTab = (tab: HTMLElement): boolean => tab.getAttribute('aria-selected') === 'true'

/** Selects a tab the way a pointer does; Radix tabs activate on mouse down. */
export function choosePanelTab(name: 'Task' | 'Selection' | 'Add' | 'Problems'): void {
  const tab = panelTab(name)
  fireEvent.mouseDown(tab, { button: 0 })
  fireEvent.click(tab)
}

/** The panel's resize handle, `role="separator"` named "Resize panel"; its `aria-valuenow` is the panel width. */
export function resizeHandle(): HTMLElement {
  return screen.getByRole('separator', { name: 'Resize panel' })
}

export const panelWidthNow = (): number => Number(resizeHandle().getAttribute('aria-valuenow'))

/** The canvas section's `data-viewport="<x> <y> <zoom>"`. */
export function viewportOf(canvas: HTMLElement): { x: number; y: number; zoom: number } {
  const raw = canvas.getAttribute('data-viewport')
  expect(raw, 'data-viewport on the canvas').not.toBeNull()
  const [x, y, zoom] = raw!.trim().split(/\s+/).map(Number)
  return { x, y, zoom }
}

/**
 * Gives every element outside React Flow's drawn viewport a size of `width`×`height`, as a window of that size would give
 * the page's containers; jsdom reports 0 for all of them. Nodes and edges keep their own fixed sizes. Returns a restore.
 */
export function sizeLayout(width = 1024, height = 768): () => void {
  const outside = (el: Element): boolean => el.closest('.react-flow__viewport') === null
  const spies = [
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return outside(this) ? width : 0
    }),
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return outside(this) ? height : 0
    }),
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      return outside(this) ? width : 0
    }),
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
      return outside(this) ? height : 0
    }),
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return outside(this) ? new DOMRect(0, 0, width, height) : new DOMRect(0, 0, 0, 0)
    }),
  ]
  const innerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth')
  const innerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
  return () => {
    for (const s of spies) s.mockRestore()
    if (innerWidth) Object.defineProperty(window, 'innerWidth', innerWidth)
    if (innerHeight) Object.defineProperty(window, 'innerHeight', innerHeight)
  }
}

/**
 * Wraps a store so every applyChange waits until `finish('ok')`, which applies it, or `finish('fail')`, which refuses it
 * with an `io` error. Every call is recorded in `calls`.
 */
export function heldSaves(inner: MemoryStore): {
  store: MemoryStore
  calls: Change[]
  finish: (outcome: 'ok' | 'fail') => void
} {
  let release: (outcome: 'ok' | 'fail') => void = () => {}
  const gate = new Promise<'ok' | 'fail'>((resolve) => {
    release = resolve
  })
  const { store, calls } = spyStore(inner, {
    applyChange: async (change: Change) => {
      if ((await gate) === 'fail') throw new StudioError('io', 'The disk is full')
      return inner.applyChange(change)
    },
  })
  return { store, calls, finish: (outcome) => release(outcome) }
}
