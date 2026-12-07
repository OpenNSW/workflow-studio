import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { TemplateDraftsContext } from '@/app/templateDrafts'
import { checkModelValue } from '@/domain/artifacts/parse'
import type { Artifact, ArtifactProblem } from '@/domain/artifacts/types'
import { applyPrepared, type AppliedChange, type PreparedPart } from '@/domain/change'
import { getAt } from '@/domain/json/edit'
import { jsonEqual, type JsonParseError, type JsonValue } from '@/domain/json/parse'
import { gateSave, SaveCheckError, type SaveProblem } from '@/domain/saveCheck'
import { StudioError, type WorkspaceStore } from '@/domain/storage'
import { prepareArtifactSave, type Workspace } from '@/domain/workspace'
import type { Refusal } from '@/ui/CommitField'

export type SaveOutcome =
  | { saved: true; parts: PreparedPart[]; applied: AppliedChange }
  | { saved: false; refused: string; problems?: SaveProblem[] }

export interface TemplateDraft {
  draft: JsonValue
  loaded: JsonValue
  /** Applies an edit to the draft. Returns why the edit was refused (for a field to show), or null. */
  edit: (f: (value: JsonValue) => JsonValue) => Refusal | null
  jsonErrors: ReadonlyMap<string, JsonParseError>
  setJsonError: (pointer: string, error: JsonParseError | null) => void
  /** There are fields whose text doesn't parse, or the draft differs from what is on disk. */
  dirty: boolean
  /** Core's parse refusals in the draft. */
  problems: ArtifactProblem[]
  saving: boolean
  /** Saves the draft; the caller merges `parts` and `applied` into the app's workspace with `mergeWritten`. */
  save: (ws: Workspace, store: WorkspaceStore, pins?: ReadonlyMap<string, 'macro' | 'task'>) => Promise<SaveOutcome>
}

/** The JSON value an artifact's model holds; only models of JSON files have one. */
export function loadedValue(artifact: Artifact): JsonValue {
  const model = artifact.model
  // The model's value is the parsed file, so it is JSON whatever interface types it.
  return model !== null && 'value' in model ? (model.value as unknown as JsonValue) : null
}

type DraftState = { draft: JsonValue; jsonErrors: ReadonlyMap<string, JsonParseError> }

const unescape = (segment: string): string => segment.replace(/~1/g, '/').replace(/~0/g, '~')

/**
 * The errors whose field still exists in `draft`: the container an error's pointer sits in is present. A field that
 * unmounts clears its own error; this drops what an edit left behind when a list shifted or an owner was removed.
 */
function pruneErrors(
  draft: JsonValue,
  errors: ReadonlyMap<string, JsonParseError>,
): ReadonlyMap<string, JsonParseError> {
  const kept = new Map<string, JsonParseError>()
  for (const [pointer, error] of errors) {
    // The field for undeclared members is shown whether or not `plugin_properties` exists.
    if (pointer === '/plugin_properties/other') {
      kept.set(pointer, error)
      continue
    }
    const parent = pointer.split('/').slice(1, -1).map(unescape)
    if (
      getAt(
        draft,
        parent.map((p) => (/^\d+$/.test(p) ? Number(p) : p)),
      ) !== undefined
    )
      kept.set(pointer, error)
  }
  return kept.size === errors.size ? errors : kept
}

function pointerOf(error: JsonParseError, pointer: string): string {
  return `${pointer}: line ${error.line}, column ${error.column}: ${error.message}`
}

/**
 * The draft of one template artifact. Edits change the draft only; nothing is written until `save`. The draft is kept in
 * the editor sessions, so it survives this component unmounting while it differs from the file.
 */
export function useTemplateDraft(artifact: Artifact): TemplateDraft {
  const drafts = useContext(TemplateDraftsContext)
  const { path } = artifact
  const loaded = useMemo(() => loadedValue(artifact), [artifact])
  const [state, setState] = useState((): DraftState => ({
    draft: drafts.get(path)?.draft ?? loaded,
    jsonErrors: new Map<string, JsonParseError>(),
  }))
  const [saving, setSaving] = useState(false)
  const savingNow = useRef(false)
  const current = useRef(state)
  useEffect(() => {
    current.current = state
  })

  const dirty = state.jsonErrors.size > 0 || !jsonEqual(state.draft, loaded)
  useEffect(() => {
    // Only the value is kept: the text of a JSON field that didn't parse lives in the field and goes with it.
    if (dirty) drafts.set(path, { draft: state.draft })
    else drafts.drop(path)
  }, [drafts, path, state, dirty])

  const edit = useCallback((f: (value: JsonValue) => JsonValue): Refusal | null => {
    if (savingNow.current) return { message: 'The file is being saved; edit it again when that is done' }
    try {
      const draft = f(current.current.draft)
      current.current = { draft, jsonErrors: pruneErrors(draft, current.current.jsonErrors) }
      setState(current.current)
      return null
    } catch (e) {
      if (e instanceof StudioError) return { message: e.message }
      throw e
    }
  }, [])

  const setJsonError = useCallback((pointer: string, error: JsonParseError | null) => {
    const errors = new Map(current.current.jsonErrors)
    if (error === null) errors.delete(pointer)
    else errors.set(pointer, error)
    current.current = { ...current.current, jsonErrors: errors }
    setState(current.current)
  }, [])

  const problems = useMemo(() => checkModelValue(artifact.ref.kind, state.draft), [artifact.ref.kind, state.draft])

  async function save(
    ws: Workspace,
    store: WorkspaceStore,
    pins: ReadonlyMap<string, 'macro' | 'task'> = new Map(),
  ): Promise<SaveOutcome> {
    const { draft, jsonErrors } = current.current
    const [firstError] = jsonErrors
    if (firstError !== undefined) return { saved: false, refused: pointerOf(firstError[1], firstError[0]) }
    const [firstProblem] = checkModelValue(artifact.ref.kind, draft)
    if (firstProblem !== undefined) {
      return { saved: false, refused: `${path}: ${firstProblem.pointer} ${firstProblem.message}` }
    }
    savingNow.current = true
    setSaving(true)
    try {
      const part = await prepareArtifactSave(ws, artifact.ref, draft)
      gateSave([part], { pins })
      const applied = await applyPrepared(store, [part], part.summary)
      return { saved: true, parts: [part], applied }
    } catch (e) {
      if (e instanceof SaveCheckError) return { saved: false, refused: e.message, problems: e.problems }
      if (e instanceof StudioError && e.code === 'conflict') {
        return {
          saved: false,
          refused: `${e.path ?? path} changed outside the studio; your edits are kept. Reload the workspace to see it.`,
        }
      }
      return { saved: false, refused: `Couldn’t save: ${e instanceof Error ? e.message : String(e)}` }
    } finally {
      savingNow.current = false
      setSaving(false)
    }
  }

  return {
    draft: state.draft,
    loaded,
    edit,
    jsonErrors: state.jsonErrors,
    setJsonError,
    dirty,
    problems,
    saving,
    save,
  }
}
