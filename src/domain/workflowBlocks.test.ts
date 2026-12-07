import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition, WorkflowNode } from '@/domain/artifacts/types'
import {
  AUTO_COLLAPSE_MIN,
  VIEW_BUDGET,
  WHOLE_SHARE,
  OVERVIEW_FLOOR,
  expandOneLevel,
  findBlocks,
  fittingCut,
  outermostCollapsed,
  overviewCut,
  revealNode,
  visibleCount,
  type WorkflowBlock,
} from '@/domain/workflowBlocks'
import { loadFixture, workflowDefinition } from '@/test/acceptance/canvasApp'

/** A workflow from `type id` node specs and `a>b` edges; an edge spec may add `:condition`. */
function wf(nodes: string[], edges: string[]): WorkflowDefinition {
  return {
    id: 'w',
    nodes: nodes.map((spec): WorkflowNode => {
      const [type, id, gateway] = spec.split(' ')
      return gateway === undefined ? { id, type } : { id, type, gateway_type: gateway }
    }),
    edges: edges.map((spec, i) => {
      const [ends, condition] = spec.split(':')
      const [source_id, target_id] = ends.split('>')
      return condition === undefined
        ? { id: `e${i}`, source_id, target_id }
        : { id: `e${i}`, source_id, target_id, condition }
    }),
  }
}

const ids = (d: WorkflowDefinition, b: WorkflowBlock): string[] => b.members.map((i) => d.nodes[i].id)
const byKey = (blocks: WorkflowBlock[], key: string): WorkflowBlock => {
  const found = blocks.find((b) => b.key === key)
  expect(found, `block ${key}`).toBeDefined()
  return found!
}

/** start → a → b → c → d → end. */
const sequence = wf(
  ['START start', 'TASK a', 'TASK b', 'TASK c', 'TASK d', 'END end'],
  ['start>a', 'a>b', 'b>c', 'c>d', 'd>end'],
)

/** start → s ⟨a | b⟩ j → after → end, with an exclusive split and join. */
const exclusive = wf(
  ['START start', 'GATEWAY s EXCLUSIVE_SPLIT', 'TASK a', 'TASK b', 'GATEWAY j EXCLUSIVE_JOIN', 'TASK after', 'END end'],
  ['start>s', "s>a:x == 'a'", "s>b:x == 'b'", 'a>j', 'b>j', 'j>after', 'after>end'],
)

describe('findBlocks', () => {
  it('finds nothing in an empty workflow or one of a single node', () => {
    expect(findBlocks({ id: 'e', nodes: [], edges: [] })).toEqual([])
    expect(findBlocks(wf(['START start'], []))).toEqual([])
  })

  it('groups a sequence into nested runs, never holding START, all as one tree', () => {
    const blocks = findBlocks(sequence)
    expect(blocks.length).toBeGreaterThan(0)
    for (const b of blocks) {
      expect(ids(sequence, b)).not.toContain('start')
      expect(b.members.length).toBeGreaterThanOrEqual(2)
    }
    const top = blocks.filter((b) => b.parent === null)
    expect(top).toHaveLength(1)
    expect(ids(sequence, top[0])).toEqual(['a', 'b', 'c', 'd', 'end'])
    expect(top[0].key).toBe('a→')
    expect(top[0].exit).toBeNull()
  })

  it('makes an exclusive split and its join one block, entered at the split, with its exit and counts', () => {
    const blocks = findBlocks(exclusive)
    const split = blocks.find((b) => b.entry === 1 && b.exit === 5)
    expect(split).toBeDefined()
    expect(ids(exclusive, split!)).toEqual(['s', 'a', 'b', 'j'])
    expect(split!.key).toBe('s')
    expect(split!.region?.kind).toBe('EXCLUSIVE')
    expect(split).toMatchObject({ tasks: 2, gateways: 2 })
  })

  it('keeps a paired region whole and keyed by its split id, over a smaller run that would cut through it', () => {
    const d = wf(
      ['START start', 'TASK pre', 'GATEWAY s BATCH_SPLIT', 'TASK a', 'GATEWAY j BATCH_JOIN', 'TASK post', 'END end'],
      ['start>pre', 'pre>s', 's>a', 'a>j', 'j>post', 'post>end'],
    )
    d.nodes[4].batch_join = { gateway_node_id: 's' }
    const blocks = findBlocks(d)
    const region = byKey(blocks, 's')
    expect(ids(d, region)).toEqual(['s', 'a', 'j'])
    expect(region.region?.kind).toBe('BATCH')
    // Every block holds the region whole or misses it.
    for (const b of blocks) {
      const shared = b.members.filter((m) => region.members.includes(m)).length
      expect([0, region.members.length]).toContain(shared)
    }
  })

  it('nests blocks: the inner split/join sits in the outer one, with parent, children and depth', () => {
    const d = wf(
      [
        'START start',
        'GATEWAY o EXCLUSIVE_SPLIT',
        'GATEWAY i EXCLUSIVE_SPLIT',
        'TASK a',
        'TASK b',
        'GATEWAY ij EXCLUSIVE_JOIN',
        'TASK c',
        'GATEWAY oj EXCLUSIVE_JOIN',
        'END end',
      ],
      ['start>o', 'o>i', 'o>c', 'i>a', 'i>b', 'a>ij', 'b>ij', 'ij>oj', 'c>oj', 'oj>end'],
    )
    const blocks = findBlocks(d)
    const outer = blocks.find((b) => b.region !== null && d.nodes[b.entry].id === 'o')!
    const inner = blocks.find((b) => b.region !== null && d.nodes[b.entry].id === 'i')!
    expect(inner.members.every((m) => outer.members.includes(m))).toBe(true)
    let at: number | null = inner.parent
    while (at !== null && at !== outer.id) at = blocks[at].parent
    expect(at).toBe(outer.id)
    expect(inner.depth).toBeGreaterThan(outer.depth)
    expect(blocks.filter((b) => b.parent === outer.id).map((b) => b.id)).toEqual(
      expect.arrayContaining([...outer.children]),
    )
  })

  it('takes a loop back to the entry inside a block', () => {
    const d = wf(
      ['START start', 'TASK a', 'GATEWAY check EXCLUSIVE_SPLIT', 'TASK fix', 'TASK done', 'END end'],
      ['start>a', 'a>check', 'check>fix', 'fix>a', 'check>done', 'done>end'],
    )
    const blocks = findBlocks(d)
    expect(blocks.some((b) => ids(d, b).join() === 'a,check,fix')).toBe(true)
  })

  it('a skip-ahead edge into the middle breaks the block it skips into', () => {
    const skipping: WorkflowDefinition = {
      ...exclusive,
      edges: [...exclusive.edges, { id: 'skip', source_id: 'start', target_id: 'a' }],
    }
    const blocks = findBlocks(skipping)
    expect(blocks.some((b) => b.entry === 1 && b.members.includes(2))).toBe(false)
  })

  it('runs a block past several ENDs to the workflow’s end, and drops a level one node smaller than its holder', () => {
    const d = wf(
      ['START start', 'TASK a', 'GATEWAY g EXCLUSIVE_SPLIT', 'END ok', 'END no'],
      ['start>a', 'a>g', 'g>ok', 'g>no'],
    )
    const blocks = findBlocks(d)
    expect(blocks).toHaveLength(1)
    expect(ids(d, blocks[0])).toEqual(['a', 'g', 'ok', 'no'])
    expect(blocks[0].exit).toBeNull()
    expect(blocks[0].key).toBe('a→')
  })

  it('a branch that ends early leaves its split with no block that closes before the end', () => {
    const d = wf(
      ['START start', 'GATEWAY g EXCLUSIVE_SPLIT', 'TASK a', 'END early', 'TASK b', 'END end'],
      ['start>g', 'g>a', 'g>early', 'a>b', 'b>end'],
    )
    const blocks = findBlocks(d)
    expect(blocks.filter((b) => b.entry === 1).every((b) => b.exit === null)).toBe(true)
  })

  it('handles nodes no edge reaches and edges to missing nodes', () => {
    const d = wf(
      ['START start', 'TASK a', 'TASK b', 'END end', 'TASK lone1', 'TASK lone2'],
      ['start>a', 'a>b', 'b>end', 'lone1>lone2', 'a>ghost'],
    )
    const blocks = findBlocks(d)
    expect(blocks.some((b) => ids(d, b).join() === 'lone1,lone2')).toBe(true)
    for (const b of blocks) expect(b.members.every((m) => m >= 0 && m < d.nodes.length)).toBe(true)
  })

  it('returns a laminar family: every two blocks are nested or disjoint', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-macros')
    const d = workflowDefinition(workspace, 'tnsw', 'npqs-export-phytosanitary-reg')
    const blocks = findBlocks(d)
    for (const a of blocks) {
      for (const b of blocks) {
        if (a === b) continue
        const shared = a.members.filter((m) => b.members.includes(m)).length
        expect([0, a.members.length, b.members.length]).toContain(shared)
      }
    }
    expect(new Set(blocks.map((b) => b.key)).size).toBe(blocks.length)
    expect(blocks.filter((b) => b.region !== null)).toHaveLength(12)
  })

  it('finds the blocks of the 80-node corpus macro well within a frame', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-macros')
    const d = workflowDefinition(workspace, 'tnsw', 'npqs-export-phytosanitary-reg')
    findBlocks(d)
    const began = performance.now()
    const blocks = findBlocks(d)
    overviewCut(blocks, d.nodes.length)
    expect(performance.now() - began).toBeLessThan(100)
  })
})

/** A chain of `n` tasks between START and END, with an exclusive split/join of `width` branches after the first task. */
function large(n: number, width: number): WorkflowDefinition {
  const nodes = ['START start', 'TASK t0', 'GATEWAY s EXCLUSIVE_SPLIT', 'GATEWAY j EXCLUSIVE_JOIN']
  const edges = ['start>t0', 't0>s', 'j>t1']
  for (let b = 0; b < width; b++) {
    nodes.push(`TASK b${b}`)
    edges.push(`s>b${b}`, `b${b}>j`)
  }
  for (let i = 1; i < n; i++) {
    nodes.push(`TASK t${i}`)
    edges.push(i + 1 < n ? `t${i}>t${i + 1}` : `t${i}>end`)
  }
  nodes.push('END end')
  return wf(nodes, edges)
}

describe('overviewCut', () => {
  it('leaves a workflow of at most the budget fully expanded', () => {
    expect(overviewCut(findBlocks(exclusive), exclusive.nodes.length)).toEqual([])
    const d = large(10, 3)
    expect(d.nodes.length).toBeLessThanOrEqual(VIEW_BUDGET)
    expect(overviewCut(findBlocks(d), d.nodes.length)).toEqual([])
  })

  it('collapses a large workflow to at most the budget, never a block of nearly the whole', () => {
    const d = large(30, 6)
    const blocks = findBlocks(d)
    const cut = overviewCut(blocks, d.nodes.length)
    expect(cut.length).toBeGreaterThan(0)
    expect(visibleCount(blocks, new Set(cut), d.nodes.length)).toBeLessThanOrEqual(VIEW_BUDGET)
    for (const i of cut) {
      expect(blocks[i].members.length).toBeLessThan(WHOLE_SHARE * d.nodes.length)
      expect(blocks[i].members.length).toBeGreaterThanOrEqual(AUTO_COLLAPSE_MIN)
    }
    // Opening any collapsed block would break the budget: the cut opened all it could.
    for (const i of cut) {
      expect(visibleCount(blocks, expandOneLevel(blocks, new Set(cut), i, Infinity), d.nodes.length)).toBeGreaterThan(
        VIEW_BUDGET,
      )
    }
  })

  it('takes a smaller budget', () => {
    const d = large(30, 6)
    const blocks = findBlocks(d)
    expect(visibleCount(blocks, new Set(overviewCut(blocks, d.nodes.length, 8)), d.nodes.length)).toBeLessThanOrEqual(8)
  })

  it('opens the 80-node corpus macro at the budget', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-macros')
    const d = workflowDefinition(workspace, 'tnsw', 'npqs-export-phytosanitary-reg')
    const blocks = findBlocks(d)
    expect(visibleCount(blocks, new Set(overviewCut(blocks, d.nodes.length)), d.nodes.length)).toBeLessThanOrEqual(
      VIEW_BUDGET,
    )
  })
})

describe('outermostCollapsed, visibleCount, expandOneLevel and revealNode', () => {
  const d = large(30, 6)
  const blocks = findBlocks(d)
  const n = d.nodes.length
  const split = blocks.find((b) => b.region !== null)!
  const holder = blocks.find((b) => b.parent === null)!

  it('draws only the outermost collapsed block, as one box', () => {
    const both = new Set([split.id, holder.id])
    expect(outermostCollapsed(blocks, both).map((b) => b.id)).toEqual([holder.id])
    expect(visibleCount(blocks, both, n)).toBe(n - holder.members.length + 1)
    expect(visibleCount(blocks, new Set(), n)).toBe(n)
  })

  it('opens a small block fully, and a large one a level with its inside within the budget', () => {
    expect([...expandOneLevel(blocks, new Set([split.id]), split.id)]).toEqual([])
    const opened = expandOneLevel(blocks, new Set([holder.id]), holder.id, 6)
    expect(opened.has(holder.id)).toBe(false)
    const inside = holder.members.length
    const hidden = outermostCollapsed(blocks, opened).reduce((s, b) => s + b.members.length - 1, 0)
    expect(inside - hidden).toBeLessThanOrEqual(6)
    expect(expandOneLevel(blocks, new Set([holder.id]), 999).has(holder.id)).toBe(true)
  })

  it('reveals a node by opening every collapsed block that holds it, and nothing for a drawn node', () => {
    const member = split.members.find((m) => m !== split.entry)!
    const revealed = revealNode(blocks, new Set([holder.id, split.id]), member, 4)
    expect(outermostCollapsed(blocks, revealed).some((b) => b.members.includes(member))).toBe(false)
    expect([...revealNode(blocks, new Set(), member)]).toEqual([])
  })
})

describe('fittingCut', () => {
  const d = large(30, 6)
  const blocks = findBlocks(d)
  const n = d.nodes.length
  const shown = (cut: readonly number[]) => visibleCount(blocks, new Set(cut), n)

  it('collapses nothing when the whole workflow fits', () => {
    expect(fittingCut(blocks, n, () => true)).toEqual([])
  })

  it('opens blocks while the view fits, stopping before one that wouldn’t', () => {
    const roomFor = (boxes: number) => (cut: readonly number[]) => cut.length > 0 && shown(cut) <= boxes
    const tight = fittingCut(blocks, n, roomFor(8))
    const roomy = fittingCut(blocks, n, roomFor(14))
    expect(shown(tight)).toBeLessThanOrEqual(8)
    expect(shown(roomy)).toBeLessThanOrEqual(14)
    expect(shown(roomy)).toBeGreaterThan(shown(tight))
  })

  it('keeps to the budget even when more would fit', () => {
    expect(shown(fittingCut(blocks, n, (cut) => cut.length > 0, { budget: 10 }))).toBeLessThanOrEqual(10)
  })

  it('never collapses a workflow of at most the budget, fitting or not', () => {
    const small = large(10, 3)
    const smallBlocks = findBlocks(small)
    expect(small.nodes.length).toBeLessThanOrEqual(VIEW_BUDGET)
    expect(fittingCut(smallBlocks, small.nodes.length, () => false)).toEqual([])
    expect(fittingCut(smallBlocks, small.nodes.length, (cut) => cut.length > 0)).toEqual([])
  })

  it('opens blocks to reach the floor even when nothing collapsed fits', () => {
    expect(OVERVIEW_FLOOR).toBe(5)
    const cut = fittingCut(blocks, n, () => false)
    expect(shown(cut)).toBeGreaterThanOrEqual(Math.min(OVERVIEW_FLOOR, n))
    expect(shown(fittingCut(blocks, n, () => false, { floor: 0 }))).toBeLessThanOrEqual(shown(cut))
  })
})
