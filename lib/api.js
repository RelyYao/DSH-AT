import { randomUUID } from 'node:crypto'
import { HttpError, ipOf } from './http.js'
import { displayEntries } from './display.js'
import { directPairUrl, hubPairUrl, sortAccessLinks } from './links.js'
import { qrDataUrl } from './qr.js'

const PAIR_WINDOW_MS = 60_000
const PAIR_MAX_ATTEMPTS = 8

function publicDevice(device) {
  if (!device) return null
  return {
    id: device.id,
    name: device.name,
    createdAt: device.createdAt,
    lastUsedAt: device.lastUsedAt,
    expiresAt: device.expiresAt,
  }
}

function createPairLimiter() {
  const attempts = new Map()
  return function allow(key) {
    const now = Date.now()
    const recent = (attempts.get(key) || []).filter(time => now - time < PAIR_WINDOW_MS)
    if (recent.length >= PAIR_MAX_ATTEMPTS) {
      attempts.set(key, recent)
      return false
    }
    recent.push(now)
    attempts.set(key, recent)
    if (attempts.size > 500) {
      for (const [candidate, times] of attempts) {
        if (!times.length || now - times[times.length - 1] > PAIR_WINDOW_MS) attempts.delete(candidate)
      }
    }
    return true
  }
}

export function createHostApi({ store, gateway, hub, serverInfo, dshWeb, pluginSync, version, log } = {}) {
  const allowPair = createPairLimiter()

  function status() {
    return {
      ok: true,
      app: 'dsh-at',
      version,
      host: {
        instanceId: store.instanceId,
        name: store.name,
      },
      pairingRequired: true,
    }
  }

  function pair({ code, deviceName, ip = 'unknown' } = {}) {
    if (!allowPair(String(ip || 'unknown'))) {
      throw new HttpError(429, 'pairing-rate-limited', 'too many pairing attempts; try again later')
    }
    const result = store.pair(String(code || '').trim(), deviceName)
    if (!result.ok) {
      throw new HttpError(401, result.code, 'pairing code is incorrect or expired')
    }
    log?.info?.(`dsh-at: paired device ${result.device.id} (${result.device.name})`)
    return {
      ok: true,
      token: result.token,
      device: publicDevice(result.device),
      host: {
        instanceId: store.instanceId,
        name: store.name,
      },
    }
  }

  async function sessions() {
    return { ok: true, items: await gateway.listSessions() }
  }

  async function sessionEvents(sessionId, { maxMessages, beforeSeq } = {}) {
    if (typeof sessionId !== 'string' || !sessionId) {
      throw new HttpError(400, 'bad-request', 'sessionId is required')
    }
    const messages = Number(maxMessages)
    const before = Number(beforeSeq)
    const [page, state] = await Promise.all([
      gateway.sessionEvents(sessionId, {
        maxMessages: Number.isFinite(messages) ? messages : 120,
        ...(Number.isFinite(before) && before > 0 ? { beforeSeq: before } : {}),
      }),
      gateway.sessionState(sessionId),
    ])
    const view = displayEntries(page.events)
    return {
      ok: true,
      sessionId,
      state,
      cursor: page.cursor,
      hasMore: page.hasMore,
      title: view.title,
      entries: view.entries,
      truncated: view.truncated,
    }
  }

  async function createSession() {
    const created = await gateway.createSession()
    return {
      ok: true,
      sessionId: created.sessionId,
      ...(created.agentPreset ? { agentPreset: created.agentPreset } : {}),
    }
  }

  async function searchSessions({ query } = {}) {
    const value = typeof query === 'string' ? query.trim() : ''
    if (!value) return { ok: true, items: [], hasMore: false, mode: 'content' }
    const sessionsPromise = gateway.listSessions().catch(() => [])
    let found
    try {
      found = await gateway.searchSessions(value)
    } catch (error) {
      if (error?.code !== 'session-search-unavailable') throw error
      const sessions = await sessionsPromise
      const needle = value.toLowerCase()
      const matches = (Array.isArray(sessions) ? sessions : [])
        .filter(session => !session.blank)
        .filter(session => String(session.title || '').toLowerCase().includes(needle)
          || String(session.cwd || '').toLowerCase().includes(needle))
        .map(session => ({
          id: session.id,
          title: session.title || '',
          cwd: session.cwd || '',
          updatedAt: session.updatedAt || 0,
          running: session.running === true,
          snippet: '',
        }))
      return { ok: true, items: matches, hasMore: false, mode: 'titles' }
    }
    const sessions = await sessionsPromise
    const byId = new Map((Array.isArray(sessions) ? sessions : []).map(session => [session.id, session]))
    return {
      ok: true,
      items: found.items.map(item => {
        const meta = byId.get(item.id)
        return {
          id: item.id,
          title: meta?.title || '',
          cwd: meta?.cwd || '',
          updatedAt: meta?.updatedAt || 0,
          running: meta?.running === true,
          snippet: item.snippet,
        }
      }),
      hasMore: found.hasMore,
      mode: 'content',
    }
  }

  async function renameSession({ sessionId, title } = {}) {
    const renamed = await gateway.renameSession(sessionId, title)
    return {
      ok: true,
      sessionId,
      title: renamed?.title || String(title || '').trim(),
      seq: Number.isFinite(renamed?.seq) ? renamed.seq : undefined,
    }
  }

  async function forkSession({ sessionId, atSeq } = {}) {
    const forked = await gateway.forkSession(sessionId, atSeq)
    return { ok: true, sessionId: forked?.sessionId || '' }
  }

  async function prompt({ sessionId, text, mode, requestId, clientTimeZone } = {}) {
    if (typeof sessionId !== 'string' || !sessionId) {
      throw new HttpError(400, 'bad-request', 'sessionId is required')
    }
    const accepted = await gateway.prompt(sessionId, text, {
      mode: mode === 'steer' ? 'steer' : 'queue',
      requestId: typeof requestId === 'string' && requestId ? requestId : `dsh-at-${randomUUID()}`,
      clientTimeZone: typeof clientTimeZone === 'string' ? clientTimeZone : undefined,
    })
    return { ok: true, accepted: accepted?.accepted === true }
  }

  async function cancel({ sessionId } = {}) {
    if (typeof sessionId !== 'string' || !sessionId) {
      throw new HttpError(400, 'bad-request', 'sessionId is required')
    }
    await gateway.cancel(sessionId)
    return { ok: true }
  }

  function hubStatus() {
    const config = store.hubConfig()
    return {
      configured: Boolean(config.url && config.secret),
      url: config.url,
      secretSet: Boolean(config.secret),
      ...(hub && typeof hub.status === 'function' ? hub.status() : {}),
    }
  }

  function adminState() {
    return buildAdminState()
  }

  async function adminRotatePairing() {
    store.rotatePairingCode()
    return await adminState()
  }

  async function adminRevokeDevice({ id } = {}) {
    if (typeof id !== 'string' || !id) throw new HttpError(400, 'bad-request', 'device id is required')
    const removed = store.revokeDevice(id)
    if (!removed) throw new HttpError(404, 'device-not-found', 'that paired device no longer exists')
    return await adminState()
  }

  async function adminSetHub({ url, secret } = {}) {
    try {
      store.setHub({ url, secret })
    } catch (error) {
      throw new HttpError(400, 'bad-hub-config', String(error?.message || error))
    }
    if (hub && typeof hub.reconnect === 'function') hub.reconnect()
    return await adminState()
  }

  async function adminSetName({ name } = {}) {
    const value = typeof name === 'string' ? name.trim() : ''
    if (!value) throw new HttpError(400, 'bad-name', 'name is required')
    store.setName(value)
    if (hub && typeof hub.reconnect === 'function') hub.reconnect()
    return await adminState()
  }

  async function adminSetPublicUrl({ url } = {}) {
    try {
      store.setPublicUrl(typeof url === 'string' ? url : '')
    } catch (error) {
      throw new HttpError(400, 'bad-public-url', String(error?.message || error))
    }
    return await adminState()
  }

  async function remoteStatus() {
    if (!gateway || typeof gateway.remoteStatus !== 'function') {
      return { configured: false, available: false, availability: 'unavailable', url: '', loginUrlAllowed: false, reason: 'host gateway unavailable' }
    }
    try {
      const value = await gateway.remoteStatus()
      const availability = value?.availability || 'unavailable'
      return {
        configured: true,
        available: availability === 'available',
        availability,
        url: typeof value?.url === 'string' ? value.url : '',
        loginUrlAllowed: value?.loginUrlAllowed === true,
        ticket: typeof value?.ticket === 'string' ? value.ticket : 'none',
        pollIntervalMs: Number.isFinite(value?.pollIntervalMs) ? value.pollIntervalMs : 1000,
      }
    } catch (error) {
      return {
        configured: true,
        available: false,
        availability: 'unavailable',
        url: '',
        loginUrlAllowed: false,
        ticket: 'none',
        reason: String(error?.message || error),
      }
    }
  }

  async function quickAccess() {
    const snapshot = store.snapshot()
    const urls = serverInfo()
    const hub = hubStatus()
    const candidates = []

    if (snapshot.publicUrl) {
      candidates.push({
        kind: 'public',
        baseUrl: snapshot.publicUrl,
        url: directPairUrl(snapshot.publicUrl, snapshot.pairing.code),
      })
    }
    if (hub.url) {
      candidates.push({
        kind: 'hub',
        baseUrl: hub.url,
        url: hubPairUrl(hub.url, store.instanceId, snapshot.pairing.code),
        connected: hub.connected === true,
      })
    }
    for (const value of urls.lanUrls || []) {
      candidates.push({
        kind: 'lan',
        baseUrl: String(value || '').replace(/\/+$/, ''),
        url: directPairUrl(value, snapshot.pairing.code),
      })
    }
    if (urls.localUrl) {
      candidates.push({
        kind: 'local',
        baseUrl: urls.localUrl.replace(/\/+$/, ''),
        url: directPairUrl(urls.localUrl, snapshot.pairing.code),
      })
    }

    const sorted = sortAccessLinks(candidates).filter(link => link && link.url)
    const preferred = sorted.find(link => link.kind === 'public')
      || sorted.find(link => link.kind === 'hub' && link.connected)
      || sorted.find(link => link.kind === 'lan')
      || sorted.find(link => link.kind === 'local')
    const links = await Promise.all(sorted.map(async (link, index) => {
      let qr = ''
      try {
        qr = await qrDataUrl(link.url)
      } catch (error) {
        log?.warn?.(`dsh-at: could not render QR for ${link.kind}: ${error?.message || error}`)
      }
      return {
        id: `${link.kind}-${index}`,
        ...link,
        recommended: link === preferred,
        qrDataUrl: qr,
      }
    }))
    return {
      code: snapshot.pairing.code,
      expiresAt: snapshot.pairing.expiresAt,
      links,
    }
  }

  async function buildAdminState() {
    const snapshot = store.snapshot()
    const hubInfo = hubStatus()
    const remote = await remoteStatus()
    const quick = await quickAccess()
    return {
      ok: true,
      version,
      host: {
        instanceId: snapshot.instanceId,
        name: snapshot.name,
      },
      pairing: snapshot.pairing,
      publicUrl: snapshot.publicUrl,
      devices: snapshot.devices,
      hub: hubInfo,
      remote: {
        ...remote,
        dshWebUrl: typeof dshWeb?.url === 'function' ? dshWeb.url() : '',
      },
      quickAccess: quick,
      urls: serverInfo(),
      stateFile: store.file,
    }
  }

  async function createRemoteTicket() {
    if (!gateway || typeof gateway.remoteStatus !== 'function') {
      throw new HttpError(503, 'host-unavailable', 'the host gateway is unavailable')
    }
    let status
    try {
      status = await gateway.remoteStatus()
    } catch (error) {
      throw new HttpError(409, 'remote-unavailable', String(error?.message || error))
    }
    if (!status || status.availability !== 'available') {
      throw new HttpError(
        409,
        'remote-unavailable',
        'DSH remote browser access is not reachable from another device. Configure the DSH Web public URL first.',
      )
    }
    let ticket
    try {
      ticket = await gateway.remoteTicket()
    } catch (error) {
      throw new HttpError(502, 'remote-ticket-failed', String(error?.message || error))
    }
    if (!ticket || typeof ticket.url !== 'string' || !ticket.url) {
      throw new HttpError(502, 'remote-ticket-failed', 'DSH did not return a login link')
    }
    const lifetimeMs = Number.isFinite(ticket.lifetimeMs) ? ticket.lifetimeMs : 120_000
    return {
      id: ticket.id,
      url: ticket.url,
      lifetimeMs,
      expiresAt: Date.now() + lifetimeMs,
    }
  }

  async function adminRemoteTicket() {
    const ticket = await createRemoteTicket()
    return {
      ok: true,
      ticket,
      qrDataUrl: await qrDataUrl(ticket.url, { size: 300 }),
    }
  }

  function requirePluginSync() {
    if (!pluginSync) throw new HttpError(503, 'plugin-sync-unavailable', 'plugin sync is unavailable on this host')
    return pluginSync
  }

  async function pluginSyncInfo() {
    return { ok: true, ...(await requirePluginSync().info()) }
  }

  async function pluginSyncCloud() {
    return { ok: true, ...(await requirePluginSync().listCloud()) }
  }

  async function pluginSyncUpload() {
    return { ok: true, ...(await requirePluginSync().upload()) }
  }

  async function pluginSyncPreview(body = {}) {
    return { ok: true, ...(await requirePluginSync().preview(body)) }
  }

  async function pluginSyncApply(body = {}) {
    return { ok: true, ...(await requirePluginSync().apply({ ...body, installMissing: body.installMissing === true })) }
  }

  return {
    status,
    pair,
    sessions,
    sessionEvents,
    createSession,
    searchSessions,
    renameSession,
    forkSession,
    prompt,
    cancel,
    adminState,
    adminRotatePairing,
    adminRevokeDevice,
    adminSetHub,
    adminSetName,
    adminSetPublicUrl,
    adminRemoteTicket,
    createRemoteTicket,
    pluginSyncInfo,
    pluginSyncCloud,
    pluginSyncUpload,
    pluginSyncPreview,
    pluginSyncApply,
    ipOf,
  }
}
