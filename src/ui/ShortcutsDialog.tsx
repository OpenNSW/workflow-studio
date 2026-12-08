import { Fragment } from 'react'
import { Dialog, Heading } from '@radix-ui/themes'
import { keyLabel, SHORTCUT_GROUPS } from '@/ui/shortcuts'

const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

function Keys({ keys, mac }: { keys: readonly string[]; mac: boolean }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {keys.map((key, i) => (
        <kbd
          key={`${key}:${i}`}
          className="min-w-5 rounded-(--radius-1) border border-(--gray-a6) bg-(--gray-a2) px-1.5 text-center font-mono text-(length:--font-size-1)"
        >
          {keyLabel(key, mac)}
        </kbd>
      ))}
    </span>
  )
}

/** The keyboard shortcuts, in a dialog that "?" and the header's button open. */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const mac = isMac()
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Content maxWidth="560px" aria-describedby={undefined}>
        <Dialog.Title>Keyboard shortcuts</Dialog.Title>
        <div className="flex flex-col gap-4">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} aria-label={group.title} className="flex flex-col gap-1.5">
              <Heading as="h3" size="2" color="gray">
                {group.title}
              </Heading>
              <dl className="m-0 grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1.5">
                {group.shortcuts.map((shortcut) => (
                  <Fragment key={shortcut.does}>
                    <dt className="flex flex-wrap items-center gap-1 whitespace-nowrap">
                      {shortcut.keys.map((keys, i) => (
                        <Fragment key={keys.join('+')}>
                          {i > 0 && <span className="text-(length:--font-size-1) text-(--gray-10)">or</span>}
                          <Keys keys={keys} mac={mac} />
                        </Fragment>
                      ))}
                    </dt>
                    <dd className="m-0 text-(length:--font-size-2) text-(--gray-11)">{shortcut.does}</dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <div className="mt-4 flex justify-end">
          <Dialog.Close>
            <button
              type="button"
              className="cursor-pointer rounded-(--radius-2) border border-(--gray-a6) bg-transparent px-3 py-1 text-(length:--font-size-2) hover:bg-(--gray-a3)"
            >
              Close
            </button>
          </Dialog.Close>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  )
}
