import type { Artifact } from '@/domain/artifacts/types'
import { plainLoadError } from '@/domain/drilldown'
import { ErrorDetails } from '@/ui/ErrorDetails'
import { PathText } from '@/ui/PathText'

/** An artifact's load error as a sentence, its raw text behind Details, and its path under it; nothing for an artifact that loaded. */
export function LoadErrorNote({ artifact }: { artifact: Artifact }) {
  if (artifact.loadError === null) return null
  const { summary, detail } = plainLoadError(artifact.loadError, artifact.ref.kind)
  return (
    <span className="flex min-w-0 flex-col items-start gap-1">
      <ErrorDetails summary={summary} detail={detail} />
      <PathText path={artifact.path} />
    </span>
  )
}
