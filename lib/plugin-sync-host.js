import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { HttpError } from './http.js'
import {
  MAX_SNAPSHOT_BYTES,
  MAX_SYNC_SOURCES,
  buildSyncPlan,
  mergeConfigForApply,
  sanitizeSnapshot,
  summarizeSnapshot,
} from './plugin-sync.js'

const SNAPSHOT_ID_RE = /^[A-Za-z0-9._-]{4,64}$/

function getService(ctx, name) {
  try {
    return typeof ctx.get === 'function' ? ctx.get(name) ?? null : null
  } catch {
    return null
  }
}

function messageOf(error) {
  return String(error?.message || error || 'plugin sync failed')
}

function cleanIds(value) {
  if (!Array.isArray(value)) throw new HttpError(400, 'bad-request', 'instanceIds must be an array')
  const ids = [...new Set(value.map(item => String(item || '').trim()).filter(Boolean))]
  if (ids.some(id => !SNAPSHOT_ID_RE.test(id))) {
    throw new HttpError(400, 'bad-request', 'instanceIds contains an invalid identity')
  }
  if (ids.length > MAX_SYNC_SOURCES) {
    throw new HttpError(400, 'bad-request', `at most ${MAX_SYNC_SOURCES} snapshots can be merged`)
  }
  return ids
}

export function createPluginSync({ ctx, store, version, log } = {}) {
  let applying = false

  function service(name) {
    return getService(ctx, name)
  }

  function hubConfig() {
    const config = store?.hubConfig?.() || { url: '', secret: '' }
    if (!config.url || !config.secret) {
      throw new HttpError(409, 'hub-not-configured', 'configure and connect a Hub before using plugin sync')
    }
    return config
  }

  async function collectSnapshot() {
    const manager = service('pluginManager')
    if (!manager || typeof manager.listBundles !== 'function') {
      throw new HttpError(503, 'plugin-sync-unavailable', 'this DeepSeek Harness build does not expose the plugin manager')
    }
    const bundlesRaw = await manager.listBundles()
    const bundles = (Array.isArray(bundlesRaw) ? bundlesRaw : [])
      // Only profile-installed bundles are user-managed inventory. Core
      // bundles in the DSH installation are not copied between machines.
      .filter(bundle => bundle && bundle.installed === true)
      .map(bundle => ({
        name: bundle.name,
        version: bundle.version || '',
        enabled: bundle.enabled === true,
        installed: true,
        official: bundle.official === true,
        availability: bundle.availability || '',
        description: bundle.description || '',
        // Prefer an installation target when the bundle is offered by the
        // installation; profile dependencies carry their own saved spec.
        source: bundle.installTarget?.spec || bundle.source || '',
      }))

    const pluginsRaw = typeof manager.listPlugins === 'function' ? await manager.listPlugins() : []
    const plugins = (Array.isArray(pluginsRaw) ? pluginsRaw : []).map(plugin => ({
      entryId: plugin.entryId,
      moduleName: plugin.moduleName,
      enabled: plugin.enabled === true,
      addressable: Boolean(plugin.patchId),
      readOnlyReason: plugin.readOnlyReason || '',
    }))

    const editor = service('configEditor')
    let config = []
    let configIds = []
    if (editor && typeof editor.configuration === 'function') {
      const rows = editor.configuration()
      const safeRows = Array.isArray(rows) ? rows : []
      configIds = safeRows.map(row => {
        const options = row?.entry?.options || {}
        return {
          id: options.id || '',
          name: options.name || '',
          inserted: row?.inserted === true,
        }
      }).filter(row => row.id)
      config = safeRows.map(row => {
        const entry = row?.entry
        const options = entry?.options || {}
        return {
          id: options.id || '',
          name: options.name || '',
          inserted: row?.inserted === true,
          override: row?.override && typeof row.override === 'object' ? row.override : {},
        }
      }).filter(row => row.id)
    }

    const snapshot = sanitizeSnapshot({
      schema: 1,
      instanceId: store?.instanceId,
      name: store?.name,
      updatedAt: Date.now(),
      appVersion: version || '',
      bundles,
      plugins,
      config,
      configIds,
    })
    if (!snapshot) throw new HttpError(500, 'plugin-sync-failed', 'could not build a plugin snapshot')
    return snapshot
  }

  async function hubFetch(pathname, { method = 'GET', body, timeoutMs = 30_000 } = {}) {
    const config = hubConfig()
    const target = `${config.url.replace(/\/+$/, '')}/api/aihub/hub/plugin-sync${pathname}`
    const headers = {
      accept: 'application/json',
      'x-aihub-secret': config.secret,
    }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const payload = body === undefined ? undefined : JSON.stringify(body)
    if (payload && Buffer.byteLength(payload) > MAX_SNAPSHOT_BYTES) {
      throw new HttpError(413, 'snapshot-too-large', 'the plugin snapshot is too large to upload')
    }
    let response
    try {
      response = await fetch(target, {
        method,
        headers,
        body: payload,
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new HttpError(502, 'hub-unreachable', `could not reach the hub: ${messageOf(error)}`)
    }
    let result = null
    try { result = await response.json() } catch { /* non-JSON response */ }
    if (!response.ok || !result || result.ok === false) {
      const code = result?.error?.code || 'hub-request-failed'
      const message = result?.error?.message || `hub request failed (HTTP ${response.status})`
      throw new HttpError(response.status >= 400 && response.status <= 599 ? response.status : 502, code, message)
    }
    return result
  }

  async function listCloud() {
    const result = await hubFetch('/snapshots', { timeoutMs: 20_000 })
    return {
      snapshots: Array.isArray(result.snapshots) ? result.snapshots : [],
      hub: result.hub || null,
    }
  }

  async function info() {
    let local = null
    let localError = ''
    try {
      const snapshot = await collectSnapshot()
      local = summarizeSnapshot(snapshot)
    } catch (error) {
      localError = messageOf(error)
    }
    const config = store?.hubConfig?.() || { url: '', secret: '' }
    return {
      ok: true,
      hubConfigured: Boolean(config.url && config.secret),
      hubUrl: config.url || '',
      local,
      localError,
      capabilities: {
        pluginManager: Boolean(service('pluginManager')),
        configEditor: Boolean(service('configEditor')),
      },
    }
  }

  async function upload() {
    const snapshot = await collectSnapshot()
    const result = await hubFetch('/snapshots', { method: 'POST', body: snapshot, timeoutMs: 30_000 })
    let cloud = []
    try { cloud = (await listCloud()).snapshots } catch { /* upload succeeded even if the list refresh failed */ }
    return {
      snapshot: summarizeSnapshot(snapshot),
      cloud,
      result: result?.summary || null,
    }
  }

  async function mergeSelection(instanceIds) {
    const ids = instanceIds === undefined ? [] : cleanIds(instanceIds)
    const selected = ids.length ? ids : [store.instanceId]
    const result = await hubFetch('/merge', { method: 'POST', body: { instanceIds: selected }, timeoutMs: 30_000 })
    if (!result.merge || !Array.isArray(result.merge.bundles) || !Array.isArray(result.merge.config)) {
      throw new HttpError(502, 'hub-merge-invalid', 'the hub returned an invalid merge')
    }
    return result.merge
  }

  async function preview({ instanceIds } = {}) {
    const localSnapshot = await collectSnapshot()
    const merged = await mergeSelection(instanceIds)
    const plan = buildSyncPlan(localSnapshot, merged)
    return {
      local: summarizeSnapshot(localSnapshot),
      merge: {
        sources: merged.sources,
        conflictCount: merged.conflictCount,
        conflicts: merged.conflicts,
        stats: merged.stats,
        fingerprint: merged.fingerprint,
      },
      plan,
    }
  }

  async function backupProfile() {
    const editor = service('configEditor')
    const patchPath = editor?.documentPath
    if (!patchPath) return ''
    const profileDir = path.dirname(patchPath)
    const backupDir = path.join(store.dir, 'plugin-sync-backups', new Date().toISOString().replace(/[:.]/g, '-'))
    await mkdir(backupDir, { recursive: true, mode: 0o700 })
    for (const name of ['cordis.patch.yml', 'package.json']) {
      const source = path.join(profileDir, name)
      try {
        await copyFile(source, path.join(backupDir, name))
      } catch (error) {
        if (error?.code !== 'ENOENT') log?.warn?.(`dsh-at: plugin sync backup failed for ${name}: ${messageOf(error)}`)
      }
    }
    return backupDir
  }

  async function applyOperations(merged, plan, { installMissing = false } = {}) {
    const manager = service('pluginManager')
    const editor = service('configEditor')
    const result = {
      installed: [],
      bundleChanges: [],
      pluginChanges: [],
      configChanges: [],
      inserted: [],
      failed: [],
      versionChanges: plan.versionChanges,
      missingBundles: plan.missingBundles,
      configMissing: plan.configMissing,
    }
    const recordFailure = (scope, target, error) => {
      result.failed.push({ scope, target, message: messageOf(error) })
      log?.warn?.(`dsh-at: plugin sync ${scope} ${target} failed: ${messageOf(error)}`)
    }

    if (installMissing && manager && typeof manager.installBundle === 'function') {
      for (const bundle of plan.missingBundles) {
        if (!bundle.installable || !bundle.source) continue
        try {
          const change = await manager.installBundle(bundle.source, { enabled: true })
          result.installed.push({
            name: bundle.name,
            source: bundle.source,
            changed: change?.changed === true,
            application: change?.application || '',
          })
        } catch (error) {
          recordFailure('install', bundle.name, error)
        }
      }
    }

    // Installs can add new rows; reread the live profile before applying the
    // remaining changes so bundle/plugin rows are addressed against reality.
    let currentPlan = plan
    if (result.installed.length) {
      try {
        const fresh = await collectSnapshot()
        currentPlan = buildSyncPlan(fresh, merged)
      } catch (error) {
        log?.warn?.(`dsh-at: could not refresh local state after installs: ${messageOf(error)}`)
      }
    }

    if (manager && typeof manager.setBundleEnabled === 'function') {
      for (const name of currentPlan.bundlesToEnable || []) {
        // The running sync UI depends on DSH-AT itself; never let a remote
        // snapshot disable or reload the bundle that is performing the sync.
        if (name === 'dsh-at') continue
        try {
          const change = await manager.setBundleEnabled(name, true)
          result.bundleChanges.push({ name, enabled: true, changed: change?.changed === true, application: change?.application || '' })
        } catch (error) {
          recordFailure('enable-bundle', name, error)
        }
      }
      for (const name of currentPlan.bundlesToDisable || []) {
        if (name === 'dsh-at') continue
        try {
          const change = await manager.setBundleEnabled(name, false)
          result.bundleChanges.push({ name, enabled: false, changed: change?.changed === true, application: change?.application || '' })
        } catch (error) {
          recordFailure('disable-bundle', name, error)
        }
      }
    }

    if (manager && typeof manager.setPluginEnabled === 'function') {
      for (const change of currentPlan.pluginChanges || []) {
        if (change.moduleName === 'dsh-at' || change.entryId === 'include:dsh-at') continue
        try {
          const outcome = await manager.setPluginEnabled(change.entryId, change.to)
          result.pluginChanges.push({
            entryId: change.entryId,
            moduleName: change.moduleName,
            enabled: change.to,
            changed: outcome?.changed === true,
            application: outcome?.application || '',
          })
        } catch (error) {
          recordFailure('plugin', change.entryId, error)
        }
      }
    }

    if (editor) {
      let entries = []
      try { entries = typeof editor.entries === 'function' ? editor.entries() : [] } catch { /* best effort */ }
      const byId = new Map((Array.isArray(entries) ? entries : []).map(entry => [entry.options?.id, entry]))
      for (const remote of merged.config || []) {
        const entry = byId.get(remote.id)
        if (entry) {
          const planEntry = (currentPlan.configChanges || []).find(item => item.id === remote.id)
          if (!planEntry) continue
          try {
            if (typeof editor.editRow === 'function') {
              await editor.editRow(entry, current => mergeConfigForApply(current, remote.override || {}))
            } else if (typeof editor.edit === 'function') {
              await editor.edit(entry, current => mergeConfigForApply(current, remote.override || {}))
            }
            result.configChanges.push({ id: remote.id, name: remote.name || entry.options?.name || '' })
          } catch (error) {
            recordFailure('config', remote.id, error)
          }
        } else if (remote.inserted && remote.name && typeof editor.insert === 'function') {
          try {
            await editor.insert({ id: remote.id, name: remote.name, config: remote.override || {} })
            result.inserted.push({ id: remote.id, name: remote.name })
          } catch (error) {
            recordFailure('insert-config', remote.id, error)
          }
        }
      }
    }

    return result
  }

  async function apply({ instanceIds, localFingerprint, mergedFingerprint: expectedMergedFingerprint, installMissing = false } = {}) {
    if (applying) throw new HttpError(409, 'plugin-sync-busy', 'another plugin sync is already running on this computer')
    if (typeof localFingerprint !== 'string' || !localFingerprint
      || typeof expectedMergedFingerprint !== 'string' || !expectedMergedFingerprint) {
      throw new HttpError(400, 'preview-required', 'preview the merge before applying it')
    }
    applying = true
    let backupDir = ''
    try {
      const localSnapshot = await collectSnapshot()
      const merged = await mergeSelection(instanceIds)
      const plan = buildSyncPlan(localSnapshot, merged)
      if (plan.localFingerprint !== localFingerprint || plan.mergedFingerprint !== expectedMergedFingerprint) {
        throw new HttpError(409, 'plugin-sync-stale', 'the computer or the cloud snapshots changed; preview the merge again')
      }
      backupDir = await backupProfile()
      const result = await applyOperations(merged, plan, { installMissing: installMissing === true })
      return {
        backupDir,
        result,
        applied: {
          bundles: result.bundleChanges.length,
          plugins: result.pluginChanges.length,
          config: result.configChanges.length,
          inserted: result.inserted.length,
          installed: result.installed.length,
          failed: result.failed.length,
        },
        local: summarizeSnapshot(await collectSnapshot()),
      }
    } finally {
      applying = false
    }
  }

  return {
    info,
    listCloud,
    upload,
    preview,
    apply,
    collectSnapshot,
    // Exposed for focused tests without reaching into a live Cordis context.
    _internals: { applyOperations, backupProfile },
  }
}
