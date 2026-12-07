import { jsonPreview } from '@/canvas/graph/format'

/** A string as it is, anything else as one-line JSON. */
export function plainValue(value: unknown): string {
  return typeof value === 'string' ? value : jsonPreview(value)
}

/** The members of `entry` other than `known`, each as one-line JSON, in file order. */
export function otherFields(entry: Record<string, unknown>, known: readonly string[]): { key: string; json: string }[] {
  return Object.keys(entry)
    .filter((key) => !known.includes(key))
    .map((key) => ({ key, json: jsonPreview(entry[key]) }))
}
