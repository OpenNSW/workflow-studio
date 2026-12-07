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

/**
 * The problems and warnings of an artifact that loaded, one notice each; nothing when it has none. A problem is a rule of
 * core's parse step that the file breaks, which the studio won't write until it is fixed.
 */
export function ArtifactNotices({ artifact }: { artifact: Artifact }) {
  return (
    <>
      {artifact.problems.map((p) => (
        <Notice key={`${p.code}${p.pointer}`} color="red" icon="warning">
          {`${p.pointer} ${p.message}. TNSW would refuse this file.`}
        </Notice>
      ))}
      {artifact.warnings.map((w) => (
        <Notice key={`${w.code}${w.pointer ?? ''}`} color="amber" icon="warning">
          {w.message}
        </Notice>
      ))}
    </>
  )
}
