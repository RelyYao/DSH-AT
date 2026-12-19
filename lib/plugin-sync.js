import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

/**
 * Plugin/profile sync data model.
 *
 * A snapshot contains only the profile's installed bundle inventory, the
 * addressable plugin rows, and the profile patch's explicit configuration
 * overrides. Plugin-private storage, sessions, and credentials are out of
 * scope. Secret-looking config keys are removed before a snapshot leaves the
 * machine.
 */

export const PLUGIN_SYNC_SCHEMA = 1
export const MAX_SNAPSHOT_BYTES = 1024 * 1024
export const MAX_SYNC_SOURCES = 32

const INSTANCE_ID_RE = /^[A-Za-z0-9._-]{4,64}$/
const SECRET_KEY_RE = /(?:api[-_]?key|secret|token|password|passwd|authorization|cookie|credential|private[-_]?key)/i
const SAFE_KEY_SUFFIX_RE = /(?:env|file|path|name|ref|id)$/i
const UNSAFE_KEY_RE = /^(?:__proto__|constructor|prototype)$/
const REGISTRY_PACKAGE_RE = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/
const REGISTRY_RANGE_RE = /^[0-9A-Za-z*^~<>=\|.+\-\s()]{1,256}$/

function isPlainObject(value) {
  if (!value || typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function cleanText(value, limit = 200) {
  if (typeof value !== 'string') return ''
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit)
}

function cleanId(value) {
  const text = cleanText(value, 64)
  return INSTANCE_ID_RE.test(text) ? text : ''
}

function cloneJson(value) {
  if (value === undefined) return undefined
  try { return structuredClone(value) } catch { return JSON.parse(JSON.stringify(value)) }
}

export function isSecretKey(key) {
  const name = String(key || '')
  if (!SECRET_KEY_RE.test(name)) return false
  return !SAFE_KEY_SUFFIX_RE.test(name)
}

function isUnsafeKey(key) {
  return UNSAFE_KEY_RE.test(String(key))
}

/**
 * Remove secret-looking keys from an arbitrary config value and report the
 * removed paths. A key such as `apiKeyEnv` or `tokenFile` names a reference,
 * not the credential, and is kept.
 */
export function sanitizeConfig(value, path = '', redacted = [], depth = 0) {
  if (depth > 32) return null
  if (Array.isArray(value)) {
    return value.map((item, index) => sanitizeConfig(item, `${path}[${index}]`, redacted, depth + 1))
  }
  if (isPlainObject(value)) {
    const result = {}
    for (const [key, item] of Object.entries(value)) {
      const nextPath = path ? `${path}.${key}` : key
      if (isUnsafeKey(key)) continue
      if (isSecretKey(key)) {
        redacted.push(nextPath)
        continue
      }
      result[key] = sanitizeConfig(item, nextPath, redacted, depth + 1)
    }
    return result
  }
  if (typeof value === 'string') return value.slice(0, 100_000)
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
  return null
}

function normalizeBundle(raw) {
  if (!raw || typeof raw !== 'object') return null
  const name = cleanText(raw.name, 200)
  if (!name) return null
  const version = cleanText(raw.version, 80)
  const sourceSpec = registryInstallSpec(raw.source)
  const source = sourceSpec && sourceSpec.name === name ? cleanText(raw.source, 512) : ''
  return {
    name,
    version,
    enabled: raw.enabled === true,
    installed: raw.installed === true,
    official: raw.official === true,
    availability: cleanText(raw.availability, 32),
    description: cleanText(raw.description, 300),
    source,
  }
}

function normalizePlugin(raw) {
  if (!raw || typeof raw !== 'object') return null
  const entryId = cleanText(raw.entryId, 200)
  const moduleName = cleanText(raw.moduleName, 200)
  if (!entryId || !moduleName) return null
  return {
    entryId,
    moduleName,
    enabled: raw.enabled === true,
    addressable: raw.addressable === true,
    readOnlyReason: cleanText(raw.readOnlyReason, 64),
  }
}

function normalizeConfigEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = cleanText(raw.id, 200)
  const name = cleanText(raw.name, 200)
  if (!id) return null
  const redacted = new Set(Array.isArray(raw.redacted) ? raw.redacted.filter(item => typeof item === 'string').slice(0, 1000) : [])
  const source = isPlainObject(raw.override) ? raw.override : {}
  const computedRedacted = []
  // Sanitize again to compute the current paths; a snapshot producer may have
  // omitted the path list while still retaining a secret value.
  const checked = sanitizeConfig(source, '', computedRedacted)
  for (const item of computedRedacted) redacted.add(item)
  const cleanOverride = isPlainObject(checked) ? checked : {}
  if (!Object.keys(cleanOverride).length && !redacted.size && !raw.inserted) return null
  return {
    id,
    name,
    inserted: raw.inserted === true,
    override: cleanOverride,
    redacted: [...redacted].sort(),
  }
}

function normalizeConfigId(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = cleanText(raw.id, 200)
  if (!id) return null
  return {
    id,
    name: cleanText(raw.name, 200),
    inserted: raw.inserted === true,
  }
}

function dedupeBy(items, keyOf) {
  const map = new Map()
  for (const item of items) {
    if (!item) continue
    const key = keyOf(item)
    if (key) map.set(key, item)
  }
  return [...map.values()]
}

/**
 * Validate and normalize an untrusted snapshot. The Hub calls this before
 * storing or merging, so a Host that sends an unsanitized config cannot
 * persist a credential.
 */
export function sanitizeSnapshot(raw) {
  if (!raw || typeof raw !== 'object') return null
  const instanceId = cleanId(raw.instanceId)
  if (!instanceId) return null
  const bundles = dedupeBy((Array.isArray(raw.bundles) ? raw.bundles : []).map(normalizeBundle), item => item.name)
  const plugins = dedupeBy((Array.isArray(raw.plugins) ? raw.plugins : []).map(normalizePlugin), item => item.entryId)
  const config = dedupeBy((Array.isArray(raw.config) ? raw.config : []).map(normalizeConfigEntry), item => item.id)
  const configIds = dedupeBy((Array.isArray(raw.configIds) ? raw.configIds : []).map(normalizeConfigId), item => item.id)
  const snapshot = {
    schema: PLUGIN_SYNC_SCHEMA,
    instanceId,
    name: cleanText(raw.name, 80) || 'DSH computer',
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
    appVersion: cleanText(raw.appVersion, 80),
    bundles,
    plugins,
    config,
    configIds,
    stats: {
      bundles: bundles.length,
      plugins: plugins.filter(item => item.addressable).length,
      config: config.length,
      configTargets: configIds.length,
      redacted: config.reduce((count, item) => count + item.redacted.length, 0),
    },
  }
  return snapshot
}

/**
 * Validate whether a saved spec can be installed on another machine. Local
 * path/link specs are deliberately excluded because they only point at files
 * that exist on the source computer.
 */
export function registryInstallSpec(spec) {
  const value = typeof spec === 'string' ? spec.trim() : ''
  if (!value || value.length > 512) return null
  if (/[\u0000-\u001f\u007f]/.test(value)) return null
  const at = value.indexOf('@', 1)
  if (at === -1) return null
  const name = value.slice(0, at)
  const range = value.slice(at + 1)
  if (!REGISTRY_PACKAGE_RE.test(name) || !range || !REGISTRY_RANGE_RE.test(range)) return null
  return { name, range }
}

/**
 * Only npm-registry package specs are portable install targets. Git specs,
 * tarball URLs, local paths, and aliases are never installed from a hub
 * snapshot: a snapshot is data, not permission to fetch arbitrary code.
 */
export function isPortableInstallSpec(spec) {
  return registryInstallSpec(spec) !== null
}

export function summarizeSnapshot(snapshot) {
  const value = sanitizeSnapshot(snapshot)
  if (!value) return null
  return {
    instanceId: value.instanceId,
    name: value.name,
    updatedAt: value.updatedAt,
    appVersion: value.appVersion,
    stats: value.stats,
    fingerprint: snapshotFingerprint(value),
  }
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function snapshotFingerprint(snapshot) {
  const value = snapshot || {}
  return sha256(stableStringify({
    instanceId: value.instanceId || '',
    bundles: value.bundles || [],
    plugins: value.plugins || [],
    config: value.config || [],
    configIds: value.configIds || [],
  }))
}

export function mergedFingerprint(merged) {
  const value = merged || {}
  return sha256(stableStringify({
    sources: (value.sources || []).map(source => ({
      instanceId: source.instanceId,
      updatedAt: source.updatedAt,
    })),
    bundles: value.bundles || [],
    plugins: value.plugins || [],
    config: value.config || [],
    configIds: value.configIds || [],
  }))
}

function previewValue(value) {
  const raw = typeof value === 'string' ? value : JSON.stringify(value)
  return String(raw ?? '').slice(0, 240)
}

function recordConflict(conflicts, state, conflict) {
  state.count += 1
  if (conflicts.length >= 100) return
  conflicts.push(conflict)
}

function mergeObjects(base, incoming, path, sourceId, conflicts, state) {
  for (const [key, next] of Object.entries(incoming || {})) {
    if (isUnsafeKey(key)) continue
    const current = base[key]
    const nextPath = path ? `${path}.${key}` : key
    if (isPlainObject(current) && isPlainObject(next)) {
      base[key] = mergeObjects({ ...current }, next, nextPath, sourceId, conflicts, state)
      continue
    }
    if (isDeepStrictEqual(current, next)) continue
    if (current !== undefined) {
      recordConflict(conflicts, state, {
        kind: 'config',
        path: nextPath,
        sourceId,
        values: [
          { sourceId: state.existingSourceId, value: previewValue(current) },
          { sourceId, value: previewValue(next) },
        ],
      })
    }
    base[key] = cloneJson(next)
  }
  return base
}

/**
 * Merge snapshots selected by the user. Sources are ordered by upload time;
 * the newest snapshot wins scalar and array conflicts, while object keys and
 * list entries not present on the newer source are retained. Duplicate
 * bundles, plugin rows, and config entries are collapsed.
 */
export function mergeSnapshots(snapshots) {
  const clean = (Array.isArray(snapshots) ? snapshots : [])
    .map(sanitizeSnapshot)
    .filter(Boolean)
    .slice(0, MAX_SYNC_SOURCES)
    .map((snapshot, index) => ({ snapshot, index }))
    .sort((left, right) => (left.snapshot.updatedAt - right.snapshot.updatedAt) || (left.index - right.index))
    .map(item => item.snapshot)

  const sources = clean.map(snapshot => ({
    instanceId: snapshot.instanceId,
    name: snapshot.name,
    updatedAt: snapshot.updatedAt,
    appVersion: snapshot.appVersion,
  }))
  const conflicts = []
  const conflictState = { count: 0 }
  const bundles = new Map()
  const plugins = new Map()
  const config = new Map()
  const configIds = new Map()

  for (const snapshot of clean) {
    for (const bundle of snapshot.bundles) {
      const previous = bundles.get(bundle.name)
      if (!previous) {
        bundles.set(bundle.name, {
          ...cloneJson(bundle),
          latestSourceId: snapshot.instanceId,
          sourceIds: [snapshot.instanceId],
        })
        continue
      }
      for (const field of ['version', 'enabled', 'source', 'official', 'availability']) {
        if (JSON.stringify(previous[field]) === JSON.stringify(bundle[field])) continue
        if (field === 'source' && !bundle[field]) continue
        recordConflict(conflicts, conflictState, {
          kind: 'bundle',
          path: `${bundle.name}.${field}`,
          sourceId: snapshot.instanceId,
          values: [
            { sourceId: previous.latestSourceId, value: previous[field] },
            { sourceId: snapshot.instanceId, value: bundle[field] },
          ],
        })
      }
      const next = {
        ...cloneJson(bundle),
        source: bundle.source || previous.source,
        latestSourceId: snapshot.instanceId,
        sourceIds: [...new Set([...previous.sourceIds, snapshot.instanceId])],
      }
      bundles.set(bundle.name, next)
    }

    for (const plugin of snapshot.plugins) {
      const previous = plugins.get(plugin.entryId)
      if (!previous) {
        plugins.set(plugin.entryId, {
          ...cloneJson(plugin),
          latestSourceId: snapshot.instanceId,
          sourceIds: [snapshot.instanceId],
        })
        continue
      }
      if (previous.enabled !== plugin.enabled || previous.addressable !== plugin.addressable) {
        recordConflict(conflicts, conflictState, {
          kind: 'plugin',
          path: `${plugin.entryId}.enabled`,
          sourceId: snapshot.instanceId,
          values: [
            { sourceId: previous.latestSourceId, value: previous.enabled },
            { sourceId: snapshot.instanceId, value: plugin.enabled },
          ],
        })
      }
      plugins.set(plugin.entryId, {
        ...cloneJson(plugin),
        latestSourceId: snapshot.instanceId,
        sourceIds: [...new Set([...previous.sourceIds, snapshot.instanceId])],
      })
    }

    for (const entry of snapshot.config) {
      const existing = config.get(entry.id)
      if (!existing) {
        config.set(entry.id, {
          ...cloneJson(entry),
          latestSourceId: snapshot.instanceId,
          sourceIds: [snapshot.instanceId],
        })
        continue
      }
      const merged = {
        ...existing,
        latestSourceId: snapshot.instanceId,
        sourceIds: [...new Set([...existing.sourceIds, snapshot.instanceId])],
        override: isPlainObject(existing.override) ? cloneJson(existing.override) : {},
        redacted: [...new Set([...(existing.redacted || []), ...(entry.redacted || [])])].sort(),
      }
      conflictState.existingSourceId = existing.latestSourceId
      const before = mergeObjects(merged.override, entry.override, entry.id, snapshot.instanceId, conflicts, conflictState)
      merged.override = before
      merged.name = entry.name || existing.name
      merged.inserted = existing.inserted || entry.inserted
      merged.latestSourceId = snapshot.instanceId
      merged.sourceIds = [...new Set([...existing.sourceIds, snapshot.instanceId])]
      config.set(entry.id, merged)
    }

    for (const entry of snapshot.configIds || []) {
      const existing = configIds.get(entry.id)
      if (!existing) {
        configIds.set(entry.id, { ...entry, sourceIds: [snapshot.instanceId] })
        continue
      }
      configIds.set(entry.id, {
        ...existing,
        name: entry.name || existing.name,
        inserted: existing.inserted || entry.inserted,
        sourceIds: [...new Set([...existing.sourceIds, snapshot.instanceId])],
      })
    }
  }

  const sortedBundles = [...bundles.values()]
    .map(({ latestSourceId, ...bundle }) => bundle)
    .sort((left, right) => left.name.localeCompare(right.name))
  const sortedPlugins = [...plugins.values()]
    .map(({ latestSourceId, ...plugin }) => plugin)
    .sort((left, right) => left.entryId.localeCompare(right.entryId))
  const sortedConfig = [...config.values()]
    .map(({ latestSourceId, ...entry }) => entry)
    .sort((left, right) => left.id.localeCompare(right.id))
  const sortedConfigIds = [...configIds.values()]
    .sort((left, right) => left.id.localeCompare(right.id))

  const merged = {
    schema: PLUGIN_SYNC_SCHEMA,
    generatedAt: Date.now(),
    sources,
    bundles: sortedBundles,
    plugins: sortedPlugins,
    config: sortedConfig,
    configIds: sortedConfigIds,
    conflicts,
    conflictCount: conflictState.count,
    stats: {
      bundles: sortedBundles.length,
      plugins: sortedPlugins.filter(item => item.addressable).length,
      config: sortedConfig.length,
      configTargets: sortedConfigIds.length,
      redacted: sortedConfig.reduce((count, entry) => count + entry.redacted.length, 0),
    },
  }
  merged.fingerprint = mergedFingerprint(merged)
  return merged
}

function diffConfig(base, incoming, path = '', out = []) {
  if (out.length >= 200) return out
  if (isPlainObject(base) && isPlainObject(incoming)) {
    for (const key of Object.keys(incoming)) {
      diffConfig(base[key], incoming[key], path ? `${path}.${key}` : key, out)
    }
    return out
  }
  if (!isDeepStrictEqual(base, incoming)) out.push(path || '(root)')
  return out
}

/** Produce a non-mutating local change plan from a local snapshot and a Hub merge. */
export function buildSyncPlan(localSnapshot, mergedSnapshot) {
  const local = sanitizeSnapshot(localSnapshot)
  const merged = mergedSnapshot || {}
  if (!local) throw new Error('local snapshot is invalid')
  const localBundles = new Map(local.bundles.map(bundle => [bundle.name, bundle]))
  const localPlugins = new Map(local.plugins.map(plugin => [plugin.entryId, plugin]))
  const localConfig = new Map(local.config.map(entry => [entry.id, entry]))
  const localConfigIds = new Map((local.configIds || []).map(entry => [entry.id, entry]))

  const bundleChanges = []
  const versionChanges = []
  const missingBundles = []
  const pluginChanges = []
  const configChanges = []
  const configMissing = []

  for (const bundle of merged.bundles || []) {
    const current = localBundles.get(bundle.name)
    if (!current) {
      const spec = registryInstallSpec(bundle.source)
      missingBundles.push({
        name: bundle.name,
        version: bundle.version,
        enabled: bundle.enabled,
        source: bundle.source || '',
        installable: Boolean(spec && spec.name === bundle.name) && bundle.enabled === true,
      })
      continue
    }
    if (current.enabled !== bundle.enabled) {
      bundleChanges.push({ name: bundle.name, from: current.enabled, to: bundle.enabled })
    }
    if (current.version !== bundle.version) {
      versionChanges.push({ name: bundle.name, from: current.version, to: bundle.version })
    }
  }

  for (const plugin of merged.plugins || []) {
    if (!plugin.addressable) continue
    const current = localPlugins.get(plugin.entryId)
    if (!current || !current.addressable) continue
    if (current.enabled !== plugin.enabled) {
      pluginChanges.push({
        entryId: plugin.entryId,
        moduleName: plugin.moduleName,
        from: current.enabled,
        to: plugin.enabled,
      })
    }
  }

  for (const entry of merged.config || []) {
    const current = localConfig.get(entry.id)
    if (!current) {
      if (localConfigIds.has(entry.id)) {
        const paths = diffConfig({}, entry.override || {})
        if (paths.length) {
          configChanges.push({
            id: entry.id,
            name: entry.name || localConfigIds.get(entry.id).name || '',
            changedCount: paths.length,
            paths: paths.slice(0, 20),
          })
        }
        continue
      }
      configMissing.push({
        id: entry.id,
        name: entry.name || '',
        inserted: entry.inserted === true,
        canInsert: entry.inserted === true && Boolean(entry.name),
      })
      continue
    }
    const paths = diffConfig(current.override || {}, entry.override || {})
    if (paths.length) {
      configChanges.push({
        id: entry.id,
        name: entry.name || current.name || '',
        changedCount: paths.length,
        paths: paths.slice(0, 20),
      })
    }
  }

  return {
    localFingerprint: snapshotFingerprint(local),
    mergedFingerprint: mergedFingerprint(merged),
    sources: Array.isArray(merged.sources) ? merged.sources : [],
    conflictCount: Number.isInteger(merged.conflictCount) ? merged.conflictCount : 0,
    conflicts: Array.isArray(merged.conflicts) ? merged.conflicts : [],
    bundlesToEnable: bundleChanges.filter(item => item.to === true).map(item => item.name),
    bundlesToDisable: bundleChanges.filter(item => item.to === false).map(item => item.name),
    versionChanges,
    missingBundles,
    pluginChanges,
    configChanges,
    configMissing,
    counts: {
      enableBundles: bundleChanges.filter(item => item.to === true).length,
      disableBundles: bundleChanges.filter(item => item.to === false).length,
      versionChanges: versionChanges.length,
      missingBundles: missingBundles.length,
      pluginChanges: pluginChanges.length,
      configChanges: configChanges.length,
      configMissing: configMissing.length,
      redacted: Number(merged.stats?.redacted || 0),
      conflicts: Number(merged.conflictCount || 0),
    },
  }
}

/**
 * Merge a remote config override into the current raw config used by
 * ConfigEditor.editRow. Local values not represented remotely survive, which
 * is important for credentials the snapshot deliberately omitted.
 */
export function mergeConfigForApply(current, incoming) {
  const base = isPlainObject(current) ? cloneJson(current) : {}
  const conflicts = []
  const state = { count: 0, existingSourceId: 'local' }
  return mergeObjects(base, isPlainObject(incoming) ? incoming : {}, '', 'remote', conflicts, state)
}
