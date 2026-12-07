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

export interface NodePalette {
  fill: string
  stroke: string
  accent: string
  text: string
  muted: string
}

/**
 * The colours of a node kind. A solid gray node is filled with the scale's darkest-in-light, lightest-in-dark step, so
 * its text takes the opposite end of the scale; the other solid colours keep one fixed fill with white text.
 */
export function nodePalette(style: NodeKindStyle): NodePalette {
  const c = style.color
  if (style.solid && c === 'gray') {
    return {
      fill: 'var(--gray-12)',
      stroke: 'var(--gray-11)',
      accent: 'var(--gray-9)',
      text: 'var(--gray-1)',
      muted: 'var(--gray-4)',
    }
  }
  return {
    fill: style.solid ? `var(--${c}-9)` : `var(--${c}-3)`,
    stroke: `var(--${c}-${style.solid ? 11 : 8})`,
    accent: `var(--${c}-9)`,
    text: style.solid ? 'white' : `var(--${c}-12)`,
    muted: style.solid ? 'rgb(255 255 255 / 0.8)' : `var(--${c}-11)`,
  }
}
