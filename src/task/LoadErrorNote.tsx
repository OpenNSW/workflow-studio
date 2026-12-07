import { Code, Text } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { loadErrorText } from '@/domain/drilldown'

/** An artifact's load error as a message with its path under it; nothing for an artifact that loaded. */
export function LoadErrorNote({ artifact }: { artifact: Artifact }) {
  if (artifact.loadError === null) return null
  return (
    <span className="flex flex-col items-start gap-0.5">
      <Text size="2" color="red">
        {loadErrorText(artifact)}
      </Text>
      <Code variant="ghost" size="1" className="break-all">
        {artifact.path}
      </Code>
    </span>
  )
}
