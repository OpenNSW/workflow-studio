import { findNodeAtLocation, parseTree, type Node } from 'jsonc-parser'

/**
 * Text edits made the way a person makes them in an editor: cut, copy and paste of a JSON file's own text. Acceptance
 * tests run Prettier over the result to get "the hand edit" a save must equal.
 */

export type JsonPath = (string | number)[]

function root(text: string): Node {
  const tree = parseTree(text)
  if (!tree) throw new Error('not JSON')
  return tree
}

function nodeAt(text: string, path: JsonPath): Node {
  const node = findNodeAtLocation(root(text), path)
  if (!node) throw new Error(`no node at ${path.join('/')}`)
  return node
}

/** The source text of the value at `path`, exactly as written. */
export function textAt(text: string, path: JsonPath): string {
  const node = nodeAt(text, path)
  return text.slice(node.offset, node.offset + node.length)
}

function arrayItems(text: string, arrayPath: JsonPath): Node[] {
  const node = nodeAt(text, arrayPath)
  if (node.type !== 'array') throw new Error(`${arrayPath.join('/')} is not an array`)
  return node.children ?? []
}

/** Pastes `itemText` as item `index` of the array at `arrayPath` (at the end when `index` is the array's length). */
export function pasteItem(text: string, arrayPath: JsonPath, index: number, itemText: string): string {
  const items = arrayItems(text, arrayPath)
  if (index < items.length) {
    const at = items[index].offset
    return text.slice(0, at) + itemText + ',\n' + text.slice(at)
  }
  const last = items.at(-1)
  if (!last) throw new Error('pasting into an empty array is not a hand edit these tests make')
  const at = last.offset + last.length
  return text.slice(0, at) + ',\n' + itemText + text.slice(at)
}

/**
 * Rearranges the array's items by cut and paste: new item k is old item `order[k]`'s text, passed through `edit` when
 * given. The separators between items stay where they were.
 */
export function reorderItems(
  text: string,
  arrayPath: JsonPath,
  order: number[],
  edit: (oldIndex: number, itemText: string) => string = (_, t) => t,
): string {
  const items = arrayItems(text, arrayPath)
  if (order.length !== items.length) throw new Error('order must name every item once')
  const slices = items.map((n, i) => edit(i, text.slice(n.offset, n.offset + n.length)))
  let out = text.slice(0, items[0].offset)
  for (let k = 0; k < items.length; k++) {
    out += slices[order[k]]
    if (k < items.length - 1) out += text.slice(items[k].offset + items[k].length, items[k + 1].offset)
  }
  return out + text.slice(items.at(-1)!.offset + items.at(-1)!.length)
}

/** Replaces exactly one occurrence of `from` in `text`; throws when there are none or several. */
export function replaceOnce(text: string, from: string, to: string): string {
  const parts = text.split(from)
  if (parts.length !== 2) throw new Error(`expected exactly one ${JSON.stringify(from)}, found ${parts.length - 1}`)
  return parts.join(to)
}

/** A source array with its path, as the corpus tests walk them. */
export interface SourceArray {
  path: JsonPath
  node: Node
}

/** Every array in the source, outermost first, with its path. */
export function sourceArrays(text: string): SourceArray[] {
  const out: SourceArray[] = []
  const walk = (node: Node, path: JsonPath) => {
    if (node.type === 'array') {
      out.push({ path, node })
      ;(node.children ?? []).forEach((c, i) => walk(c, [...path, i]))
    } else if (node.type === 'object') {
      for (const prop of node.children ?? []) {
        const [key, value] = prop.children ?? []
        if (key && value) walk(value, [...path, key.value as string])
      }
    }
  }
  walk(root(text), [])
  return out
}

/** True when the source object has a line break between its `{` and its first key. */
export function isBrokenObject(text: string, node: Node): boolean {
  if (node.type !== 'object' || !node.children || node.children.length === 0) return false
  return text.slice(node.offset, node.children[0].offset).includes('\n')
}

/** True when some object strictly inside `node` is broken in the source. */
export function holdsBrokenObject(text: string, node: Node): boolean {
  const kids =
    node.type === 'object'
      ? (node.children ?? []).map((p) => p.children?.[1]).filter((n): n is Node => n !== undefined)
      : node.type === 'array'
        ? (node.children ?? [])
        : []
  return kids.some((k) => isBrokenObject(text, k) || holdsBrokenObject(text, k))
}

/** True when a string token in `slice` is spelled differently from how `JSON.stringify` writes its value. */
export function holdsRespelledString(slice: string): boolean {
  for (const m of slice.matchAll(/"(?:[^"\\]|\\.)*"/g)) {
    if (JSON.stringify(JSON.parse(m[0])) !== m[0]) return true
  }
  return false
}
