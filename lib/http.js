import { createHash } from 'node:crypto'

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

export const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, x-aihub-token',
  'access-control-max-age': '600',
}

export function commonHeaders(extra = {}) {
  return {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...extra,
  }
}

export function sendJson(res, status, body, extra = {}) {
  if (res.headersSent) return
  const payload = Buffer.from(JSON.stringify(body))
  res.writeHead(status, commonHeaders({
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(payload.length),
    ...extra,
  }))
  res.end(res.req?.method === 'HEAD' ? undefined : payload)
}

export function sendBuffer(res, status, body, contentType, extra = {}) {
  if (res.headersSent) return
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body)
  res.writeHead(status, commonHeaders({
    'content-type': contentType,
    'content-length': String(payload.length),
    ...extra,
  }))
  res.end(res.req?.method === 'HEAD' ? undefined : payload)
}

export async function readBody(req, limit = 256 * 1024) {
  const declared = Number(req.headers['content-length'] || 0)
  if (Number.isFinite(declared) && declared > limit) {
    throw new HttpError(413, 'payload-too-large', 'request body is too large')
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new HttpError(413, 'payload-too-large', 'request body is too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

export async function readJson(req, limit = 256 * 1024) {
  const body = await readBody(req, limit)
  if (body.length === 0) return {}
  let parsed
  try {
    parsed = JSON.parse(body.toString('utf8'))
  } catch {
    throw new HttpError(400, 'invalid-json', 'request body is not valid JSON')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'invalid-json', 'request body must be a JSON object')
  }
  return parsed
}

export function errorBody(error, fallbackCode = 'internal-error') {
  return {
    ok: false,
    error: {
      code: typeof error?.code === 'string' && error.code ? error.code : fallbackCode,
      message: String(error?.message || error || 'internal error'),
    },
  }
}

export function bearerToken(req) {
  const authorization = String(req.headers.authorization || '')
  const match = authorization.match(/^Bearer\s+(.+)$/i)
  if (match) return match[1].trim()
  const header = req.headers['x-aihub-token']
  if (typeof header === 'string' && header.trim()) return header.trim()
  return ''
}

export function requestUrl(req) {
  try {
    return new URL(req.url || '/', 'http://localhost')
  } catch {
    return new URL('/', 'http://localhost')
  }
}

export function ipOf(req) {
  const raw = req.socket?.remoteAddress || req.connection?.remoteAddress || 'unknown'
  return String(raw).replace(/^::ffff:/, '')
}

export function isLoopback(address) {
  const value = String(address || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (value === '::1' || value === '0:0:0:0:0:0:0:1') return true
  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/)
  const ipv4 = mapped ? mapped[1] : value
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ipv4)
}

function hasForwardingHeader(req) {
  for (const name of Object.keys(req.headers || {})) {
    if (/^(?:forwarded|x-forwarded-|x-real-ip|via|true-client-ip|cf-connecting-ip)$/i.test(name)) {
      const value = req.headers[name]
      if (String(Array.isArray(value) ? value[0] : value || '').trim()) return true
    }
  }
  return false
}

/**
 * The admin surface is only for a browser running on this computer and talking
 * to 127.0.0.1 / localhost directly. LAN clients and reverse proxies are rejected.
 */
export function isLocalAdminRequest(req) {
  if (!isLoopback(req.socket?.remoteAddress || req.connection?.remoteAddress)) return false
  if (hasForwardingHeader(req)) return false
  const hostRaw = String(req.headers.host || '')
  if (!hostRaw) return false
  try {
    const hostname = new URL(`http://${hostRaw}`).hostname.toLowerCase().replace(/^\[|\]$/g, '')
    return hostname === 'localhost' || hostname === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
  } catch {
    return false
  }
}

/** Short, stable, non-secret cache key for a machine list. */
export function digest(value) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, 16)
}

export function safeHeaderValue(value) {
  return String(value || '').replace(/[\r\n]/g, '')
}

export function pickHeaders(source, names) {
  const out = {}
  const wanted = new Set(names.map(name => name.toLowerCase()))
  for (const [name, value] of Object.entries(source || {})) {
    if (!wanted.has(name.toLowerCase())) continue
    const first = Array.isArray(value) ? value[0] : value
    if (typeof first === 'string' && first) out[name.toLowerCase()] = safeHeaderValue(first)
  }
  return out
}
