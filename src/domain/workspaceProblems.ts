import type { Artifact } from '@/domain/artifacts/types'
import type { Workspace } from '@/domain/workspace'

export interface WorkspaceProblemItem {
  severity: 'error' | 'warning'
  bundle: string
  /** Null for a problem of the bundle's manifest, which no artifact holds. */
  artifact: Artifact | null
  /** The workspace-relative path of the file with the problem. */
  path: string
  text: string
}

export interface WorkspaceProblemSummary {
  errors: number
  warnings: number
  /** Errors first, then warnings; each in workspace order. */
  items: WorkspaceProblemItem[]
}

/** Every artifact that failed to load, every manifest that didn't parse, and every warning an artifact carries. */
export function workspaceProblems(ws: Workspace): WorkspaceProblemSummary {
  const errors: WorkspaceProblemItem[] = []
  const warnings: WorkspaceProblemItem[] = []
  for (const bundle of ws.bundles) {
    if (bundle.manifestError) {
      errors.push({
        severity: 'error',
        bundle: bundle.name,
        artifact: null,
        path: `${bundle.name}/manifest.json`,
        text: bundle.manifestError.message,
      })
    }
    for (const artifact of bundle.artifacts) {
      if (artifact.loadError) {
        errors.push({
          severity: 'error',
          bundle: bundle.name,
          artifact,
          path: artifact.path,
          text: artifact.loadError.message,
        })
      }
      for (const warning of artifact.warnings) {
        warnings.push({
          severity: 'warning',
          bundle: bundle.name,
          artifact,
          path: artifact.path,
          text: warning.message,
        })
      }
    }
  }
  return { errors: errors.length, warnings: warnings.length, items: [...errors, ...warnings] }
}
