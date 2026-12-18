import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { adminFrameCsp } from '../lib/server.js'

test('embedded admin page allows the DSH desktop app origin', () => {
  const csp = adminFrameCsp(() => 'http://127.0.0.1:50218/')
  assert.match(csp, /frame-ancestors [^;]*dsh-app:/)
  assert.match(csp, /frame-ancestors [^;]*dsh-app:\/\/app/)
  assert.match(csp, /frame-ancestors [^;]*http:\/\/127\.0\.0\.1:\*/)
  assert.match(csp, /frame-ancestors [^;]*http:\/\/127\.0\.0\.1:50218/)
})

test('client resolves the local admin URL before opening it', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /\/api\/dsh-at\/open\?format=json/)
  assert.match(source, /window\.open\(adminPageUrl\(\), '_blank'\)/)
  assert.doesNotMatch(source, /adminOpenHref/)
})
