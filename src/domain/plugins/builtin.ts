const files = import.meta.glob<string>('./builtin/*.json', { query: '?raw', import: 'default', eager: true })

/** The descriptors that ship with the studio, as `builtin/<TASK_TYPE>.json`, sorted by path. */
export const BUILTIN_DESCRIPTOR_FILES: readonly { path: string; text: string }[] = Object.entries(files)
  .map(([key, text]) => ({ path: key.replace(/^\.\//, ''), text }))
  .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
