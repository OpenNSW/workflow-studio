import { useState, type ReactNode } from 'react'
import { CheckIcon, CopyIcon, FileIcon } from '@radix-ui/react-icons'
import { Code, Heading, IconButton, Text } from '@radix-ui/themes'
import { breakable } from '@/ui/breakable'

/** A small button that copies `text`; its tooltip says when it has. */
function CopyButton({ text, label, title, icon }: { text: string; label: string; title: string; icon: ReactNode }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  function copy(): void {
    void navigator.clipboard.writeText(text).then(
      () => {
        setState('copied')
        window.setTimeout(() => setState('idle'), 1500)
      },
      () => setState('failed'),
    )
  }
  return (
    <IconButton
      size="1"
      variant="ghost"
      color="gray"
      aria-label={label}
      title={state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : title}
      onClick={copy}
    >
      {state === 'copied' ? <CheckIcon /> : icon}
    </IconButton>
  )
}

/**
 * An object's id, small and monospaced, with a button that copies it; with `path`, a file button whose tooltip is the
 * path and which copies it. Without `showId` only the buttons show, for an id already on screen.
 */
export function IdLine({ id, path, showId = true }: { id?: string; path?: string; showId?: boolean }) {
  if (id === undefined && path === undefined) return null
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {id !== undefined && showId && (
        <Code variant="ghost" size="1" color="gray" className="min-w-0 [overflow-wrap:break-word]">
          {breakable(id)}
        </Code>
      )}
      {id !== undefined && <CopyButton text={id} label={`Copy id ${id}`} title="Copy id" icon={<CopyIcon />} />}
      {path !== undefined && <CopyButton text={path} label={`Copy path ${path}`} title={path} icon={<FileIcon />} />}
    </span>
  )
}

export interface ObjectHeaderProps {
  /** What the object is, as a small caption: `Task template`, `Render config`. */
  kind: string
  /** The object's human title; its id when it has none. */
  title: string
  id: string
  /** The file the object is read from. */
  path?: string
  level?: '2' | '3'
}

/**
 * The top of one object in a panel: a kind caption, its title as the heading, then its id once with copy buttons for
 * the id and the file path. A title that is only the id is not repeated on the id line.
 */
export function ObjectHeader({ kind, title, id, path, level = '2' }: ObjectHeaderProps) {
  const titled = title !== id
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <Text size="1" color="gray" weight="medium" className="tracking-wide uppercase">
        {kind}
      </Text>
      {titled ? (
        <>
          <Heading as={level === '2' ? 'h2' : 'h3'} size="4" className="[overflow-wrap:break-word]">
            {title}
          </Heading>
          <IdLine id={id} path={path} />
        </>
      ) : (
        // An id as the heading keeps its copy buttons beside it rather than on a line of their own.
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <Heading as={level === '2' ? 'h2' : 'h3'} size="4" className="min-w-0 [overflow-wrap:break-word]">
            <span className="font-mono text-[0.9em]">{breakable(id)}</span>
          </Heading>
          <IdLine id={id} showId={false} path={path} />
        </span>
      )}
    </div>
  )
}
