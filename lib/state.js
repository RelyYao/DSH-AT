import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { normalizeBaseUrl } from './links.js'

export const PAIRING_TTL_MS = 10 * 60 * 1000
export const DEVICE_TTL_MS = 180 * 24 * 60 * 60 * 1000
const TOUCH_THROTTLE_MS = 60 * 1000
const STATE_VERSION = 1

function newPairingCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

function newInstanceId() {
  return randomBytes(6).toString('hex')
}

function newSecret() {
  return randomBytes(32).toString('base64url')
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function sameText(left, right) {
  const a = Buffer.from(String(left || ''))
  const b = Buffer.from(String(right || ''))
  return a.length === b.length && timingSafeEqual(a, b)
}

function cleanName(value, fallback) {
  const name = typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/g, ' ')
    : ''
  return (name || fallback).slice(0, 80)
}

function normalizeHubUrl(value, { strict = true } = {}) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return ''
  let url
  try {
    url = new URL(raw)
  } catch {
    if (strict) throw new Error('hub URL must start with http:// or https://')
    return ''
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    if (strict) throw new Error('hub URL must start with http:// or https://')
    return ''
  }
  url.search = ''
  url.hash = ''
  const pathname = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/api\/aihub\/hub\/ws$/, '')
    .replace(/\/+$/, '')
  return url.origin + (pathname === '/' ? '' : pathname)
}

function defaultState() {
  const now = Date.now()
  return {
    version: STATE_VERSION,
    instanceId: newInstanceId(),
    name: cleanName(os.hostname(), 'DSH computer'),
    pairingCode: newPairingCode(),
    pairingCodeExpiresAt: now + PAIRING_TTL_MS,
    lanPort: 0,
    publicUrl: '',
    devices: [],
    hub: { url: '', secret: '' },
  }
}

function normalizeState(raw) {
  const base = defaultState()
  if (!raw || typeof raw !== 'object') return base

  const instanceId = typeof raw.instanceId === 'string' && /^[A-Za-z0-9._-]{4,64}$/.test(raw.instanceId)
    ? raw.instanceId
    : base.instanceId
  const pairingCode = typeof raw.pairingCode === 'string' && /^\d{6}$/.test(raw.pairingCode)
    ? raw.pairingCode
    : base.pairingCode
  const pairingCodeExpiresAt = Number.isFinite(raw.pairingCodeExpiresAt)
    ? raw.pairingCodeExpiresAt
    : base.pairingCodeExpiresAt
  const lanPort = Number.isInteger(raw.lanPort) && raw.lanPort >= 1024 && raw.lanPort <= 65535
    ? raw.lanPort
    : 0

  const devices = []
  if (Array.isArray(raw.devices)) {
    for (const device of raw.devices) {
      if (!device || typeof device !== 'object') continue
      if (typeof device.id !== 'string' || !/^[A-Za-z0-9._-]{6,64}$/.test(device.id)) continue
      if (typeof device.hash !== 'string' || !/^[a-f0-9]{64}$/.test(device.hash)) continue
      devices.push({
        id: device.id,
        name: cleanName(device.name, 'H5 device'),
        hash: device.hash,
        createdAt: Number.isFinite(device.createdAt) ? device.createdAt : Date.now(),
        lastUsedAt: Number.isFinite(device.lastUsedAt) ? device.lastUsedAt : 0,
        expiresAt: Number.isFinite(device.expiresAt) ? device.expiresAt : Date.now() + DEVICE_TTL_MS,
      })
    }
  }

  const hubUrl = typeof raw.hub?.url === 'string' ? normalizeHubUrl(raw.hub.url, { strict: false }) : ''
  const hubSecret = typeof raw.hub?.secret === 'string' ? raw.hub.secret : ''
  const publicUrl = typeof raw.publicUrl === 'string' ? normalizeBaseUrl(raw.publicUrl, { strict: false }) : ''

  return {
    version: STATE_VERSION,
    instanceId,
    name: cleanName(raw.name, base.name),
    pairingCode,
    pairingCodeExpiresAt,
    lanPort,
    publicUrl,
    devices,
    hub: { url: hubUrl, secret: hubUrl ? hubSecret : '' },
  }
}

/**
 * Persistent host identity, pairing code, device tokens, and hub settings.
 * Tokens are only stored as SHA-256 hashes. The state file is private to the user.
 */
export function createStore({ home, log } = {}) {
  const root = home || process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const dir = path.join(root, 'dsh-at')
  const file = path.join(dir, 'state.json')
  mkdirSync(dir, { recursive: true, mode: 0o700 })

  let state = readState()
  // Persist the generated identity on first load so a second process/read sees
  // the same instance id even before the user has paired anything.
  save()

  function readState() {
    if (!existsSync(file)) return normalizeState(null)
    try {
      return normalizeState(JSON.parse(readFileSync(file, 'utf8')))
    } catch (error) {
      try {
        const backup = `${file}.corrupt-${Date.now()}`
        renameSync(file, backup)
        log?.warn?.(`dsh-at: unreadable state moved to ${backup}: ${error?.message || error}`)
      } catch { /* A broken state file must not take the plugin down. */ }
      return normalizeState(null)
    }
  }

  function save() {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const temp = `${file}.${process.pid}.tmp`
      writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
      try { chmodSync(temp, 0o600) } catch { /* best effort on platforms without POSIX modes */ }
      renameSync(temp, file)
    } catch (error) {
      log?.warn?.(`dsh-at: could not persist state: ${error?.message || error}`)
    }
  }

  function ensurePairingCode() {
    const now = Date.now()
    if (!state.pairingCode || !state.pairingCodeExpiresAt || state.pairingCodeExpiresAt <= now) {
      state.pairingCode = newPairingCode()
      state.pairingCodeExpiresAt = now + PAIRING_TTL_MS
      save()
    }
    return { code: state.pairingCode, expiresAt: state.pairingCodeExpiresAt }
  }

  function rotatePairingCode() {
    state.pairingCode = newPairingCode()
    state.pairingCodeExpiresAt = Date.now() + PAIRING_TTL_MS
    save()
    return { code: state.pairingCode, expiresAt: state.pairingCodeExpiresAt }
  }

  function createDevice(name) {
    const id = randomBytes(9).toString('hex')
    const secret = newSecret()
    const token = `aihub.${state.instanceId}.${secret}`
    const now = Date.now()
    const device = {
      id,
      name: cleanName(name, 'H5 device'),
      hash: sha256(token),
      createdAt: now,
      lastUsedAt: 0,
      expiresAt: now + DEVICE_TTL_MS,
    }
    state.devices.push(device)
    save()
    return { device, token }
  }

  /** Consume the current pairing code once and issue a long-lived device token. */
  function pair(code, deviceName) {
    ensurePairingCode()
    if (state.pairingCodeExpiresAt <= Date.now()) {
      ensurePairingCode()
      return { ok: false, code: 'pairing-expired' }
    }
    if (!sameText(String(code || '').trim(), state.pairingCode)) {
      return { ok: false, code: 'pairing-invalid' }
    }
    const created = createDevice(deviceName)
    rotatePairingCode()
    const { hash: _hash, ...safeDevice } = created.device
    return { ok: true, token: created.token, device: safeDevice }
  }

  function findDevice(token) {
    if (typeof token !== 'string' || !token.startsWith(`aihub.${state.instanceId}.`)) return null
    const hash = sha256(token)
    return state.devices.find(device => device.hash === hash) || null
  }

  function verifyToken(token) {
    const device = findDevice(token)
    if (!device) return null
    const now = Date.now()
    if (device.expiresAt !== undefined && device.expiresAt <= now) {
      state.devices = state.devices.filter(item => item.id !== device.id)
      save()
      return null
    }
    if (now - (device.lastUsedAt || 0) > TOUCH_THROTTLE_MS) {
      device.lastUsedAt = now
      save()
    }
    return device
  }

  function revokeDevice(id) {
    const before = state.devices.length
    state.devices = state.devices.filter(device => device.id !== id)
    if (state.devices.length !== before) save()
    return state.devices.length !== before
  }

  function snapshot() {
    const pairing = ensurePairingCode()
    return {
      version: state.version,
      instanceId: state.instanceId,
      name: state.name,
      pairing,
      lanPort: state.lanPort,
      publicUrl: state.publicUrl,
      devices: state.devices
        .map(({ hash: _hash, ...device }) => ({ ...device }))
        .sort((left, right) => (right.lastUsedAt || right.createdAt) - (left.lastUsedAt || left.createdAt)),
    }
  }

  function hubConfig() {
    const stored = state.hub || {}
    const envUrl = normalizeHubUrl(
      process.env.DSH_AT_HUB_URL || process.env.AIHUB_HUB_URL || '',
      { strict: false },
    )
    const envSecret = process.env.DSH_AT_HUB_SECRET || process.env.AIHUB_HUB_SECRET || ''
    // Explicitly saved settings win over ambient environment variables.
    if (stored.url) return { url: stored.url, secret: stored.secret || '' }
    return { url: envUrl, secret: envUrl ? envSecret : '' }
  }

  function setHub({ url, secret } = {}) {
    const nextUrl = normalizeHubUrl(url)
    if (!nextUrl) {
      state.hub = { url: '', secret: '' }
      save()
      return hubConfig()
    }
    let nextSecret = typeof secret === 'string' ? secret.trim() : ''
    if (!nextSecret) {
      if (state.hub?.secret && state.hub.url === nextUrl) nextSecret = state.hub.secret
      else if (
        (process.env.DSH_AT_HUB_SECRET || process.env.AIHUB_HUB_SECRET || '')
        && normalizeHubUrl(
          process.env.DSH_AT_HUB_URL || process.env.AIHUB_HUB_URL || '',
          { strict: false },
        ) === nextUrl
      ) {
        nextSecret = process.env.DSH_AT_HUB_SECRET || process.env.AIHUB_HUB_SECRET
      }
    }
    if (!nextSecret) throw new Error('hub secret is required')
    state.hub = { url: nextUrl, secret: nextSecret }
    save()
    return hubConfig()
  }

  function setName(name) {
    state.name = cleanName(name, state.name)
    save()
    return state.name
  }

  function setLanPort(port) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return
    state.lanPort = port
    save()
  }

  function setPublicUrl(value) {
    state.publicUrl = normalizeBaseUrl(value)
    save()
    return state.publicUrl
  }

  return {
    file,
    dir,
    get state() { return state },
    get instanceId() { return state.instanceId },
    get name() { return state.name },
    save,
    ensurePairingCode,
    rotatePairingCode,
    pair,
    verifyToken,
    revokeDevice,
    snapshot,
    hubConfig,
    setHub,
    setName,
    setLanPort,
    setPublicUrl,
  }
}
