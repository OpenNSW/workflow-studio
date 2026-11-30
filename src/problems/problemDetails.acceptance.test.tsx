// #21b ledger row "#7 Problems tab": each problem's message comes first, in plain text, with its code and pointer behind
// "Details"; its path is a PathText. The app over a memory store wrapped by spyStore; only the StudioClient is faked.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), with the macro's edge e2 pointed at a missing
// node `finish` in memory (#7 AT-3's variant).
import { describe, expect, it } from 'vitest'
import { validateArtifacts } from '@/domain/validation/validate'
import { loadFixture, textOf } from '@/test/acceptance/canvasApp'
import { before } from '@/test/acceptance/drilldownApp'
import { openEditable } from '@/test/acceptance/editorApp'
import { openProblems, problemButtons } from '@/test/acceptance/problemsApp'
import { NPQS_WF, errorsOf, refOf, rewriteWorkflow, type Files } from '@/test/acceptance/validationFixtures'

const MACRO = 'npqs_visual_sample_draw'
const danglingE2 = (f: Files) => rewriteWorkflow(f, NPQS_WF, (w) => (w.edges[1].target_id = 'finish'))

describe('#7 Problems tab: message first, code and pointer behind Details', () => {
  it('#7 Problems tab: the message precedes a closed "Details" holding the code and pointer; the path is titled with the path', async () => {
    const { workspace } = await loadFixture('workspace-npqs', danglingE2)
    const [expected] = errorsOf(validateArtifacts(workspace, [refOf(workspace, 'npqs', 'workflow', MACRO)]))
    expect(expected.pointer).not.toBe('')

    const { user } = await openEditable('workspace-npqs', 'npqs', MACRO, { edit: danglingE2 })
    const panel = await openProblems(user)
    const [button] = problemButtons(panel)
    const item = button.closest('li')!
    expect(item).not.toBeNull()

    const details = [...item.querySelectorAll('details')].filter((d) => {
      const summary = d.querySelector(':scope > summary')
      return summary !== null && textOf(summary) === 'Details'
    })
    expect(details).toHaveLength(1)
    expect(details[0].open).toBe(false)
    expect(textOf(details[0])).toContain(expected.code)
    expect(textOf(details[0])).toContain(expected.pointer)

    // The message is shown outside Details, before it, and not as code.
    const message = [...item.querySelectorAll<HTMLElement>('*')].find(
      (el) => !details[0].contains(el) && el.children.length === 0 && textOf(el) === expected.message,
    )
    expect(message, 'the message as its own text').toBeDefined()
    expect(message!.closest('code')).toBeNull()
    expect(before(message!, details[0])).toBe(true)
    // The code isn't shown outside Details.
    const outside = textOf(item).replace(textOf(details[0]), '')
    expect(outside).not.toContain(expected.code)

    const paths = [...item.querySelectorAll<HTMLElement>('[title]')].filter(
      (el) => el.getAttribute('title') === expected.path && (el.textContent ?? '').trim() === expected.path,
    )
    expect(paths.length).toBeGreaterThanOrEqual(1)
  }, 30_000)
})
