import { useState } from 'react'
import type { PanelTabId } from '@/ui/SidePanel'

/**
 * The panel tab shown: `given` when the caller keeps it (with `onChange`), else a tab this view keeps itself, starting
 * at `initial`.
 */
export function usePanelTab(
  given: PanelTabId | undefined,
  onChange: ((tab: PanelTabId) => void) | undefined,
  initial: PanelTabId,
): [PanelTabId, (tab: PanelTabId) => void] {
  const [own, setOwn] = useState(initial)
  if (onChange !== undefined) return [given ?? initial, onChange]
  return [own, setOwn]
}
