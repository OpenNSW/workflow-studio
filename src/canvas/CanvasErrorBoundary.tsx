import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Callout } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'

interface State {
  error: Error | null
}

/**
 * Shows what went wrong in place of a canvas that threw while rendering, so the rest of the screen keeps working. It
 * tries the canvas again when `resetKey` changes.
 */
export class CanvasErrorBoundary extends Component<{ children: ReactNode; resetKey?: unknown }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidUpdate(previous: { resetKey?: unknown }): void {
    if (this.state.error !== null && previous.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('The workflow canvas failed to render', error, info.componentStack)
  }

  render() {
    if (this.state.error === null) return this.props.children
    return (
      <div className="p-4">
        <Callout.Root color="red" role="alert">
          <Callout.Icon>
            <ExclamationTriangleIcon />
          </Callout.Icon>
          <Callout.Text>The canvas couldn’t render: {this.state.error.message}</Callout.Text>
        </Callout.Root>
      </div>
    )
  }
}
