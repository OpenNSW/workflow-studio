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
  /** Whether the shape is filled with the solid colour (and its text is white). */
  solid: boolean
  caption: string
  icon: ComponentType<{ className?: string }>
}

export const NODE_KIND_STYLE: Record<NodeKind, NodeKindStyle> = {
  START: { color: 'green', shape: 'terminal', solid: true, caption: 'Start', icon: PlayIcon },
  END: { color: 'gray', shape: 'terminal', solid: true, caption: 'End', icon: StopIcon },
  TASK: { color: 'indigo', shape: 'card', solid: false, caption: 'Task', icon: CheckboxIcon },
  SPLIT_TASK: { color: 'violet', shape: 'stack', solid: false, caption: 'Split task', icon: LayersIcon },
  GATEWAY: { color: 'amber', shape: 'hexagon', solid: false, caption: 'Gateway', icon: ShuffleIcon },
  TIMER: { color: 'cyan', shape: 'rounded', solid: false, caption: 'Timer', icon: TimerIcon },
  SIGNALING: { color: 'orange', shape: 'rounded', solid: false, caption: 'Signaling', icon: BellIcon },
  unknown: { color: 'gray', shape: 'dashed', solid: false, caption: 'Unknown', icon: QuestionMarkCircledIcon },
}
