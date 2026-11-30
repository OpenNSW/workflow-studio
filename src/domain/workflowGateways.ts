/** Every node type TNSW runs (`core/workflow/dsl.go` `NodeType`). */
export const NODE_TYPES = ['START', 'END', 'TASK', 'GATEWAY', 'SPLIT_TASK', 'TIMER', 'SIGNALING'] as const
export type NodeType = (typeof NODE_TYPES)[number]

/** Every gateway type TNSW runs (`GatewayType`). */
export const GATEWAY_TYPES = [
  'EXCLUSIVE_SPLIT',
  'EXCLUSIVE_JOIN',
  'PARALLEL_SPLIT',
  'PARALLEL_JOIN',
  'BATCH_SPLIT',
  'BATCH_JOIN',
] as const
export type GatewayType = (typeof GATEWAY_TYPES)[number]

/** Whether `value` is one of `list`, as a type guard. */
export function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
}

/** Gateways whose out-edges are tried in `edges` order. */
export const EVALUATION_ORDER_GATEWAYS: readonly string[] = ['EXCLUSIVE_SPLIT', 'BATCH_SPLIT']
