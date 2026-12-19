import { createServer } from 'node:http'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ADMIN_REQUEST_HEADER,
  CORS_HEADERS,
  HttpError,
  bearerToken,
  commonHeaders,
  errorBody,
  ipOf,
  isHostApiPath,
  isLocalAdminRequest,
  readJson,
  requestUrl,
  sendBuffer,
  sendJson,
  trustedClientIp,
} from './http.js'
import { statusForError } from './gateway.js'

const WEB_DIR = path.resolve(fileURLToPath(new URL('../web/', import.meta.url)))
const DEFAULT_PORT = 43110
const PORT_TRIES = 20

const STATIC_FILES = new Map([
  ['/app.js', { file: 'app.js', type: 'application/javascript; charset=utf-8' }],
  ['/i18n.js', { file: 'i18n.js', type: 'application/javascript; charset=utf-8' }],
  ['/style.css', { file: 'style.css', type: 'text/css; charset=utf-8' }],
  ['/icon.svg', { file: 'icon.svg', type: 'image/svg+xml' }],
  ['/manifest.webmanifest', { file: 'manifest.webmanifest', type: 'application/manifest+json; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
])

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

export function adminFrameCsp(dshUrl) {
  const ancestors = new Set([
    "'self'",
    // The DSH desktop shell serves its own UI from a registered custom
    // scheme. Its admin iframe is therefore cross-origin even though it is
    // running on the same machine.
    'dsh-app:',
    'dsh-app://app',
  ])
  try {
    const dsh = new URL(typeof dshUrl === 'function' ? dshUrl() : '')
    if (dsh.origin && dsh.origin !== 'null') {
      ancestors.add(dsh.origin)
      // DSH Web is commonly reached through either loopback spelling on the
      // same port. Add those exact aliases instead of every localhost port:
      // a wildcard would let any local web server frame the setup page.
      if (['127.0.0.1', 'localhost', '::1', '[::1]'].includes(dsh.hostname.toLowerCase())) {
        const port = dsh.port ? `:${dsh.port}` : ''
        ancestors.add(`${dsh.protocol}//127.0.0.1${port}`)
        ancestors.add(`${dsh.protocol}//localhost${port}`)
        ancestors.add(`${dsh.protocol}//[::1]${port}`)
      }
    }
  } catch { /* fall back to the local page and the desktop shell */ }
  return CSP.replace("frame-ancestors 'none'", `frame-ancestors ${[...ancestors].join(' ')}`)
}

function methodAllowed(req, methods) {
  const actual = String(req.method || 'GET').toUpperCase()
  return methods.includes(actual)
}

function envValue(env, ...names) {
  for (const name of names) {
    const value = env?.[name]
    if (value !== undefined && value !== '') return value
  }
  return ''
}

function setCors(res) {
  for (const [name, value] of Object.entries(CORS_HEADERS)) res.setHeader(name, value)
}

function sendError(res, error, fallbackCode = 'internal-error') {
  const status = error instanceof HttpError
    ? error.status
    : (Number.isInteger(error?.status) ? error.status : statusForError(error?.code))
  const safeStatus = status >= 400 && status <= 599 ? status : 500
  sendJson(res, safeStatus, errorBody(error, fallbackCode), error instanceof HttpError ? {} : {})
  return safeStatus
}

function availableLanUrls(bind, port) {
  const urls = []
  const all = bind === '0.0.0.0' || bind === '::'
  if (!all) {
    if (bind && bind !== '127.0.0.1' && bind !== '::1') urls.push(`http://${bind.includes(':') ? `[${bind}]` : bind}:${port}/`)
    return urls
  }
  let interfaces = {}
  try { interfaces = os.networkInterfaces() } catch { /* fall through */ }
  for (const addresses of Object.values(interfaces)) {
    for (const address of addresses || []) {
      if (!address || address.internal) continue
      if (address.family !== 'IPv4' && address.family !== 4) continue
      if (!address.address) continue
      const octets = address.address.split('.').map(Number)
      if (octets.length !== 4 || octets.some(part => !Number.isInteger(part))) continue
      if (octets[0] === 169 && octets[1] === 254) continue
      if (octets[0] === 198 && (octets[1] === 18 || octets[1] === 19)) continue
      if (octets.every(part => part === 0)) continue
      urls.push(`http://${address.address}:${port}/`)
    }
  }
  return [...new Set(urls)]
}

export function createHostServer({ store, api, version, log, bind, env, dshUrl }) {
  let server = null
  let port = 0
  let actualBind = ''

  function serverInfo() {
    const currentPort = port || store.state.lanPort || 0
    return {
      port: currentPort,
      bind: actualBind || bind || envValue(env, 'DSH_AT_BIND', 'AIHUB_H5_BIND') || '0.0.0.0',
      localUrl: currentPort ? `http://127.0.0.1:${currentPort}/` : '',
      adminUrl: currentPort ? `http://127.0.0.1:${currentPort}/admin` : '',
      lanUrls: currentPort ? availableLanUrls(
        actualBind || bind || envValue(env, 'DSH_AT_BIND', 'AIHUB_H5_BIND') || '0.0.0.0',
        currentPort,
      ) : [],
      publicUrl: store.state.publicUrl || '',
      stateFile: store.file,
    }
  }

  function internalUrl() {
    const currentPort = port || store.state.lanPort || 0
    const host = actualBind || bind || envValue(env, 'DSH_AT_BIND', 'AIHUB_H5_BIND') || '0.0.0.0'
    let loopback = host
    if (host === '0.0.0.0') loopback = '127.0.0.1'
    else if (host === '::' || host === '::1') loopback = '[::1]'
    else if (host.includes(':') && !host.startsWith('[')) loopback = `[${host}]`
    return `http://${loopback}:${currentPort}`
  }

  async function serveFile(res, name, type, { html = false, embeddable = false } = {}) {
    let body
    try {
      body = await fs.readFile(path.join(WEB_DIR, name))
    } catch {
      throw new HttpError(404, 'not-found', 'file not found')
    }
    sendBuffer(res, 200, body, type, {
      'cache-control': 'no-store',
      ...(html ? {
        'content-security-policy': embeddable ? adminFrameCsp(dshUrl) : CSP,
        ...(embeddable ? {} : { 'x-frame-options': 'DENY' }),
      } : {}),
    })
  }

  async function route(req, res) {
    const url = requestUrl(req)
    const pathname = url.pathname
    const method = String(req.method || 'GET').toUpperCase()

    if (pathname.startsWith('/api/aihub/v1/') && !isHostApiPath(pathname)) {
      throw new HttpError(404, 'not-found', 'no such host endpoint')
    }

    // H5 API (session and pairing).
    if (pathname.startsWith('/api/aihub/v1/')) {
      setCors(res)
      if (method === 'OPTIONS') {
        res.writeHead(204, commonHeaders(CORS_HEADERS))
        res.end()
        return
      }

      if (pathname === '/api/aihub/v1/status') {
        if (!methodAllowed(req, ['GET', 'HEAD'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
        sendJson(res, 200, api.status(), CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/pair') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 32 * 1024)
        const result = api.pair({
          code: body.code,
          deviceName: body.deviceName,
          // A request forwarded by this computer's hub carries an HMAC-signed
          // client address. Direct localhost requests have no valid signature
          // and stay in the loopback bucket.
          ip: trustedClientIp(req, store.hubConfig().secret) || ipOf(req),
        })
        sendJson(res, 200, result, CORS_HEADERS)
        return
      }

      const token = bearerToken(req)
      const device = store.verifyToken(token)
      if (!device) throw new HttpError(401, 'unauthorized', 'pair this browser with the computer first')

      if (pathname === '/api/aihub/v1/me') {
        if (!methodAllowed(req, ['GET'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
        sendJson(res, 200, {
          ok: true,
          device: {
            id: device.id,
            name: device.name,
            createdAt: device.createdAt,
            lastUsedAt: device.lastUsedAt,
            expiresAt: device.expiresAt,
          },
          host: { instanceId: store.instanceId, name: store.name },
        }, CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/sessions') {
        if (!methodAllowed(req, ['GET'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
        sendJson(res, 200, await api.sessions(), CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/sessions/search') {
        if (!methodAllowed(req, ['GET'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
        sendJson(res, 200, await api.searchSessions({
          query: url.searchParams.get('q') || '',
        }), CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/session/events') {
        if (!methodAllowed(req, ['GET'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
        const sessionId = url.searchParams.get('sessionId') || ''
        const result = await api.sessionEvents(sessionId, {
          maxMessages: Number(url.searchParams.get('maxMessages') || 120),
          beforeSeq: url.searchParams.get('beforeSeq') ? Number(url.searchParams.get('beforeSeq')) : undefined,
        })
        sendJson(res, 200, result, CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/session') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        sendJson(res, 200, await api.createSession(), CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/session/prompt') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 256 * 1024)
        sendJson(res, 200, await api.prompt({
          sessionId: body.sessionId,
          text: body.text,
          mode: body.mode,
          requestId: body.requestId,
          clientTimeZone: body.clientTimeZone,
        }), CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/session/cancel') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 16 * 1024)
        sendJson(res, 200, await api.cancel({ sessionId: body.sessionId }), CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/session/rename') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 16 * 1024)
        sendJson(res, 200, await api.renameSession({ sessionId: body.sessionId, title: body.title }), CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/session/fork') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 16 * 1024)
        sendJson(res, 200, await api.forkSession({ sessionId: body.sessionId, atSeq: body.atSeq }), CORS_HEADERS)
        return
      }

      if (pathname === '/api/aihub/v1/remote-ticket') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        await readJson(req, 8 * 1024)
        sendJson(res, 200, { ok: true, ticket: await api.createRemoteTicket() }, CORS_HEADERS)
        return
      }

      throw new HttpError(404, 'not-found', 'no such host endpoint')
    }

    // Local-only admin API. The H5 admin page is opened on the machine itself.
    if (pathname.startsWith('/api/aihub/admin/')) {
      if (!isLocalAdminRequest(req)) {
        throw new HttpError(403, 'local-only', 'admin is available only on this computer through 127.0.0.1 or localhost')
      }
      // A custom header is not available to a cross-origin simple request and
      // the hub proxy only forwards its own allowlisted headers. This is a
      // second barrier behind the loopback check and exact route allowlist.
      if (String(req.headers[ADMIN_REQUEST_HEADER] || '') !== '1') {
        throw new HttpError(403, 'admin-header-required', 'admin requests must include the local setup header')
      }
      // JSON content type forces a CORS preflight from a cross-origin page;
      // this surface intentionally sends no CORS headers. It blocks form-based
      // CSRF against admin mutations.
      if (method === 'POST') {
        const contentType = String(req.headers['content-type'] || '').toLowerCase()
        if (!contentType.startsWith('application/json')) {
          throw new HttpError(415, 'unsupported-media-type', 'admin POST requests must use application/json')
        }
      }

      if (pathname === '/api/aihub/admin/state') {
        if (!methodAllowed(req, ['GET'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
        sendJson(res, 200, await api.adminState())
        return
      }
      if (pathname === '/api/aihub/admin/pairing/rotate') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        await readJson(req, 8 * 1024)
        sendJson(res, 200, await api.adminRotatePairing())
        return
      }
      if (pathname === '/api/aihub/admin/devices/revoke') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 8 * 1024)
        sendJson(res, 200, await api.adminRevokeDevice({ id: body.id }))
        return
      }
      if (pathname === '/api/aihub/admin/hub') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 16 * 1024)
        sendJson(res, 200, await api.adminSetHub({ url: body.url, secret: body.secret }))
        return
      }
      if (pathname === '/api/aihub/admin/name') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 8 * 1024)
        sendJson(res, 200, await api.adminSetName({ name: body.name }))
        return
      }
      if (pathname === '/api/aihub/admin/public-url') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 8 * 1024)
        sendJson(res, 200, await api.adminSetPublicUrl({ url: body.url }))
        return
      }
      if (pathname === '/api/aihub/admin/remote/ticket') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        await readJson(req, 8 * 1024)
        sendJson(res, 200, await api.adminRemoteTicket())
        return
      }

      if (pathname === '/api/aihub/admin/plugin-sync') {
        if (!methodAllowed(req, ['GET'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
        sendJson(res, 200, await api.pluginSyncInfo())
        return
      }
      if (pathname === '/api/aihub/admin/plugin-sync/cloud') {
        if (!methodAllowed(req, ['GET'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
        sendJson(res, 200, await api.pluginSyncCloud())
        return
      }
      if (pathname === '/api/aihub/admin/plugin-sync/upload') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        await readJson(req, 8 * 1024)
        sendJson(res, 200, await api.pluginSyncUpload())
        return
      }
      if (pathname === '/api/aihub/admin/plugin-sync/preview') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 64 * 1024)
        sendJson(res, 200, await api.pluginSyncPreview({
          instanceIds: body.instanceIds,
        }))
        return
      }
      if (pathname === '/api/aihub/admin/plugin-sync/apply') {
        if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', 'POST is required')
        const body = await readJson(req, 64 * 1024)
        sendJson(res, 200, await api.pluginSyncApply({
          instanceIds: body.instanceIds,
          localFingerprint: body.localFingerprint,
          mergedFingerprint: body.mergedFingerprint,
          installMissing: body.installMissing === true,
        }))
        return
      }
      throw new HttpError(404, 'not-found', 'no such admin endpoint')
    }

    // H5 shell and assets.
    if (pathname === '/config.js') {
      if (!methodAllowed(req, ['GET', 'HEAD'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
      const config = {
        mode: 'host',
        apiBase: '/api/aihub/v1',
        admin: true,
        version,
        dshUrl: typeof dshUrl === 'function' ? dshUrl() : '',
      }
      const body = Buffer.from(`window.__AIHUB__ = ${JSON.stringify(config)};\n`)
      sendBuffer(res, 200, body, 'application/javascript; charset=utf-8', { 'cache-control': 'no-store' })
      return
    }

    if (pathname === '/' || pathname === '/index.html' || pathname === '/admin' || pathname === '/admin/') {
      if (!methodAllowed(req, ['GET', 'HEAD'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
      const embeddable = pathname === '/admin' || pathname === '/admin/'
      await serveFile(res, 'index.html', 'text/html; charset=utf-8', { html: true, embeddable })
      return
    }

    const staticFile = STATIC_FILES.get(pathname)
    if (staticFile) {
      if (!methodAllowed(req, ['GET', 'HEAD'])) throw new HttpError(405, 'method-not-allowed', 'GET is required')
      await serveFile(res, staticFile.file, staticFile.type)
      return
    }

    throw new HttpError(404, 'not-found', 'not found')
  }

  async function handler(req, res) {
    try {
      if (req.url === '/favicon.ico') {
        await serveFile(res, 'icon.svg', 'image/svg+xml')
        return
      }
      await route(req, res)
    } catch (error) {
      if (res.headersSent) {
        try { res.end() } catch { /* ignore */ }
        return
      }
      const status = sendError(res, error)
      if (!(error instanceof HttpError) && status >= 500) {
        log?.warn?.(`dsh-at: ${req.method} ${req.url} failed: ${error?.message || error}`)
      }
    }
  }

  async function listen(portToTry, host) {
    return await new Promise((resolve, reject) => {
      const candidate = createServer(handler)
      candidate.once('error', reject)
      candidate.listen({ port: portToTry, host }, () => {
        candidate.removeListener('error', reject)
        candidate.on('error', error => log?.warn?.(`dsh-at: server error: ${error?.message || error}`))
        resolve({ server: candidate, port: candidate.address().port })
      })
    })
  }

  async function start() {
    const host = envValue(env, 'DSH_AT_BIND', 'AIHUB_H5_BIND') || bind || '0.0.0.0'
    const candidates = []
    const preferredPort = envValue(env, 'DSH_AT_PORT', 'AIHUB_H5_PORT')
    if (preferredPort) candidates.push(Number(preferredPort))
    if (store.state.lanPort) candidates.push(store.state.lanPort)
    for (let offset = 0; offset < PORT_TRIES; offset += 1) candidates.push(DEFAULT_PORT + offset)
    candidates.push(0)

    const seen = new Set()
    let lastError = null
    for (const candidate of candidates) {
      if (!Number.isInteger(candidate) || candidate < 0 || candidate > 65535 || seen.has(candidate)) continue
      seen.add(candidate)
      try {
        const result = await listen(candidate, host)
        server = result.server
        port = result.port
        actualBind = host
        if (port !== store.state.lanPort) store.setLanPort(port)
        const info = serverInfo()
        log?.info?.(`dsh-at: H5 listening at ${info.localUrl}${info.lanUrls.length ? ` (LAN: ${info.lanUrls.join(', ')})` : ''}`)
        return info
      } catch (error) {
        lastError = error
        if (error?.code !== 'EADDRINUSE' && error?.code !== 'EACCES') throw error
      }
    }
    throw lastError || new Error('could not bind the H5 server')
  }

  async function stop() {
    const current = server
    server = null
    if (!current) return
    await new Promise(resolve => current.close(() => resolve()))
    if (typeof current.closeAllConnections === 'function') current.closeAllConnections()
  }

  return {
    start,
    stop,
    serverInfo,
    internalUrl,
    get port() { return port },
  }
}
