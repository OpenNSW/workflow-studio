import { createContext, useContext, useLayoutEffect, useState, type KeyboardEventHandler, type ReactNode } from 'react'
import { FieldCommitContext, type FieldCommitApi } from '@/ui/fieldCommitContext'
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

/** What a view gives the shell once it has loaded. */
export interface ShellParts extends Omit<CanvasShellProps, 'tab' | 'onTabChange'> {
  /** Provided to the panel's fields, so a save can commit the draft a field holds. */
  commit?: FieldCommitApi
  onKeyDown?: KeyboardEventHandler<HTMLElement>
}

const ShellRegistry = createContext<((parts: ShellParts | null) => void) | null>(null)

/**
 * Renders what a view puts in the shell, which stays mounted from the first frame: a view shows the shell with a loading
 * message, then hands its parts to the host, so the panel (and the buttons in it) is not rebuilt when the view has loaded.
 * Call it from a component that has hooks of its own; it renders nothing itself.
 *
 * The parts are rendered under the host, not under the view that made them. A context provider between the host and a
 * `ShellContent` does not reach them, so what they need from such a provider goes through `ShellParts`, as `commit` does.
 */
export function ShellContent({ parts }: { parts: ShellParts }) {
  const register = useContext(ShellRegistry)
  // Every render hands over the latest parts; the host re-renders its own shell, not this component.
  useLayoutEffect(() => {
    register?.(parts)
  })
  useLayoutEffect(() => () => register?.(null), [register])
  return null
}

export interface ShellHostProps extends Pick<CanvasShellProps, 'tabs' | 'tab' | 'onTabChange'> {
  /** The canvas shown until a view hands over its parts. */
  loading: ReactNode
  /** The view that hands over its parts with `ShellContent`. */
  children?: ReactNode
}

/** One shell for a view's whole life: `loading` and `tabs` at first, then the parts the view hands over. */
export function ShellHost({ loading, tabs, tab, onTabChange, children }: ShellHostProps) {
  const [parts, setParts] = useState<ShellParts | null>(null)
  return (
    <ShellRegistry.Provider value={setParts}>
      <FieldCommitContext.Provider value={parts?.commit ?? null}>
        <div className="h-full min-h-0" onKeyDown={parts?.onKeyDown}>
          <CanvasShell
            notices={parts?.notices}
            toolbar={parts?.toolbar}
            canvas={parts?.canvas ?? loading}
            tabs={parts?.tabs ?? tabs}
            tab={tab}
            onTabChange={onTabChange}
            panelInert={parts?.panelInert}
          />
          {children}
        </div>
      </FieldCommitContext.Provider>
    </ShellRegistry.Provider>
  )
}
