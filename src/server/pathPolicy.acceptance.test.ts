// @vitest-environment node
// Acceptance tests for #14 beyond tests.md: checkWriteTarget's optional third argument, the change the write belongs
// to, against which a layout file's workflow is checked (design.md Interfaces and Sequence 6).
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Change, FileWrite } from '@/shared/wire'
import { checkWriteTarget } from './pathPolicy'

let base: string
let root: string

const EMPTY = '{ "artifacts": [] }\n'
const LISTED = JSON.stringify({ artifacts: [{ id: 'wf', kind: 'workflow', version: '', path: 'flow/workflow.json' }] })
const LAYOUT = 'b/flow/.layout/workflow.layout'

function file(rel: string, text = '{}'): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), text)
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p
    return 'ok'
  } catch (e) {
    return (e as { code?: string }).code ?? String(e)
  }
}

const layoutWrite: FileWrite = { path: LAYOUT, text: '{}\n', ifMatch: null }
const changeOf = (writes: FileWrite[]): Change => ({ writes, summary: 's' })

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'path-policy-acceptance-')))
  root = join(base, 'ws')
  mkdirSync(root)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('checkWriteTarget with the change', () => {
  it('D-W1: a layout whose workflow file and manifest row the same change writes is accepted', async () => {
    file('b/manifest.json', EMPTY)
    const c = changeOf([
      { path: 'b/flow/workflow.json', text: '{}', ifMatch: null },
      { path: 'b/manifest.json', text: LISTED, ifMatch: '"x"' },
      layoutWrite,
    ])
    await expect(checkWriteTarget(root, layoutWrite, c)).resolves.toBe(join(root, LAYOUT))
    // Without the change, the same write is checked against the disk alone.
    expect(await code(checkWriteTarget(root, layoutWrite))).toBe('path_not_allowed')
  })

  it('D-W2: a change whose manifest drops the row refuses a layout beside a workflow listed on disk', async () => {
    file('b/manifest.json', LISTED)
    file('b/flow/workflow.json')
    expect(await code(checkWriteTarget(root, layoutWrite))).toBe('ok')
    const c = changeOf([{ path: 'b/manifest.json', text: EMPTY, ifMatch: '"x"' }, layoutWrite])
    expect(await code(checkWriteTarget(root, layoutWrite, c))).toBe('path_not_allowed')
  })

  it('D-W3: a change that writes the workflow but no manifest row is refused when the disk manifest does not list it', async () => {
    file('b/manifest.json', EMPTY)
    const c = changeOf([{ path: 'b/flow/workflow.json', text: '{}', ifMatch: null }, layoutWrite])
    expect(await code(checkWriteTarget(root, layoutWrite, c))).toBe('path_not_allowed')
  })

  it('D-W4: a change that lists the workflow on a manifest it writes, with the workflow file on disk, is accepted', async () => {
    file('b/manifest.json', EMPTY)
    file('b/flow/workflow.json')
    const c = changeOf([{ path: 'b/manifest.json', text: LISTED, ifMatch: '"x"' }, layoutWrite])
    expect(await code(checkWriteTarget(root, layoutWrite, c))).toBe('ok')
  })
})
