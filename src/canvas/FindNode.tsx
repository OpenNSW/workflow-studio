import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { MagnifyingGlassIcon } from '@radix-ui/react-icons'
import { Text, TextField } from '@radix-ui/themes'
import { findNodes, type FoundNode } from '@/canvas/graph/findNode'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'

/**
 * A search box over the workflow's nodes: it matches titles, ids and template ids as the user types and lists the best
 * matches. Arrow keys move through the list, Enter or a click picks one and Escape closes the box.
 */
export function FindNode({
  graph,
  titles,
  hiddenIn,
  onPick,
  onClose,
}: {
  graph: WorkflowGraph
  titles: ReadonlyMap<number, string>
  /** For a node hidden in a collapsed region, the split of that region. */
  hiddenIn: ReadonlyMap<number, number>
  onPick: (found: FoundNode) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const found = useMemo(() => findNodes(graph, titles, query, hiddenIn), [graph, titles, query, hiddenIn])
  const current = found[Math.min(active, found.length - 1)]

  useEffect(() => {
    input.current?.focus()
  }, [])

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    switch (event.key) {
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      case 'ArrowDown':
        event.preventDefault()
        setActive(Math.min(active + 1, found.length - 1))
        return
      case 'ArrowUp':
        event.preventDefault()
        setActive(Math.max(active - 1, 0))
        return
      case 'Enter':
        event.preventDefault()
        if (current !== undefined) onPick(current)
        return
    }
  }

  return (
    <div className="flex w-80 flex-col gap-1 rounded-(--radius-3) border border-(--gray-a6) bg-(--color-panel-solid) p-2 shadow-4">
      <TextField.Root
        ref={input}
        role="combobox"
        aria-label="Find node"
        aria-expanded={found.length > 0}
        aria-controls={listId}
        aria-activedescendant={current === undefined ? undefined : `${listId}-${current.index}`}
        aria-autocomplete="list"
        size="2"
        placeholder="Find a node by name or id"
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
        }}
        onKeyDown={onKeyDown}
      >
        <TextField.Slot>
          <MagnifyingGlassIcon />
        </TextField.Slot>
      </TextField.Root>
      {query.trim() !== '' && found.length === 0 && (
        <Text size="2" color="gray" role="status" className="px-2 py-1">
          {`No node matches “${query.trim()}”`}
        </Text>
      )}
      {found.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching nodes"
          className="m-0 flex max-h-72 list-none flex-col overflow-y-auto p-0"
        >
          {found.map((f, i) => (
            <li
              key={f.index}
              id={`${listId}-${f.index}`}
              role="option"
              aria-selected={f === current}
              onClick={() => onPick(f)}
              onMouseMove={() => setActive(i)}
              className={`flex cursor-pointer flex-col gap-0.5 rounded-(--radius-2) px-2 py-1.5 ${
                f === current ? 'bg-(--accent-a4)' : ''
              }`}
            >
              <span className="text-(length:--font-size-2) leading-tight">{f.title}</span>
              <span className="font-mono text-(length:--font-size-1) text-(--gray-11)">
                {f.id}
                {f.inRegion !== null && ' · in a collapsed region'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
