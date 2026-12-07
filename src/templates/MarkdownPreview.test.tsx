import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MarkdownPreview } from '@/templates/MarkdownPreview'

describe('MarkdownPreview', () => {
  it('draws headings, emphasis and lists', () => {
    render(<MarkdownPreview text={'### Done\n\nAll **good**.\n\n* one\n* two'} />)
    expect(screen.getByRole('heading', { level: 3, name: 'Done' })).toBeInTheDocument()
    expect(screen.getByText('good').tagName).toBe('STRONG')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })

  it('marks each template action, in text and in inline code', () => {
    const { container } = render(
      <MarkdownPreview
        text={'* **Name**: {{.consignment_name}} and {{ .cha }}\n\nRef `{{.ref}}` {{if .paid}}paid{{end}}'}
      />,
    )
    const actions = [...container.querySelectorAll('[data-action]')].map((e) => e.textContent)
    expect(actions).toEqual(['{{.consignment_name}}', '{{ .cha }}', '{{.ref}}', '{{if .paid}}', '{{end}}'])
    expect(container).toHaveTextContent('Name: {{.consignment_name}} and {{ .cha }}')
  })

  it('leaves text without actions unmarked', () => {
    const { container } = render(<MarkdownPreview text="Plain { braces } here" />)
    expect(container.querySelector('[data-action]')).toBeNull()
    expect(container).toHaveTextContent('Plain { braces } here')
  })

  it('shows a link as text with its target, keeping files: and copy: targets', () => {
    render(<MarkdownPreview text={'[site](https://example.org) [doc](files:{{.doc}}) [`X`](copy:)'} />)
    expect(screen.getByText('site')).toHaveAttribute('title', 'https://example.org')
    expect(screen.getByText('doc')).toHaveAttribute('title', 'files:{{.doc}}')
    expect(screen.getByText('X').closest('[title]')).toHaveAttribute('title', 'copy:')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('drops an unsafe link target', () => {
    render(<MarkdownPreview text="[x](javascript:alert(1))" />)
    expect(screen.getByText('x').getAttribute('title') ?? '').not.toContain('javascript')
  })
})
