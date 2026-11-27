import { Callout } from '@radix-ui/themes'
import { ExclamationTriangleIcon, InfoCircledIcon } from '@radix-ui/react-icons'
import type { Artifact } from '@/domain/artifacts/types'

/** One line of explanation above a view's content. */
export function Notice({
  color,
  icon,
  children,
}: {
  color: 'amber' | 'red'
  icon: 'info' | 'warning'
  children: string
}) {
  return (
    <Callout.Root color={color} size="1">
      <Callout.Icon>{icon === 'info' ? <InfoCircledIcon /> : <ExclamationTriangleIcon />}</Callout.Icon>
      <Callout.Text>{children}</Callout.Text>
    </Callout.Root>
  )
}

/** The warnings of an artifact that loaded, one notice each; nothing when it has none. */
export function ArtifactNotices({ artifact }: { artifact: Artifact }) {
  return artifact.warnings.map((w) => (
    <Notice key={`${w.code}${w.pointer ?? ''}`} color="amber" icon="warning">
      {w.message}
    </Notice>
  ))
}
