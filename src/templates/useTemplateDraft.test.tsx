import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createTemplateDrafts, TemplateDraftsContext, type TemplateDrafts } from '@/app/templateDrafts'
import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { setAt } from '@/domain/json/edit'
import type { JsonValue } from '@/domain/json/parse'
import { StudioError } from '@/domain/storage'
import { findArtifact } from '@/domain/workspace'
import { loadFixture } from '@/test/acceptance/canvasApp'
import { spyStore } from '@/test/acceptance/spyStore'
import { loadedValue, useTemplateDraft } from '@/templates/useTemplateDraft'

const TASK: ArtifactRef = {
  bundle: 'npqs',
  kind: 'task_template',
  id: 'npqs-visual-sample-draw--review',
  version: '',
}

async function setup(edit?: (files: Record<string, string>) => void) {
  const fixture = await loadFixture('workspace-npqs', edit)
  const { store, calls } = spyStore(fixture.store)
  const artifact = findArtifact(fixture.workspace, TASK) as Artifact
  const drafts = createTemplateDrafts()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TemplateDraftsContext.Provider value={drafts}>{children}</TemplateDraftsContext.Provider>
  )
  return { ...fixture, memory: fixture.store, store, calls, artifact, drafts, wrapper }
}

function setRole(value: JsonValue, role: string, loaded: JsonValue): JsonValue {
  return setAt(value, ['read', 'roles'], [role], loaded)
}

describe('useTemplateDraft', () => {
  it('starts clean on the loaded value and is dirty only while the draft differs from it', async () => {
    const { artifact, wrapper } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    expect(result.current.dirty).toBe(false)
    expect(result.current.draft).toEqual(loadedValue(artifact))

    act(() => void result.current.edit((v) => setRole(v, 'supervisor', result.current.loaded)))
    expect(result.current.dirty).toBe(true)
    act(() => void result.current.edit((v) => setRole(v, 'officer', result.current.loaded)))
    expect(result.current.dirty).toBe(false)
  })

  it('keeps a draft when the editor unmounts and mounts again, and drops it once it matches the file', async () => {
    const { artifact, wrapper, drafts } = await setup()
    const first = renderHook(() => useTemplateDraft(artifact), { wrapper })
    act(() => void first.result.current.edit((v) => setRole(v, 'supervisor', first.result.current.loaded)))
    expect(drafts.get(artifact.path)).toBeDefined()
    first.unmount()

    const second = renderHook(() => useTemplateDraft(artifact), { wrapper })
    expect(second.result.current.dirty).toBe(true)
    expect(JSON.stringify(second.result.current.draft)).toContain('supervisor')

    act(() => void second.result.current.edit((v) => setRole(v, 'officer', second.result.current.loaded)))
    expect(drafts.get(artifact.path)).toBeUndefined()
  })

  it('returns a refusal for an edit that throws a StudioError, and leaves the draft alone', async () => {
    const { artifact, wrapper } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    let refusal: ReturnType<typeof result.current.edit> = null
    act(() => {
      refusal = result.current.edit(() => {
        throw new StudioError('invalid_value', 'no way')
      })
    })
    expect(refusal).toEqual({ message: 'no way' })
    expect(result.current.dirty).toBe(false)
  })

  it('lets an error that is not a StudioError through', async () => {
    const { artifact, wrapper } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    expect(() =>
      result.current.edit(() => {
        throw new TypeError('bug')
      }),
    ).toThrow('bug')
  })

  it('is dirty while a JSON field holds text that does not parse, and refuses to save', async () => {
    const { artifact, wrapper, workspace, store, calls } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    act(() => result.current.setJsonError('/other', { code: 'invalid_json', message: 'bad', line: 2, column: 5 }))
    expect(result.current.dirty).toBe(true)
    let outcome: Awaited<ReturnType<typeof result.current.save>> | null = null
    await act(async () => {
      outcome = await result.current.save(workspace, store)
    })
    expect(outcome).toEqual({ saved: false, refused: '/other: line 2, column 5: bad' })
    expect(calls).toHaveLength(0)
    act(() => result.current.setJsonError('/other', null))
    expect(result.current.dirty).toBe(false)
  })

  it('refuses a draft core would refuse to parse, without calling the store', async () => {
    const { artifact, wrapper, workspace, store, calls } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    act(() => void result.current.edit((v) => setRole(v, '', result.current.loaded)))
    expect(result.current.problems.map((p) => p.pointer)).toEqual(['/read/roles/0'])
    let outcome: Awaited<ReturnType<typeof result.current.save>> | null = null
    await act(async () => {
      outcome = await result.current.save(workspace, store)
    })
    expect(outcome).toMatchObject({ saved: false })
    expect(JSON.stringify(outcome)).toContain('/read/roles/0')
    expect(calls).toHaveLength(0)
  })

  it('saves one change for the file, and reports the written parts', async () => {
    const { artifact, wrapper, workspace, store, calls } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    act(() => void result.current.edit((v) => setRole(v, 'supervisor', result.current.loaded)))
    let outcome: Awaited<ReturnType<typeof result.current.save>> | null = null
    await act(async () => {
      outcome = await result.current.save(workspace, store)
    })
    expect(outcome).toMatchObject({ saved: true, applied: { written: true } })
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path)).toEqual([artifact.path])
  })

  it('writes nothing when the draft equals the file', async () => {
    const { artifact, wrapper, workspace, store, calls } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    let outcome: Awaited<ReturnType<typeof result.current.save>> | null = null
    await act(async () => {
      outcome = await result.current.save(workspace, store)
    })
    expect(outcome).toMatchObject({ saved: true, applied: { written: false } })
    expect(calls).toHaveLength(0)
  })

  it('says the file changed outside the studio on a conflict, and keeps the draft', async () => {
    const { artifact, wrapper, workspace, store, memory, files } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    act(() => void result.current.edit((v) => setRole(v, 'supervisor', result.current.loaded)))
    memory.setFile(artifact.path, files[artifact.path].replace('"officer"', '"changed"'))
    let outcome: Awaited<ReturnType<typeof result.current.save>> | null = null
    await act(async () => {
      outcome = await result.current.save(workspace, store)
    })
    expect(outcome).toMatchObject({ saved: false })
    expect(JSON.stringify(outcome)).toContain('changed outside the studio')
    expect(JSON.stringify(outcome)).toContain(artifact.path)
    expect(result.current.dirty).toBe(true)
  })

  it('keeps drafts of different artifacts apart', async () => {
    const { artifact, wrapper, drafts } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    act(() => void result.current.edit((v) => setRole(v, 'x', result.current.loaded)))
    const other: TemplateDrafts = drafts
    expect(other.get('npqs/elsewhere.json')).toBeUndefined()
  })

  it('drops the errors of a field that an edit removed, and keeps the others', async () => {
    const { artifact, wrapper } = await setup()
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    const error = { code: 'invalid_json' as const, message: 'bad', line: 1, column: 1 }
    act(
      () =>
        void result.current.edit((v) => setAt(v, ['extensions'], [{ id: 'a' }, { id: 'b' }], result.current.loaded)),
    )
    act(() => result.current.setJsonError('/extensions/1/properties', error))
    act(() => result.current.setJsonError('/other', error))
    expect(result.current.jsonErrors.size).toBe(2)
    act(() => void result.current.edit((v) => setAt(v, ['extensions'], undefined, result.current.loaded)))
    expect([...result.current.jsonErrors.keys()]).toEqual(['/other'])
  })

  it('keeps only the value of an unsaved draft, not the errors of its JSON fields', async () => {
    const { artifact, wrapper, drafts } = await setup()
    const first = renderHook(() => useTemplateDraft(artifact), { wrapper })
    act(() => first.result.current.setJsonError('/other', { code: 'invalid_json', message: 'bad', line: 1, column: 1 }))
    expect(drafts.get(artifact.path)).toEqual({ draft: first.result.current.draft })
    first.unmount()
    const second = renderHook(() => useTemplateDraft(artifact), { wrapper })
    expect(second.result.current.jsonErrors.size).toBe(0)
  })

  it('refuses edits while a save is in flight', async () => {
    const { artifact, wrapper, workspace, store, memory } = await setup()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const original = memory.applyChange.bind(memory)
    memory.applyChange = async (change) => {
      await gate
      return original(change)
    }
    const { result } = renderHook(() => useTemplateDraft(artifact), { wrapper })
    act(() => void result.current.edit((v) => setRole(v, 'supervisor', result.current.loaded)))
    let saving: Promise<unknown> = Promise.resolve()
    act(() => {
      saving = result.current.save(workspace, store)
    })
    await waitFor(() => expect(result.current.saving).toBe(true))
    let refusal: ReturnType<typeof result.current.edit> = null
    act(() => {
      refusal = result.current.edit((v) => setRole(v, 'other', result.current.loaded))
    })
    expect((refusal as { message: string } | null)?.message).toContain('being saved')
    release()
    await act(async () => void (await saving))
    expect(JSON.stringify(result.current.draft)).toContain('supervisor')
  })
})
