import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Button, Callout, Flex, Heading, Tabs, Text, TextField } from '@radix-ui/themes'
import { ExclamationTriangleIcon, InfoCircledIcon, MagnifyingGlassIcon } from '@radix-ui/react-icons'
import type { Artifact } from '@/domain/artifacts/types'
import { findArtifact, type Workspace } from '@/domain/workspace'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import { loadLevelPins } from '@/domain/editorMeta'
import { reloadPlugins } from '@/domain/plugins/catalogue'
import { workspaceProblems, type WorkspaceProblemItem } from '@/domain/workspaceProblems'
import { readRecent, rememberRecent } from '@/app/recentWorkspaces'
import { ErrorDetails } from '@/ui/ErrorDetails'
import { PathText } from '@/ui/PathText'
import { BundleList, type RevealRequest } from '@/workspace/BundleList'
import { creatableBundles } from '@/workspace/creatableBundles'
import { openFailureText } from '@/workspace/openErrors'
import { NewWorkflowDialog, type CreatedWorkflow } from '@/workspace/NewWorkflowDialog'
import { PluginCatalogue } from '@/workspace/PluginCatalogue'
import { WorkspaceProblems } from '@/workspace/WorkspaceProblems'
import type { WorkspaceListState } from '@/workspace/workflowGroups'

type Mode = 'open' | 'create'

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function ErrorBanner({ message, detail = null }: { message: string; detail?: string | null }) {
  return (
    <Callout.Root color="red" size="1" role="alert">
      <Callout.Icon>
        <ExclamationTriangleIcon />
      </Callout.Icon>
      <Text as="div" size="2" className="min-w-0">
        <ErrorDetails summary={message} detail={detail} />
      </Text>
    </Callout.Root>
  )
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <Flex direction="column" gap="1">
      <Text as="label" htmlFor={id} size="2" weight="medium">
        {label}
      </Text>
      {children}
      {hint && (
        <Text size="1" color="gray">
          {hint}
        </Text>
      )}
    </Flex>
  )
}

function WorkspaceView({
  opened,
  onClose,
  onSelect,
  onReloadPlugins,
  onCreated,
  listState,
  onListStateChange,
}: {
  opened: OpenedWorkspace
  onClose: () => void
  onSelect?: (artifact: Artifact) => void
  onReloadPlugins: () => Promise<void>
  onCreated?: (created: CreatedWorkflow) => void
  listState: WorkspaceListState
  onListStateChange: (next: WorkspaceListState) => void
}) {
  const { workspace, store } = opened
  // `creating` holds the bundle the dialog starts with: the selected one from the header button, the empty one from its own.
  const [creating, setCreating] = useState<{ bundle: string | null } | null>(null)
  const [reveal, setReveal] = useState<RevealRequest | undefined>(undefined)
  const problems = useMemo(() => workspaceProblems(workspace), [workspace])
  // The page is scrolled back to where it was left, once, when the screen shows again.
  const restoredScroll = useRef(false)
  useEffect(() => {
    if (restoredScroll.current) return
    restoredScroll.current = true
    if (listState.scrollY !== undefined && listState.scrollY > 0) window.scrollTo(0, listState.scrollY)
  }, [listState.scrollY])
  function openProblem(item: WorkspaceProblemItem): void {
    if (item.artifact?.ref.kind === 'workflow' && onSelect) onSelect(item.artifact)
    else setReveal((r) => ({ path: item.path, seq: (r?.seq ?? 0) + 1 }))
  }
  // The result is kept with the workspace it was read for, so a result for an earlier workspace is never shown.
  const [loaded, setLoaded] = useState<{
    workspace: Workspace
    pins: Map<string, 'macro' | 'task'> | null
    error: string | null
  } | null>(null)
  useEffect(() => {
    let cancelled = false
    loadLevelPins(store, workspace).then(
      (result) => {
        if (!cancelled) setLoaded({ workspace, pins: result.pins, error: null })
      },
      (e: unknown) => {
        if (!cancelled) setLoaded({ workspace, pins: null, error: messageOf(e) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [store, workspace])
  const current = loaded !== null && loaded.workspace === workspace ? loaded : null
  const pins = current?.pins ?? null
  const pinError = current?.error ?? null
  return (
    <Flex direction="column" gap="4">
      <Flex align="center" justify="between" gap="3" wrap="wrap">
        <Flex direction="column" gap="1" className="min-w-0 flex-1">
          <Text size="1" color="gray" weight="medium">
            Workspace
          </Text>
          <PathText path={opened.root} size="2" copy />
        </Flex>
        <Flex gap="2">
          {onCreated && (
            <Button
              variant="soft"
              disabled={workspace.format.error !== null || creatableBundles(workspace).length === 0}
              onClick={() => setCreating({ bundle: opened.selectedBundle })}
            >
              New workflow
            </Button>
          )}
          <Button variant="soft" color="gray" onClick={onClose}>
            Switch workspace
          </Button>
        </Flex>
      </Flex>
      {creating !== null && onCreated && (
        <NewWorkflowDialog
          workspace={workspace}
          store={opened.store}
          defaultBundle={creating.bundle}
          onClose={() => setCreating(null)}
          onCreated={onCreated}
        />
      )}
      {workspace.format.error && (
        <Callout.Root color="amber" size="1">
          <Callout.Icon>
            <InfoCircledIcon />
          </Callout.Icon>
          <Callout.Text>Saving is off: {workspace.format.error.message}</Callout.Text>
        </Callout.Root>
      )}
      {pinError !== null && (
        <Callout.Root color="amber" size="1">
          <Callout.Icon>
            <InfoCircledIcon />
          </Callout.Icon>
          <Callout.Text>Couldn't read level pins: {pinError}. Levels shown are inferred.</Callout.Text>
        </Callout.Root>
      )}
      <WorkspaceProblems summary={problems} onOpen={openProblem} />
      <TextField.Root
        aria-label="Filter workflows"
        placeholder="Filter workflows by id, name or folder"
        value={listState.query}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onListStateChange({ ...listState, query: e.target.value })}
      >
        <TextField.Slot>
          <MagnifyingGlassIcon />
        </TextField.Slot>
      </TextField.Root>
      <Tabs.Root
        value={listState.tab ?? 'artifacts'}
        onValueChange={(value) =>
          onListStateChange({ ...listState, tab: value === 'plugins' ? 'plugins' : 'artifacts' })
        }
      >
        <Tabs.List>
          <Tabs.Trigger value="artifacts" aria-label="Artifacts">
            Artifacts
          </Tabs.Trigger>
          <Tabs.Trigger value="plugins" aria-label="Plugins">
            Plugins
          </Tabs.Trigger>
        </Tabs.List>
        <Flex direction="column" pt="4">
          <Tabs.Content value="artifacts" tabIndex={-1} forceMount className="data-[state=inactive]:hidden">
            <BundleList
              workspace={workspace}
              selectedBundle={opened.selectedBundle}
              pins={pins ?? undefined}
              onSelect={onSelect}
              onNewWorkflow={
                onCreated && workspace.format.error === null ? (bundle) => setCreating({ bundle }) : undefined
              }
              listState={listState}
              onListStateChange={onListStateChange}
              reveal={reveal}
            />
          </Tabs.Content>
          <Tabs.Content value="plugins" tabIndex={-1}>
            <PluginCatalogue
              workspace={workspace}
              onReload={onReloadPlugins}
              onOpenStep={
                onSelect &&
                ((ref) => {
                  const step = findArtifact(workspace, ref)
                  if (step !== undefined) onSelect(step)
                })
              }
            />
          </Tabs.Content>
        </Flex>
      </Tabs.Root>
    </Flex>
  )
}

export interface WorkspaceScreenProps {
  client: StudioClient
  initialPath?: string
  /** The opened workspace, when the parent holds it. Leave out to keep it here. */
  opened?: OpenedWorkspace | null
  onOpenedChange?: (opened: OpenedWorkspace | null) => void
  /** Called with the workflow a user picks from the bundle list. */
  onSelect?: (artifact: Artifact) => void
  /** Offers "New workflow" and is called with the workflow it created. */
  onCreated?: (created: CreatedWorkflow) => void
  /** The list's filter and open groups, when the parent keeps them across a trip to a workflow; the screen keeps its own without it. */
  listState?: WorkspaceListState
  onListStateChange?: (next: WorkspaceListState) => void
  /** An error shown above the open form, such as why a workspace named by the address couldn't be reopened. */
  notice?: string | null
}

const EMPTY_LIST_STATE: WorkspaceListState = { query: '', taskGroupsOpen: new Set() }

/** Opens or creates a workspace through the client, then lists its bundles and artifacts. */
export function WorkspaceScreen({
  client,
  initialPath,
  opened: controlled,
  onOpenedChange,
  onSelect,
  onCreated,
  listState: givenListState,
  onListStateChange,
  notice = null,
}: WorkspaceScreenProps) {
  const [ownListState, setOwnListState] = useState(EMPTY_LIST_STATE)
  const listState = givenListState ?? ownListState
  const changeListState = (next: WorkspaceListState) => {
    if (givenListState === undefined) setOwnListState(next)
    onListStateChange?.(next)
  }
  const [mode, setMode] = useState<Mode>('open')
  const [openPath, setOpenPath] = useState(initialPath ?? '')
  const [createPath, setCreatePath] = useState('')
  const [bundleName, setBundleName] = useState('main')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ summary: string; detail: string | null } | null>(null)
  const [recent, setRecent] = useState(readRecent)
  const [own, setOwn] = useState<OpenedWorkspace | null>(null)
  const opened = controlled === undefined ? own : controlled
  const setOpened = (next: OpenedWorkspace | null) => {
    if (controlled === undefined) setOwn(next)
    onOpenedChange?.(next)
  }
  const latest = useRef(0)
  // The opened workspace as of the last render; null once the screen is gone.
  const current = useRef<OpenedWorkspace | null>(null)
  useEffect(() => {
    current.current = opened
    return () => {
      current.current = null
    }
  })

  async function run(action: () => Promise<OpenedWorkspace>, path: string) {
    const ticket = ++latest.current
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (ticket === latest.current) {
        rememberRecent(result.root)
        setRecent(readRecent())
        setOpened(result)
      }
    } catch (e) {
      if (ticket === latest.current) setError(openFailureText(e, path))
    } finally {
      if (ticket === latest.current) setBusy(false)
    }
  }

  function submitOpen(event: FormEvent) {
    event.preventDefault()
    void run(() => client.open(openPath.trim()), openPath.trim())
  }

  function submitCreate(event: FormEvent) {
    event.preventDefault()
    void run(() => client.create(createPath.trim(), bundleName.trim()), createPath.trim())
  }

  /** Merges a fresh catalogue into the workspace as it is when the reload ends; a newer open, close or save wins. */
  async function reloadDescriptors(): Promise<void> {
    const start = current.current
    if (start === null) return
    const ticket = ++latest.current
    const { plugins } = await reloadPlugins(start.store, start.workspace)
    const now = current.current
    if (ticket !== latest.current || now === null || now.store !== start.store) return
    setOpened({ ...now, workspace: { ...now.workspace, plugins } })
  }

  if (opened) {
    return (
      <WorkspaceView
        opened={opened}
        onClose={() => setOpened(null)}
        onSelect={onSelect}
        onReloadPlugins={reloadDescriptors}
        onCreated={onCreated}
        listState={listState}
        onListStateChange={changeListState}
      />
    )
  }

  return (
    <Tabs.Root
      value={mode}
      onValueChange={(value) => {
        setMode(value === 'create' ? 'create' : 'open')
        setError(null)
      }}
    >
      <Tabs.List>
        <Tabs.Trigger value="open">Existing workspace</Tabs.Trigger>
        <Tabs.Trigger value="create">New workspace</Tabs.Trigger>
      </Tabs.List>

      <Flex direction="column" gap="4" pt="4">
        <Tabs.Content value="open">
          <form onSubmit={submitOpen}>
            <Flex direction="column" gap="4">
              <Heading as="h2" size="3">
                Open a workspace
              </Heading>
              {recent.length > 0 && (
                <section aria-label="Recent workspaces" className="flex flex-col gap-1.5">
                  <Text size="1" color="gray" weight="medium">
                    Recent workspaces
                  </Text>
                  <div className="flex flex-col items-start gap-1">
                    {recent.map((root) => (
                      <Button
                        key={root}
                        type="button"
                        variant="ghost"
                        color="gray"
                        size="2"
                        disabled={busy}
                        onClick={() => {
                          setOpenPath(root)
                          void run(() => client.open(root), root)
                        }}
                      >
                        <span className="font-mono">{root}</span>
                      </Button>
                    ))}
                  </div>
                </section>
              )}
              <Field
                id="open-path"
                label="Directory"
                hint="The folder that holds your bundles, one folder per bundle with its manifest.json."
              >
                <TextField.Root
                  id="open-path"
                  value={openPath}
                  onChange={(e) => setOpenPath(e.target.value)}
                  placeholder="/Users/you/Work/one-trade-artifacts"
                  spellCheck={false}
                  autoComplete="off"
                />
              </Field>
              <Flex>
                <Button type="submit" loading={busy} disabled={openPath.trim() === ''}>
                  Open workspace
                </Button>
              </Flex>
            </Flex>
          </form>
        </Tabs.Content>

        <Tabs.Content value="create">
          <form onSubmit={submitCreate}>
            <Flex direction="column" gap="4">
              <Heading as="h2" size="3">
                Create a workspace
              </Heading>
              <Field
                id="create-path"
                label="Directory"
                hint="An empty directory, outside any Git repository. It gets one bundle with an empty manifest."
              >
                <TextField.Root
                  id="create-path"
                  value={createPath}
                  onChange={(e) => setCreatePath(e.target.value)}
                  placeholder="/Users/you/Work/my-artifacts"
                  spellCheck={false}
                  autoComplete="off"
                />
              </Field>
              <Field id="create-bundle" label="First bundle" hint="Lowercase letters, digits, underscores and hyphens.">
                <TextField.Root
                  id="create-bundle"
                  value={bundleName}
                  onChange={(e) => setBundleName(e.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                />
              </Field>
              <Flex>
                <Button type="submit" loading={busy} disabled={createPath.trim() === '' || bundleName.trim() === ''}>
                  Create workspace
                </Button>
              </Flex>
            </Flex>
          </form>
        </Tabs.Content>

        {error !== null ? (
          <ErrorBanner message={error.summary} detail={error.detail} />
        ) : (
          notice !== null && <ErrorBanner message={notice} />
        )}
      </Flex>
    </Tabs.Root>
  )
}
