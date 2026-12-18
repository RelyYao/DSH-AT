import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createStore } from '../lib/state.js'

function tempHome() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'aihub-h5-test-'))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

test('a host has a stable identity and six-digit pairing code', () => {
  const { dir, cleanup } = tempHome()
  try {
    const first = createStore({ home: dir })
    assert.match(first.instanceId, /^[a-f0-9]{12}$/)
    assert.match(first.state.pairingCode, /^\d{6}$/)
    const savedId = first.instanceId

    const second = createStore({ home: dir })
    assert.equal(second.instanceId, savedId)
    assert.equal(second.state.pairingCode, first.state.pairingCode)
  } finally {
    cleanup()
  }
})

test('pairing issues a token that can be verified and revoked', () => {
  const { dir, cleanup } = tempHome()
  try {
    const store = createStore({ home: dir })
    const code = store.state.pairingCode
    const wrong = store.pair(code === '000000' ? '000001' : '000000', 'Test browser')
    assert.equal(wrong.ok, false)

    const paired = store.pair(code, 'Test browser')
    assert.equal(paired.ok, true)
    assert.match(paired.token, /^aihub\.[a-f0-9]{12}\./)
    assert.equal(Object.hasOwn(paired.device, 'hash'), false)

    const device = store.verifyToken(paired.token)
    assert.equal(device.id, paired.device.id)
    assert.equal(store.verifyToken('aihub.invalid.token'), null)

    assert.equal(store.revokeDevice(paired.device.id), true)
    assert.equal(store.verifyToken(paired.token), null)
    assert.equal(store.revokeDevice(paired.device.id), false)
  } finally {
    cleanup()
  }
})

test('expired device tokens and expired pairing codes are rejected', () => {
  const { dir, cleanup } = tempHome()
  try {
    const store = createStore({ home: dir })
    const paired = store.pair(store.state.pairingCode, 'Expiring browser')
    const device = store.state.devices.find(item => item.id === paired.device.id)
    device.expiresAt = Date.now() - 1
    store.save()
    assert.equal(store.verifyToken(paired.token), null)

    store.state.pairingCodeExpiresAt = Date.now() - 1
    store.save()
    const rotated = store.ensurePairingCode()
    assert.ok(rotated.expiresAt > Date.now())
    assert.match(rotated.code, /^\d{6}$/)
  } finally {
    cleanup()
  }
})

test('hub settings normalize URLs and keep the secret when updating the same URL', () => {
  const { dir, cleanup } = tempHome()
  try {
    const store = createStore({ home: dir })
    const saved = store.setHub({ url: 'https://hub.example.com/api/aihub/hub/ws/', secret: 's3cret' })
    assert.equal(saved.url, 'https://hub.example.com')
    assert.equal(saved.secret, 's3cret')
    assert.equal(store.hubConfig().url, 'https://hub.example.com')

    const renamed = store.setHub({ url: 'https://hub.example.com', secret: '' })
    assert.equal(renamed.secret, 's3cret')

    assert.throws(() => store.setHub({ url: 'ftp://example.com', secret: 's3cret' }), /http:\/\/ or https:\/\//)
    assert.throws(() => store.setHub({ url: 'https://new.example.com', secret: '' }), /secret is required/)

    assert.deepEqual(store.setHub({ url: '', secret: '' }), { url: '', secret: '' })
  } finally {
    cleanup()
  }
})

test('state is persisted with private permissions', () => {
  const { dir, cleanup } = tempHome()
  try {
    const store = createStore({ home: dir })
    store.setName('Studio Mac')
    store.pair(store.state.pairingCode, 'Phone')
    const mode = statSync(store.file).mode & 0o777
    assert.equal(mode, 0o600)
    const reopened = createStore({ home: dir })
    assert.equal(reopened.name, 'Studio Mac')
    assert.equal(reopened.state.devices.length, 1)
  } finally {
    cleanup()
  }
})

test('public H5 address can be set, normalized, persisted and cleared', () => {
  const { dir, cleanup } = tempHome()
  try {
    const store = createStore({ home: dir })
    assert.equal(store.setPublicUrl('https://h5.example.com/'), 'https://h5.example.com')
    assert.equal(store.snapshot().publicUrl, 'https://h5.example.com')

    const reopened = createStore({ home: dir })
    assert.equal(reopened.state.publicUrl, 'https://h5.example.com')
    assert.equal(reopened.setPublicUrl('https://h5.example.com/base/'), 'https://h5.example.com/base')
    assert.equal(reopened.setPublicUrl(''), '')
    assert.throws(() => reopened.setPublicUrl('ftp://h5.example.com'), /http:\/\/ or https:\/\//)
  } finally {
    cleanup()
  }
})
