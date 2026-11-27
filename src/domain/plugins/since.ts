/** The descriptor format this studio reads. */
export const DESCRIPTOR_VERSION = { major: 1, minor: 0 } as const

export interface DescriptorVersion {
  major: number
  minor: number
}

/** The minor version in which each item of the format first appeared. */
export type SinceTable = Readonly<Record<string, number>>

/**
 * Every top-level member, schema keyword, member of `x-ref` and `x-requiredWhen`, and enum value of the format, by
 * `<scope>.<name>`. An item is honoured only in a file that declares at least its minor; anything absent here is
 * unknown.
 */
export const SINCE: SinceTable = {
  'descriptor.schema': 0,
  'descriptor.taskType': 0,
  'descriptor.title': 0,
  'descriptor.description': 0,
  'descriptor.source': 0,
  'descriptor.mode': 0,
  'descriptor.states': 0,
  'descriptor.outputNamespace': 0,
  'descriptor.propertiesInvalid': 0,
  'descriptor.properties': 0,
  'descriptor.inputs': 0,
  'descriptor.outputs': 0,
  'mode.sync': 0,
  'mode.suspends': 0,
  'outputNamespace.required': 0,
  'outputNamespace.optional': 0,
  'outputNamespace.unused': 0,
  'propertiesInvalid.parks': 0,
  'propertiesInvalid.ignored': 0,
  'input.name': 0,
  'input.description': 0,
  'input.required': 0,
  'output.name': 0,
  'output.description': 0,
  'keyword.type': 0,
  'keyword.title': 0,
  'keyword.description': 0,
  'keyword.default': 0,
  'keyword.x-prefill': 0,
  'keyword.enum': 0,
  'keyword.minLength': 0,
  'keyword.minItems': 0,
  'keyword.properties': 0,
  'keyword.required': 0,
  'keyword.x-requiredWhen': 0,
  'keyword.items': 0,
  'keyword.additionalProperties': 0,
  'keyword.x-ref': 0,
  'x-requiredWhen.input': 0,
  'x-requiredWhen.mapped': 0,
  'x-ref.kind': 0,
  'x-ref.bundle': 0,
  'x-ref.kind.workflow': 0,
  'x-ref.kind.task_template': 0,
  'x-ref.kind.subtask_template': 0,
  'x-ref.kind.generic_template': 0,
  'x-ref.kind.static_data': 0,
  'x-ref.kind.html_template': 0,
}

/** True when the file's declared version honours the item. Items missing from the table are unknown. */
export function honoured(since: SinceTable, key: string, version: DescriptorVersion): boolean {
  const minor = since[key]
  return minor !== undefined && minor <= version.minor
}

/** Why an item isn't honoured, for a warning's message. */
export function notHonouredReason(since: SinceTable, key: string): string {
  const minor = since[key]
  return minor === undefined
    ? 'is not part of the format'
    : `needs format ${DESCRIPTOR_VERSION.major}.${minor} or newer`
}
