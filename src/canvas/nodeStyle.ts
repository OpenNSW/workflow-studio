import type { ComponentType } from 'react'
import {
  BellIcon,
  CheckboxIcon,
  LayersIcon,
  PlayIcon,
  QuestionMarkCircledIcon,
  ShuffleIcon,
  StopIcon,
  TimerIcon,
} from '@radix-ui/react-icons'
import type { NodeKind } from '@/canvas/graph/workflowGraph'

export type NodeShape = 'terminal' | 'card' | 'stack' | 'hexagon' | 'rounded' | 'dashed'

export interface NodeKindStyle {
  /** The Radix colour scale the node is drawn in. */
  color: 'green' | 'gray' | 'indigo' | 'amber' | 'violet' | 'cyan' | 'orange'
  shape: NodeShape
  caption: string
  icon: ComponentType<{ className?: string }>
}

export const NODE_KIND_STYLE: Record<NodeKind, NodeKindStyle> = {
  START: { color: 'green', shape: 'terminal', caption: 'Start', icon: PlayIcon },
  END: { color: 'gray', shape: 'terminal', caption: 'End', icon: StopIcon },
  TASK: { color: 'indigo', shape: 'card', caption: 'Task', icon: CheckboxIcon },
  SPLIT_TASK: { color: 'violet', shape: 'stack', caption: 'Split task', icon: LayersIcon },
  GATEWAY: { color: 'amber', shape: 'hexagon', caption: 'Gateway', icon: ShuffleIcon },
  TIMER: { color: 'cyan', shape: 'rounded', caption: 'Timer', icon: TimerIcon },
  SIGNALING: { color: 'orange', shape: 'rounded', caption: 'Signaling', icon: BellIcon },
  unknown: { color: 'gray', shape: 'dashed', caption: 'Unknown', icon: QuestionMarkCircledIcon },
}

export interface NodePalette {
  fill: string
  stroke: string
  accent: string
  text: string
  muted: string
}

/** The colours of a node kind: a tinted fill (step 3), a stroke at step 8, and the scale's text steps 12 and 11. */
export function nodePalette(style: NodeKindStyle): NodePalette {
  const c = style.color
  return {
    fill: `var(--${c}-3)`,
    stroke: `var(--${c}-8)`,
    accent: `var(--${c}-9)`,
    text: `var(--${c}-12)`,
    muted: `var(--${c}-11)`,
  }
}
