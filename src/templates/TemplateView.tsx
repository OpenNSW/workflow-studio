import { FieldLockContext } from '@/ui/fieldLock'
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, Callout, Heading, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { OpenedWorkspace } from '@/client/studioClient'
import { TemplateDraftsContext } from '@/app/templateDrafts'
import { useUnsavedGuard, useUnsavedGuardState } from '@/app/unsavedGuard'
import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { mergeWritten } from '@/domain/change'
import { loadLevelPins } from '@/domain/editorMeta'
import { notFoundMessage } from '@/domain/drilldown'
import type { SaveProblem } from '@/domain/saveCheck'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { commandKeyAction } from '@/ui/keys'
import { FieldCommitContext, type FieldCommitApi, type Refusal } from '@/ui/fieldCommitContext'
import { LoadErrorNote } from '@/task/LoadErrorNote'
import { ProblemsButton } from '@/problems/ProblemsButton'
import { ProblemsPanel } from '@/problems/ProblemsPanel'
import { focusProblemField } from '@/problems/focusProblemField'
import { useProblems } from '@/problems/useProblems'
import { PathText } from '@/ui/PathText'
import { FormEditor } from '@/templates/FormEditor'
import { RenderConfigEditor } from '@/templates/RenderConfigEditor'
import { StepTemplateEditor } from '@/templates/StepTemplateEditor'
import { TaskTemplateEditor, type EditorProps } from '@/templates/TaskTemplateEditor'
import { useTemplateDraft, type TemplateDraft } from '@/templates/useTemplateDraft'

export interface TemplateViewProps {
  opened: OpenedWorkspace
  /** The task template, step template, render config or form to edit. */
  target: ArtifactRef
  /** Turns the app's workspace into the one after a save; without it a save still writes, and the app isn't told. */
  onWorkspaceChange?: (update: (current: Workspace) => Workspace) => void
  /** Shows the file's fields as values that can't be changed, and offers no Save. */
  readOnly?: boolean
}

type EditorKind = 'Task template' | 'Step template' | 'Render config' | 'Form'

interface Kind {
  label: EditorKind
  Editor: (props: EditorProps) => ReactNode
}

/** The editor an artifact gets, or null for one this view doesn't edit. */
function editorFor(artifact: Artifact): Kind | null {
  const model = artifact.model
  if (model?.kind === 'task_template') return { label: 'Task template', Editor: TaskTemplateEditor }
  if (model?.kind === 'subtask_template') return { label: 'Step template', Editor: StepTemplateEditor }
  if (model?.kind === 'generic_template' && model.shape === 'render_config') {
    return { label: 'Render config', Editor: RenderConfigEditor }
  }
  if (model?.kind === 'generic_template' && model.shape === 'form') return { label: 'Form', Editor: FormEditor }
  return null
}

function Notice({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <Callout.Root color={alert ? 'red' : 'amber'} size="1" role={alert ? 'alert' : undefined}>
      <Callout.Icon>
        <ExclamationTriangleIcon />
      </Callout.Icon>
      <Callout.Text>{children}</Callout.Text>
    </Callout.Root>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-8">{children}</div>
}

const NO_PINS: ReadonlyMap<string, 'macro' | 'task'> = new Map()

interface Message {
  text: string
  problems: SaveProblem[]
  /** The draft the message is about; an edit makes it stale. */
  about: unknown
}

function Editing({
  workspace,
  store,
  artifact,
  kind,
  onWorkspaceChange,
  readOnly,
}: {
  workspace: Workspace
  store: OpenedWorkspace['store']
  artifact: Artifact
  kind: Kind
  onWorkspaceChange: TemplateViewProps['onWorkspaceChange']
  readOnly: boolean
}) {
  const drafts = useContext(TemplateDraftsContext)
  const guard = useUnsavedGuardState()
  const draft: TemplateDraft = useTemplateDraft(artifact)
  const { path } = artifact
  const sessionKey = `template:${path}`
  useUnsavedGuard(draft.dirty, `Unsaved changes to ${kind.label.toLowerCase()} ${artifact.ref.id}`, {
    sessionKey,
    onDiscard: () => drafts.drop(path),
  })
  useEffect(() => {
    guard.setBusy(sessionKey, draft.saving)
    return () => guard.setBusy(sessionKey, false)
  }, [guard, sessionKey, draft.saving])

  // Level pins decide how a workflow reads, and so what its templates' problems are; without them the problems are the
  // unpinned ones.
  const [pins, setPins] = useState<ReadonlyMap<string, 'macro' | 'task'>>(NO_PINS)
  const [pinsError, setPinsError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    loadLevelPins(store, workspace).then(
      (loaded) => {
        if (cancelled) return
        setPins(loaded.pins)
        const [first] = loaded.errors.values()
        setPinsError(first === undefined ? null : first.message)
      },
      (e: unknown) => {
        if (cancelled) return
        setPins(NO_PINS)
        setPinsError(e instanceof Error ? e.message : String(e))
      },
    )
    return () => {
      cancelled = true
    }
  }, [store, workspace])
  const edits = useMemo(() => [{ ref: artifact.ref, value: draft.draft }], [artifact.ref, draft.draft])
  const scope = useMemo(() => [artifact.ref], [artifact.ref])
  const found = useProblems({ workspace, pins, edits, scope })
  const [showProblems, setShowProblems] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const [message, setMessage] = useState<Message | null>(null)
  const [saved, setSaved] = useState(false)
  const shown = message !== null && message.about === draft.draft ? message : null
  const [seen, setSeen] = useState(draft.draft)
  if (seen !== draft.draft) {
    setSeen(draft.draft)
    setSaved(false)
  }

  // A field with an uncommitted text commits first, so Save writes what is on screen.
  const commit = useRef<(() => Refusal | null) | null>(null)
  const commitApi = useMemo<FieldCommitApi>(
    () => ({
      register: (fn) => {
        commit.current = fn
      },
    }),
    [],
  )
  const saveNow = useRef(async () => {})
  useEffect(() => {
    saveNow.current = async () => {
      if (draft.saving) return
      const refused = commit.current?.() ?? null
      if (refused !== null) {
        setMessage({ text: `Not saved: ${refused.message}`, problems: [], about: draft.draft })
        return
      }
      const outcome = await draft.save(workspace, store, pins)
      if (outcome.saved) {
        setMessage(null)
        setSaved(true)
        if (outcome.applied.written) onWorkspaceChange?.((cur) => mergeWritten(cur, outcome.parts, outcome.applied))
      } else {
        setMessage({ text: outcome.refused, problems: outcome.problems ?? [], about: draft.draft })
        if (outcome.problems !== undefined) setShowProblems(true)
      }
    }
  })
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (readOnly || commandKeyAction(event) !== 'save') return
      event.preventDefault()
      void saveNow.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [readOnly])

  const status = draft.saving ? 'Saving…' : draft.dirty ? 'Unsaved changes' : saved ? 'Saved' : 'No changes'
  const { Editor } = kind
  return (
    <FieldCommitContext.Provider value={commitApi}>
      <form
        ref={form}
        aria-label={`${kind.label} ${artifact.ref.id}`}
        className="flex flex-col"
        onSubmit={(e) => e.preventDefault()}
      >
        <div className="sticky top-0 z-[1] flex flex-wrap items-center gap-4 border-b border-(--gray-a5) bg-(--color-panel-solid) px-6 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <Text size="1" color="gray" weight="medium">
              {kind.label}
            </Text>
            <Heading as="h2" size="4" className="[overflow-wrap:anywhere]">
              {artifact.ref.id}
            </Heading>
            <PathText path={path} />
          </div>
          {!readOnly && (
            <Text role="status" size="2" color={draft.dirty ? 'amber' : 'gray'}>
              {status}
            </Text>
          )}
          <ProblemsButton
            counts={found.counts}
            expanded={showProblems}
            onToggle={() => setShowProblems((open) => !open)}
          />
          {!readOnly && (
            <Button
              type="button"
              disabled={draft.saving || (!draft.dirty && draft.problems.length === 0)}
              onClick={() => void saveNow.current()}
            >
              Save
            </Button>
          )}
        </div>
        {showProblems && (
          <div className="border-b border-(--gray-a5)">
            <ProblemsPanel
              problems={found.problems}
              failure={found.failure}
              onActivate={(problem) => {
                if (form.current !== null) focusProblemField(form.current, problem)
              }}
            />
          </div>
        )}
        <fieldset disabled={draft.saving} className="m-0 flex min-w-0 flex-col gap-4 border-0 px-6 py-5">
          {pinsError !== null && (
            <Notice>{`Couldn’t read the level pins: ${pinsError}. Problems are shown as for workflows with no pinned level.`}</Notice>
          )}
          {shown !== null && (
            <Notice alert>
              {shown.text}
              {shown.problems.length > 1 && (
                <span className="mt-1 flex flex-col gap-1">
                  {shown.problems.map((p, i) => (
                    <span key={i}>{`${p.message} (${p.path})`}</span>
                  ))}
                </span>
              )}
            </Notice>
          )}
          {draft.problems.length > 0 && (
            <Notice>
              {`TNSW's loader would refuse this file, so it can't be saved until this is fixed: ${draft.problems
                .map((p) => `${p.pointer} ${p.message}`)
                .join('; ')}`}
            </Notice>
          )}
          <FieldLockContext.Provider value={readOnly}>
            <Editor workspace={workspace} artifact={artifact} draft={draft} />
          </FieldLockContext.Provider>
        </fieldset>
      </form>
    </FieldCommitContext.Provider>
  )
}

/** The editor of a task template, step template, render config or form. */
export function TemplateView({ opened, target, onWorkspaceChange, readOnly = false }: TemplateViewProps) {
  const { workspace, store } = opened
  const artifact = findArtifact(workspace, target)
  if (artifact === undefined) {
    return (
      <Centered>
        <Notice alert>{notFoundMessage(workspace, [target.kind], target.id, target.bundle)}</Notice>
      </Centered>
    )
  }
  if (artifact.loadError !== null) {
    return (
      <Centered>
        <Notice alert>
          <LoadErrorNote artifact={artifact} />
        </Notice>
      </Centered>
    )
  }
  const kind = editorFor(artifact)
  if (kind === null) {
    return (
      <Centered>
        <Notice>{`${artifact.ref.id} isn't a task template, step template, render config or form, so it can't be edited here.`}</Notice>
      </Centered>
    )
  }
  return (
    <div className="h-full overflow-auto">
      <Editing
        // Another mode starts from the file, so a draft that was thrown away on leaving edit mode doesn't show.
        key={`${artifact.path}:${readOnly}`}
        workspace={workspace}
        store={store}
        artifact={artifact}
        kind={kind}
        onWorkspaceChange={onWorkspaceChange}
        readOnly={readOnly}
      />
    </div>
  )
}
