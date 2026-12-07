import { StudioError } from '@/domain/storage'

/** Why opening or creating the workspace at `path` failed: one sentence, and the raw message when it says more. */
export function openFailureText(e: unknown, path: string): { summary: string; detail: string | null } {
  const raw = e instanceof Error ? e.message : String(e)
  if (e instanceof StudioError && e.code === 'not_found') {
    return { summary: `There’s no folder at ${path}. Check the path, or create a new workspace.`, detail: raw }
  }
  return { summary: raw, detail: null }
}
