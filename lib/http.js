import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'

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

/** The local admin page carries this header on every admin fetch. */
export const ADMIN_REQUEST_HEADER = 'x-dsh-at-admin'
/** A hub signs the real client address before forwarding a host request. */
export const CLIENT_IP_HEADER = 'x-aihub-client-ip'
export const CLIENT_IP_SIGNATURE_HEADER = 'x-aihub-client-sig'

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

const HOST_API_PATHS = new Set([
  '/api/aihub/v1/status',
  '/api/aihub/v1/pair',
  '/api/aihub/v1/me',
  '/api/aihub/v1/sessions',
  '/api/aihub/v1/sessions/search',
  '/api/aihub/v1/session/events',
  '/api/aihub/v1/session',
  '/api/aihub/v1/session/prompt',
  '/api/aihub/v1/session/cancel',
  '/api/aihub/v1/session/rename',
  '/api/aihub/v1/session/fork',
  '/api/aihub/v1/remote-ticket',
])

/** Exact allowlist for paths the hub may forward to a host. */
export function isHostApiPath(pathname) {
  return HOST_API_PATHS.has(String(pathname || ''))
}

export function ipOf(req) {
  const raw = req.socket?.remoteAddress || req.connection?.remoteAddress || 'unknown'
  return String(raw).replace(/^::ffff:/, '')
}

/** Canonicalize an IP header value, or return '' when it is not an IP. */
export function normalizeClientIp(value) {
  let address = String(value || '').trim()
  if (!address) return ''
  if (address.startsWith('[') && address.endsWith(']')) address = address.slice(1, -1)
  address = address.replace(/^::ffff:/i, '')
  const zone = address.indexOf('%')
  if (zone !== -1) address = address.slice(0, zone)
  return isIP(address) ? address : ''
}

/**
 * The address a public front end saw. Only a loopback peer (the local reverse
 * proxy) may name it; a direct remote connection uses its socket address. The
 * rightmost X-Forwarded-For hop is the one the proxy appended, so it is the
 * only client-controlled header we accept. X-Real-IP is intentionally ignored
 * because common proxies (including Caddy's default reverse_proxy) pass a
 * client-supplied X-Real-IP through unchanged.
 */
export function clientIpOf(req) {
  const remote = normalizeClientIp(req.socket?.remoteAddress || req.connection?.remoteAddress) || ipOf(req)
  if (!isLoopback(remote)) return remote
  const forwarded = String(req.headers['x-forwarded-for'] || '')
    .split(',')
    .map(value => normalizeClientIp(value))
    .filter(Boolean)
  return forwarded.length ? forwarded[forwarded.length - 1] : remote
}

export function signClientIp(secret, address) {
  return createHmac('sha256', String(secret || ''))
    .update(`client-ip:${String(address || '')}`)
    .digest('hex')
}

export function verifyClientIp(secret, address, signature) {
  const actual = String(signature || '').trim().toLowerCase()
  if (!secret || !address || !/^[a-f0-9]{64}$/.test(actual)) return false
  const expected = Buffer.from(signClientIp(secret, address), 'hex')
  const received = Buffer.from(actual, 'hex')
  return expected.length === received.length && timingSafeEqual(expected, received)
}

/**
 * The Host accepts a forwarded client address only when it presents the
 * hub's HMAC. A browser cannot forge this header, so a malicious page cannot
 * escape its own rate limit by claiming another address. The peer check is not
 * part of authentication: a host bound to a LAN address is reached by its own
 * hub client over that address, and the HMAC is sufficient.
 */
export function trustedClientIp(req, secret) {
  const header = req.headers[CLIENT_IP_HEADER]
  const address = normalizeClientIp(Array.isArray(header) ? header[0] : header)
  if (!address) return ''
  const signature = req.headers[CLIENT_IP_SIGNATURE_HEADER]
  return verifyClientIp(secret, address, Array.isArray(signature) ? signature[0] : signature) ? address : ''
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
    if (/^(?:forwarded|x-forwarded-|x-real-ip|via|true-client-ip|cf-connecting-ip|x-aihub-client-ip|x-aihub-client-sig)$/i.test(name)) {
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
