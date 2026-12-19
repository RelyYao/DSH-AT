import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  clientIpOf,
  isHostApiPath,
  normalizeClientIp,
  signClientIp,
  trustedClientIp,
  verifyClientIp,
} from '../lib/http.js'

test('client addresses normalize and the rightmost forwarded hop wins', () => {
  assert.equal(normalizeClientIp('::ffff:203.0.113.9'), '203.0.113.9')
  assert.equal(normalizeClientIp('[2001:db8::1]'), '2001:db8::1')
  assert.equal(normalizeClientIp('not-an-ip'), '')

  assert.equal(clientIpOf({
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-real-ip': '203.0.113.9' },
  }), '127.0.0.1')
  assert.equal(clientIpOf({
    socket: { remoteAddress: '127.0.0.1' },
    headers: {
      'x-forwarded-for': '198.51.100.1, 203.0.113.9',
      'x-real-ip': '198.51.100.8',
    },
  }), '203.0.113.9')
  assert.equal(clientIpOf({
    socket: { remoteAddress: '203.0.113.9' },
    headers: { 'x-forwarded-for': '198.51.100.1' },
  }), '203.0.113.9')
})

test('the host accepts a forward client address only with a hub HMAC', () => {
  const secret = 'signed-hub-secret'
  const address = '203.0.113.9'
  const req = {
    socket: { remoteAddress: '127.0.0.1' },
    headers: {
      [CLIENT_IP_HEADER]: address,
      [CLIENT_IP_SIGNATURE_HEADER]: signClientIp(secret, address),
    },
  }
  assert.equal(trustedClientIp(req, secret), address)
  assert.equal(trustedClientIp(req, 'other-secret'), '')
  assert.equal(trustedClientIp({ ...req, socket: { remoteAddress: '203.0.113.9' } }, secret), address)
  assert.equal(trustedClientIp({ ...req, headers: { [CLIENT_IP_HEADER]: address } }, secret), '')
  assert.equal(verifyClientIp(secret, address, signClientIp(secret, '198.51.100.1')), false)
})

test('the hub can forward only exact host API routes', () => {
  assert.equal(isHostApiPath('/api/aihub/v1/sessions/search'), true)
  assert.equal(isHostApiPath('/api/aihub/v1/session/events'), true)
  assert.equal(isHostApiPath('/api/aihub/v1/../admin/state'), false)
  assert.equal(isHostApiPath('/api/aihub/v1/%2e%2e/admin/state'), false)
  assert.equal(isHostApiPath('/api/aihub/admin/state'), false)
  assert.equal(isHostApiPath('/api/aihub/v1/sessions/'), false)
})
