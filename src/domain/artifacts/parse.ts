import { rulesFor, type KindRules } from '@/domain/artifacts/kinds'
import { parseJson, type JsonParseError, type JsonValue } from '@/domain/json/parse'
import type {
  ArtifactKind,
  ArtifactProblem,
  ArtifactModel,
  GenericShape,
  LoadError,
  StepTemplate,
  TaskTemplate,
  WorkflowDefinition,
} from '@/domain/artifacts/types'

type JsonObject = { [k: string]: JsonValue }

export function isJsonObject(v: unknown): v is JsonObject {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

/** A JSON parse error as a load error whose message names the file and the position. */
export function loadErrorFromParse(path: string, error: JsonParseError): LoadError {
  return {
    code: error.code,
    parser: error.message,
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

interface Problem {
  /** JSON pointer to the offending value; empty for the whole file. */
  pointer: string
  what: string
}

function problem(pointer: string, what: string): Problem {
  return { pointer, what }
}

/** The members a model type declares. Members not listed are kept and not checked. */
interface Declared {
  /** Optional members core decodes into a Go `string`: a string, or `null`, which `json.Unmarshal` leaves as "". */
  strings?: readonly string[]
}

/**
 * Checks the declared members the way Go's `json.Unmarshal` into core's structs types them: a present member is a
 * string or `null`. `null` is accepted because TNSW loads it; the model types it as `string | null`.
 */
function checkMembers(value: JsonObject, pointer: string, declared: Declared): Problem | null {
  for (const key of declared.strings ?? []) {
    if (Object.hasOwn(value, key) && value[key] !== null && typeof value[key] !== 'string') {
      return problem(`${pointer}/${key}`, 'must be a string or null')
    }
  }
  return null
}

/**
 * Requires each key to be a string. TNSW loads a node or edge without these (Go zero-fills the member), so this asks for
 * more than TNSW does: a node with no `id` or `type`, or an edge with no `id`, `source_id` or `target_id`, can't run.
 */
function checkRequiredStrings(value: JsonObject, pointer: string, keys: readonly string[]): Problem | null {
  for (const key of keys) {
    if (typeof value[key] !== 'string') return problem(`${pointer}/${key}`, 'must be a string')
  }
  return null
}

/** The `id` rule of the kind: a non-empty string when TNSW requires one. */
function checkId(rules: KindRules | undefined, value: JsonObject): Problem | null {
  if (!rules?.requiresId) return null
  return typeof value.id === 'string' && value.id !== '' ? null : problem('/id', 'must be a non-empty string')
}

function checkItems(
  value: JsonObject,
  key: string,
  item: (entry: JsonObject, pointer: string) => Problem | null,
): Problem | null {
  const list = value[key]
  if (!Array.isArray(list)) return problem(`/${key}`, 'must be an array')
  for (let i = 0; i < list.length; i++) {
    const entry = list[i]
    const pointer = `/${key}/${i}`
    if (!isJsonObject(entry)) return problem(pointer, 'must be an object')
    const found = item(entry, pointer)
    if (found) return found
  }
  return null
}

function checkWorkflow(value: JsonObject): Problem | null {
  return (
    checkMembers(value, '', { strings: ['name'] }) ??
    checkItems(
      value,
      'nodes',
      (node, pointer) =>
        checkRequiredStrings(node, pointer, ['id', 'type']) ??
        checkMembers(node, pointer, { strings: ['task_template_id'] }),
    ) ??
    checkItems(
      value,
      'edges',
      (edge, pointer) =>
        checkRequiredStrings(edge, pointer, ['id', 'source_id', 'target_id']) ??
        checkMembers(edge, pointer, { strings: ['condition'] }),
    )
  )
}

function checkTaskTemplate(value: JsonObject): Problem | null {
  return checkMembers(value, '', { strings: ['type', 'workflow_id', 'render_config_id'] })
}

function checkStepTemplate(value: JsonObject): Problem | null {
  return checkMembers(value, '', { strings: ['task_type', 'output_namespace'] })
}

const nonEmptyString = (v: JsonValue | undefined): boolean => typeof v === 'string' && v !== ''

function refusal(pointer: string, message: string): ArtifactProblem {
  return { code: 'core_parse_refusal', message, pointer }
}

/** Core's parse refusals for a task template (taskflow tasktemplate.go): `claimable`, `read` and its `roles`. */
function taskTemplateProblems(value: JsonObject): ArtifactProblem[] {
  const out: ArtifactProblem[] = []
  if (value.claimable !== undefined && value.claimable !== null && typeof value.claimable !== 'boolean') {
    out.push(refusal('/claimable', 'must be true, false or null'))
  }
  const read = value.read
  if (read === undefined || read === null) return out
  if (!isJsonObject(read)) return [...out, refusal('/read', 'must be an object or null')]
  const roles = read.roles
  if (roles === undefined || roles === null) return out
  if (!Array.isArray(roles)) return [...out, refusal('/read/roles', 'must be a list or null')]
  roles.forEach((role, i) => {
    if (!nonEmptyString(role)) out.push(refusal(`/read/roles/${i}`, 'must be a non-empty string'))
  })
  return out
}

/** Core's parse refusals for a step template (steptemplate.go): `extensions`, and `draft` with its `output_namespace`. */
function stepTemplateProblems(value: JsonObject): ArtifactProblem[] {
  const out: ArtifactProblem[] = []
  const extensions = value.extensions
  if (extensions !== undefined && extensions !== null) {
    if (!Array.isArray(extensions)) out.push(refusal('/extensions', 'must be a list or null'))
    else {
      extensions.forEach((item, i) => {
        if (!isJsonObject(item)) {
          out.push(refusal(`/extensions/${i}`, 'must be an object'))
          return
        }
        for (const key of ['id', 'phase']) {
          if (typeof item[key] !== 'string') out.push(refusal(`/extensions/${i}/${key}`, 'must be a string'))
        }
      })
    }
  }
  const draft = value.draft
  if (draft === undefined || draft === null) return out
  if (!isJsonObject(draft)) return [...out, refusal('/draft', 'must be an object or null')]
  if (!nonEmptyString(draft.command))
    out.push(refusal('/draft/command', 'must be a non-empty string when draft is set'))
  if (!nonEmptyString(value.output_namespace)) {
    out.push(refusal('/output_namespace', 'must be a non-empty string when draft is set'))
  }
  return out
}

/** Core's parse refusals for a parsed value of `kind`: the list `parseArtifact` puts in `problems`. */
export function checkModelValue(kind: string, value: unknown): ArtifactProblem[] {
  if (!isJsonObject(value)) return []
  if (kind === 'task_template') return taskTemplateProblems(value)
  if (kind === 'subtask_template') return stepTemplateProblems(value)
  return []
}

function invalid(path: string, found: Problem): { error: LoadError } {
  const where = found.pointer === '' ? '' : `${found.pointer} `
  return { error: { code: 'invalid_artifact', message: `${path}: ${where}${found.what}` } }
}

/**
 * Parses a file's text as the model of an artifact kind, applying TNSW's load-time shape rules and checking that each
 * member the model types declares has that JSON type. An error's message names the file and the JSON pointer.
 */
export function parseArtifact(
  kind: string,
  path: string,
  text: string,
): { model: ArtifactModel; problems: ArtifactProblem[] } | { error: LoadError } {
  const rules = rulesFor(kind)
  if (rules?.format === 'text') return { model: { kind: 'html_template', text }, problems: [] }
  if (rules === undefined && !path.endsWith('.json')) return { model: { kind: 'opaque_text', text }, problems: [] }
  if (rules === undefined) return parseOpaqueJson(path, text)

  const parsed = parseJson(text)
  if (!parsed.ok) return { error: loadErrorFromParse(path, parsed.error) }
  const value = parsed.value

  // `rules` is defined, so `kind` is an ArtifactKind. A kind added to KIND_RULES without a case fails the `never` check.
  const known = kind as ArtifactKind
  switch (known) {
    case 'workflow': {
      if (!isJsonObject(value)) return invalid(path, problem('', 'a workflow must be an object'))
      const found = checkId(rules, value) ?? checkWorkflow(value)
      return found
        ? invalid(path, found)
        : { model: { kind: known, value: value as unknown as WorkflowDefinition }, problems: [] }
    }
    case 'task_template': {
      if (!isJsonObject(value)) return invalid(path, problem('', 'a task_template must be an object'))
      const found = checkId(rules, value) ?? checkTaskTemplate(value)
      return found
        ? invalid(path, found)
        : { model: { kind: known, value: value as TaskTemplate }, problems: taskTemplateProblems(value) }
    }
    case 'subtask_template': {
      if (!isJsonObject(value)) return invalid(path, problem('', 'a subtask_template must be an object'))
      const found = checkId(rules, value) ?? checkStepTemplate(value)
      return found
        ? invalid(path, found)
        : { model: { kind: known, value: value as StepTemplate }, problems: stepTemplateProblems(value) }
    }
    case 'generic_template':
      return { model: { kind: known, shape: detectGenericShape(value), value }, problems: [] }
    case 'static_data': {
      if (!isJsonObject(value)) return invalid(path, problem('', 'static data must be an object'))
      if (!Object.hasOwn(value, 'data')) return invalid(path, problem('/data', 'must be present'))
      return { model: { kind: known, value: value as { data: JsonValue; [extra: string]: JsonValue } }, problems: [] }
    }
    case 'html_template':
      return { model: { kind: known, text }, problems: [] }
    default: {
      known satisfies never
      return { model: { kind: 'opaque_json', value }, problems: [] }
    }
  }
}

function parseOpaqueJson(
  path: string,
  text: string,
): { model: ArtifactModel; problems: ArtifactProblem[] } | { error: LoadError } {
  const parsed = parseJson(text)
  return parsed.ok
    ? { model: { kind: 'opaque_json', value: parsed.value }, problems: [] }
    : { error: loadErrorFromParse(path, parsed.error) }
}
