import { useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Pencil1Icon, QuestionMarkCircledIcon } from '@radix-ui/react-icons'
import { Heading } from '@radix-ui/themes'
import { AppChromeContext, type ThemeChoice } from '@/ui/appChrome'
import { isHelpKey } from '@/ui/keys'
import { ShortcutsDialog } from '@/ui/ShortcutsDialog'

const CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

function ThemeSwitch({ theme, onChange }: { theme: ThemeChoice; onChange: (choice: ThemeChoice) => void }) {
  const group = useRef<HTMLDivElement>(null)
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0
    if (step === 0) return
    event.preventDefault()
    const at = CHOICES.findIndex((c) => c.value === theme)
    const next = CHOICES[(at + step + CHOICES.length) % CHOICES.length]
    onChange(next.value)
    const buttons = group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    buttons?.[CHOICES.indexOf(next)]?.focus()
  }
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label="Theme"
      onKeyDown={onKeyDown}
      className="flex shrink-0 gap-0.5 rounded-(--radius-3) bg-(--gray-a4) p-0.5"
    >
      {CHOICES.map(({ value, label }) => {
        const checked = value === theme
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(value)}
            className={`cursor-pointer rounded-(--radius-2) border-0 px-2.5 py-1 text-(length:--font-size-1) font-medium focus-visible:outline-2 outline-offset-1 outline-(--focus-8) ${
              checked
                ? 'bg-(--color-panel-solid) text-(--gray-12) shadow-sm'
                : 'bg-transparent text-(--gray-11) hover:text-(--gray-12)'
            }`}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * The banner of every screen: the studio's name (a link home on an artifact screen), the screen's breadcrumbs as
 * `children`, and the theme switch. It reads the rest from `AppChromeContext`, so a new screen needs no props for it.
 */
export function AppHeader({ children }: { children?: ReactNode }) {
  const { theme, onThemeChange, onHome, edit } = useContext(AppChromeContext)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent): void {
      if (event.defaultPrevented || !isHelpKey(event, event.target)) return
      event.preventDefault()
      setShortcutsOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
  return (
    <header className="flex w-full items-center gap-6 border-b border-(--gray-a5) bg-(--color-panel-solid) px-5 py-2.5">
      <Heading size="3" className="shrink-0 whitespace-nowrap">
        {onHome === null ? (
          'Workflow Studio'
        ) : (
          <a
            href="#/"
            onClick={(event) => {
              event.preventDefault()
              onHome()
            }}
            className="rounded-(--radius-2) text-inherit no-underline hover:underline"
          >
            Workflow Studio
          </a>
        )}
      </Heading>
      <div className="min-w-0 flex-1">{children}</div>
      {edit !== null && (
        <button
          type="button"
          aria-pressed={edit.on}
          onClick={edit.onToggle}
          className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-(--radius-3) border px-2.5 py-1 text-(length:--font-size-1) font-medium focus-visible:outline-2 outline-offset-1 outline-(--focus-8) ${
            edit.on
              ? 'border-(--accent-9) bg-(--accent-9) text-white'
              : 'border-(--gray-a6) bg-transparent text-(--gray-12) hover:bg-(--gray-a3)'
          }`}
        >
          <Pencil1Icon aria-hidden="true" />
          Edit
        </button>
      )}
      <button
        type="button"
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
        onClick={() => setShortcutsOpen(true)}
        className="flex shrink-0 cursor-pointer items-center rounded-(--radius-3) border-0 bg-transparent p-1.5 text-(--gray-11) hover:bg-(--gray-a3) hover:text-(--gray-12) focus-visible:outline-2 outline-offset-1 outline-(--focus-8)"
      >
        <QuestionMarkCircledIcon aria-hidden="true" width={18} height={18} />
      </button>
      <ThemeSwitch theme={theme} onChange={onThemeChange} />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </header>
  )
}
