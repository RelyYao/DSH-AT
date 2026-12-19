import { createServer } from 'node:http'
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { WebSocketServer } from 'ws'
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  HttpError,
  clientIpOf,
  commonHeaders,
  errorBody,
  isHostApiPath,
  normalizeClientIp,
  pickHeaders,
  readBody,
  readJson,
  requestUrl,
  sendBuffer,
  sendJson,
  safeHeaderValue,
  signClientIp,
} from './http.js'
import { MAX_SNAPSHOT_BYTES, MAX_SYNC_SOURCES, mergeSnapshots, sanitizeSnapshot, summarizeSnapshot } from './plugin-sync.js'
import { createPluginSyncStore } from './plugin-sync-store.js'
import { createAttemptLimiter } from './rate-limit.js'

const WEB_DIR = path.resolve(fileURLToPath(new URL('../web/', import.meta.url)))
const MAX_BODY = 2 * 1024 * 1024
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 35_000
const HEARTBEAT_MS = 30_000
const WS_OPEN = 1

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  'connect-src http: https: ws: wss:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

const STATIC_FILES = new Map([
  ['/app.js', { file: 'app.js', type: 'application/javascript; charset=utf-8' }],
  ['/i18n.js', { file: 'i18n.js', type: 'application/javascript; charset=utf-8' }],
  ['/style.css', { file: 'style.css', type: 'text/css; charset=utf-8' }],
  ['/icon.svg', { file: 'icon.svg', type: 'image/svg+xml' }],
  ['/manifest.webmanifest', { file: 'manifest.webmanifest', type: 'application/manifest+json; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
])

function safeEqual(left, right) {
  const a = createHash('sha256').update(String(left || '')).digest()
  const b = createHash('sha256').update(String(right || '')).digest()
  return timingSafeEqual(a, b) && String(left) === String(right)
}

function cleanName(value, fallback) {
  const name = typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/g, ' ')
    : ''
  return (name || fallback).slice(0, 80)
}

function failUpgrade(socket, status, message) {
  try {
    socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
  } catch { /* ignore */ }
  try { socket.destroy() } catch { /* ignore */ }
}

async function serveFile(res, name, type, html = false) {
  let body
  try {
    body = await fs.readFile(path.join(WEB_DIR, name))
  } catch {
    throw new HttpError(404, 'not-found', 'file not found')
  }
  sendBuffer(res, 200, body, type, {
    'cache-control': 'no-store',
    ...(html ? {
      'content-security-policy': CSP,
      'x-frame-options': 'DENY',
    } : {}),
  })
}

export function createHubServer({ port = 43100, host = '0.0.0.0', secret, version = '0.0.0', dataDir, log } = {}) {
  if (!secret) throw new Error('DSH_AT_HUB_SECRET is required')
  const machines = new Map()
  let server = null
  let wss = null
  let heartbeat = null
  let pluginSync = null
  let pluginSyncError = ''
  const allowPair = createAttemptLimiter()

  function machineList() {
    return [...machines.values()]
      .filter(machine => machine.ws.readyState === WS_OPEN)
      .map(machine => ({
        instanceId: machine.instanceId,
        name: machine.name,
        online: true,
        version: machine.version || '',
        connectedAt: machine.connectedAt,
        lastSeen: machine.lastSeen,
      }))
      .sort((left, right) => left.name.localeCompare(right.name))
  }

  /** The public H5 only needs an address and a display name to offer pairing. */
  function publicMachineList() {
    return machineList().map(({ instanceId, name, online }) => ({ instanceId, name, online }))
  }

  function reportError(res, error) {
    const status = error instanceof HttpError
      ? error.status
      : (Number.isInteger(error?.status) ? error.status : 500)
    if (res.headersSent) {
      try { res.end() } catch { /* ignore */ }
      return
    }
    sendJson(res, status >= 400 && status <= 599 ? status : 500, errorBody(error, 'hub-error'))
  }

  async function proxyToHost(req, res, instanceId, hostPath) {
    let forwarded
    try {
      forwarded = new URL(hostPath, 'http://hub.invalid')
    } catch {
      throw new HttpError(404, 'not-found', 'unsupported forwarded path')
    }
    if (forwarded.origin !== 'http://hub.invalid' || !isHostApiPath(forwarded.pathname)) {
      throw new HttpError(404, 'not-found', 'unsupported forwarded path')
    }
    const method = String(req.method || 'GET').toUpperCase()
    if (method === 'OPTIONS') {
      res.writeHead(204, commonHeaders({
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type, accept, x-aihub-token',
      }))
      res.end()
      return
    }
    if (!['GET', 'POST', 'HEAD'].includes(method)) {
      throw new HttpError(405, 'method-not-allowed', 'method not allowed')
    }
    const clientIp = normalizeClientIp(clientIpOf(req))
    if (forwarded.pathname === '/api/aihub/v1/pair' && method === 'POST' && !allowPair(clientIp || 'unknown')) {
      throw new HttpError(429, 'pairing-rate-limited', 'too many pairing attempts; try again later')
    }
    const machine = machines.get(instanceId)
    if (!machine || machine.ws.readyState !== WS_OPEN) {
      throw new HttpError(503, 'host-offline', 'that computer is not connected to the hub')
    }

    const body = method === 'GET' || method === 'HEAD' ? Buffer.alloc(0) : await readBody(req, MAX_BODY)
    const id = randomUUID()
    const headers = pickHeaders(req.headers, ['authorization', 'x-aihub-token', 'content-type', 'accept'])
    if (clientIp) {
      headers[CLIENT_IP_HEADER] = clientIp
      headers[CLIENT_IP_SIGNATURE_HEADER] = signClientIp(secret, clientIp)
    }

    const response = await new Promise((resolve) => {
      let settled = false
      const finish = (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        machine.pending.delete(id)
        resolve(value)
      }
      const timer = setTimeout(() => finish(null), REQUEST_TIMEOUT_MS)
      if (typeof timer.unref === 'function') timer.unref()
      machine.pending.set(id, finish)
      try {
        machine.ws.send(JSON.stringify({
          type: 'request',
          id,
          method,
          path: `${forwarded.pathname}${forwarded.search}`,
          headers,
          bodyBase64: body.length ? body.toString('base64') : '',
        }), error => {
          if (error) finish(null)
        })
      } catch {
        finish(null)
      }
      res.on('close', () => {
        if (!res.writableEnded) finish(null)
      })
    })

    if (!response) {
      if (!res.writableEnded) throw new HttpError(504, 'host-timeout', 'the computer did not answer in time')
      return
    }
    const status = Number.isInteger(response.status) ? response.status : 502
    const responseHeaders = {}
    for (const [name, value] of Object.entries(response.headers || {})) {
      if (['content-type', 'cache-control', 'retry-after'].includes(name.toLowerCase())) {
        responseHeaders[name.toLowerCase()] = safeHeaderValue(value)
      }
    }
    let payload = Buffer.alloc(0)
    try { payload = Buffer.from(String(response.bodyBase64 || ''), 'base64') } catch { payload = Buffer.alloc(0) }
    if (payload.length > MAX_RESPONSE_BYTES) {
      throw new HttpError(502, 'response-too-large', 'host response is too large to forward')
    }
    if (!res.writableEnded) {
      res.writeHead(status, commonHeaders({
        'content-type': 'application/json; charset=utf-8',
        ...responseHeaders,
        'content-length': String(payload.length),
      }))
      res.end(req.method === 'HEAD' ? undefined : payload)
    }
  }

  async function route(req, res) {
    const url = requestUrl(req)
    const pathname = url.pathname
    const method = String(req.method || 'GET').toUpperCase()

    if (pathname === '/favicon.ico') {
      await serveFile(res, 'icon.svg', 'image/svg+xml')
      return
    }

    if (pathname === '/api/aihub/hub/health' || pathname === '/api/aihub/hub/machines') {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method-not-allowed', 'GET is required')
      sendJson(res, 200, {
        ok: true,
        ...(pathname === '/api/aihub/hub/health' ? { hub: { version } } : {}),
        machines: publicMachineList(),
      }, { 'access-control-allow-origin': '*' })
      return
    }

    if (pathname.startsWith('/api/aihub/hub/plugin-sync/')) {
      if (!safeEqual(String(req.headers['x-aihub-secret'] || ''), secret)) {
        throw new HttpError(401, 'unauthorized', 'hub secret is required')
      }
      if (method === 'OPTIONS') {
        // Hosts use fetch directly; browser preflights are not part of this
        // surface. An explicit 405 keeps a browser from treating it as an API.
        throw new HttpError(405, 'method-not-allowed', 'method not allowed')
      }
      if (!pluginSync) {
        throw new HttpError(503, 'plugin-sync-unavailable', pluginSyncError || 'plugin sync storage is unavailable')
      }
      if (pathname === '/api/aihub/hub/plugin-sync/snapshots') {
        if (method === 'GET' || method === 'HEAD') {
          sendJson(res, 200, { ok: true, snapshots: pluginSync.list(), hub: { version } })
          return
        }
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'GET or POST is required')
        const body = await readJson(req, MAX_SNAPSHOT_BYTES)
        const snapshot = sanitizeSnapshot(body)
        if (!snapshot) throw new HttpError(400, 'invalid-snapshot', 'the plugin snapshot is missing an instance identity')
        const saved = await pluginSync.save(snapshot)
        sendJson(res, 200, {
          ok: true,
          summary: summarizeSnapshot(saved),
          snapshots: pluginSync.list(),
        })
        return
      }
      if (pathname === '/api/aihub/hub/plugin-sync/merge') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 64 * 1024)
        const ids = [...new Set((Array.isArray(body.instanceIds) ? body.instanceIds : [])
          .map(item => String(item || '').trim()).filter(Boolean))]
        if (!ids.length) throw new HttpError(400, 'bad-request', 'instanceIds is required')
        if (ids.length > MAX_SYNC_SOURCES) {
          throw new HttpError(400, 'bad-request', `at most ${MAX_SYNC_SOURCES} snapshots can be merged`)
        }
        if (ids.some(id => !/^[A-Za-z0-9._-]{4,64}$/.test(id))) {
          throw new HttpError(400, 'bad-request', 'instanceIds contains an invalid identity')
        }
        const selected = []
        for (const id of ids) {
          const snapshot = pluginSync.get(id)
          if (!snapshot) throw new HttpError(404, 'snapshot-not-found', `no saved snapshot for ${id}`)
          selected.push(snapshot)
        }
        const merge = mergeSnapshots(selected)
        sendJson(res, 200, { ok: true, merge })
        return
      }
      throw new HttpError(404, 'not-found', 'not found')
    }

    const proxyMatch = pathname.match(/^\/api\/aihub\/host\/([^/]+)(\/.*)$/)
    if (proxyMatch) {
      let instanceId
      try { instanceId = decodeURIComponent(proxyMatch[1]) } catch { instanceId = proxyMatch[1] }
      if (!/^[A-Za-z0-9._-]{4,64}$/.test(instanceId)) throw new HttpError(400, 'bad-instance', 'invalid instance id')
      // Proxy GET paths carry their query (for example `?sessionId=` and
      // `?q=`). Dropping it would make session history and search silently
      // lose their parameters in hub mode.
      await proxyToHost(req, res, instanceId, `${proxyMatch[2]}${url.search}`)
      return
    }

    if (pathname === '/config.js') {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method-not-allowed', 'GET is required')
      const body = Buffer.from(`window.__AIHUB__ = ${JSON.stringify({ mode: 'hub', version })};\n`)
      sendBuffer(res, 200, body, 'application/javascript; charset=utf-8')
      return
    }

    if (pathname === '/' || pathname === '/index.html') {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method-not-allowed', 'GET is required')
      await serveFile(res, 'index.html', 'text/html; charset=utf-8', true)
      return
    }

    if (pathname === '/admin' || pathname === '/admin/') {
      res.writeHead(302, commonHeaders({ location: '/' }))
      res.end()
      return
    }

    const staticFile = STATIC_FILES.get(pathname)
    if (staticFile) {
      if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method-not-allowed', 'GET is required')
      await serveFile(res, staticFile.file, staticFile.type)
      return
    }

    throw new HttpError(404, 'not-found', 'not found')
  }

  async function handler(req, res) {
    try {
      await route(req, res)
    } catch (error) {
      reportError(res, error)
    }
  }

  function attachHostSocket(ws, info) {
    const existing = machines.get(info.instanceId)
    if (existing && existing.ws !== ws) {
      try { existing.ws.close(4001, 'replaced by another connection') } catch { /* ignore */ }
    }
    const machine = {
      instanceId: info.instanceId,
      name: info.name,
      version: '',
      ws,
      pending: new Map(),
      isAlive: true,
      connectedAt: Date.now(),
      lastSeen: Date.now(),
    }
    machines.set(info.instanceId, machine)

    ws.send(JSON.stringify({ type: 'registered', instanceId: info.instanceId, hubTime: Date.now() }))

    ws.on('pong', () => { machine.isAlive = true })
    ws.on('message', (raw) => {
      machine.lastSeen = Date.now()
      let message
      try { message = JSON.parse(String(raw)) } catch { return }
      if (!message || typeof message !== 'object') return
      if (message.type === 'hello') {
        if (typeof message.version === 'string') machine.version = message.version.slice(0, 80)
        if (typeof message.name === 'string' && message.name.trim()) machine.name = cleanName(message.name, machine.name)
        return
      }
      if (message.type === 'response' && typeof message.id === 'string') {
        const finish = machine.pending.get(message.id)
        if (!finish) return
        finish({
          status: Number.isInteger(message.status) ? message.status : 502,
          headers: message.headers && typeof message.headers === 'object' ? message.headers : {},
          bodyBase64: typeof message.bodyBase64 === 'string' ? message.bodyBase64 : '',
        })
        return
      }
      if (message.type === 'ping') {
        try { ws.send(JSON.stringify({ type: 'pong', time: Date.now() })) } catch { /* ignore */ }
      }
    })
    ws.on('close', () => {
      if (machines.get(info.instanceId) !== machine) return
      machines.delete(info.instanceId)
      for (const finish of machine.pending.values()) finish(null)
      machine.pending.clear()
      log?.info?.(`dsh-at-hub: host ${info.instanceId} disconnected`)
    })
    ws.on('error', (error) => {
      log?.warn?.(`dsh-at-hub: websocket error for ${info.instanceId}: ${error?.message || error}`)
    })
    log?.info?.(`dsh-at-hub: host ${info.instanceId} (${machine.name}) connected`)
  }

  function start() {
    return new Promise(async (resolve, reject) => {
      pluginSyncError = ''
      if (dataDir) {
        try {
          const store = createPluginSyncStore({ dir: dataDir, log })
          await store.init()
          pluginSync = store
        } catch (error) {
          pluginSync = null
          pluginSyncError = `plugin sync storage is unavailable: ${String(error?.message || error)}`
          log?.warn?.(`dsh-at-hub: ${pluginSyncError}`)
        }
      } else {
        pluginSyncError = 'DSH_AT_HUB_DATA_DIR is not configured'
      }
      wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 })
      wss.on('connection', (ws, _req, info) => attachHostSocket(ws, info))

      server = createServer(handler)
      server.on('upgrade', (req, socket, head) => {
        const url = requestUrl(req)
        if (url.pathname !== '/api/aihub/hub/ws') {
          failUpgrade(socket, 404, 'Not Found')
          return
        }
        const presented = String(req.headers['x-aihub-secret'] || '')
        if (!safeEqual(presented, secret)) {
          failUpgrade(socket, 401, 'Unauthorized')
          return
        }
        const instanceId = url.searchParams.get('instanceId') || ''
        if (!/^[A-Za-z0-9._-]{4,64}$/.test(instanceId)) {
          failUpgrade(socket, 400, 'Bad Request')
          return
        }
        const name = cleanName(url.searchParams.get('name') || '', 'DSH computer')
        wss.handleUpgrade(req, socket, head, ws => {
          try { wss.emit('connection', ws, req, { instanceId, name }) } catch (error) {
            log?.warn?.(`dsh-at-hub: could not register host: ${error?.message || error}`)
            try { ws.close(1011) } catch { /* ignore */ }
          }
        })
      })

      server.once('error', reject)
      server.listen({ port, host }, () => {
        server.removeListener('error', reject)
        server.on('error', error => log?.warn?.(`dsh-at-hub: server error: ${error?.message || error}`))
        heartbeat = setInterval(() => {
          for (const machine of machines.values()) {
            if (!machine.isAlive) {
              try { machine.ws.terminate() } catch { /* ignore */ }
              continue
            }
            machine.isAlive = false
            try { machine.ws.ping() } catch { /* ignore */ }
          }
        }, HEARTBEAT_MS)
        if (typeof heartbeat.unref === 'function') heartbeat.unref()
        resolve({ port: server.address().port, host })
      })
    })
  }

  function stop() {
    if (heartbeat) clearInterval(heartbeat)
    heartbeat = null
    for (const machine of machines.values()) {
      try { machine.ws.close(1001, 'hub shutting down') } catch { /* ignore */ }
      for (const finish of machine.pending.values()) finish(null)
      machine.pending.clear()
    }
    machines.clear()
    if (wss) {
      try { wss.close() } catch { /* ignore */ }
      wss = null
    }
    if (server) {
      return new Promise((resolve) => {
        const current = server
        server = null
        current.close(() => resolve())
        if (typeof current.closeAllConnections === 'function') current.closeAllConnections()
      })
    }
    return Promise.resolve()
  }

  return { start, stop }
}
