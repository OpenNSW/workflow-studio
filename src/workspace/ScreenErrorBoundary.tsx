import { Component, type ReactNode } from 'react'
import { Button, Callout, Flex } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'

interface Props {
  children: ReactNode
  /** Changing it clears the error, so a new attempt can render. */
  attempt: number
  onRetry: () => void
  onBack: () => void
}

/** Shows why a screen couldn't load (for example a chunk that failed to download), with a retry and a way back. */
export class ScreenErrorBoundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidUpdate(previous: Props): void {
    if (this.state.error !== null && previous.attempt !== this.props.attempt) this.setState({ error: null })
  }

  render() {
    if (this.state.error === null) return this.props.children
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
        <Callout.Root color="red" role="alert">
          <Callout.Icon>
            <ExclamationTriangleIcon />
          </Callout.Icon>
          <Callout.Text>The workflow screen couldn’t load: {this.state.error.message}</Callout.Text>
        </Callout.Root>
        <Flex gap="3">
          <Button onClick={this.props.onRetry}>Try again</Button>
          <Button variant="soft" color="gray" onClick={this.props.onBack}>
            Back to the workspace
          </Button>
        </Flex>
      </div>
    )
  }
}
