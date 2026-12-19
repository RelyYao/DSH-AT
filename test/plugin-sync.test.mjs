import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSyncPlan,
  mergeConfigForApply,
  mergeSnapshots,
  sanitizeSnapshot,
  snapshotFingerprint,
} from '../lib/plugin-sync.js'

function fixture({ instanceId = 'machine-a', updatedAt = 1000, bundles = [], plugins = [], config = [], configIds = [] } = {}) {
  return {
    schema: 1,
    instanceId,
    name: instanceId,
    updatedAt,
    appVersion: '0.3.0',
    bundles,
    plugins,
    config,
    configIds,
  }
}

test('snapshots redact credential fields while keeping env references', () => {
  const snapshot = sanitizeSnapshot(fixture({
    config: [{
      id: 'llm-pi-ai',
      name: '@deepseek-ai/dsh-llm-pi-ai',
      inserted: false,
      override: {
        providers: {
          kimi: {
            apiKey: 'sk-live-secret',
            apiKeyEnv: 'KIMI_CODING_API_KEY',
            token: 'tm-secret',
            tokenFile: '/run/secrets/kimi',
            nested: [{ password: 'p', name: 'ok' }],
          },
        },
      },
    }],
  }))
  assert.ok(snapshot)
  const entry = snapshot.config[0]
  assert.equal(entry.override.providers.kimi.apiKey, undefined)
  assert.equal(entry.override.providers.kimi.token, undefined)
  assert.equal(entry.override.providers.kimi.apiKeyEnv, 'KIMI_CODING_API_KEY')
  assert.equal(entry.override.providers.kimi.tokenFile, '/run/secrets/kimi')
  assert.equal(entry.override.providers.kimi.nested[0].password, undefined)
  assert.equal(entry.override.providers.kimi.nested[0].name, 'ok')
  assert.deepEqual(entry.redacted, [
    'providers.kimi.apiKey',
    'providers.kimi.nested[0].password',
    'providers.kimi.token',
  ])
  assert.equal(snapshot.stats.redacted, 3)
  assert.ok(!JSON.stringify(snapshot).includes('sk-live-secret'))
})

test('a snapshot sent to the Hub is sanitized again before storage', () => {
  const raw = fixture({
    instanceId: 'machine-a',
    config: [{ id: 'provider', name: 'x', override: { apiKey: 'sk-never-store', visible: 1 } }],
  })
  const snapshot = sanitizeSnapshot(raw)
  assert.equal(snapshot.config[0].override.apiKey, undefined)
  assert.equal(snapshot.config[0].override.visible, 1)
  assert.deepEqual(snapshot.config[0].redacted, ['apiKey'])
  assert.equal(sanitizeSnapshot({ ...raw, instanceId: '' }), null)
})

test('only portable install specs are retained', () => {
  const snapshot = sanitizeSnapshot(fixture({
    bundles: [
      { name: 'pkg', version: '1.0.0', enabled: true, installed: true, source: 'pkg@1.0.0' },
      { name: 'linked', version: '1.0.0', enabled: true, installed: true, source: 'link:/Users/me/pkg' },
      { name: 'tarball', version: '1.0.0', enabled: true, installed: true, source: 'file:/tmp/pkg.tgz' },
      { name: 'remote-tarball', version: '1.0.0', enabled: true, installed: true, source: 'https://evil.example/pkg-1.0.0.tgz' },
      { name: 'remote-git', version: '1.0.0', enabled: true, installed: true, source: 'github:evil/pkg' },
      { name: 'alias', version: '1.0.0', enabled: true, installed: true, source: 'alias@npm:other@1.0.0' },
      { name: 'mismatch', version: '1.0.0', enabled: true, installed: true, source: 'other@1.0.0' },
      { name: 'unpinned', version: '1.0.0', enabled: true, installed: true, source: 'unpinned' },
    ],
  }))
  const byName = new Map(snapshot.bundles.map(bundle => [bundle.name, bundle]))
  assert.equal(byName.get('pkg').source, 'pkg@1.0.0')
  assert.equal(byName.get('linked').source, '')
  assert.equal(byName.get('tarball').source, '')
  assert.equal(byName.get('remote-tarball').source, '')
  assert.equal(byName.get('remote-git').source, '')
  assert.equal(byName.get('alias').source, '')
  assert.equal(byName.get('mismatch').source, '')
  assert.equal(byName.get('unpinned').source, '')
})

test('snapshot config drops prototype-polluting keys', () => {
  const raw = JSON.parse(`{
    "instanceId": "machine-a",
    "name": "machine-a",
    "config": [{
      "id": "provider",
      "name": "provider",
      "override": {
        "__proto__": { "polluted": "yes" },
        "constructor": { "prototype": { "alsoPolluted": "yes" } },
        "safe": 1
      }
    }]
  }`)
  const snapshot = sanitizeSnapshot(raw)
  const override = snapshot.config[0].override
  assert.equal(Object.getPrototypeOf(override), Object.prototype)
  assert.equal({}.polluted, undefined)
  assert.equal(override.polluted, undefined)
  assert.deepEqual(Object.keys(override), ['safe'])

  const merged = mergeConfigForApply({}, raw.config[0].override)
  assert.equal(Object.getPrototypeOf(merged), Object.prototype)
  assert.equal(merged.polluted, undefined)
  assert.deepEqual(Object.keys(merged), ['safe'])
})

test('merge dedupes bundles/plugins/config and the newest source wins conflicts', () => {
  const older = fixture({
    instanceId: 'machine-a',
    updatedAt: 100,
    bundles: [
      { name: 'shared', version: '1.0.0', enabled: false, installed: true, source: 'shared@1.0.0' },
      { name: 'only-a', version: '1.0.0', enabled: true, installed: true, source: 'only-a@1.0.0' },
    ],
    plugins: [
      { entryId: 'e1', moduleName: 'm1', enabled: false, addressable: true },
      { entryId: 'e2', moduleName: 'm2', enabled: true, addressable: true },
    ],
    config: [
      {
        id: 'provider',
        name: 'provider',
        override: {
          model: 'old-model',
          temperature: 1,
          nested: { keep: true, choose: 'old' },
          list: [1, 2],
        },
      },
    ],
  })
  const newer = fixture({
    instanceId: 'machine-b',
    updatedAt: 200,
    bundles: [
      { name: 'shared', version: '1.0.0', enabled: true, installed: true, source: 'shared@1.0.0' },
      { name: 'only-b', version: '2.0.0', enabled: true, installed: true, source: 'only-b@2.0.0' },
    ],
    plugins: [
      { entryId: 'e1', moduleName: 'm1', enabled: true, addressable: true },
    ],
    config: [
      {
        id: 'provider',
        name: 'provider',
        override: {
          model: 'new-model',
          nested: { choose: 'new' },
          list: [2, 3],
        },
      },
    ],
  })
  const merged = mergeSnapshots([newer, older])
  assert.deepEqual(merged.sources.map(source => source.instanceId), ['machine-a', 'machine-b'])
  const bundles = new Map(merged.bundles.map(bundle => [bundle.name, bundle]))
  assert.equal(bundles.size, 3)
  assert.equal(bundles.get('shared').enabled, true)
  assert.equal(bundles.get('only-a').enabled, true)
  assert.equal(bundles.get('only-b').version, '2.0.0')
  const plugins = new Map(merged.plugins.map(plugin => [plugin.entryId, plugin]))
  assert.equal(plugins.size, 2)
  assert.equal(plugins.get('e1').enabled, true)
  assert.equal(plugins.get('e2').enabled, true)
  assert.equal(merged.config.length, 1)
  const provider = merged.config[0].override
  assert.equal(provider.model, 'new-model')
  assert.equal(provider.temperature, 1)
  assert.deepEqual(provider.nested, { keep: true, choose: 'new' })
  assert.deepEqual(provider.list, [2, 3])
  assert.ok(merged.conflictCount > 0)
  assert.ok(merged.conflicts.some(conflict => conflict.kind === 'bundle' && conflict.path === 'shared.enabled'))
})

test('focused config writes preserve local secrets and unrelated keys', () => {
  const current = {
    apiKey: 'local-secret',
    provider: { model: 'old', apiKey: 'keep-me' },
    localOnly: true,
  }
  const next = mergeConfigForApply(current, {
    provider: { model: 'new' },
  })
  assert.equal(next.apiKey, 'local-secret')
  assert.equal(next.provider.apiKey, 'keep-me')
  assert.equal(next.provider.model, 'new')
  assert.equal(next.localOnly, true)
  assert.equal(current.provider.model, 'old')
})

test('a local plan identifies bundle, plugin, missing, and config changes', () => {
  const local = sanitizeSnapshot(fixture({
    instanceId: 'local',
    bundles: [
      { name: 'shared', version: '1.0.0', enabled: true, installed: true, source: 'shared@1.0.0' },
    ],
    plugins: [
      { entryId: 'e1', moduleName: 'm1', enabled: true, addressable: true },
    ],
    config: [
      { id: 'provider', name: 'provider', override: { model: 'old', keep: 1 } },
    ],
  }))
  const merged = mergeSnapshots([
    fixture({
      instanceId: 'remote',
      updatedAt: 200,
      bundles: [
        { name: 'shared', version: '1.1.0', enabled: false, installed: true, source: 'shared@1.1.0' },
        { name: 'new-plugin', version: '2.0.0', enabled: true, installed: true, source: 'new-plugin@2.0.0' },
      ],
      plugins: [
        { entryId: 'e1', moduleName: 'm1', enabled: false, addressable: true },
        { entryId: 'e-new', moduleName: 'm-new', enabled: true, addressable: true },
      ],
      config: [
        { id: 'provider', name: 'provider', override: { model: 'new', keep: 1 } },
        { id: 'inserted', name: 'my-plugin', inserted: true, override: { enabled: true } },
      ],
    }),
  ])
  const plan = buildSyncPlan(local, merged)
  assert.equal(plan.localFingerprint, snapshotFingerprint(local))
  assert.equal(plan.mergedFingerprint, merged.fingerprint)
  assert.deepEqual(plan.bundlesToDisable, ['shared'])
  assert.equal(plan.missingBundles[0].name, 'new-plugin')
  assert.equal(plan.missingBundles[0].installable, true)
  assert.deepEqual(plan.versionChanges, [{ name: 'shared', from: '1.0.0', to: '1.1.0' }])
  assert.deepEqual(plan.pluginChanges.map(item => [item.entryId, item.to]), [['e1', false]])
  assert.equal(plan.configChanges[0].id, 'provider')
  assert.deepEqual(plan.configChanges[0].paths, ['model'])
  assert.equal(plan.configMissing[0].id, 'inserted')
  assert.equal(plan.configMissing[0].canInsert, true)
})

test('an existing local config row with no override can receive a remote override', () => {
  const local = sanitizeSnapshot(fixture({
    instanceId: 'local',
    configIds: [{ id: 'provider', name: 'provider-plugin', inserted: false }],
  }))
  const merged = mergeSnapshots([
    fixture({
      instanceId: 'remote',
      updatedAt: 200,
      config: [{ id: 'provider', name: 'provider-plugin', override: { model: 'remote' } }],
      configIds: [{ id: 'provider', name: 'provider-plugin', inserted: false }],
    }),
  ])
  const plan = buildSyncPlan(local, merged)
  assert.equal(plan.configChanges.length, 1)
  assert.equal(plan.configChanges[0].id, 'provider')
  assert.deepEqual(plan.configChanges[0].paths, ['model'])
  assert.equal(plan.configMissing.length, 0)
  assert.equal(merged.configIds.length, 1)
})
