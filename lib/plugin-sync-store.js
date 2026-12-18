import { chmod, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { sanitizeSnapshot, summarizeSnapshot } from './plugin-sync.js'

const MAX_SNAPSHOTS = 64

/**
 * Tiny file-backed store for machine snapshots. The Hub keeps one JSON file per
 * instance under dataDir/snapshots; no database or extra process is involved.
 */
export function createPluginSyncStore({ dir, log } = {}) {
  let ready = false
  let snapshots = new Map()
  let root = ''

  async function init() {
    if (!dir) throw new Error('a plugin-sync data directory is required')
    root = path.join(dir, 'snapshots')
    await mkdir(root, { recursive: true, mode: 0o700 })
    let names = []
    try { names = await readdir(root) } catch { names = [] }
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      try {
        const raw = JSON.parse(await readFile(path.join(root, name), 'utf8'))
        const snapshot = sanitizeSnapshot(raw)
        if (snapshot) snapshots.set(snapshot.instanceId, snapshot)
      } catch (error) {
        log?.warn?.(`dsh-at-hub: ignored unreadable plugin snapshot ${name}: ${String(error?.message || error)}`)
      }
    }
    ready = true
    return { snapshots: snapshots.size, dir: root }
  }

  function ensureReady() {
    if (!ready) throw Object.assign(new Error('plugin sync storage is unavailable'), { status: 503, code: 'plugin-sync-unavailable' })
  }

  function list() {
    ensureReady()
    return [...snapshots.values()]
      .map(snapshot => ({
        ...summarizeSnapshot(snapshot),
        bundles: snapshot.bundles.length,
        configEntries: snapshot.config.length,
      }))
      .sort((left, right) => left.name.localeCompare(right.name) || left.instanceId.localeCompare(right.instanceId))
  }

  function get(instanceId) {
    ensureReady()
    return snapshots.get(instanceId) || null
  }

  function all() {
    ensureReady()
    return [...snapshots.values()]
  }

  async function save(snapshot) {
    ensureReady()
    const clean = sanitizeSnapshot(snapshot)
    if (!clean) throw Object.assign(new Error('invalid plugin snapshot'), { status: 400, code: 'invalid-snapshot' })
    if (!snapshots.has(clean.instanceId) && snapshots.size >= MAX_SNAPSHOTS) {
      throw Object.assign(new Error('too many saved plugin snapshots'), { status: 413, code: 'snapshot-limit' })
    }
    const file = path.join(root, `${clean.instanceId}.json`)
    const temp = `${file}.${process.pid}.tmp`
    await writeFile(temp, `${JSON.stringify(clean)}\n`, { mode: 0o600 })
    try { await chmod(temp, 0o600) } catch { /* best effort */ }
    await rename(temp, file)
    snapshots.set(clean.instanceId, clean)
    return clean
  }

  return {
    init,
    save,
    list,
    get,
    all,
    get ready() { return ready },
    get dir() { return root },
  }
}
