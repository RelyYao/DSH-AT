import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { adminFrameCsp } from '../lib/server.js'

test('embedded admin page allows the DSH desktop app origin', () => {
  const csp = adminFrameCsp(() => 'http://127.0.0.1:50218/')
  assert.match(csp, /frame-ancestors [^;]*dsh-app:/)
  assert.match(csp, /frame-ancestors [^;]*dsh-app:\/\/app/)
  assert.match(csp, /frame-ancestors [^;]*http:\/\/127\.0\.0\.1:50218/)
  assert.match(csp, /frame-ancestors [^;]*http:\/\/localhost:50218/)
  assert.doesNotMatch(csp, /frame-ancestors [^;]*http:\/\/127\.0\.0\.1:\*/)
  assert.doesNotMatch(csp, /frame-ancestors [^;]*http:\/\/localhost:\*/)
})

test('a local setup page without a known DSH origin can only be framed by its own origin or DSH desktop', () => {
  const csp = adminFrameCsp(() => '')
  assert.match(csp, /frame-ancestors 'self' dsh-app: dsh-app:\/\/app$/)
  assert.doesNotMatch(csp, /http:\/\//)
})

test('client resolves the local admin URL before opening it', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /\/api\/dsh-at\/open\?format=json/)
  assert.match(source, /window\.open\(adminPageUrl\(\), '_blank'\)/)
  assert.doesNotMatch(source, /adminOpenHref/)
})

test('the local admin fetch carries the setup header', () => {
  const source = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  assert.match(source, /'x-dsh-at-admin': '1'/)
})

test('the DSH overlay starts large enough for the setup page', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /width: min\(760px, calc\(100vw - 32px\)\)/)
  assert.match(source, /height: min\(840px, calc\(100dvh - 48px\)\)/)
})
