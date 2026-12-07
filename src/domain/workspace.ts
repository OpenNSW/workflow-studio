import { rulesFor } from '@/domain/artifacts/kinds'
import { isJsonObject, parseArtifact } from '@/domain/artifacts/parse'
import type { Artifact, ArtifactKind, ArtifactRef, LoadError } from '@/domain/artifacts/types'
import { checkBeforeSave, idMismatchWarning } from '@/domain/checkBeforeSave'
import { formatJson, parseFormatConfig, type WorkspaceFormat } from '@/domain/json/format'
import { jsonEqual, parseJson, setMember, toJsonValue, type JsonValue } from '@/domain/json/parse'
import { parseManifest, type ManifestRow } from '@/domain/manifest'
import {
  buildCatalogue,
  descriptorPathsToRead,
  listDescriptorPaths,
  workspaceDescriptors,
  type PluginCatalogue,
} from '@/domain/plugins/catalogue'
import { BUILTIN_DESCRIPTOR_FILES } from '@/domain/plugins/builtin'
import { StudioError, type WorkspaceStore } from '@/domain/storage'
import { BUNDLE_NAME_PATTERN, DESCRIPTOR_DIR, PRETTIERRC, checkPathShape, checkWritablePath } from '@/shared/paths'
import type { ReadResult } from '@/shared/wire'

export interface Bundle {
  name: string
  /** `<bundle>/manifest.json`. */
  manifestPath: string
  manifestError: LoadError | null
  /** Null exactly when there is a manifest error. */
  manifestSource: { text: string; etag: string; value: JsonValue } | null
  artifacts: Artifact[]
}

export interface Workspace {
  bundles: Bundle[]
  format: WorkspaceFormat
  /** The built-in and workspace plugin descriptors. Derived from files and never written. */
  plugins: PluginCatalogue
}

export interface NewArtifact {
  bundle: string
  id: string
  kind: ArtifactKind
  /** Relative to the bundle. */
  path: string
  /** The JSON value, or the text of an `html_template`. */
  value: unknown
}

function readFailure(result: Extract<ReadResult, { ok: false }>): LoadError {
  return { code: result.code, message: result.message }
}

function readFormat(result: ReadResult | undefined): WorkspaceFormat {
  if (result === undefined || (!result.ok && result.code === 'not_found')) return parseFormatConfig(null)
  if (!result.ok) {
    return {
      ...parseFormatConfig(null),
      from: PRETTIERRC,
      error: { code: 'format_config_invalid', message: `${PRETTIERRC} can't be read: ${result.message}` },
    }
  }
  return parseFormatConfig(result.text)
}

function loadFrom(base: Pick<Artifact, 'ref' | 'path' | 'rowPath'>, read: ReadResult | undefined): Artifact {
  if (read === undefined || !read.ok) {
    const loadError: LoadError = read
      ? readFailure(read)
      : { code: 'not_found', message: `file not found: ${base.path}` }
    return { ...base, model: null, loadError, warnings: [], source: null }
  }
  const parsed = parseArtifact(base.ref.kind, base.path, read.text)
  const source = { text: read.text, etag: read.etag }
  if ('error' in parsed) return { ...base, model: null, loadError: parsed.error, warnings: [], source }
  const mismatch = 'value' in parsed.model ? idMismatchWarning(base.ref.kind, base.ref.id, parsed.model.value) : null
  return { ...base, model: parsed.model, loadError: null, warnings: mismatch === null ? [] : [mismatch], source }
}

function rowPathError(bundle: string, rowPath: string): LoadError | null {
  const full = `${bundle}/${rowPath}`
  const rule = checkPathShape(full)
  if (!rule.ok) return { code: rule.code, message: `path is outside the workspace: ${rowPath}` }
  const writable = checkWritablePath(full)
  return writable.ok ? null : { code: writable.code, message: writable.message }
}

/**
 * Loads every bundle's manifest and artifacts, and the plugin catalogue. One bad file or row is a load error on it,
 * never on the rest.
 */
export async function openWorkspace(store: WorkspaceStore): Promise<Workspace> {
  const [names, listing] = await Promise.all([store.listBundles(), listDescriptorPaths(store)])
  const manifestPaths = names.map((n) => `${n}/manifest.json`)
  const descriptorPaths = descriptorPathsToRead(names, listing)
  const first = await store.read([...manifestPaths, PRETTIERRC, ...descriptorPaths])
  const format = readFormat(first[manifestPaths.length])
  const plugins = buildCatalogue(
    BUILTIN_DESCRIPTOR_FILES,
    workspaceDescriptors(names, listing, first.slice(manifestPaths.length + 1)),
  )

  const bundles: Bundle[] = []
  const pending: {
    bundle: Bundle
    entries: { artifact: Omit<Artifact, 'model' | 'loadError' | 'source' | 'warnings'>; error: LoadError | null }[]
  }[] = []
  names.forEach((name, i) => {
    const manifestPath = manifestPaths[i]
    const result = first[i]
    const bundle: Bundle = { name, manifestPath, manifestError: null, manifestSource: null, artifacts: [] }
    bundles.push(bundle)
    if (!result.ok) {
      bundle.manifestError = readFailure(result)
      return
    }
    const parsed = parseManifest(result.text, manifestPath)
    if ('error' in parsed) {
      bundle.manifestError = parsed.error
      return
    }
    bundle.manifestSource = { text: result.text, etag: result.etag, value: parsed.value }
    const rawRows = isJsonObject(parsed.value) && Array.isArray(parsed.value.artifacts) ? parsed.value.artifacts : []
    const entries = parsed.rows.map((entry) => {
      if ('row' in entry) {
        const row: ManifestRow = entry.row
        const error = rowPathError(name, row.path)
        return {
          artifact: {
            ref: { bundle: name, kind: row.kind, id: row.id, version: row.version },
            path: `${name}/${row.path}`,
            rowPath: row.path,
          },
          error,
        }
      }
      const raw = rawRows[entry.index]
      const field = (k: string): string => (isJsonObject(raw) && typeof raw[k] === 'string' ? raw[k] : '')
      return {
        artifact: {
          ref: { bundle: name, kind: field('kind'), id: field('id'), version: field('version') },
          path: field('path') === '' ? '' : `${name}/${field('path')}`,
          rowPath: field('path'),
        },
        error: entry.error,
      }
    })
    pending.push({ bundle, entries })
  })

  const toRead = [
    ...new Set(pending.flatMap((p) => p.entries.filter((e) => e.error === null).map((e) => e.artifact.path))),
  ]
  const reads = new Map<string, ReadResult>()
  if (toRead.length > 0) for (const r of await store.read(toRead)) reads.set(r.path, r)

  for (const { bundle, entries } of pending) {
    bundle.artifacts = entries.map(({ artifact, error }) =>
      error
        ? { ...artifact, model: null, loadError: error, warnings: [], source: null }
        : loadFrom(artifact, reads.get(artifact.path)),
    )
  }
  return { bundles, format, plugins }
}

/** Creates a bundle with an empty manifest, then reopens the workspace. */
export async function initWorkspace(store: WorkspaceStore, bundle: string): Promise<Workspace> {
  if (!BUNDLE_NAME_PATTERN.test(bundle)) {
    throw new StudioError(
      'invalid_bundle_name',
      `"${bundle}" is not a valid bundle name: use lowercase letters, digits, "_" and "-"`,
    )
  }
  if (bundle === DESCRIPTOR_DIR) {
    throw new StudioError('invalid_bundle_name', `"${bundle}" is reserved for plugin descriptors`)
  }
  const ws = await openWorkspace(store)
  if (ws.format.error) throw new StudioError('format_config_invalid', ws.format.error.message, PRETTIERRC)
  if (ws.bundles.some((b) => b.name === bundle)) {
    throw new StudioError('exists', `bundle already exists: ${bundle}`, `${bundle}/manifest.json`)
  }
  const manifestPath = `${bundle}/manifest.json`
  const text = await formatJson({ artifacts: [] }, null, ws.format.options)
  await store.applyChange({ writes: [{ path: manifestPath, text, ifMatch: null }], summary: `Start bundle ${bundle}` })
  return openWorkspace(store)
}

export function findArtifact(
  ws: Workspace,
  ref: Pick<ArtifactRef, 'bundle' | 'kind' | 'id'> & { version?: string },
): Artifact | undefined {
  const bundle = ws.bundles.find((b) => b.name === ref.bundle)
  return bundle?.artifacts.find(
    (a) =>
      a.ref.kind === ref.kind && a.ref.id === ref.id && (ref.version === undefined || a.ref.version === ref.version),
  )
}

function replaceArtifact(ws: Workspace, from: Artifact, to: Artifact): Workspace {
  return {
    ...ws,
    bundles: ws.bundles.map((b) =>
      b.name === from.ref.bundle ? { ...b, artifacts: b.artifacts.map((a) => (a === from ? to : a)) } : b,
    ),
  }
}

function etagFor(result: { files: { path: string; etag: string }[] }, path: string): string {
  const file = result.files.find((f) => f.path === path)
  if (!file) throw new StudioError('io', `the store did not report ${path}`, path)
  return file.etag
}

function requireFormat(ws: Workspace): void {
  if (ws.format.error) throw new StudioError('format_config_invalid', ws.format.error.message, PRETTIERRC)
}

function convertValue(next: unknown, path: string): JsonValue {
  try {
    return toJsonValue(next)
  } catch (e) {
    if (e instanceof StudioError && e.code === 'invalid_value') {
      throw new StudioError('invalid_value', `Can't save ${path}: ${e.message}`, path)
    }
    throw e
  }
}

/**
 * Writes `next` as the artifact's new content. Nothing is written when it equals the current content.
 * `next` is a JSON value, or a string for an `html_template` or `opaque_text`.
 */
export async function saveArtifact(
  store: WorkspaceStore,
  ws: Workspace,
  ref: ArtifactRef,
  next: unknown,
): Promise<Workspace> {
  const artifact = findArtifact(ws, ref)
  if (!artifact) throw new StudioError('unknown_artifact', `no ${ref.kind} "${ref.id}" in bundle ${ref.bundle}`)
  const { model, source, path } = artifact
  if (artifact.loadError || !model || !source) {
    throw new StudioError('artifact_has_load_error', artifact.loadError?.message ?? `${path} did not load`, path)
  }
  requireFormat(ws)

  let text: string
  if ('text' in model) {
    if (typeof next !== 'string')
      throw new StudioError('invalid_value', `Can't save ${path}: the content must be text`, path)
    if (next === source.text) return ws
    text = next
  } else {
    const value = convertValue(next, path)
    const onDisk = parseJson(source.text)
    if (!onDisk.ok) throw new StudioError('artifact_has_load_error', onDisk.error.message, path)
    if (jsonEqual(value, onDisk.value)) return ws
    text = await formatJson(value, source.text, ws.format.options)
    const problem = checkBeforeSave(artifact.ref.kind, path, text)
    if (problem) throw new StudioError('invalid_artifact', problem.message, path)
  }

  const result = await store.applyChange({
    writes: [{ path, text, ifMatch: source.etag }],
    summary: `Update ${artifact.ref.kind} ${artifact.ref.id}`,
  })
  const reparsed = loadFrom(artifact, { path, ok: true, text, etag: etagFor(result, path) })
  return replaceArtifact(ws, artifact, reparsed)
}

/** A copy of the manifest value with `row` appended to `artifacts`; every other member keeps its place. */
function withRow(manifest: JsonValue, row: ManifestRow): JsonValue {
  if (!isJsonObject(manifest) || !Array.isArray(manifest.artifacts)) {
    throw new StudioError('invalid_artifact', 'the manifest has no "artifacts" array')
  }
  const out: { [k: string]: JsonValue } = {}
  for (const key of Object.keys(manifest)) {
    setMember(out, key, key === 'artifacts' ? [...manifest.artifacts, { ...row }] : manifest[key])
  }
  return out
}

/** Creates the artifact's file and registers it in the bundle's manifest, in one change. */
export async function createArtifact(store: WorkspaceStore, ws: Workspace, input: NewArtifact): Promise<Workspace> {
  const bundle = ws.bundles.find((b) => b.name === input.bundle)
  if (!bundle) throw new StudioError('not_found', `bundle not found: ${input.bundle}`)
  if (bundle.manifestError || !bundle.manifestSource) {
    throw new StudioError(
      'artifact_has_load_error',
      bundle.manifestError?.message ?? `${bundle.manifestPath} did not load`,
      bundle.manifestPath,
    )
  }
  requireFormat(ws)
  const rules = rulesFor(input.kind)
  if (rules === undefined) throw new StudioError('unsupported_kind', `unsupported kind: ${String(input.kind)}`)
  if (!rules.creatable) {
    throw new StudioError('unsupported_kind', `${input.kind} files are not created here`)
  }

  const existing = bundle.artifacts.find((a) => a.ref.kind === input.kind && a.ref.id === input.id)
  if (existing) {
    throw new StudioError(
      'duplicate_artifact',
      `${input.kind} "${input.id}" already exists at ${existing.path}`,
      existing.path,
    )
  }
  const path = `${input.bundle}/${input.path}`
  const listed = bundle.artifacts.find((a) => a.path === path)
  if (listed)
    throw new StudioError('exists', `${path} is already listed as ${listed.ref.kind} "${listed.ref.id}"`, path)
  const rule = checkWritablePath(path)
  if (!rule.ok) throw new StudioError('invalid_path', rule.message, path)
  if (!rules.extensions.some((ext) => path.endsWith(ext))) {
    throw new StudioError(
      'invalid_path',
      `${input.kind} files must end in ${rules.extensions.join(' or ')}: ${path}`,
      path,
    )
  }

  let text: string
  if (rules.format === 'text') {
    if (typeof input.value !== 'string')
      throw new StudioError('invalid_value', `Can't create ${path}: the content must be text`, path)
    text = input.value
  } else {
    text = await formatJson(convertValue(input.value, path), null, ws.format.options)
    const problem = checkBeforeSave(input.kind, path, text)
    if (problem) throw new StudioError('invalid_artifact', problem.message, path)
  }

  const row: ManifestRow = { id: input.id, kind: input.kind, version: '', path: input.path }
  const manifestText = await formatJson(
    withRow(bundle.manifestSource.value, row),
    bundle.manifestSource.text,
    ws.format.options,
  )
  const checked = parseManifest(manifestText, bundle.manifestPath)
  if ('error' in checked) throw new StudioError('invalid_artifact', checked.error.message, bundle.manifestPath)

  const result = await store.applyChange({
    writes: [
      { path, text, ifMatch: null },
      { path: bundle.manifestPath, text: manifestText, ifMatch: bundle.manifestSource.etag },
    ],
    summary: `Add ${input.kind} ${input.id}`,
  })

  const created = loadFrom(
    { ref: { bundle: input.bundle, kind: input.kind, id: input.id, version: '' }, path, rowPath: input.path },
    { path, ok: true, text, etag: etagFor(result, path) },
  )
  const updated: Bundle = {
    ...bundle,
    manifestSource: { text: manifestText, etag: etagFor(result, bundle.manifestPath), value: checked.value },
    artifacts: [...bundle.artifacts, created],
  }
  return { ...ws, bundles: ws.bundles.map((b) => (b === bundle ? updated : b)) }
}
