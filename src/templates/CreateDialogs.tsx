import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Button, Callout, Dialog, Flex, Text, TextField } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { WorkflowEditSeam } from '@/canvas/useWorkflowEditor'
import type { Artifact, ArtifactRef, WorkflowNode } from '@/domain/artifacts/types'
import { applyPrepared, mergeWritten, prepareChain, type PrepareStep, type AppliedChange } from '@/domain/change'
import { taskTarget, type OpenTarget } from '@/domain/drilldown'
import { loadLevelPins } from '@/domain/editorMeta'
import { findEntry, type CatalogueEntry } from '@/domain/plugins/catalogue'
import { buildReferenceIndex } from '@/domain/references'
import { gateSave, SaveCheckError } from '@/domain/saveCheck'
import { StudioError, type WorkspaceStore } from '@/domain/storage'
import { getAt } from '@/domain/json/edit'
import type { JsonParseError, JsonValue } from '@/domain/json/parse'
import { askedProperties, blockingProperties, prefillProperties } from '@/domain/templates/step'
import { createStepSteps, createTaskSteps, defaultTaskId } from '@/domain/templates/create'
import { PluginPropertiesForm } from '@/templates/PluginPropertiesForm'
import type { Workspace } from '@/domain/workspace'
import { CONFLICT_MESSAGE } from '@/domain/workflowEdit/saveSteps'

type Update = (update: (current: Workspace) => Workspace) => void

interface Props {
  /** The workspace as it is on disk: the files are prepared against it. */
  workspace: Workspace
  /** The workflow with the node, as the editor shows it, with its unsaved edits. */
  workflow: Artifact
  nodeIndex: number
  seam: WorkflowEditSeam
  store: WorkspaceStore
  onWorkspaceChange: Update
  onClose: () => void
}

export interface CreateTaskDialogProps extends Props {
  /** Opens what was created: the task view of the new task. */
  onCreated: (target: OpenTarget) => void
}

export interface CreateStepDialogProps extends Props {
  onCreated: (step: ArtifactRef) => void
}

const dirName = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
const joinPath = (dir: string, name: string): string => (dir === '' ? name : `${dir}/${name}`)

function nodeOf(
  workflow: Artifact,
  nodeIndex: number,
): { id: string; name: string; templateId: string; node: WorkflowNode } {
  const found = workflow.model?.kind === 'workflow' ? workflow.model.value.nodes[nodeIndex] : undefined
  const node = found
  return {
    node: found ?? { id: '', type: 'TASK' },
    id: node?.id ?? '',
    name: typeof node?.name === 'string' ? node.name : '',
    templateId: typeof node?.task_template_id === 'string' ? node.task_template_id : '',
  }
}

function FieldRow({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <Flex direction="column" gap="1">
      <Text as="label" htmlFor={id} size="2" weight="medium">
        {label}
      </Text>
      {children}
      {hint !== undefined && (
        <Text size="1" color="gray">
          {hint}
        </Text>
      )}
    </Flex>
  )
}

function Failure({ children }: { children: ReactNode }) {
  return (
    <Callout.Root color="red" size="1" role="alert">
      <Callout.Icon>
        <ExclamationTriangleIcon />
      </Callout.Icon>
      <Callout.Text>{children}</Callout.Text>
    </Callout.Root>
  )
}

interface StepProperties {
  /** The step template as the form edits it: `plugin_properties` starts as the plugin's `x-prefill` ones. */
  value: JsonValue
  loaded: JsonValue
  edit: (f: (value: JsonValue) => JsonValue) => { message: string } | null
  onJsonError: (pointer: string, error: JsonParseError | null) => void
  /** The properties the author must give: required, or required by the node's inputs, with no prefill. */
  asked: string[]
  /** What TNSW would still refuse in `value`, or text that doesn't parse. */
  missing: boolean
}

/** The `plugin_properties` of the step being created, restarted whenever the plugin changes. */
function useStepProperties(entry: CatalogueEntry | null, node: WorkflowNode): StepProperties {
  const typeKey = entry?.descriptor.taskType ?? ''
  const start = (): JsonValue => ({
    task_type: typeKey,
    plugin_properties: entry === null ? {} : prefillProperties(entry),
  })
  const initial = () => ({ typeKey, loaded: start(), value: start(), errors: new Map<string, JsonParseError>() })
  const [state, setState] = useState(initial)
  if (state.typeKey !== typeKey) setState(initial())
  // One event makes one edit, and React renders between events, so `state` is the latest.
  const edit = (f: (value: JsonValue) => JsonValue): { message: string } | null => {
    try {
      setState({ ...state, value: f(state.value) })
      return null
    } catch (e) {
      if (e instanceof StudioError) return { message: e.message }
      throw e
    }
  }
  const onJsonError = (pointer: string, error: JsonParseError | null): void => {
    const errors = new Map(state.errors)
    if (error === null) errors.delete(pointer)
    else errors.set(pointer, error)
    setState({ ...state, errors })
  }
  const asked = entry === null ? [] : askedProperties(entry, node)
  const props = getAt(state.value, ['plugin_properties']) ?? {}
  const missing = entry !== null && (blockingProperties(entry, props, node).length > 0 || state.errors.size > 0)
  return { value: state.value, loaded: state.loaded, edit, onJsonError, asked, missing }
}

/** The step as the properties form needs to know it: where it will be. It is not in the workspace. */
function stepStandIn(bundle: string, id: string): Artifact {
  return {
    ref: { bundle, kind: 'subtask_template', id, version: '' },
    path: '',
    rowPath: '',
    model: null,
    loadError: null,
    warnings: [],
    problems: [],
    source: null,
  }
}

function failureText(e: unknown): string {
  if (e instanceof SaveCheckError) {
    return `Nothing was created: ${e.problems.map((p) => `${p.message} (${p.path})`).join('; ')}`
  }
  // TODO(#31): a stale editor session also needs #5's "copy my JSON" and "discard and reload" buttons; the seam doesn't expose them, so the dialog shows the message alone.
  if (e instanceof StudioError && e.code === 'conflict') return CONFLICT_MESSAGE(e.path ?? '')
  return e instanceof Error ? e.message : String(e)
}

/**
 * Prepares `files` and the workflow edit (the node's `task_template_id`) as one chain, checks it and writes it as one
 * change. The editor stays locked from before the steps are built until the edit is committed or the flow fails.
 */
async function createWithNode(args: {
  workspace: Workspace
  store: WorkspaceStore
  seam: WorkflowEditSeam
  files: PrepareStep[]
  nodeId: string
  templateId: string
  summary: string
  pins: ReadonlyMap<string, 'macro' | 'task'>
  onWorkspaceChange: Update
}): Promise<void> {
  const { workspace, store, seam, nodeId, templateId } = args
  const release = seam.lock()
  try {
    const parts = await prepareChain(workspace, [...args.files, ...seam.saveStepsWith(nodeId, templateId)])
    // The check applies the layouts the parts write over the pins on disk.
    gateSave(parts, { pins: args.pins })
    const applied: AppliedChange = await applyPrepared(store, parts, args.summary)
    seam.commitSaved(applied, nodeId, templateId)
    args.onWorkspaceChange((cur) => mergeWritten(cur, parts, applied))
  } finally {
    release()
  }
}

/**
 * The levels of the layouts on disk, read once when a dialog opens. The save check needs the edited workflow's level
 * when the change doesn't write its layout, and the dialog reads it here, not per save, so a Create is one store read
 * at open and none while it runs.
 */
function useLevelPins(workspace: Workspace, store: WorkspaceStore) {
  const [state, setState] = useState<{ pins: ReadonlyMap<string, 'macro' | 'task'> } | { error: string } | null>(null)
  useEffect(() => {
    let cancelled = false
    loadLevelPins(store, workspace).then(
      (read) => {
        if (!cancelled) setState({ pins: read.pins })
      },
      (e: unknown) => {
        if (!cancelled) setState({ error: e instanceof Error ? e.message : String(e) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [workspace, store])
  return state
}

function DialogShell({
  title,
  description,
  onClose,
  onSubmit,
  busy,
  canCreate,
  error,
  children,
}: {
  title: string
  description: string
  onClose: () => void
  onSubmit: (event: FormEvent) => void
  busy: boolean
  canCreate: boolean
  error: string | null
  children: ReactNode
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <Dialog.Content maxWidth="520px">
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="4">
          {description}
        </Dialog.Description>
        <form onSubmit={onSubmit}>
          <Flex direction="column" gap="4">
            {children}
            {error !== null && <Failure>{error}</Failure>}
            <Flex gap="3" justify="end">
              <Button type="button" variant="soft" color="gray" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={busy} disabled={!canCreate}>
                Create
              </Button>
            </Flex>
          </Flex>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  )
}

/**
 * Creates the task template, task-level workflow and render config behind a macro `TASK` node, and sets the node's
 * `task_template_id`, in one change together with the editor's unsaved edits.
 */
export function CreateTaskDialog({
  workspace,
  workflow,
  nodeIndex,
  seam,
  store,
  onWorkspaceChange,
  onCreated,
  onClose,
}: CreateTaskDialogProps) {
  const node = nodeOf(workflow, nodeIndex)
  const ids = useId()
  const [id, setId] = useState(node.templateId !== '' ? node.templateId : defaultTaskId(node.id))
  const [folder, setFolder] = useState<string | null>(null)
  const [type, setType] = useState('APPLICATION')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pinsState = useLevelPins(workspace, store)
  const shownFolder = folder ?? joinPath(dirName(workflow.rowPath), id.trim())
  const ready = pinsState !== null && 'pins' in pinsState

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (pinsState === null || !('pins' in pinsState)) return
    setBusy(true)
    setError(null)
    const newId = id.trim()
    try {
      await createWithNode({
        workspace,
        store,
        seam,
        files: createTaskSteps({
          bundle: workflow.ref.bundle,
          macro: workflow.ref,
          id: newId,
          folder: shownFolder.trim(),
          type: type.trim(),
          title: node.name !== '' ? node.name : node.id,
        }),
        nodeId: node.id,
        templateId: newId,
        summary: `Create task ${newId}`,
        pins: pinsState.pins,
        onWorkspaceChange,
      })
      onCreated(taskTarget(workflow.ref.bundle, newId))
      onClose()
    } catch (e) {
      setError(failureText(e))
      setBusy(false)
    }
  }

  return (
    <DialogShell
      title="Create task"
      description="Writes a task template, a task workflow (START to END) and an empty render config, and points the node at the new task."
      onClose={onClose}
      onSubmit={(e) => void submit(e)}
      busy={busy}
      canCreate={ready && id.trim() !== '' && type.trim() !== ''}
      error={
        error ?? (pinsState !== null && 'error' in pinsState ? `Couldn’t read the layouts: ${pinsState.error}` : null)
      }
    >
      <FieldRow id={`${ids}-id`} label="Task id" hint="Names the task template and its task workflow.">
        <TextField.Root
          id={`${ids}-id`}
          value={id}
          onChange={(e) => setId(e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
      </FieldRow>
      <FieldRow id={`${ids}-folder`} label="Folder" hint="Relative to the bundle.">
        <TextField.Root
          id={`${ids}-folder`}
          value={shownFolder}
          onChange={(e) => setFolder(e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
      </FieldRow>
      <FieldRow id={`${ids}-type`} label="Type" hint="The task template's type, copied to the render config.">
        <TextField.Root
          id={`${ids}-type`}
          value={type}
          onChange={(e) => setType(e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
      </FieldRow>
    </DialogShell>
  )
}

/**
 * Creates a step template behind a task-level `TASK` node, with the plugin's `x-prefill` properties, and sets the node's
 * `task_template_id`, in one change together with the editor's unsaved edits.
 */
export function CreateStepDialog({
  workspace,
  workflow,
  nodeIndex,
  seam,
  store,
  onWorkspaceChange,
  onCreated,
  onClose,
}: CreateStepDialogProps) {
  const node = nodeOf(workflow, nodeIndex)
  const ids = useId()
  const taskId = useMemo(() => {
    const index = buildReferenceIndex(workspace)
    const running = index.incoming(workflow.ref).find((r) => r.from.kind === 'task_template')
    return running?.from.id ?? workflow.ref.id
  }, [workspace, workflow.ref])
  const [taskType, setTaskType] = useState('')
  const [id, setId] = useState(node.templateId !== '' ? node.templateId : `${taskId}--${defaultTaskId(node.id)}`)
  const [namespace, setNamespace] = useState('')
  const [path, setPath] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pinsState = useLevelPins(workspace, store)
  const entry = findEntry(workspace.plugins, taskType.trim()) ?? null
  const properties = useStepProperties(entry, node.node)
  const last = id.trim().split('--').pop() ?? ''
  const shownPath = path ?? joinPath(dirName(workflow.rowPath), `${last}.json`)
  const namespaceMissing = entry?.descriptor.outputNamespace === 'required' && namespace.trim() === ''
  const ready = pinsState !== null && 'pins' in pinsState
  const listId = `${ids}-types`

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (pinsState === null || !('pins' in pinsState)) return
    if (namespaceMissing) {
      setError(`${taskType.trim()} needs an output namespace`)
      return
    }
    setBusy(true)
    setError(null)
    const newId = id.trim()
    try {
      await createWithNode({
        workspace,
        store,
        seam,
        files: createStepSteps({
          bundle: workflow.ref.bundle,
          id: newId,
          path: shownPath.trim(),
          taskType: taskType.trim(),
          outputNamespace: namespace.trim(),
          entry,
          properties: getAt(properties.value, ['plugin_properties']),
        }),
        nodeId: node.id,
        templateId: newId,
        summary: `Create step ${newId}`,
        pins: pinsState.pins,
        onWorkspaceChange,
      })
      onCreated({ bundle: workflow.ref.bundle, kind: 'subtask_template', id: newId, version: '' })
      onClose()
    } catch (e) {
      setError(failureText(e))
      setBusy(false)
    }
  }

  return (
    <DialogShell
      title="Create step"
      description="Writes a step template with the plugin's prefilled properties, and points the node at it."
      onClose={onClose}
      onSubmit={(e) => void submit(e)}
      busy={busy}
      canCreate={ready && taskType.trim() !== '' && id.trim() !== '' && !properties.missing}
      error={
        error ?? (pinsState !== null && 'error' in pinsState ? `Couldn’t read the layouts: ${pinsState.error}` : null)
      }
    >
      <FieldRow id={`${ids}-type`} label="Task type" hint={entry?.descriptor.title}>
        <TextField.Root
          id={`${ids}-type`}
          value={taskType}
          list={listId}
          onChange={(e) => setTaskType(e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
        <datalist id={listId}>
          {workspace.plugins.entries.map((e) => (
            <option key={e.descriptor.taskType} value={e.descriptor.taskType} />
          ))}
        </datalist>
      </FieldRow>
      <FieldRow id={`${ids}-id`} label="Step id">
        <TextField.Root
          id={`${ids}-id`}
          value={id}
          onChange={(e) => setId(e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
      </FieldRow>
      <FieldRow
        id={`${ids}-namespace`}
        label="Output namespace"
        hint={entry?.descriptor.outputNamespace === 'required' ? 'The plugin requires one.' : undefined}
      >
        <TextField.Root
          id={`${ids}-namespace`}
          value={namespace}
          onChange={(e) => setNamespace(e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
      </FieldRow>
      {entry !== null && properties.asked.length > 0 && (
        <Flex direction="column" gap="2">
          <Text size="2" weight="medium">
            Required properties
          </Text>
          <PluginPropertiesForm
            workspace={workspace}
            step={stepStandIn(workflow.ref.bundle, id.trim())}
            value={properties.value}
            loaded={properties.loaded}
            edit={properties.edit}
            onJsonError={properties.onJsonError}
            only={(field) => properties.asked.includes(field.name)}
          />
        </Flex>
      )}
      <FieldRow id={`${ids}-path`} label="Path" hint="Relative to the bundle.">
        <TextField.Root
          id={`${ids}-path`}
          value={shownPath}
          onChange={(e) => setPath(e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
      </FieldRow>
    </DialogShell>
  )
}
