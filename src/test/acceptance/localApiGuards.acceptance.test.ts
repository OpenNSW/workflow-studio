// @vitest-environment node
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), copied to a temp directory per test.
// Runs against the real local file API (createApiHandler over the file system), reached through createLoopbackFetch.
import { existsSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiErrorBody, ReadResult } from '@/shared/wire'
import { copyFixtureWorkspace, etagOfText, listFiles, makeTempHome, post, readText, startApi, TOKEN } from './localApi'
import { MANIFEST, WF } from './fixtureFiles'

let home: string
let cleanup: () => void

beforeEach(() => {
  ;({ home, cleanup } = makeTempHome())
})
afterEach(() => cleanup())

function snapshot(dir: string): Record<string, string> {
  return Object.fromEntries(listFiles(dir).map((p) => [p, readText(join(dir, p))]))
}

function errorCode(json: unknown): string | undefined {
  return (json as ApiErrorBody | null)?.error?.code
}

describe('AT-N1: no access outside the workspace', () => {
  it('AT-N1: a ../../ row and a symlink row show "outside the workspace"; outside files are never read or written; the save is refused; the other 9 load', async () => {
    const { root, files } = copyFixtureWorkspace(home)

    // <root>/npqs/../../outside.json resolves to <home>/outside.json, outside the workspace root <home>/ws
    const OUTSIDE_MARKER = 'OUTSIDE-SECRET-7f3c9a'
    const outsidePath = join(home, 'outside.json')
    const outsideText = `{ "id": "${OUTSIDE_MARKER}", "schema": {} }\n`
    writeFileSync(outsidePath, outsideText)

    const LINK_MARKER = 'LINK-TARGET-SECRET-2b8e41'
    const linkTargetPath = join(home, 'link-target.json')
    const linkTargetText = `{ "id": "${LINK_MARKER}", "schema": {} }\n`
    writeFileSync(linkTargetPath, linkTargetText)
    symlinkSync(linkTargetPath, join(root, 'npqs/npqs_visual_sample_draw/linked_form.json'))

    const manifest = JSON.parse(files[MANIFEST]) as { artifacts: Record<string, string>[] }
    manifest.artifacts.push(
      { id: 'npqs-outside-dotdot', kind: 'generic_template', version: '', path: '../../outside.json' },
      {
        id: 'npqs-outside-symlink',
        kind: 'generic_template',
        version: '',
        path: 'npqs_visual_sample_draw/linked_form.json',
      },
    )
    writeFileSync(join(root, MANIFEST), JSON.stringify(manifest, null, 2) + '\n')

    const api = startApi(home)
    const opened = await api.client.open(root)

    const artifacts = opened.workspace.bundles[0].artifacts
    expect(artifacts).toHaveLength(11)
    for (const id of ['npqs-outside-dotdot', 'npqs-outside-symlink']) {
      const a = artifacts.find((x) => x.ref.id === id)
      expect(a, id).toBeDefined()
      expect(a!.loadError, id).not.toBeNull()
      expect(a!.loadError!.code, id).toBe('outside_workspace')
      expect(a!.loadError!.message, id).toMatch(/outside the workspace/)
      expect(a!.model, id).toBeNull()
      expect(a!.source, id).toBeNull()
    }
    const others = artifacts.filter((a) => !a.ref.id.startsWith('npqs-outside-'))
    expect(others).toHaveLength(9)
    for (const a of others) {
      expect(a.loadError, a.path).toBeNull()
      expect(a.model, a.path).not.toBeNull()
    }

    // Asking the API directly for the outside files gives per-file outside_workspace errors and no content.
    const read = await post(api.fetch, '/api/fs/read', {
      root,
      paths: ['../outside.json', 'npqs/npqs_visual_sample_draw/linked_form.json'],
    })
    expect(read.status).toBe(200)
    const results = (read.json as { files: ReadResult[] }).files
    expect(results).toHaveLength(2)
    for (const r of results) {
      expect(r.ok, r.path).toBe(false)
      if (!r.ok) expect(r.code, r.path).toBe('outside_workspace')
    }

    // A save to ../outside.json is refused, and so is one that would create a file next to it.
    const save = await post(api.fetch, '/api/fs/change', {
      root,
      change: {
        writes: [{ path: '../outside.json', text: '{ "written": true }\n', ifMatch: etagOfText(outsideText) }],
        summary: 'Update outside',
      },
    })
    expect(save.status).toBe(403)
    expect(errorCode(save.json)).toBe('outside_workspace')

    const create = await post(api.fetch, '/api/fs/change', {
      root,
      change: { writes: [{ path: '../outside-new.json', text: '{}\n', ifMatch: null }], summary: 'Create outside' },
    })
    expect(create.status).toBe(403)
    expect(errorCode(create.json)).toBe('outside_workspace')

    // Writing through the symlink is refused as well.
    const viaLink = await post(api.fetch, '/api/fs/change', {
      root,
      change: {
        writes: [
          {
            path: 'npqs/npqs_visual_sample_draw/linked_form.json',
            text: '{ "written": true }\n',
            ifMatch: etagOfText(linkTargetText),
          },
        ],
        summary: 'Update link',
      },
    })
    expect(viaLink.status).toBe(403)

    // Neither outside file was written or created, and their content never reached any response.
    expect(readText(outsidePath)).toBe(outsideText)
    expect(readText(linkTargetPath)).toBe(linkTargetText)
    expect(existsSync(join(home, 'outside-new.json'))).toBe(false)
    expect(api.bodies.length).toBeGreaterThan(0)
    for (const body of api.bodies) {
      expect(body).not.toContain(OUTSIDE_MARKER)
      expect(body).not.toContain(LINK_MARKER)
    }
  })
})

describe('AT-N6: API calls need the session token and an artifact file type', () => {
  it('AT-N6 (a): without the token, or with a wrong one, every route answers 403 bad_token and no file is read or written', async () => {
    const { root, files } = copyFixtureWorkspace(home)
    const api = startApi(home)
    await api.client.open(root)
    const before = snapshot(root)
    const workflowText = files[WF]
    // a line unique to the workflow file, so its content can be spotted in a response
    const workflowLine = workflowText.split('\n').find((l) => l.includes('"name"')) ?? workflowText.slice(0, 40)

    const newDir = join(home, 'created-without-token')
    const requests: [string, unknown][] = [
      ['/api/workspace/open', { path: root }],
      ['/api/workspace/create', { path: newDir }],
      ['/api/fs/bundles', { root }],
      ['/api/fs/read', { root, paths: [WF, MANIFEST] }],
      [
        '/api/fs/change',
        {
          root,
          change: {
            writes: [
              {
                path: WF,
                text: '{ "id": "overwritten", "nodes": [], "edges": [] }\n',
                ifMatch: etagOfText(workflowText),
              },
              {
                path: 'npqs/new_file/workflow.json',
                text: '{ "id": "new", "nodes": [], "edges": [] }\n',
                ifMatch: null,
              },
            ],
            summary: 'Without token',
          },
        },
      ],
    ]
    const wrongSameLength = TOKEN.slice(0, -1) + (TOKEN.endsWith('x') ? 'y' : 'x')
    const tokens: [string, string | null][] = [
      ['missing', null],
      ['wrong, same length', wrongSameLength],
      ['wrong, other length', 'not-the-token'],
      ['empty', ''],
    ]

    for (const [label, token] of tokens) {
      const fetchFn = api.fetchWithToken(token)
      for (const [route, body] of requests) {
        const res = await post(fetchFn, route, body)
        expect(res.status, `${label} ${route}`).toBe(403)
        expect(errorCode(res.json), `${label} ${route}`).toBe('bad_token')
        expect(res.text, `${label} ${route}`).not.toContain(workflowLine.trim())
      }
    }

    expect(snapshot(root)).toEqual(before)
    expect(existsSync(newDir)).toBe(false)
    expect(existsSync(join(root, 'npqs/new_file'))).toBe(false)
  })

  it('AT-N6 (b): a write to npqs/boto3/__init__.py with a valid token is refused and creates nothing', async () => {
    const { root } = copyFixtureWorkspace(home)
    const api = startApi(home)
    await api.client.open(root)
    const before = snapshot(root)

    const res = await post(api.fetch, '/api/fs/change', {
      root,
      change: {
        writes: [{ path: 'npqs/boto3/__init__.py', text: 'import os\n', ifMatch: null }],
        summary: 'Create boto3',
      },
    })

    expect(res.status).toBe(403)
    expect(errorCode(res.json)).toBe('path_not_allowed')
    expect(existsSync(join(root, 'npqs/boto3'))).toBe(false)
    expect(snapshot(root)).toEqual(before)
  })
})
