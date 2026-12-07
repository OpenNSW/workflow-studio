// @vitest-environment node
// Acceptance tests for #12 (new list items copy their neighbour's layout all the way down), save layer.
// Fixture: test/fixtures/acceptance/workspace-npqs; npqs/npqs_visual_sample_draw/review_workflow.json is a byte-identical
// copy of one-trade-artifacts@8ac83a47 npqs/npqs_visual_sample_draw/review_workflow.json (see SOURCES.md there).
// tests.md puts AT-2 on the server layer; this ticket builds on main, which has no local API, so it runs through the
// domain's saveArtifact over the memory store, as #1's acceptance tests do.
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, saveArtifact } from '@/domain/workspace'
import { fixtureFiles, prettierJson } from './fixtureFiles'
import { pasteItem, replaceOnce, textAt } from './handEdits'

const REVIEW_WORKFLOW = 'npqs/npqs_visual_sample_draw/review_workflow.json'

describe("AT-2: a new workflow node keeps its neighbours' broken mappings", () => {
  it('AT-2: a TASK node inserted between userform and api_call is saved as the hand copy-paste', async () => {
    const files = fixtureFiles()
    const text = files[REVIEW_WORKFLOW]
    expect(await prettierJson(text)).toBe(text)
    const store = createMemoryStore(files)
    const ws = await openWorkspace(store)
    const artifact = ws.bundles.flatMap((b) => b.artifacts).find((a) => a.path === REVIEW_WORKFLOW)
    expect(artifact?.loadError).toBeNull()
    expect(artifact?.ref.id).toBe('npqs-visual-sample-draw--review-workflow')
    const model = artifact!.model
    if (!model || !('value' in model)) throw new Error('no value model')
    const value = structuredClone(model.value) as { nodes: { id: string }[] }
    expect(value.nodes.map((n) => n.id)).toEqual(['start', 'userform', 'api_call', 'end'])
    value.nodes.splice(2, 0, {
      id: 'stamp',
      type: 'TASK',
      task_template_id: 'npqs-sample-draw--notify-decision',
      input_mapping: { callbackToken: 'callbackToken' },
      output_mapping: { __command: 'command' },
    } as { id: string })

    await saveArtifact(store, ws, artifact!.ref, value)

    // The hand edit: copy userform's text, paste it after userform, and retype its id, template and mappings.
    let copy = textAt(text, ['nodes', 1])
    copy = replaceOnce(copy, '"userform"', '"stamp"')
    copy = replaceOnce(copy, '"npqs-visual-sample-draw--officer-review"', '"npqs-sample-draw--notify-decision"')
    copy = replaceOnce(
      copy,
      textAt(text, ['nodes', 1, 'input_mapping']),
      '{\n        "callbackToken": "callbackToken"\n      }',
    )
    copy = replaceOnce(copy, textAt(text, ['nodes', 1, 'output_mapping']), '{\n        "__command": "command"\n      }')
    const handEdit = await prettierJson(pasteItem(text, ['nodes'], 2, copy))

    const written = store.files()[REVIEW_WORKFLOW]
    expect(written).toBe(handEdit)
    expect(written).toContain(
      '      "input_mapping": {\n        "callbackToken": "callbackToken"\n      },\n      "output_mapping": {\n        "__command": "command"\n      }\n',
    )
  })
})
