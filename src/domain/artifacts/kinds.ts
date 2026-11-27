import type { ArtifactKind } from '@/domain/artifacts/types'

export interface KindRules {
  /** `json` kinds are parsed and checked; `text` kinds are kept as written. */
  format: 'json' | 'text'
  /** The file extensions a file of this kind may have. */
  extensions: readonly string[]
  /** TNSW rejects a file of this kind without a non-empty string `id`. */
  requiresId: boolean
  /** A file whose `id` differs from its manifest row's gets an `id_mismatch` warning. */
  rowIdWarning: boolean
  /** The studio can create a new file of this kind. */
  creatable: boolean
}

/** The one place that says what each artifact kind is; the compiler demands a row for every kind. */
export const KIND_RULES: Record<ArtifactKind, KindRules> = {
  workflow: { format: 'json', extensions: ['.json'], requiresId: true, rowIdWarning: true, creatable: true },
  task_template: { format: 'json', extensions: ['.json'], requiresId: true, rowIdWarning: true, creatable: true },
  subtask_template: { format: 'json', extensions: ['.json'], requiresId: true, rowIdWarning: true, creatable: true },
  generic_template: { format: 'json', extensions: ['.json'], requiresId: false, rowIdWarning: true, creatable: true },
  static_data: { format: 'json', extensions: ['.json'], requiresId: false, rowIdWarning: false, creatable: false },
  html_template: {
    format: 'text',
    extensions: ['.gohtml', '.html'],
    requiresId: false,
    rowIdWarning: false,
    creatable: true,
  },
}

/** The rules for a manifest row's kind; undefined for a kind the studio doesn't know. */
export function rulesFor(kind: string): KindRules | undefined {
  return Object.hasOwn(KIND_RULES, kind) ? KIND_RULES[kind as ArtifactKind] : undefined
}
