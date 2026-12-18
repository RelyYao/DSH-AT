import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHubServer } from '../lib/hub-server.js'

test('the hub serves every static module the H5 entry imports', async () => {
  const hub = createHubServer({ port: 0, host: '127.0.0.1', secret: 'test-secret', version: 'test' })
  const { port } = await hub.start()
  try {
    for (const path of ['/', '/app.js', '/i18n.js', '/style.css']) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`)
      assert.equal(response.status, 200, path)
      assert.ok((await response.text()).length > 0, path)
    }
  } finally {
    await hub.stop()
  }
})

test('hub plugin sync stores snapshots, requires the host secret, and merges selected machines', async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'dsh-at-hub-sync-'))
  const hub = createHubServer({ port: 0, host: '127.0.0.1', secret: 'sync-secret', version: 'test', dataDir })
  const { port } = await hub.start()
  const base = `http://127.0.0.1:${port}/api/aihub/hub/plugin-sync`
  const headers = { 'content-type': 'application/json', 'x-aihub-secret': 'sync-secret' }
  const snapshot = (instanceId, updatedAt, model) => ({
    schema: 1,
    instanceId,
    name: `Computer ${instanceId}`,
    updatedAt,
    appVersion: '0.3.0',
    bundles: [{ name: 'shared', version: '1.0.0', enabled: true, installed: true, source: 'shared@1.0.0' }],
    plugins: [{ entryId: 'e1', moduleName: 'm1', enabled: true, addressable: true }],
    config: [{ id: 'provider', name: 'provider', override: { model, apiKey: 'should-not-persist' } }],
  })
  try {
    const health = await (await fetch(`${base}/snapshots`)).json()
    assert.equal(health.ok, false)
    assert.equal((await fetch(`${base}/snapshots`)).status, 401)

    let response = await fetch(`${base}/snapshots`, {
      method: 'POST',
      headers,
      body: JSON.stringify(snapshot('machine-a', 100, 'alpha')),
    })
    assert.equal(response.status, 200)
    let payload = await response.json()
    assert.equal(payload.summary.instanceId, 'machine-a')
    assert.equal(payload.snapshots.length, 1)

    response = await fetch(`${base}/snapshots`, {
      method: 'POST',
      headers,
      body: JSON.stringify(snapshot('machine-b', 200, 'beta')),
    })
    assert.equal(response.status, 200)

    response = await fetch(`${base}/snapshots`, { headers })
    payload = await response.json()
    assert.deepEqual(payload.snapshots.map(item => item.instanceId), ['machine-a', 'machine-b'])

    response = await fetch(`${base}/merge`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ instanceIds: ['machine-a', 'machine-b'] }),
    })
    payload = await response.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.merge.config[0].override.model, 'beta')
    assert.equal(payload.merge.config[0].override.apiKey, undefined)
    assert.deepEqual(payload.merge.sources.map(item => item.instanceId), ['machine-a', 'machine-b'])

    response = await fetch(`${base}/merge`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ instanceIds: ['missing-machine'] }),
    })
    assert.equal(response.status, 404)
  } finally {
    await hub.stop()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
