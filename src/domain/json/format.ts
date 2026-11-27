import { isJsonObject } from '@/domain/artifacts/parse'
import type { LoadError } from '@/domain/artifacts/types'
import { parseJson, type JsonValue } from '@/domain/json/parse'
import { renderJson } from '@/domain/json/render'
import { StudioError } from '@/domain/storage'
import { PRETTIERRC } from '@/shared/paths'

export interface JsonFormatOptions {
  printWidth: number
  tabWidth: number
  useTabs: boolean
  endOfLine: 'lf' | 'crlf' | 'cr' | 'auto'
  objectWrap?: 'preserve' | 'collapse'
  bracketSpacing?: boolean
  quoteProps?: 'as-needed' | 'consistent' | 'preserve'
}

export const DEFAULT_FORMAT_OPTIONS: JsonFormatOptions = {
  printWidth: 120,
  tabWidth: 2,
  useTabs: false,
  endOfLine: 'lf',
}

export interface WorkspaceFormat {
  options: JsonFormatOptions
  from: typeof PRETTIERRC | 'default'
  error: LoadError | null
}

/** `.prettierrc` keys that would make the output depend on rules the studio doesn't apply. */
const UNSUPPORTED_KEYS = ['overrides', 'plugins', 'parser', 'requirePragma', 'insertPragma', 'checkIgnorePragma']

const END_OF_LINE = ['lf', 'crlf', 'cr', 'auto']
const OBJECT_WRAP = ['preserve', 'collapse']
const QUOTE_PROPS = ['as-needed', 'consistent', 'preserve']

function unusable(reason: string, position?: { line: number; column: number }): WorkspaceFormat {
  return {
    options: DEFAULT_FORMAT_OPTIONS,
    from: PRETTIERRC,
    error: { code: 'format_config_invalid', message: `${PRETTIERRC} ${reason}`, ...position },
  }
}

/** Reads the root `.prettierrc` (null when there is none). The result carries an error when the file can't be used. */
export function parseFormatConfig(text: string | null): WorkspaceFormat {
  if (text === null) return { options: DEFAULT_FORMAT_OPTIONS, from: 'default', error: null }
  const parsed = parseJson(text)
  if (!parsed.ok) {
    return unusable(`isn't valid JSON: ${parsed.error.message}`, {
      line: parsed.error.line,
      column: parsed.error.column,
    })
  }
  const config = parsed.value
  if (!isJsonObject(config)) return unusable('must be a JSON object')
  for (const key of UNSUPPORTED_KEYS) {
    if (Object.hasOwn(config, key)) return unusable(`sets "${key}", which the studio doesn't support`)
  }

  const options: JsonFormatOptions = { ...DEFAULT_FORMAT_OPTIONS }
  const integer = (key: string, min: number): number | string | undefined => {
    if (!Object.hasOwn(config, key)) return undefined
    const v = config[key]
    return typeof v === 'number' && Number.isInteger(v) && v >= min
      ? v
      : `"${key}" must be an integer of at least ${min}`
  }
  const printWidth = integer('printWidth', 1)
  if (typeof printWidth === 'string') return unusable(printWidth)
  if (printWidth !== undefined) options.printWidth = printWidth
  const tabWidth = integer('tabWidth', 0)
  if (typeof tabWidth === 'string') return unusable(tabWidth)
  if (tabWidth !== undefined) options.tabWidth = tabWidth

  for (const key of ['useTabs', 'bracketSpacing'] as const) {
    if (!Object.hasOwn(config, key)) continue
    const v = config[key]
    if (typeof v !== 'boolean') return unusable(`"${key}" must be true or false`)
    options[key] = v
  }

  const choice = (key: string, allowed: string[]): string | undefined | Error => {
    if (!Object.hasOwn(config, key)) return undefined
    const v = config[key]
    return typeof v === 'string' && allowed.includes(v) ? v : new Error(`"${key}" must be one of ${allowed.join(', ')}`)
  }
  const endOfLine = choice('endOfLine', END_OF_LINE)
  if (endOfLine instanceof Error) return unusable(endOfLine.message)
  if (endOfLine !== undefined) options.endOfLine = endOfLine as JsonFormatOptions['endOfLine']
  const objectWrap = choice('objectWrap', OBJECT_WRAP)
  if (objectWrap instanceof Error) return unusable(objectWrap.message)
  if (objectWrap !== undefined) options.objectWrap = objectWrap as JsonFormatOptions['objectWrap']
  const quoteProps = choice('quoteProps', QUOTE_PROPS)
  if (quoteProps instanceof Error) return unusable(quoteProps.message)
  if (quoteProps !== undefined) options.quoteProps = quoteProps as JsonFormatOptions['quoteProps']

  return { options, from: PRETTIERRC, error: null }
}

/** The line ending of the first line break in `text`, or `lf` when it has none. */
function firstLineEnding(text: string | null): 'lf' | 'crlf' | 'cr' {
  const match = text === null ? null : /\r\n|\n|\r/.exec(text)
  if (match === null) return 'lf'
  return match[0] === '\r\n' ? 'crlf' : match[0] === '\r' ? 'cr' : 'lf'
}

async function loadPrettier() {
  try {
    const [prettier, babel, estree] = await Promise.all([
      import('prettier/standalone'),
      import('prettier/plugins/babel'),
      import('prettier/plugins/estree'),
    ])
    return { prettier, plugins: [babel, estree] }
  } catch (cause) {
    throw new StudioError('unreachable', `Couldn't load the formatter; check the dev server (${String(cause)})`)
  }
}

/**
 * The text a save writes: Prettier over `renderJson(value, hints)`, where the hints come from the file's current text
 * (null for a new file).
 */
export async function formatJson(
  value: JsonValue,
  sourceText: string | null,
  options: JsonFormatOptions,
): Promise<string> {
  const parsed = sourceText === null ? null : parseJson(sourceText)
  const hints = parsed?.ok ? parsed.hints : null
  const { prettier, plugins } = await loadPrettier()
  const endOfLine = options.endOfLine === 'auto' ? firstLineEnding(sourceText) : options.endOfLine
  return prettier.format(renderJson(value, hints), { ...options, endOfLine, parser: 'json', plugins })
}
