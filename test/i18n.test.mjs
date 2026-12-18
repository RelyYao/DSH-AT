import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  ZH_STRINGS,
  detectLocale,
  normalizeLocale,
  translate,
} from '../web/i18n.js'

test('locale detection prefers the first supported browser language', () => {
  assert.equal(detectLocale('zh-CN'), 'zh')
  assert.equal(detectLocale(['zh-TW', 'en-US']), 'zh')
  assert.equal(detectLocale(['fr-FR', 'zh-CN']), 'zh')
  assert.equal(detectLocale(['fr-FR', 'en-US']), 'en')
  assert.equal(detectLocale(''), 'en')
  assert.equal(normalizeLocale('zh-CN'), 'zh')
  assert.equal(normalizeLocale('en-GB'), 'en')
  assert.equal(normalizeLocale('fr-FR'), 'en')
})

test('translations interpolate placeholders and fall back to the source', () => {
  assert.equal(
    translate('zh', 'Paired with {name}', { name: 'Mac' }),
    '已与 Mac 配对',
  )
  assert.equal(
    translate('en', 'Paired with {name}', { name: 'Mac' }),
    'Paired with Mac',
  )
  assert.equal(
    translate('zh', 'Pairing code {code} · expires in {time} · refresh after a successful scan for a fresh code.', { code: '123456', time: '09:59' }),
    '配对码 123456 · 09:59 后过期 · 扫描成功后刷新可获取新码。',
  )
  assert.equal(translate('zh', 'Not a translated key'), 'Not a translated key')
})

test('every literal t() key in app.js has a Chinese translation', () => {
  const source = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  const keys = new Set()
  for (const match of source.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
    keys.add(match[1].replace(/\\(.)/g, '$1'))
  }
  const missing = [...keys].filter(key => !(key in ZH_STRINGS)).sort()
  assert.deepEqual(missing, [])
})

test('every Chinese entry keeps the source placeholders and is non-empty', () => {
  const placeholders = value => [...String(value).matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
  for (const [key, value] of Object.entries(ZH_STRINGS)) {
    assert.equal(typeof value, 'string', key)
    assert.ok(value.trim(), key)
    assert.deepEqual(placeholders(value), placeholders(key), key)
  }
})
