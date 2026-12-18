import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createPluginSync } from '../lib/plugin-sync-host.js'
import { mergeSnapshots, sanitizeSnapshot, buildSyncPlan } from '../lib/plugin-sync.js'

function fixture() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-at-sync-host-'))
  const profile = path.join(dir, 'profile')
  const state = path.join(dir, 'state')
  const calls = []
  const config = { apiKey: 'local-secret', model: 'local' }
  const services = {
    pluginManager: {
      async listBundles() {
        return [
          { name: 'dsh-at', version: '0.3.0', enabled: true, installed: true, source: 'link:/Users/me/DSH-AT', official: false, availability: 'profile' },
          { name: 'other-plugin', version: '1.0.0', enabled: false, installed: true, source: 'other-plugin@1.0.0', official: false, availability: 'profile' },
          { name: 'core', version: '0.3.0', enabled: true, installed: false, official: false, availability: 'installation' },
        ]
      },
      async listPlugins() {
        return [
          { entryId: 'include:e1', moduleName: 'm1', enabled: true, patchId: 'p1' },
          { entryId: 'include:e2', moduleName: 'm2', enabled: false, readOnlyReason: 'management-required' },
        ]
      },
      async setBundleEnabled(name, enabled) {
        calls.push(['setBundleEnabled', name, enabled])
        return { changed: true, application: 'applied' }
      },
      async setPluginEnabled(id, enabled) {
        calls.push(['setPluginEnabled', id, enabled])
        return { changed: true, application: 'applied' }
      },
      async installBundle(spec, options) {
        calls.push(['installBundle', spec, options])
        return { changed: true, application: 'applied' }
      },
    },
    configEditor: {
      documentPath: path.join(profile, 'cordis.patch.yml'),
      configuration() {
        return [{
          entry: { options: { id: 'provider', name: 'provider-plugin' } },
          override: { model: 'local', apiKey: 'local-secret' },
          inherited: {},
          inserted: false,
        }]
      },
      entries() {
        return [{ options: { id: 'provider', name: 'provider-plugin', config: { ...config } } }]
      },
      async editRow(entry, change) {
        const next = change({ ...config }, {})
        calls.push(['editRow', entry.options.id, next])
        Object.assign(config, next)
      },
      async insert(row) {
        calls.push(['insert', row])
      },
    },
  }
  const ctx = { get(name) { return services[name] || null } }
  const store = {
    instanceId: 'machine-a',
    name: 'A',
    dir: state,
    hubConfig: () => ({ url: '', secret: '' }),
  }
  return { dir, profile, state, calls, ctx, store, config, services }
}

test('the host snapshot contains installed bundles, addressable rows, and sanitized config', async () => {
  const { dir, ctx, store } = fixture()
  try {
    const sync = createPluginSync({ ctx, store, version: '0.3.0' })
    const snapshot = await sync.collectSnapshot()
    assert.equal(snapshot.instanceId, 'machine-a')
    assert.deepEqual(snapshot.bundles.map(bundle => bundle.name), ['dsh-at', 'other-plugin'])
    assert.equal(snapshot.bundles.find(bundle => bundle.name === 'dsh-at').source, '')
    assert.equal(snapshot.bundles.find(bundle => bundle.name === 'other-plugin').source, 'other-plugin@1.0.0')
    assert.equal(snapshot.plugins.find(plugin => plugin.entryId === 'include:e1').addressable, true)
    assert.equal(snapshot.plugins.find(plugin => plugin.entryId === 'include:e2').addressable, false)
    const provider = snapshot.config.find(entry => entry.id === 'provider')
    assert.equal(provider.override.apiKey, undefined)
    assert.equal(provider.override.model, 'local')
    assert.deepEqual(provider.redacted, ['apiKey'])
    assert.deepEqual(snapshot.configIds, [{ id: 'provider', name: 'provider-plugin', inserted: false }])
    assert.equal(snapshot.stats.redacted, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('applying a merged snapshot changes only the plan and preserves local credentials', async () => {
  const { dir, ctx, store, calls, config } = fixture()
  try {
    const sync = createPluginSync({ ctx, store, version: '0.3.0' })
    const local = await sync.collectSnapshot()
    const remote = sanitizeSnapshot({
      schema: 1,
      instanceId: 'machine-b',
      name: 'B',
      updatedAt: 200,
      appVersion: '0.3.0',
      bundles: [
        { name: 'other-plugin', version: '1.0.0', enabled: true, installed: true, source: 'other-plugin@1.0.0' },
        { name: 'missing-plugin', version: '2.0.0', enabled: true, installed: true, source: 'missing-plugin@2.0.0' },
      ],
      plugins: [
        { entryId: 'include:e1', moduleName: 'm1', enabled: false, addressable: true },
      ],
      config: [
        { id: 'provider', name: 'provider-plugin', override: { model: 'remote', apiKey: 'remote-secret' } },
        { id: 'new-row', name: 'new-plugin', inserted: true, override: { enabled: true } },
      ],
    })
    const merged = mergeSnapshots([remote])
    const plan = buildSyncPlan(local, merged)
    const { applyOperations } = sync._internals
    const result = await applyOperations(merged, plan, { installMissing: false })

    assert.equal(calls.some(call => call[0] === 'setBundleEnabled' && call[1] === 'other-plugin' && call[2] === true), true)
    assert.equal(calls.some(call => call[0] === 'setPluginEnabled' && call[1] === 'include:e1' && call[2] === false), true)
    assert.equal(config.apiKey, 'local-secret')
    assert.equal(config.model, 'remote')
    assert.equal(calls.some(call => call[0] === 'insert' && call[1].id === 'new-row'), true)
    assert.equal(result.installed.length, 0)
    assert.equal(result.configChanges.length, 1)
    assert.equal(result.inserted.length, 1)
    assert.equal(result.failed.length, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a profile backup copies the patch and package manifest before applying', async () => {
  const { dir, profile, ctx, store } = fixture()
  try {
    const { mkdirSync } = await import('node:fs')
    mkdirSync(profile, { recursive: true })
    writeFileSync(path.join(profile, 'cordis.patch.yml'), '- id: provider\n  config: {}\n')
    writeFileSync(path.join(profile, 'package.json'), '{}\n')
    const sync = createPluginSync({ ctx, store, version: '0.3.0' })
    const backup = await sync._internals.backupProfile()
    assert.match(backup, /plugin-sync-backups/)
    const { existsSync } = await import('node:fs')
    assert.equal(existsSync(path.join(backup, 'cordis.patch.yml')), true)
    assert.equal(existsSync(path.join(backup, 'package.json')), true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
