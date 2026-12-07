import type { ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'

/** A Go template action such as `{{.consignment_name}}` or `{{if .paid}}`. */
const ACTION = /\{\{.*?\}\}/g

interface HastNode {
  type: string
  value?: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

/** Splits a text node into text and one `span[data-action]` per template action, so each action can be marked. */
function splitActions(value: string): HastNode[] {
  const parts: HastNode[] = []
  let last = 0
  for (const match of value.matchAll(ACTION)) {
    const at = match.index
    if (at > last) parts.push({ type: 'text', value: value.slice(last, at) })
    parts.push({
      type: 'element',
      tagName: 'span',
      properties: { dataAction: '' },
      children: [{ type: 'text', value: match[0] }],
    })
    last = at + match[0].length
  }
  if (last < value.length) parts.push({ type: 'text', value: value.slice(last) })
  return parts
}

function markActions(node: HastNode): void {
  if (node.children === undefined) return
  node.children = node.children.flatMap((child) => {
    if (child.type === 'text' && child.value !== undefined && child.value.includes('{{'))
      return splitActions(child.value)
    markActions(child)
    return [child]
  })
}

/** A rehype plugin that marks the template actions in the text; URLs are left as written. */
const rehypeMarkActions = () => markActions

/** Keeps the `files:` and `copy:` links the portal understands, which react-markdown would otherwise drop. */
function urlTransform(url: string): string {
  return url.startsWith('files:') || url.startsWith('copy:') ? url : defaultUrlTransform(url)
}

/** A link target as written: markdown percent-encodes characters such as the braces of a template action. */
function asWritten(href: string | undefined): string | undefined {
  if (href === undefined) return undefined
  try {
    return decodeURI(href)
  } catch {
    return href
  }
}

const components: Components = {
  h1: ({ children }) => <h1 className="mt-3 mb-1 text-(length:--font-size-5) font-bold">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-3 mb-1 text-(length:--font-size-4) font-semibold">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-2 mb-1 text-(length:--font-size-3) font-semibold">{children}</h3>,
  p: ({ children }) => <p className="my-1 text-(--gray-11)">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-(--gray-12)">{children}</strong>,
  ul: ({ children }) => <ul className="my-1 list-disc pl-5 text-(--gray-11)">{children}</ul>,
  ol: ({ children }) => <ol className="my-1 list-decimal pl-5 text-(--gray-11)">{children}</ol>,
  code: ({ children }) => (
    <code className="rounded-(--radius-1) bg-(--gray-a3) px-1 font-mono text-(length:--font-size-1)">{children}</code>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-4 border-(--gray-a6) pl-3 italic">{children}</blockquote>
  ),
  // The preview goes nowhere: a link shows as link text with its target in the tooltip.
  a: ({ children, href }) => (
    <span title={asWritten(href)} className="text-(--accent-11) underline">
      {children}
    </span>
  ),
  span: ({ children, node, ...rest }) =>
    node?.properties.dataAction === undefined ? (
      <span {...rest}>{children}</span>
    ) : (
      <span
        data-action=""
        title="Filled in when the task runs"
        className="rounded-(--radius-1) bg-(--violet-a3) px-1 font-mono text-(length:--font-size-1) text-(--violet-11)"
      >
        {children}
      </span>
    ),
}

/**
 * A MARKDOWN section as the trader portal draws it. Go template actions aren't run: each shows as written, marked as a
 * value filled in when the task runs.
 */
export function MarkdownPreview({ text }: { text: string }): ReactNode {
  return (
    <div className="text-(length:--font-size-2) leading-relaxed">
      <ReactMarkdown urlTransform={urlTransform} rehypePlugins={[rehypeMarkActions]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
}
