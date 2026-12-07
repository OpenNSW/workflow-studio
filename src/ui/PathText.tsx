import { useState } from 'react'
import { CheckIcon, CopyIcon } from '@radix-ui/react-icons'
import { IconButton, Text } from '@radix-ui/themes'

/**
 * A file path on one line. A path too long for its room loses its start, so the file name stays visible, and the full
 * path is in the tooltip. With `copy`, a button copies it.
 */
export function PathText({ path, copy = false, size = '1' }: { path: string; copy?: boolean; size?: '1' | '2' }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  function copyPath(): void {
    void navigator.clipboard.writeText(path).then(
      () => {
        setState('copied')
        window.setTimeout(() => setState('idle'), 1500)
      },
      () => setState('failed'),
    )
  }
  const hint = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy path'
  return (
    <span className="flex min-w-0 items-center gap-1">
      <Text
        size={size}
        color="gray"
        title={path}
        dir="rtl"
        className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-left font-mono"
      >
        <bdi>{path}</bdi>
      </Text>
      {copy && (
        <IconButton size="1" variant="ghost" color="gray" aria-label="Copy path" title={hint} onClick={copyPath}>
          {state === 'copied' ? <CheckIcon /> : <CopyIcon />}
        </IconButton>
      )}
    </span>
  )
}
