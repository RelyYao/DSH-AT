import { readFileSync } from 'node:fs'
import { createStore } from './lib/state.js'
import { createGateway } from './lib/gateway.js'
import { createHostApi } from './lib/api.js'
import { createHostServer } from './lib/server.js'
import { createHubClient } from './lib/hub-client.js'
import { createPluginSync } from './lib/plugin-sync-host.js'
import { requestUrl } from './lib/http.js'

const manifest = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export const name = 'dsh-at'

function makeLogger(ctx) {
  return {
    info: (...args) => {
      try { ctx.logger?.info?.(...args) } catch { /* logging must never break the plugin */ }
    },
    warn: (...args) => {
      try { ctx.logger?.warn?.(...args) } catch { /* ignore */ }
    },
  }
}

function getService(ctx, name) {
  try {
    return typeof ctx.get === 'function' ? ctx.get(name) ?? null : null
  } catch {
    return null
  }
}

function dshWebUrlOf(ctx) {
  const webApp = getService(ctx, 'webApp')
  const webServer = getService(ctx, 'webServer')
  try {
    const advertised = typeof webApp?.getAdvertisedUrl === 'function' ? webApp.getAdvertisedUrl() : ''
    if (typeof advertised === 'string' && advertised) return advertised
  } catch { /* fall through to the listener origin */ }
  try {
    const origin = typeof webServer?.getOrigin === 'function' ? webServer.getOrigin() : ''
    return typeof origin === 'string' ? origin : ''
  } catch {
    return ''
  }
}

function safeReturnUrl(req, value) {
  if (!value) return ''
  let target
  try {
    target = new URL(value)
  } catch {
    return ''
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return ''

  const hosts = []
  if (typeof req.headers.host === 'string' && req.headers.host) hosts.push(req.headers.host)
  const forwarded = req.headers['x-forwarded-host']
  if (typeof forwarded === 'string') {
    for (const host of forwarded.split(',')) {
      if (host.trim()) hosts.push(host.trim())
    }
  }
  return hosts.some(host => {
    try {
      return new URL(`${target.protocol}//${host}`).origin === target.origin
    } catch {
      return false
    }
  }) ? target.href : ''
}

/**
 * Host half of the H5 plugin.
 *
 * It starts a small HTTP surface dedicated to the H5 client. That surface is
 * separate from the DeepSeek Harness Web UI: it serves only the H5 shell and the
 * pairing/session endpoints, and all session access goes through the generated
 * Host gateway under this plugin's context.
 */
export function apply(ctx) {
  const log = makeLogger(ctx)
  const store = createStore({ log })
  const gateway = createGateway(ctx)

  let hostServer = null
  let hubClient = null
  let disposed = false

  const hubFacade = {
    status: () => (hubClient ? hubClient.status() : {}),
    reconnect: () => hubClient?.reconnect?.(),
  }

  const pluginSync = createPluginSync({
    ctx,
    store,
    version: manifest.version,
    log,
  })

  const api = createHostApi({
    store,
    gateway,
    hub: hubFacade,
    dshWeb: { url: () => dshWebUrlOf(ctx) },
    pluginSync,
    serverInfo: () => (hostServer
      ? hostServer.serverInfo()
      : {
        port: store.state.lanPort || 0,
        bind: process.env.DSH_AT_BIND || process.env.AIHUB_H5_BIND || '0.0.0.0',
        localUrl: '',
        adminUrl: '',
        lanUrls: [],
        publicUrl: store.state.publicUrl || '',
        stateFile: store.file,
      }),
    version: manifest.version,
    log,
  })

  hostServer = createHostServer({
    store,
    api,
    version: manifest.version,
    log,
    env: process.env,
    dshUrl: () => dshWebUrlOf(ctx),
  })

  // The avatar-row entry opens this control page. It lives on the DSH Web
  // origin, so a browser on the computer can follow it without knowing the
  // H5 port; the redirect target itself stays local-only.
  ctx.inject(['webServer'], scope => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: '/api/dsh-at/open',
      auth: 'anonymous',
      handler: (req, res) => {
        const port = hostServer?.port || store.state.lanPort
        if (!port) {
          res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
          res.end('DSH-AT is still starting. Try again in a moment.')
          return
        }
        const query = requestUrl(req).searchParams
        const adminUrl = `${hostServer.internalUrl()}/admin`
        if (query.get('format') === 'json') {
          res.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          })
          res.end(JSON.stringify({ adminUrl }))
          return
        }
        const requestedReturn = safeReturnUrl(req, query.get('return'))
        const params = new URLSearchParams()
        if (requestedReturn) params.set('return', requestedReturn)
        if (query.get('embed') === '1') params.set('embed', '1')
        const location = params.size ? `${adminUrl}?${params}` : adminUrl
        res.writeHead(302, {
          location,
          'cache-control': 'no-store',
        })
        res.end()
      },
    }), 'dsh-at: open admin route')
  })

  const ready = hostServer.start()
    .then(() => {
      if (disposed) {
        void hostServer.stop()
        return
      }
      hubClient = createHubClient({
        store,
        baseUrl: () => hostServer.internalUrl(),
        version: manifest.version,
        log,
      })
      hubClient.start()
    })
    .catch(error => {
      log.warn(`dsh-at: could not start: ${error?.message || error}`)
    })

  ctx.effect(() => () => {
    disposed = true
    try { hubClient?.close() } catch { /* ignore */ }
    void ready.finally(() => {
      try { hostServer?.stop() } catch { /* ignore */ }
    })
  }, 'dsh-at: local HTTP surface')
}
