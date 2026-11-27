import { Code, Text } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { loadErrorText } from '@/domain/drilldown'

/** An artifact's load error as a message line with its path under it. */
export function LoadErrorNote({ artifact }: { artifact: Artifact }) {
  const error = artifact.loadError
  return (
    <span className="flex flex-col items-start gap-0.5">
      <Text size="2" color="red">
        {error === null ? 'This artifact failed to load.' : loadErrorText(artifact)}
      </Text>
      <Code variant="ghost" size="1" className="break-all">
        {artifact.path}
      </Code>
    </span>
  )
}
