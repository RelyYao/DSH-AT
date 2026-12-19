import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createStore } from '../lib/state.js'
import { createHostApi } from '../lib/api.js'

function tempHome() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'aihub-h5-api-'))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

function fixture({ remoteAvailable = true, searchError = null } = {}) {
  const { dir, cleanup } = tempHome()
  const store = createStore({ home: dir })
  const calls = []
  const gateway = {
    async remoteStatus() {
      calls.push('remoteStatus')
      return {
        url: 'https://dsh.example.com/',
        availability: remoteAvailable ? 'available' : 'unreachable-host',
        loginUrlAllowed: true,
        ticket: 'none',
        pollIntervalMs: 1000,
      }
    },
    async remoteTicket() {
      calls.push('remoteTicket')
      return { id: 't1', url: 'https://dsh.example.com/?login=qr#ticket', lifetimeMs: 120_000 }
    },
    async remoteLoginUrl() {
      calls.push('remoteLoginUrl')
      return 'https://dsh.example.com/?token=test'
    },
    async listSessions() {
      calls.push('listSessions')
      return [
        { id: 's1', title: 'Alpha', cwd: '/work/alpha', updatedAt: 100, running: false, blank: false },
      ]
    },
    async searchSessions(query) {
      calls.push(`searchSessions:${query}`)
      if (searchError) throw searchError
      return { items: [{ id: 's1', snippet: 'Alpha hit' }], hasMore: false }
    },
  }
  const api = createHostApi({
    store,
    gateway,
    hub: { status: () => ({ configured: false, connected: false }) },
    serverInfo: () => ({
      port: 43110,
      bind: '0.0.0.0',
      localUrl: 'http://127.0.0.1:43110/',
      adminUrl: 'http://127.0.0.1:43110/admin',
      lanUrls: ['http://192.168.1.2:43110/'],
      publicUrl: store.state.publicUrl,
      stateFile: store.file,
    }),
    dshWeb: { url: () => 'https://dsh.example.com/' },
    version: '0.1.0',
  })
  return { api, store, calls, cleanup }
}

test('admin state exposes public URL, sorted QR links, and the DSH remote status', async () => {
  const { api, cleanup } = fixture()
  try {
    await api.adminSetPublicUrl({ url: 'https://h5.example.com' })
    const state = await api.adminState()
    assert.equal(state.publicUrl, 'https://h5.example.com')
    assert.equal(state.remote.available, true)
    assert.equal(state.remote.dshWebUrl, 'https://dsh.example.com/')

    const links = state.quickAccess.links
    assert.deepEqual(links.map(link => link.kind), ['public', 'lan', 'local'])
    assert.equal(links[0].recommended, true)
    assert.equal(links[0].baseUrl, 'https://h5.example.com')
    assert.match(links[0].url, /#pair=\d{6}$/)
    for (const link of links) assert.match(link.qrDataUrl, /^data:image\/svg\+xml;base64,/)
  } finally {
    cleanup()
  }
})

test('a remote login ticket is only created when DSH remote access is reachable', async () => {
  const available = fixture()
  try {
    const result = await available.api.adminRemoteTicket()
    assert.equal(result.ticket.id, 't1')
    assert.match(result.qrDataUrl, /^data:image\/svg\+xml;base64,/)
    assert.deepEqual(available.calls, ['remoteStatus', 'remoteTicket'])
  } finally {
    available.cleanup()
  }

  const unavailable = fixture({ remoteAvailable: false })
  try {
    await assert.rejects(
      () => unavailable.api.adminRemoteTicket(),
      error => error.status === 409 && error.code === 'remote-unavailable',
    )
    assert.deepEqual(unavailable.calls, ['remoteStatus'])
  } finally {
    unavailable.cleanup()
  }
})

test('pairing attempts are limited per client address', () => {
  const { api, store, cleanup } = fixture()
  try {
    const wrong = store.state.pairingCode === '000000' ? '000001' : '000000'
    for (let attempt = 0; attempt < 8; attempt += 1) {
      assert.throws(
        () => api.pair({ code: wrong, deviceName: 'test', ip: '203.0.113.9' }),
        error => error.status === 401,
      )
    }
    assert.throws(
      () => api.pair({ code: wrong, deviceName: 'test', ip: '203.0.113.9' }),
      error => error.status === 429,
    )
    assert.throws(
      () => api.pair({ code: wrong, deviceName: 'test', ip: '203.0.113.10' }),
      error => error.status === 401,
    )
  } finally {
    cleanup()
  }
})

test('session search combines content hits with session metadata', async () => {
  const { api, cleanup } = fixture()
  try {
    const result = await api.searchSessions({ query: 'alpha' })
    assert.equal(result.ok, true)
    assert.equal(result.items.length, 1)
    assert.deepEqual(result.items[0], {
      id: 's1',
      title: 'Alpha',
      cwd: '/work/alpha',
      updatedAt: 100,
      running: false,
      snippet: 'Alpha hit',
    })
  } finally {
    cleanup()
  }
})

test('session search falls back to title and workspace matches when content search is disabled', async () => {
  const error = Object.assign(new Error('session content search is not enabled on this host'), {
    code: 'session-search-unavailable',
    status: 409,
  })
  const { api, cleanup } = fixture({ searchError: error })
  try {
    const result = await api.searchSessions({ query: 'alpha' })
    assert.equal(result.ok, true)
    assert.equal(result.mode, 'titles')
    assert.equal(result.items.length, 1)
    assert.equal(result.items[0].title, 'Alpha')
    assert.equal(result.items[0].snippet, '')
  } finally {
    cleanup()
  }
})
