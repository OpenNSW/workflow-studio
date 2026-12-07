/** Every tab the side panel can show; the address codec accepts exactly these. */
export const PANEL_TAB_IDS = ['task', 'selection', 'add', 'problems'] as const

export type PanelTabId = (typeof PANEL_TAB_IDS)[number]
