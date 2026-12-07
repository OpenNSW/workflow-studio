import { Text } from '@radix-ui/themes'

/** A sentence in `color`, with the raw text it was made from behind a closed "Details" disclosure. */
export function ErrorDetails({
  summary,
  detail,
  color = 'red',
}: {
  summary: string
  detail: string | null
  color?: 'red' | 'amber'
}) {
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5">
      <Text size="2" color={color}>
        {summary}
      </Text>
      {detail !== null && detail !== '' && (
        <details className="min-w-0 max-w-full">
          <summary className="cursor-pointer text-(length:--font-size-1) text-(--gray-11)">Details</summary>
          <Text as="p" size="1" color="gray" className="m-0 mt-1 [overflow-wrap:anywhere]">
            {detail}
          </Text>
        </details>
      )}
    </span>
  )
}
