import test from 'node:test'
import assert from 'node:assert/strict'
import {
  directPairUrl,
  hubPairUrl,
  normalizeBaseUrl,
  sortAccessLinks,
} from '../lib/links.js'

test('base URLs normalize to a path-prefix friendly HTTP(S) root', () => {
  assert.equal(normalizeBaseUrl('https://h5.example.com/'), 'https://h5.example.com')
  assert.equal(normalizeBaseUrl('https://h5.example.com/sub/'), 'https://h5.example.com/sub')
  assert.equal(normalizeBaseUrl('http://192.168.1.2:43110/?x=1#named'), 'http://192.168.1.2:43110')
  assert.equal(normalizeBaseUrl(''), '')
  assert.throws(() => normalizeBaseUrl('ftp://h5.example.com'), /http:\/\/ or https:\/\//)
})

test('quick-pair URLs use the direct and hub fragment shapes', () => {
  assert.equal(
    directPairUrl('https://h5.example.com/', '123456'),
    'https://h5.example.com/#pair=123456',
  )
  assert.equal(
    directPairUrl('https://h5.example.com/base/', '123456'),
    'https://h5.example.com/base#pair=123456',
  )
  assert.equal(
    hubPairUrl('https://hub.example.com/', 'abc123def456', '123456'),
    'https://hub.example.com/#pair=abc123def456:123456',
  )
  assert.equal(directPairUrl('https://h5.example.com/', ''), '')
})

test('access links sort public, hub, LAN, then loopback', () => {
  const sorted = sortAccessLinks([
    { kind: 'local', id: 'l' },
    { kind: 'lan', id: 'n' },
    { kind: 'hub', id: 'h' },
    { kind: 'public', id: 'p' },
  ])
  assert.deepEqual(sorted.map(link => link.kind), ['public', 'hub', 'lan', 'local'])
})
