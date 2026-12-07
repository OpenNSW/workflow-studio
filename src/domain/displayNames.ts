import type { Artifact } from '@/domain/artifacts/types'
import { isJsonObject } from '@/domain/artifacts/parse'
import { referenceAt, targetOf } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'

/** A step-number token such as `n4`, `0`, `0b` or `3`, which means nothing to a reader. */
const STEP_TOKEN = /^(?:n\d+|\d+[a-z]?)$/i

/**
 * An id as a short sentence: `n2_1_lab_testing` reads "Lab testing". Leading step-number tokens are dropped, and the
 * first word is capitalised. An id made only of such tokens is kept whole.
 */
export function humanizeId(id: string): string {
  if (id === '') return '(no id)'
  const words = id.split(/[_\-.\s]+/).filter((w) => w !== '')
  let first = 0
  while (first < words.length - 1 && STEP_TOKEN.test(words[first])) first++
  const kept = words.slice(first)
  if (kept.length === 0) return id
  const text = kept.join(' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function nonEmptyText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

/** The `title` of the render config the TASK node's template points at, or null. */
function renderTitle(ws: Workspace, index: ReferenceIndex, workflow: Artifact, nodeIndex: number): string | null {
  const templateRef = referenceAt(index, workflow.ref, `/nodes/${nodeIndex}/task_template_id`)
  if (templateRef === undefined) return null
  const template = targetOf(ws, templateRef)
  if (template === undefined || template.model?.kind !== 'task_template') return null
  const renderRef = referenceAt(index, template.ref, '/render_config_id')
  if (renderRef === undefined) return null
  const render = targetOf(ws, renderRef)
  const model = render?.model
  if (model?.kind !== 'generic_template' || !isJsonObject(model.value)) return null
  return nonEmptyText(model.value.title)
}

/**
 * What the canvas calls a node: its own `name`, else the title of its task's render config, else its id read as a
 * sentence.
 */
export function nodeTitle(ws: Workspace, index: ReferenceIndex, workflow: Artifact, nodeIndex: number): string {
  if (workflow.model?.kind !== 'workflow') return humanizeId('')
  const node = workflow.model.value.nodes[nodeIndex]
  if (node === undefined) return humanizeId('')
  const name = nonEmptyText(node.name)
  if (name !== null) return name
  if (node.type === 'TASK') {
    const title = renderTitle(ws, index, workflow, nodeIndex)
    if (title !== null) return title
  }
  return humanizeId(typeof node.id === 'string' ? node.id : '')
}

function renderConfigTitle(artifact: Artifact | undefined): string | null {
  const model = artifact?.model
  if (model?.kind !== 'generic_template' || model.shape !== 'render_config' || !isJsonObject(model.value)) return null
  return nonEmptyText(model.value.title)
}

/**
 * What the workspace list calls an artifact, or an empty string when it has no name of its own: a workflow's `name`, a
 * render config's `title`, and for a task template the title of the render config it points at.
 */
export function artifactTitle(ws: Workspace, index: ReferenceIndex, artifact: Artifact): string {
  const model = artifact.model
  switch (model?.kind) {
    case 'workflow':
      return nonEmptyText(model.value.name) ?? ''
    case 'generic_template':
      return renderConfigTitle(artifact) ?? ''
    case 'task_template': {
      const renderRef = referenceAt(index, artifact.ref, '/render_config_id')
      return renderRef === undefined ? '' : (renderConfigTitle(targetOf(ws, renderRef)) ?? '')
    }
    default:
      return ''
  }
}
