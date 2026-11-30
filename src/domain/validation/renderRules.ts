import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact } from '@/domain/artifacts/types'
import { escapePointer } from '@/domain/json/pointer'
import { CORE_PROJECTORS } from '@/domain/render/vocabulary'
import { lookup, type ValidationContext } from '@/domain/validation/context'
import { RENDER_CONFIG_SHAPE, checkGoShape } from '@/domain/validation/goShape'
import type { Problem } from '@/domain/validation/problem'
import { problemFor } from '@/domain/validation/rules'

const text = (v: unknown): string => (typeof v === 'string' ? v : '')

const LAYOUT_PREFIX = '#/layouts/'

const lastSegment = (pointer: string): string => pointer.slice(pointer.lastIndexOf('/') + 1).replace(/~1/g, '/')

/** How a layout differs from a permutation of all the section keys, or null when it is one. */
function layoutDifference(layout: unknown[], sections: readonly string[]): string | null {
  const names = layout.filter((n): n is string => typeof n === 'string')
  const unknown = [...new Set(names.filter((n) => !sections.includes(n)))]
  const missing = sections.filter((s) => !names.includes(s))
  const repeated = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))]
  const parts = [
    unknown.length > 0 ? `names ${unknown.map((n) => `"${n}"`).join(', ')}, which is not a section` : '',
    missing.length > 0 ? `leaves out ${missing.map((n) => `"${n}"`).join(', ')}` : '',
    repeated.length > 0 ? `lists ${repeated.map((n) => `"${n}"`).join(', ')} more than once` : '',
  ].filter((p) => p !== '')
  return parts.length === 0 ? null : parts.join('; ')
}

/** The rules for a loaded render config. */
export function renderConfigProblems(ctx: ValidationContext, artifact: Artifact): Problem[] {
  const model = artifact.model
  if (model?.kind !== 'generic_template' || model.shape !== 'render_config' || !isJsonObject(model.value)) return []
  const config = model.value
  const out: Problem[] = []

  for (const m of checkGoShape(config, RENDER_CONFIG_SHAPE, '')) {
    out.push(
      problemFor(artifact, 'wrong_json_type', `${lastSegment(m.pointer)} must be ${m.expected}`, {
        pointer: m.pointer,
      }),
    )
  }
  const sections = isJsonObject(config.sections) ? config.sections : {}
  for (const [key, section] of Object.entries(sections)) {
    if (!isJsonObject(section)) continue
    const at = `/sections/${escapePointer(key)}`
    const templateId = text(section.templateId)
    const found = lookup(ctx, artifact.ref.bundle, 'generic_template', templateId)
    if (templateId === '') {
      out.push(
        problemFor(artifact, 'section_template_missing', `Section "${key}" names no templateId, so rendering fails`, {
          pointer: `${at}/templateId`,
        }),
      )
    } else if (found === undefined) {
      out.push(
        problemFor(
          artifact,
          'section_template_missing',
          `Section "${key}" uses template "${templateId}", which isn't in bundle ${artifact.ref.bundle}; rendering fails`,
          {
            pointer: `${at}/templateId`,
          },
        ),
      )
    }
    const projector = text(section.projector)
    if (projector === '') {
      out.push(
        problemFor(artifact, 'projector_missing', `Section "${key}" names no projector, so rendering fails`, {
          pointer: `${at}/projector`,
        }),
      )
    } else if (!(CORE_PROJECTORS as readonly string[]).includes(projector)) {
      out.push(
        problemFor(
          artifact,
          'projector_not_core',
          `Section "${key}" uses projector "${projector}", which core doesn't provide; the host must register it`,
          {
            pointer: `${at}/projector`,
          },
        ),
      )
    }
  }

  const layouts = isJsonObject(config.layouts) ? config.layouts : {}
  const keys = Object.keys(sections)
  for (const [name, layout] of Object.entries(layouts)) {
    if (!Array.isArray(layout)) continue
    const difference = layoutDifference(layout, keys)
    if (difference !== null) {
      out.push(
        problemFor(
          artifact,
          'layout_not_permutation',
          `Layout "${name}" isn't an order of every section: it ${difference}`,
          {
            pointer: `/layouts/${escapePointer(name)}`,
          },
        ),
      )
    }
  }
  const states = isJsonObject(config.states) ? config.states : {}
  for (const [state, view] of Object.entries(states)) {
    const order = isJsonObject(view) && isJsonObject(view.order) ? view.order : null
    if (order === null) continue
    const ref = text(order.$ref)
    const name = ref.startsWith(LAYOUT_PREFIX) ? ref.slice(LAYOUT_PREFIX.length) : ''
    const pointer = `/states/${escapePointer(state)}/order`
    if (name === '') {
      out.push(
        problemFor(
          artifact,
          'order_ref_invalid',
          `State "${state}": the order $ref "${ref}" isn't of the form "${LAYOUT_PREFIX}<name>"`,
          { pointer },
        ),
      )
    } else if (!Object.hasOwn(layouts, name)) {
      out.push(
        problemFor(
          artifact,
          'order_ref_invalid',
          `State "${state}": the order refers to layout "${name}", which isn't defined`,
          { pointer },
        ),
      )
    }
  }
  return out
}
