// @vitest-environment node
// Acceptance tests for #12 over the full artifacts repository. Opt-in: set STUDIO_CORPUS to a checkout of
// OpenNSW/one-trade-artifacts that holds commit 8ac83a47. Files are read from that commit (`git show`), so the counts
// below don't depend on what the checkout has on disk.
//
// "The hand edit" is the file's own text changed by cut, copy and paste (src/test/acceptance/handEdits.ts), then
// Prettier 3.10.1 with the studio's .prettierrc, parser json and printWidth 120 (prettierJson).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { describe, expect, it } from 'vitest'
import * as prettier from 'prettier/standalone'
import * as babel from 'prettier/plugins/babel'
import * as estree from 'prettier/plugins/estree'
import { DEFAULT_FORMAT_OPTIONS, formatJson } from '@/domain/json/format'
import { jsonEqual, parseJson, type JsonValue, type SourceHint } from '@/domain/json/parse'
import { prettierJson } from '@/test/acceptance/fixtureFiles'
import {
  holdsBrokenObject,
  holdsRespelledString,
  isBrokenObject,
  reorderItems,
  sourceArrays,
  type JsonPath,
} from '@/test/acceptance/handEdits'

const CORPUS_ROOT = process.env.STUDIO_CORPUS ? resolve(process.env.STUDIO_CORPUS) : null
const COMMIT = '8ac83a47224d0163ab6cd1387909ff13589a0af3'
/** main when #12 started: the renderer AT-N4 compares against (#7's branch doesn't exist; see qa.md). */
const BASELINE_COMMIT = '5cb7a4a'
const LARGEST = 'tnsw/customs/static-data/port_of_entry_and_discharge.data.json'

type Obj = { [k: string]: JsonValue }

function git(args: string[], cwd: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
}

function corpusText(file: string): string {
  return git(['show', `${COMMIT}:${file}`], CORPUS_ROOT as string)
}

function valueOf(text: string): JsonValue {
  const r = parseJson(text)
  if (!r.ok) throw new Error(r.error.message)
  return r.value
}

/** The array at `path` inside `value`. */
function arrayAt(value: JsonValue, path: JsonPath): JsonValue[] {
  return path.reduce<JsonValue>((v, k) => (v as Obj & JsonValue[])[k as never], value) as JsonValue[]
}

/** Every Prettier-clean JSON file at COMMIT, with its text. */
async function cleanFiles(): Promise<{ file: string; text: string }[]> {
  const files = git(['ls-tree', '-r', '--name-only', COMMIT], CORPUS_ROOT as string)
    .split('\n')
    .filter((f) => f.endsWith('.json'))
  const out: { file: string; text: string }[] = []
  for (const file of files) {
    const text = corpusText(file)
    if (!parseJson(text).ok) continue
    if ((await prettierJson(text)) === text) out.push({ file, text })
  }
  return out
}

describe.skipIf(CORPUS_ROOT === null)('#12 over one-trade-artifacts@8ac83a47 (STUDIO_CORPUS)', () => {
  it("AT-7: appending a copy of an array's last object equals the hand copy-paste plus Prettier", async () => {
    const counts = { cases: 0, pass: 0, excepted: 0, nestedBroken: 0, nestedBrokenPass: 0 }
    const misses: string[] = []
    for (const { file, text } of await cleanFiles()) {
      for (const { path, node } of sourceArrays(text)) {
        const last = node.children?.at(-1)
        if (!last || last.type !== 'object') continue
        const slice = text.slice(last.offset, last.offset + last.length)
        const value = valueOf(text)
        const items = arrayAt(value, path)
        items.push(structuredClone(items.at(-1)!))
        const at = last.offset + last.length
        const handEdit = await prettierJson(text.slice(0, at) + ',\n' + slice + text.slice(at))
        const ok = (await formatJson(value, text, DEFAULT_FORMAT_OPTIONS)) === handEdit
        const nested = holdsBrokenObject(text, last)
        counts.cases++
        if (ok) counts.pass++
        if (nested) counts.nestedBroken++
        if (nested && ok) counts.nestedBrokenPass++
        if (ok) continue
        // The one exception tests.md allows: a string the copy spells with an escape a new string writes as the character.
        if (holdsRespelledString(slice)) counts.excepted++
        else misses.push(`${file} ${path.join('/')}`)
      }
    }
    console.info('AT-7', counts)
    expect(misses).toEqual([])
    expect(counts.nestedBroken).toBe(196)
    expect(counts.nestedBrokenPass).toBe(196)
  }, 1_800_000)

  it('AT-N2: swapping items 0 and 1 (646 / 646) and moving the first item to the end (421 / 421) equal the hand cut and paste', async () => {
    const counts = { swap: [0, 0], firstToLast: [0, 0] }
    const misses: string[] = []
    for (const { file, text } of await cleanFiles()) {
      for (const { path, node } of sourceArrays(text)) {
        const items = node.children ?? []
        if (items.length < 2 || !items.some((n) => isBrokenObject(text, n))) continue
        const value = valueOf(text)
        const old = arrayAt(value, path)
        if (jsonEqual(old[0], old[1])) continue
        const n = items.length
        const orders: [keyof typeof counts, number[]][] = [
          ['swap', [1, 0, ...Array.from({ length: n - 2 }, (_, i) => i + 2)]],
        ]
        if (n >= 3) orders.push(['firstToLast', [...Array.from({ length: n - 1 }, (_, i) => i + 1), 0]])
        for (const [name, order] of orders) {
          const next = structuredClone(value)
          const target = arrayAt(next, path)
          target.splice(0, target.length, ...order.map((i) => structuredClone(old[i])))
          const ok =
            (await formatJson(next, text, DEFAULT_FORMAT_OPTIONS)) ===
            (await prettierJson(reorderItems(text, path, order)))
          counts[name][0]++
          if (ok) counts[name][1]++
          else misses.push(`${name} ${file} ${path.join('/')}`)
        }
      }
    }
    console.info('AT-N2', counts)
    expect(misses).toEqual([])
    expect(counts).toEqual({ swap: [646, 646], firstToLast: [421, 421] })
  }, 1_800_000)

  it("AT-N4: every row edited, reversed and a copy appended formats in under 2x the baseline renderer's time", async () => {
    const root = CORPUS_ROOT as string
    const text = corpusText(LARGEST)
    const value = valueOf(text) as { data: Obj[] }
    expect(value.data).toHaveLength(48_985)
    const next = structuredClone(value)
    for (const row of next.data) row.title = `${row.title as string} X`
    next.data.reverse()
    next.data.push(structuredClone(next.data.at(-1)!))

    // The baseline is the renderer at BASELINE_COMMIT, loaded beside this run's code with the same parser and Prettier.
    const dir = mkdtempSync(join(tmpdir(), 'studio-at-n4-'))
    const baselinePath = join(dir, 'render.baseline.ts')
    writeFileSync(
      baselinePath,
      git(['show', `${BASELINE_COMMIT}:src/domain/json/render.ts`], resolve(import.meta.dirname)),
    )
    expect(root).toBeTruthy()
    const baseline = (await import(/* @vite-ignore */ baselinePath)) as {
      renderJson: (v: JsonValue, h: SourceHint | null) => string
    }
    const baselineFormat = async (v: JsonValue, source: string): Promise<string> => {
      const parsed = parseJson(source)
      const hints = parsed.ok ? parsed.hints : null
      return prettier.format(baseline.renderJson(v, hints), {
        ...DEFAULT_FORMAT_OPTIONS,
        parser: 'json',
        plugins: [babel, estree],
      })
    }

    const time = async (run: () => Promise<string>): Promise<number> => {
      const t0 = performance.now()
      await run()
      return performance.now() - t0
    }
    // Warm both, then take the best of five interleaved runs of each.
    await formatJson(next, text, DEFAULT_FORMAT_OPTIONS)
    await baselineFormat(next, text)
    const studio: number[] = []
    const base: number[] = []
    for (let i = 0; i < 5; i++) {
      studio.push(await time(() => formatJson(next, text, DEFAULT_FORMAT_OPTIONS)))
      base.push(await time(() => baselineFormat(next, text)))
    }
    const studioMs = Math.min(...studio)
    const baseMs = Math.min(...base)
    console.info('AT-N4', { studioMs, baselineMs: baseMs })
    expect(studioMs).toBeLessThan(2 * baseMs)
  }, 600_000)
})
