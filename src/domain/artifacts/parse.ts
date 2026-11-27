import { parseJson, type JsonParseError, type JsonValue } from '@/domain/json/parse'
import type {
  ArtifactModel,
  GenericShape,
  LoadError,
  StepTemplate,
  TaskTemplate,
  WorkflowDefinition,
} from '@/domain/artifacts/types'

const JSON_KINDS: ReadonlySet<string> = new Set([
  'workflow',
  'task_template',
  'subtask_template',
  'generic_template',
  'static_data',
])

type JsonObject = { [k: string]: JsonValue }

export function isJsonObject(v: unknown): v is JsonObject {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

/** A JSON parse error as a load error whose message names the file and the position. */
export function loadErrorFromParse(path: string, error: JsonParseError): LoadError {
  return {
    code: error.code,
    message: `${path}: ${error.message} (line ${error.line}, column ${error.column})`,
    line: error.line,
    column: error.column,
  }
}

/** The shape of a generic template, from the first of these that matches. */
export function detectGenericShape(value: unknown): GenericShape {
  if (!isJsonObject(value)) return 'unknown'
  if (Object.hasOwn(value, 'sections')) return 'render_config'
  if (Object.hasOwn(value, 'schema')) return 'form'
  if (typeof value.template === 'string') return 'markdown'
  if (['subject', 'body', 'html_body'].some((k) => Object.hasOwn(value, k))) return 'notification'
  return 'unknown'
}

function invalid(path: string, what: string): { error: LoadError } {
  return { error: { code: 'invalid_artifact', message: `${path}: ${what}` } }
}

function hasId(value: JsonObject): boolean {
  return typeof value.id === 'string' && value.id !== ''
}

/** Parses a file's text as the model of an artifact kind, applying TNSW's load-time shape rules. */
export function parseArtifact(
  kind: string,
  path: string,
  text: string,
): { model: ArtifactModel } | { error: LoadError } {
  if (kind === 'html_template') return { model: { kind: 'html_template', text } }
  if (!JSON_KINDS.has(kind) && !path.endsWith('.json')) return { model: { kind: 'opaque_text', text } }

  const parsed = parseJson(text)
  if (!parsed.ok) return { error: loadErrorFromParse(path, parsed.error) }
  const value = parsed.value

  switch (kind) {
    case 'workflow': {
      if (!isJsonObject(value)) return invalid(path, 'a workflow must be an object')
      if (!hasId(value)) return invalid(path, 'id must be a non-empty string')
      if (!Array.isArray(value.nodes)) return invalid(path, 'nodes must be an array')
      if (!Array.isArray(value.edges)) return invalid(path, 'edges must be an array')
      return { model: { kind, value: value as unknown as WorkflowDefinition } }
    }
    case 'task_template':
    case 'subtask_template': {
      if (!isJsonObject(value)) return invalid(path, `a ${kind} must be an object`)
      if (!hasId(value)) return invalid(path, 'id must be a non-empty string')
      return kind === 'task_template'
        ? { model: { kind, value: value as TaskTemplate } }
        : { model: { kind, value: value as StepTemplate } }
    }
    case 'generic_template':
      return { model: { kind, shape: detectGenericShape(value), value } }
    case 'static_data': {
      if (!isJsonObject(value)) return invalid(path, 'static data must be an object')
      if (!Object.hasOwn(value, 'data')) return invalid(path, 'data must be present')
      return { model: { kind, value: value as { data: JsonValue; [extra: string]: JsonValue } } }
    }
    default:
      return { model: { kind: 'opaque_json', value } }
  }
}
