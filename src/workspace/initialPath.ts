/** The workspace path named by `?workspace=` in a URL query string, if any. */
export function readWorkspaceParam(search: string): string | undefined {
  const value = new URLSearchParams(search).get('workspace')
  return value === null || value.trim() === '' ? undefined : value
}
