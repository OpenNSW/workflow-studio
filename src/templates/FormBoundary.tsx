import { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react'
import { Button, Text } from '@radix-ui/themes'
import type { FormPreviewProps } from '@/templates/FormPreview'

/** Raised when the form preview's code can't be downloaded. */
class FormLoadError extends Error {}

function loadFormPreview(): Promise<{ default: ComponentType<FormPreviewProps> }> {
  return import('@/templates/FormPreview').catch((e: unknown) => {
    throw new FormLoadError(e instanceof Error ? e.message : String(e))
  })
}

interface BoundaryProps {
  children: ReactNode
  onRetry: () => void
  /** What the form is drawn from; when one of them changes, a form that couldn't be drawn is tried again. */
  drawnFrom: readonly unknown[]
}

class Boundary extends Component<BoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidUpdate(previous: BoundaryProps) {
    const changed =
      previous.drawnFrom.length !== this.props.drawnFrom.length ||
      previous.drawnFrom.some((v, i) => v !== this.props.drawnFrom[i])
    if (changed && this.state.error !== null && !(this.state.error instanceof FormLoadError)) {
      this.setState({ error: null })
    }
  }

  render() {
    const { error } = this.state
    if (error === null) return this.props.children
    return (
      <div className="flex flex-col items-start gap-2" role="alert">
        <Text size="2" color="red">
          {error instanceof FormLoadError
            ? 'Couldn’t load the form preview.'
            : `This form can’t be previewed: ${error.message}`}
        </Text>
        {error instanceof FormLoadError && (
          <Button
            type="button"
            size="1"
            variant="soft"
            onClick={() => {
              this.setState({ error: null })
              this.props.onRetry()
            }}
          >
            Try again
          </Button>
        )}
      </div>
    )
  }
}

/**
 * The form preview, loaded when the first form is shown. A form that can't be drawn shows why in its place, and is drawn
 * again when its schema or UI schema changes. A failed import stays rejected inside its lazy component, so each retry
 * uses a new one.
 */
export function FormBoundary(props: FormPreviewProps) {
  const [attempt, setAttempt] = useState(0)
  const [Preview, setPreview] = useState(() => lazy(loadFormPreview))
  return (
    <Boundary
      key={attempt}
      drawnFrom={[props.schema, props.uiSchema]}
      onRetry={() => {
        setPreview(() => lazy(loadFormPreview))
        setAttempt((n) => n + 1)
      }}
    >
      <Suspense
        fallback={
          <Text size="2" color="gray">
            Loading form…
          </Text>
        }
      >
        <Preview {...props} />
      </Suspense>
    </Boundary>
  )
}
