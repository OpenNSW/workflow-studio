import { isJsonObject } from '@/domain/artifacts/parse'
import { escapePointer } from '@/domain/json/pointer'

/** The Go type a JSON value is decoded into; members a shape doesn't list are not checked. `null` is accepted anywhere. */
export type GoShape =
  | 'string'
  | 'bool'
  | 'int'
  | 'any'
  | { object: Readonly<Record<string, GoShape>> }
  | { map: GoShape }
  | { array: GoShape }

const CONFIG_STRINGS = { object: { items_variable: 'string', id_field: 'string' } } as const

/** `WorkflowDefinition` of `core/workflow/dsl.go`, the members core decodes. */
export const WORKFLOW_SHAPE: GoShape = {
  object: {
    id: 'string',
    name: 'string',
    version: 'int',
    nodes: {
      array: {
        object: {
          id: 'string',
          type: 'string',
          gateway_type: 'string',
          task_template_id: 'string',
          input_mapping: { map: 'string' },
          output_mapping: { map: 'string' },
          split_task: {
            object: {
              mode: 'string',
              items_variable: 'string',
              results_variable: 'string',
              failure_mode: 'string',
              iteration_key: 'string',
            },
          },
          timer: { object: { duration: 'string', counter_key: 'string' } },
          signaling: { object: { type: 'string', signal_name: 'string', payload: { map: 'any' } } },
          batch_gateway: CONFIG_STRINGS,
          batch_join: { object: { gateway_node_id: 'string', items_variable: 'string', id_field: 'string' } },
          parallel_join: { object: { gateway_node_id: 'string', merge_by_id: { map: 'string' } } },
        },
      },
    },
    edges: {
      array: { object: { id: 'string', source_id: 'string', target_id: 'string', condition: 'string' } },
    },
  },
}

/** The members of a render config that `uiprojector` and `zoneview` decode. */
export const RENDER_CONFIG_SHAPE: GoShape = {
  object: {
    id: 'string',
    sections: {
      map: {
        object: {
          templateId: 'string',
          title: 'string',
          projector: 'string',
          dataKey: 'string',
          visibleWhen: {
            object: { states: { array: 'string' }, requireDataKey: 'string', requireClaim: 'string' },
          },
          handles: { array: { object: { command: 'string', label: 'string', element: 'string' } } },
        },
      },
    },
    layouts: { map: { array: 'string' } },
    states: {
      map: {
        object: {
          actions: { array: { object: { command: 'string' } } },
          order: { object: { $ref: 'string' } },
        },
      },
    },
  },
}

export interface ShapeMismatch {
  pointer: string
  /** What Go expects there, e.g. `a string` or `an object`. */
  expected: string
}

function describe(shape: GoShape): string {
  if (shape === 'string') return 'a string'
  if (shape === 'bool') return 'true or false'
  if (shape === 'int') return 'a whole number'
  if (shape === 'any') return 'any value'
  if ('object' in shape) return 'an object'
  if ('map' in shape) return 'an object'
  return 'a list'
}

/** Every place `value` has another JSON type than `shape`, in document order; `pointer` is where `value` is. */
export function checkGoShape(value: unknown, shape: GoShape, pointer: string): ShapeMismatch[] {
  if (value === null || value === undefined || shape === 'any') return []
  const mismatch = (): ShapeMismatch[] => [{ pointer, expected: describe(shape) }]
  if (shape === 'string') return typeof value === 'string' ? [] : mismatch()
  if (shape === 'bool') return typeof value === 'boolean' ? [] : mismatch()
  if (shape === 'int') return typeof value === 'number' && Number.isInteger(value) ? [] : mismatch()
  if ('array' in shape) {
    if (!Array.isArray(value)) return mismatch()
    return value.flatMap((item, i) => checkGoShape(item, shape.array, `${pointer}/${i}`))
  }
  if (!isJsonObject(value)) return mismatch()
  if ('map' in shape) {
    return Object.entries(value).flatMap(([k, v]) => checkGoShape(v, shape.map, `${pointer}/${escapePointer(k)}`))
  }
  return Object.entries(shape.object).flatMap(([k, member]) =>
    Object.hasOwn(value, k) ? checkGoShape(value[k], member, `${pointer}/${escapePointer(k)}`) : [],
  )
}
