import test from 'node:test'
import assert from 'node:assert/strict'
import { createHostServer } from '../lib/server.js'
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  signClientIp,
} from '../lib/http.js'

test('the host admin API requires the setup header and trusts only signed client addresses', async () => {
  const seen = []
  const store = {
    state: { lanPort: 0, publicUrl: '', hub: { url: 'https://hub.example.com', secret: 'host-secret' } },
    file: '/tmp/dsh-at-security-test-state.json',
    hubConfig: () => ({ url: 'https://hub.example.com', secret: 'host-secret' }),
    setLanPort(port) { this.state.lanPort = port },
    verifyToken: () => null,
  }
  const api = {
    pair({ ip }) {
      seen.push(ip)
      return { ok: true, token: 'test-token', device: { id: 'd', name: 'test' }, host: { instanceId: 'i', name: 'host' } }
    },
    adminState: async () => ({ ok: true }),
  }
  const server = createHostServer({
    store,
    api,
    version: 'test',
    bind: '127.0.0.1',
    env: { DSH_AT_PORT: '0', DSH_AT_BIND: '127.0.0.1' },
    dshUrl: () => 'http://127.0.0.1:50218',
  })
  const info = await server.start()
  const base = `http://127.0.0.1:${info.port}`
  try {
    let response = await fetch(`${base}/api/aihub/admin/state`)
    assert.equal(response.status, 403)
    response = await fetch(`${base}/api/aihub/admin/state`, { headers: { 'x-dsh-at-admin': '1' } })
    assert.equal(response.status, 200)

    const signed = {
      'content-type': 'application/json',
      [CLIENT_IP_HEADER]: '203.0.113.9',
      [CLIENT_IP_SIGNATURE_HEADER]: signClientIp('host-secret', '203.0.113.9'),
    }
    response = await fetch(`${base}/api/aihub/v1/pair`, {
      method: 'POST',
      headers: signed,
      body: JSON.stringify({ code: '000000', deviceName: 'test' }),
    })
    assert.equal(response.status, 200)
    assert.equal(seen[0], '203.0.113.9')

    response = await fetch(`${base}/api/aihub/v1/pair`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [CLIENT_IP_HEADER]: '203.0.113.10',
        [CLIENT_IP_SIGNATURE_HEADER]: signClientIp('wrong-secret', '203.0.113.10'),
      },
      body: JSON.stringify({ code: '000000', deviceName: 'test' }),
    })
    assert.equal(response.status, 200)
    assert.equal(seen[1], '127.0.0.1')
  } finally {
    await server.stop()
  }
})
