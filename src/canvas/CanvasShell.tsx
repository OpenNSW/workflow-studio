import type { ReactNode } from 'react'
import { SidePanel, type PanelTab, type PanelTabId } from '@/ui/SidePanel'

export interface CanvasShellProps {
  /** Notices above the toolbar. */
  notices?: ReactNode
  toolbar?: ReactNode
  canvas: ReactNode
  tabs: PanelTab[]
  tab: PanelTabId
  onTabChange: (id: PanelTabId) => void
  /** The panel takes no input, as while a save runs. */
  panelInert?: boolean
}

/** Every canvas screen: notices and a toolbar above, the canvas beside the one tabbed side panel. */
export function CanvasShell({ notices, toolbar, canvas, tabs, tab, onTabChange, panelInert }: CanvasShellProps) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {notices}
      {toolbar}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">{canvas}</div>
        <SidePanel tabs={tabs} active={tab} onActiveChange={onTabChange} inert={panelInert} />
      </div>
    </div>
  )
}
