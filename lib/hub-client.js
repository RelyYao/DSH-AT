import WebSocket from 'ws'
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  isHostApiPath,
  pickHeaders,
  safeHeaderValue,
} from './http.js'

const RECONNECT_MIN_MS = 1_000
const RECONNECT_MAX_MS = 30_000
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024

function websocketUrl(baseUrl, instanceId, name) {
  const base = String(baseUrl || '').replace(/\/+$/, '')
  const url = new URL(`${base}/api/aihub/hub/ws`)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('instanceId', instanceId)
  url.searchParams.set('name', name)
  return url.toString()
}

/**
 * Outbound connection from this Host to a multi-machine hub. The Host only
 * connects outward, so no inbound port or public IP is required for the hub path.
 */
export function createHubClient({ store, baseUrl, version, log }) {
  let socket = null
  let reconnectTimer = null
  let stopped = false
  let attempt = 0
  let status = {
    connected: false,
    connecting: false,
    url: '',
    lastError: '',
    connectedAt: 0,
  }

  function currentStatus() {
    const config = store.hubConfig()
    return {
      ...status,
      url: config.url || status.url,
      configured: Boolean(config.url && config.secret),
    }
  }

  function clearTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  function scheduleReconnect(reason) {
    if (stopped) return
    clearTimer()
    attempt += 1
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * (2 ** Math.min(attempt - 1, 5)))
    status.lastError = reason || status.lastError
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      connect()
    }, delay)
    if (typeof reconnectTimer.unref === 'function') reconnectTimer.unref()
  }

  function disconnect() {
    clearTimer()
    const current = socket
    socket = null
    if (current) {
      try { current.on('error', () => {}) } catch { /* ignore */ }
      try { current.close() } catch { /* ignore */ }
      try { current.terminate() } catch { /* ignore */ }
    }
    status.connected = false
    status.connecting = false
  }

  function send(message) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false
    try {
      socket.send(JSON.stringify(message))
      return true
    } catch (error) {
      status.lastError = String(error?.message || error)
      return false
    }
  }

  async function forwardRequest(request) {
    let target
    try {
      target = new URL(String(request?.path || ''), 'http://host.invalid')
    } catch {
      target = null
    }
    if (!target || target.origin !== 'http://host.invalid' || !isHostApiPath(target.pathname)) {
      return {
        status: 404,
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: Buffer.from(JSON.stringify({ ok: false, error: { code: 'not-found', message: 'unsupported forwarded path' } })).toString('base64'),
      }
    }
    const requestPath = `${target.pathname}${target.search}`
    const method = String(request.method || 'GET').toUpperCase()
    if (!['GET', 'POST', 'HEAD', 'OPTIONS'].includes(method)) {
      return {
        status: 405,
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: Buffer.from(JSON.stringify({ ok: false, error: { code: 'method-not-allowed', message: 'method not allowed' } })).toString('base64'),
      }
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 30_000)
    if (typeof timer.unref === 'function') timer.unref()
    try {
      const headers = pickHeaders(request.headers, [
        'authorization',
        'x-aihub-token',
        'content-type',
        'accept',
        CLIENT_IP_HEADER,
        CLIENT_IP_SIGNATURE_HEADER,
      ])
      const options = {
        method,
        headers,
        signal: controller.signal,
      }
      if (request.bodyBase64 && method !== 'GET' && method !== 'HEAD') {
        options.body = Buffer.from(String(request.bodyBase64), 'base64')
      }
      const response = await fetch(`${baseUrl()}${requestPath}`, options)
      const body = Buffer.from(await response.arrayBuffer())
      if (body.length > MAX_RESPONSE_BYTES) {
        throw new Error('host response is too large to forward')
      }
      const resultHeaders = {}
      for (const [name, value] of response.headers.entries()) {
        if (['content-type', 'cache-control', 'retry-after'].includes(name.toLowerCase())) {
          resultHeaders[name.toLowerCase()] = safeHeaderValue(value)
        }
      }
      return {
        status: response.status,
        headers: resultHeaders,
        bodyBase64: body.toString('base64'),
      }
    } finally {
      clearTimeout(timer)
    }
  }

  async function handleHostRequest(ws, message) {
    const id = message?.id
    if (typeof id !== 'string' || !id) return
    let response
    try {
      response = await forwardRequest(message)
    } catch (error) {
      const body = Buffer.from(JSON.stringify({
        ok: false,
        error: {
          code: 'hub-forward-failed',
          message: String(error?.message || error),
        },
      }))
      response = {
        status: 502,
        headers: { 'content-type': 'application/json; charset=utf-8' },
        bodyBase64: body.toString('base64'),
      }
    }
    try {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'response', id, ...response }))
      }
    } catch (error) {
      log?.warn?.(`dsh-at: could not return a hub request: ${error?.message || error}`)
    }
  }

  function connect() {
    if (stopped) return
    clearTimer()
    const config = store.hubConfig()
    if (!config.url || !config.secret) {
      status = { connected: false, connecting: false, url: '', lastError: '', connectedAt: 0 }
      return
    }
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return

    status.url = config.url
    status.connecting = true
    let ws
    try {
      ws = new WebSocket(websocketUrl(config.url, store.instanceId, store.name), {
        headers: { 'x-aihub-secret': config.secret },
        maxPayload: 8 * 1024 * 1024,
        handshakeTimeout: 10_000,
      })
    } catch (error) {
      status.connecting = false
      status.lastError = String(error?.message || error)
      scheduleReconnect(status.lastError)
      return
    }
    socket = ws

    ws.on('open', () => {
      if (socket !== ws) return
      attempt = 0
      status.connected = true
      status.connecting = false
      status.connectedAt = Date.now()
      status.lastError = ''
      send({ type: 'hello', version, name: store.name, instanceId: store.instanceId })
      log?.info?.(`dsh-at: connected to hub ${config.url}`)
    })

    ws.on('message', (raw) => {
      if (socket !== ws) return
      let message
      try { message = JSON.parse(String(raw)) } catch { return }
      if (message?.type === 'request') {
        void handleHostRequest(ws, message)
      } else if (message?.type === 'ping') {
        send({ type: 'pong', time: Date.now() })
      }
    })

    ws.on('unexpected-response', (_request, response) => {
      if (socket !== ws) return
      status.lastError = `hub rejected registration (HTTP ${response.statusCode})`
      status.connecting = false
      try { response.resume() } catch { /* ignore */ }
    })

    ws.on('error', (error) => {
      if (socket !== ws) return
      status.lastError = String(error?.message || error)
      status.connecting = false
    })

    ws.on('close', () => {
      if (socket !== ws) return
      socket = null
      status.connected = false
      status.connecting = false
      if (!stopped) {
        if (!status.lastError) status.lastError = 'hub connection closed'
        scheduleReconnect(status.lastError)
      }
    })
  }

  function reconnect() {
    if (stopped) return
    disconnect()
    attempt = 0
    status = { connected: false, connecting: false, url: store.hubConfig().url, lastError: '', connectedAt: 0 }
    connect()
  }

  function start() {
    stopped = false
    connect()
  }

  function close() {
    stopped = true
    clearTimer()
    disconnect()
  }

  return {
    start,
    reconnect,
    close,
    status: currentStatus,
  }
}
