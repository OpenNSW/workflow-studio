import { useSyncExternalStore } from 'react'

const DARK_CLASSES = ['dark', 'dark-theme']

function isDark(): boolean {
  const { classList } = document.documentElement
  return DARK_CLASSES.some((name) => classList.contains(name))
}

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => observer.disconnect()
}

/** Whether the page root carries Radix's `dark` or `dark-theme` class; follows the class as it changes. */
export function usePageDark(): boolean {
  return useSyncExternalStore(subscribe, isDark)
}
