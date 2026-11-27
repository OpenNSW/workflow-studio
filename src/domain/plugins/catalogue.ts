import type { ArtifactRef } from '@/domain/artifacts/types'
import { BUILTIN_DESCRIPTOR_FILES } from '@/domain/plugins/builtin'
import {
  parseDescriptor,
  type DescriptorProblem,
  type DescriptorWarning,
  type PluginDescriptor,
} from '@/domain/plugins/descriptor'
import { StudioError, type WorkspaceStore } from '@/domain/storage'
import type { Workspace } from '@/domain/workspace'
import { DESCRIPTOR_DIR } from '@/shared/paths'
import { isStoreErrorCode, type ReadResult } from '@/shared/wire'

export type DescriptorOrigin =
  { kind: 'builtin'; path: string } | { kind: 'workspace'; path: string; overridesBuiltin: boolean }

export interface CatalogueEntry {
  descriptor: PluginDescriptor
  origin: DescriptorOrigin
  warnings: DescriptorWarning[]
}

export interface PluginCatalogue {
  /** Sorted by task type. */
  entries: CatalogueEntry[]
  problems: DescriptorProblem[]
}

/** What the workspace offered: the listed files with their reads, or why there are none. */
export type WorkspaceDescriptors = { listed: ReadResult[] } | { listError: DescriptorProblem } | { dirIsBundle: true }

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** `plugins/A.json` is `A`; `builtin/A.json` is `A`. */
function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1, -'.json'.length)
}

/**
 * Parses the built-in files and the workspace's files with the same reader and merges them; a workspace entry replaces
 * the built-in with the same task type. A file that fails is a problem and is skipped, and a failing workspace file
 * leaves the built-in in place.
 */
export function buildCatalogue(
  builtins: readonly { path: string; text: string }[],
  workspace: WorkspaceDescriptors,
): PluginCatalogue {
  const problems: DescriptorProblem[] = []
  const entries = new Map<string, CatalogueEntry>()

  for (const file of builtins) {
    const parsed = parseDescriptor(file.path, file.text, baseName(file.path))
    if ('problem' in parsed) problems.push(parsed.problem)
    else {
      entries.set(parsed.descriptor.taskType, {
        descriptor: parsed.descriptor,
        origin: { kind: 'builtin', path: file.path },
        warnings: parsed.warnings,
      })
    }
  }

  if ('dirIsBundle' in workspace) {
    problems.push({
      path: DESCRIPTOR_DIR,
      code: 'descriptor_dir_is_bundle',
      message: `a bundle is named ${DESCRIPTOR_DIR}, so plugin descriptors are not read from ${DESCRIPTOR_DIR}/`,
    })
  } else if ('listError' in workspace) {
    problems.push(workspace.listError)
  } else {
    for (const read of workspace.listed) {
      if (!read.ok) {
        problems.push({ path: read.path, code: read.code, message: read.message })
        continue
      }
      const parsed = parseDescriptor(read.path, read.text, baseName(read.path))
      if ('problem' in parsed) {
        problems.push(parsed.problem)
        continue
      }
      const { taskType } = parsed.descriptor
      entries.set(taskType, {
        descriptor: parsed.descriptor,
        origin: {
          kind: 'workspace',
          path: read.path,
          overridesBuiltin: entries.get(taskType)?.origin.kind === 'builtin',
        },
        warnings: parsed.warnings,
      })
    }
  }

  return {
    entries: [...entries.values()].sort((a, b) => byCodeUnit(a.descriptor.taskType, b.descriptor.taskType)),
    problems,
  }
}

export function findEntry(catalogue: PluginCatalogue, taskType: string): CatalogueEntry | undefined {
  return catalogue.entries.find((e) => e.descriptor.taskType === taskType)
}

export interface PluginUsage {
  /** Loaded step templates by their string task_type, in workspace order. */
  steps: Map<string, ArtifactRef[]>
  /** Task types with no entry, sorted, with their steps. */
  undescribed: { taskType: string; steps: ArtifactRef[] }[]
}

/** Which step templates use which task type. A step whose `task_type` isn't a string is left out. */
export function pluginUsage(ws: Workspace): PluginUsage {
  const steps = new Map<string, ArtifactRef[]>()
  for (const bundle of ws.bundles) {
    for (const artifact of bundle.artifacts) {
      if (artifact.model?.kind !== 'subtask_template') continue
      const taskType = artifact.model.value.task_type
      if (typeof taskType !== 'string') continue
      steps.set(taskType, [...(steps.get(taskType) ?? []), artifact.ref])
    }
  }
  const undescribed = [...steps.entries()]
    .filter(([taskType]) => findEntry(ws.plugins, taskType) === undefined)
    .sort(([a], [b]) => byCodeUnit(a, b))
    .map(([taskType, refs]) => ({ taskType, steps: refs }))
  return { steps, undescribed }
}

function listingProblem(e: unknown): DescriptorProblem {
  if (e instanceof StudioError) {
    const code = e.code
    if (isStoreErrorCode(code)) return { path: DESCRIPTOR_DIR, code, message: e.message }
    return { path: DESCRIPTOR_DIR, code: 'io', message: e.message }
  }
  throw e
}

/** The descriptor files the store lists, or why it can't list them. */
export type DescriptorListing = { paths: string[] } | { listError: DescriptorProblem }

export async function listDescriptorPaths(store: WorkspaceStore): Promise<DescriptorListing> {
  try {
    return { paths: await store.listDescriptorFiles() }
  } catch (e) {
    return { listError: listingProblem(e) }
  }
}

/** A bundle named `plugins` shares the descriptor directory, so nothing in it is read as a descriptor. */
function dirIsBundle(bundleNames: readonly string[]): boolean {
  return bundleNames.includes(DESCRIPTOR_DIR)
}

/** The descriptor files to read: none when the listing failed or a bundle is named `plugins`. */
export function descriptorPathsToRead(bundleNames: readonly string[], listing: DescriptorListing): string[] {
  return 'listError' in listing || dirIsBundle(bundleNames) ? [] : listing.paths
}

/** What the workspace offers, from the listing and the reads of `descriptorPathsToRead`. */
export function workspaceDescriptors(
  bundleNames: readonly string[],
  listing: DescriptorListing,
  reads: ReadResult[],
): WorkspaceDescriptors {
  if (dirIsBundle(bundleNames)) return { dirIsBundle: true }
  if ('listError' in listing) return listing
  return { listed: reads }
}

/** Lists and reads the descriptors again; returns the workspace with a new `plugins`. */
export async function reloadPlugins(store: WorkspaceStore, ws: Workspace): Promise<Workspace> {
  const names = ws.bundles.map((b) => b.name)
  const listing = await listDescriptorPaths(store)
  const paths = descriptorPathsToRead(names, listing)
  const reads = paths.length === 0 ? [] : await store.read(paths)
  return { ...ws, plugins: buildCatalogue(BUILTIN_DESCRIPTOR_FILES, workspaceDescriptors(names, listing, reads)) }
}
