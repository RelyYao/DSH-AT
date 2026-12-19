import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import WebSocket from 'ws'
import { createHubServer } from '../lib/hub-server.js'
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  verifyClientIp,
} from '../lib/http.js'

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

test('hub forwards host query strings instead of dropping them', async () => {
  const hub = createHubServer({ port: 0, host: '127.0.0.1', secret: 'proxy-secret', version: 'test' })
  const { port } = await hub.start()
  const seen = []
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/api/aihub/hub/ws?instanceId=fake-host&name=Fake`,
    { headers: { 'x-aihub-secret': 'proxy-secret' } },
  )
  try {
    await new Promise((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', reject)
    })
    socket.on('message', (raw) => {
      const message = JSON.parse(String(raw))
      if (message.type !== 'request') return
      seen.push(message.path)
      const body = Buffer.from(JSON.stringify({ ok: true, items: [] }))
      socket.send(JSON.stringify({
        type: 'response',
        id: message.id,
        status: 200,
        headers: { 'content-type': 'application/json' },
        bodyBase64: body.toString('base64'),
      }))
    })
    const response = await fetch(`http://127.0.0.1:${port}/api/aihub/host/fake-host/api/aihub/v1/sessions/search?q=hello`)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true, items: [] })
    assert.deepEqual(seen, ['/api/aihub/v1/sessions/search?q=hello'])
  } finally {
    socket.close()
    await hub.stop()
  }
})

test('hub rate-limits pairing per client and signs the address sent to the host', async () => {
  const hub = createHubServer({ port: 0, host: '127.0.0.1', secret: 'pair-secret', version: 'test' })
  const { port } = await hub.start()
  const seen = []
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/api/aihub/hub/ws?instanceId=pair-host&name=Pair`,
    { headers: { 'x-aihub-secret': 'pair-secret' } },
  )
  try {
    await new Promise((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', reject)
    })
    socket.on('message', (raw) => {
      const message = JSON.parse(String(raw))
      if (message.type !== 'request') return
      seen.push(message.headers)
      const body = Buffer.from(JSON.stringify({ ok: true }))
      socket.send(JSON.stringify({
        type: 'response',
        id: message.id,
        status: 200,
        headers: { 'content-type': 'application/json' },
        bodyBase64: body.toString('base64'),
      }))
    })
    const base = `http://127.0.0.1:${port}/api/aihub/host/pair-host/api/aihub/v1/pair`
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await fetch(base, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.9',
          // A client supplied identity must be ignored; the hub signs its own.
          'x-aihub-client-ip': '198.51.100.7',
          'x-aihub-client-sig': 'forged',
          'x-real-ip': '198.51.100.8',
        },
        body: '{}',
      })
      assert.equal(response.status, 200)
    }
    let response = await fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
      body: '{}',
    })
    assert.equal(response.status, 429)
    response = await fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: '{}',
    })
    assert.equal(response.status, 200)

    assert.equal(seen.length, 9)
    assert.equal(seen[0][CLIENT_IP_HEADER], '203.0.113.9')
    assert.equal(verifyClientIp('pair-secret', '203.0.113.9', seen[0][CLIENT_IP_SIGNATURE_HEADER]), true)
    assert.equal(seen[8][CLIENT_IP_HEADER], '203.0.113.10')
    assert.equal(verifyClientIp('pair-secret', '203.0.113.10', seen[8][CLIENT_IP_SIGNATURE_HEADER]), true)

    const admin = await fetch(`http://127.0.0.1:${port}/api/aihub/host/pair-host/api/aihub/admin/state`)
    assert.equal(admin.status, 404)
    const traversal = await fetch(`http://127.0.0.1:${port}/api/aihub/host/pair-host/api/aihub/v1/%2e%2e/admin/state`)
    assert.equal(traversal.status, 404)
  } finally {
    socket.close()
    await hub.stop()
  }
})

test('public hub listings expose only the fields the H5 needs to offer pairing', async () => {
  const hub = createHubServer({ port: 0, host: '127.0.0.1', secret: 'list-secret', version: '9.9.9' })
  const { port } = await hub.start()
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/api/aihub/hub/ws?instanceId=list-host&name=List`,
    { headers: { 'x-aihub-secret': 'list-secret' } },
  )
  try {
    await new Promise((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', reject)
    })
    socket.send(JSON.stringify({ type: 'hello', version: 'hidden-version', name: 'List' }))
    let payload
    for (let attempt = 0; attempt < 20; attempt += 1) {
      payload = await (await fetch(`http://127.0.0.1:${port}/api/aihub/hub/machines`)).json()
      if (payload.machines.length) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(payload.machines.length, 1)
    assert.deepEqual(Object.keys(payload.machines[0]).sort(), ['instanceId', 'name', 'online'])

    const health = await (await fetch(`http://127.0.0.1:${port}/api/aihub/hub/health`)).json()
    assert.deepEqual(Object.keys(health).sort(), ['hub', 'machines', 'ok'])
    assert.deepEqual(Object.keys(health.hub), ['version'])
    assert.equal(health.pluginSync, undefined)
  } finally {
    socket.close()
    await hub.stop()
  }
})
