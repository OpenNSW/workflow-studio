// Acceptance tests for #6 (edit task templates and render configs), unit layer: a template that breaks one of core's
// parse rules loads with its model and a `problems` list (not a load error), and the save check refuses to write it.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), edited in memory per case.
import { describe, expect, it } from 'vitest'
import type { Artifact } from '@/domain/artifacts/types'
import { checkModelValue } from '@/domain/artifacts/parse'
import { checkBeforeSave } from '@/domain/checkBeforeSave'
import { findArtifact } from '@/domain/workspace'
import { loadFixture } from '@/test/acceptance/canvasApp'

const TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'
const OFFICER_REVIEW = 'npqs/npqs_visual_sample_draw/officer_review.json'
const TASK = { bundle: 'npqs', kind: 'task_template', id: 'npqs-visual-sample-draw--review', version: '' }
const STEP = { bundle: 'npqs', kind: 'subtask_template', id: 'npqs-visual-sample-draw--officer-review', version: '' }

type Files = Record<string, string>
type Obj = Record<string, unknown>

/** Rewrites the JSON file at `path` through `f`. */
function rewrite(files: Files, path: string, f: (v: Obj) => void): void {
  const v = JSON.parse(files[path]) as Obj
  f(v)
  files[path] = JSON.stringify(v, null, 2) + '\n'
}

async function load(edit: (files: Files) => void, ref: typeof TASK): Promise<{ artifact: Artifact; text: string }> {
  const { workspace, files } = await loadFixture('workspace-npqs', edit)
  const artifact = findArtifact(workspace, ref)
  expect(artifact, ref.id).toBeDefined()
  return { artifact: artifact!, text: files[artifact!.path] }
}

/** Loads with the edit and checks: model kept, no load error, one problem at `pointer`; the save check refuses it. */
async function expectOneProblem(edit: (files: Files) => void, ref: typeof TASK, pointer: string): Promise<void> {
  const { artifact, text } = await load(edit, ref)
  expect(artifact.loadError).toBeNull()
  expect(artifact.model).not.toBeNull()
  expect(artifact.problems).toEqual([{ code: 'core_parse_refusal', pointer, message: expect.any(String) as string }])
  if (!artifact.model || !('value' in artifact.model)) throw new Error('no value model')
  expect(checkModelValue(ref.kind, artifact.model.value)).toEqual(artifact.problems)

  const refused = checkBeforeSave(ref.kind, artifact.path, text)
  expect(refused?.code).toBe('invalid_artifact')
  expect(refused?.message).toContain(artifact.path)
  expect(refused?.message).toContain(pointer)
}

describe('Decision: core’s parse refusals load as problems', () => {
  it('Decision: an empty role is a problem at /read/roles/1', async () => {
    await expectOneProblem(
      (f) => rewrite(f, TEMPLATE, (v) => ((v.read as Obj).roles = ['officer', ''])),
      TASK,
      '/read/roles/1',
    )
  })

  it('Decision: a null role is a problem at /read/roles/0', async () => {
    await expectOneProblem((f) => rewrite(f, TEMPLATE, (v) => ((v.read as Obj).roles = [null])), TASK, '/read/roles/0')
  })

  it('Decision: a non-boolean claimable is a problem at /claimable', async () => {
    await expectOneProblem((f) => rewrite(f, TEMPLATE, (v) => (v.claimable = 'yes')), TASK, '/claimable')
  })

  it('Decision: a draft without command is a problem at /draft/command', async () => {
    await expectOneProblem((f) => rewrite(f, OFFICER_REVIEW, (v) => (v.draft = {})), STEP, '/draft/command')
  })

  it('Decision: a draft without output_namespace is a problem at /output_namespace', async () => {
    await expectOneProblem(
      (f) =>
        rewrite(f, OFFICER_REVIEW, (v) => {
          v.draft = { command: 'save_as_draft' }
          delete v.output_namespace
        }),
      STEP,
      '/output_namespace',
    )
  })

  it('Decision: clean files have no problems; a load-error artifact has none either', async () => {
    const { workspace } = await loadFixture('workspace-npqs', (f) => {
      f[OFFICER_REVIEW] = f[OFFICER_REVIEW].split('\n').slice(0, 3).join('\n')
    })
    for (const a of workspace.bundles.flatMap((b) => b.artifacts)) expect(a.problems, a.path).toEqual([])
    expect(findArtifact(workspace, STEP)?.loadError).not.toBeNull()
  })
})
