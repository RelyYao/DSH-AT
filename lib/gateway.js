import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { HttpError } from './http.js'

function timeoutSignal(ms, parent) {
  const timeout = AbortSignal.timeout(ms)
  if (!parent) return timeout
  try {
    return typeof AbortSignal.any === 'function' ? AbortSignal.any([parent, timeout]) : timeout
  } catch {
    return timeout
  }
}

function getService(ctx, name) {
  try {
    return typeof ctx.get === 'function' ? ctx.get(name) ?? null : null
  } catch {
    return null
  }
}

function peerOf(ctx) {
  try {
    const connection = getService(ctx, 'connection')
    const peer = connection && connection.browserPeer
    return peer && typeof peer === 'object' ? peer : null
  } catch {
    return null
  }
}

function normalizeError(error) {
  if (error instanceof HttpError) return error
  const code = typeof error?.code === 'string' && error.code ? error.code : 'host-call-failed'
  const message = typeof error?.message === 'string' && error.message ? error.message : String(error)
  return Object.assign(new Error(message), {
    code,
    details: error?.details,
    status: statusForError(code),
  })
}

export function statusForError(code) {
  const value = String(code || '')
  if (/(?:^|\/)(?:bad-request|invalid|not-found|conflict|agent-busy|queue-item-not-found|title-invalid|steer-unavailable)$/.test(value)) return 400
  if (/(?:^|\/)(?:model-unavailable|projections-unavailable|migration-required)$/.test(value)) return 409
  if (/(?:^|\/)(?:cancelled)$/.test(value)) return 499
  if (/(?:^|\/)(?:internal|unavailable|timeout)$/.test(value) || code === 'host-unavailable' || code === 'host-call-failed') return 502
  return 500
}

function titleOf(summary) {
  if (!summary || summary.blank) return ''
  const title = summary.projections?.values?.title
  if (typeof title === 'string' && title.trim()) return title
  if (typeof summary.cwd === 'string' && summary.cwd) {
    const base = path.basename(summary.cwd)
    if (base) return base
  }
  return summary.sessionId || 'Session'
}

/**
 * Thin adapter over the Host's generated gateway. Every call is made as the
 * plugin's owner browser peer, matching how the official Web client reaches Host.
 */
export function createGateway(ctx) {
  function gateway() {
    const service = getService(ctx, 'typertGateway')
    if (!service || typeof service.invoke !== 'function') {
      throw new HttpError(503, 'host-unavailable', 'this DeepSeek Harness build does not expose the host gateway')
    }
    return service
  }

  async function invoke(namespace, method, args, { signal, timeoutMs = 30_000 } = {}) {
    const request = {
      namespace,
      method,
      args,
      signal: timeoutSignal(timeoutMs, signal),
    }
    const peer = peerOf(ctx)
    if (peer) request.peer = peer
    try {
      return await gateway().invoke(request)
    } catch (error) {
      throw normalizeError(error)
    }
  }

  function archivedSessionIds() {
    const registry = getService(ctx, 'workspaceRegistry')
    const ids = registry && registry.archivedSessionIds
    return new Set(Array.isArray(ids) ? ids : [])
  }

  function defaultWorkspace() {
    const registry = getService(ctx, 'workspaceRegistry')
    const workingDirectory = getService(ctx, 'workingDirectory')
    const defaultDir = workingDirectory?.defaultDirectory
    let workspaces = []
    try {
      workspaces = registry && typeof registry.list === 'function' ? registry.list() : []
    } catch {
      workspaces = []
    }
    if (!Array.isArray(workspaces)) return null
    return workspaces.find(item => defaultDir && item.path === defaultDir)
      || workspaces.find(item => item && typeof item.id === 'string')
      || null
  }

  async function listSessions() {
    const result = await invoke('session', 'list', { _request: {} })
    const items = Array.isArray(result) ? result : (Array.isArray(result?.items) ? result.items : null)
    if (!items) throw new HttpError(502, 'host-session-list-degraded', 'the host returned an unexpected session list')

    const archived = archivedSessionIds()
    return items
      .filter(item => item && typeof item.sessionId === 'string')
      .filter(item => item.origin !== 'subagent')
      .filter(item => !archived.has(item.sessionId))
      .map(item => ({
        id: item.sessionId,
        title: titleOf(item),
        cwd: typeof item.cwd === 'string' ? item.cwd : '',
        updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
        running: item.running === true,
        blank: item.blank === true,
        agentAvailable: item.agentAvailable === true,
      }))
      .sort((left, right) => {
        if (left.running !== right.running) return left.running ? -1 : 1
        return right.updatedAt - left.updatedAt
      })
  }

  async function sessionEvents(sessionId, { maxMessages = 120, beforeSeq } = {}) {
    const limit = Math.max(20, Math.min(300, Number.isFinite(maxMessages) ? Math.floor(maxMessages) : 120))
    const request = {
      address: { kind: 'session', sessionId },
      maxMessages: limit,
    }
    if (Number.isFinite(beforeSeq)) request.beforeSeq = beforeSeq
    const page = await invoke('session', 'events', { request })
    const records = Array.isArray(page?.records) ? page.records : []
    const events = records.map(record => (record && record.type === 'event' ? record.event : record)).filter(Boolean)
    return {
      events,
      cursor: Number.isFinite(page?.cursor) ? page.cursor : 0,
      hasMore: page?.hasMore === true,
    }
  }

  async function sessionState(sessionId) {
    const state = await invoke('session', 'state', { request: { sessionId } })
    return {
      cursor: Number.isFinite(state?.cursor) ? state.cursor : 0,
      active: state?.active === true,
      running: state?.running === true,
      queueCount: Array.isArray(state?.queue) ? state.queue.length : 0,
      pendingInput: Array.isArray(state?.pendingInput) ? state.pendingInput.filter(item => typeof item === 'string') : [],
    }
  }

  async function prompt(sessionId, text, { mode = 'queue', requestId, clientTimeZone } = {}) {
    const value = typeof text === 'string' ? text : ''
    if (!value.trim()) throw new HttpError(400, 'empty-prompt', 'message text is required')
    if (value.length > 100_000) throw new HttpError(413, 'prompt-too-large', 'message text is too large')
    if (mode !== 'queue' && mode !== 'steer') throw new HttpError(400, 'bad-request', 'mode must be queue or steer')
    const request = {
      requestId: typeof requestId === 'string' && requestId ? requestId : `dsh-at-${randomUUID()}`,
      sessionId,
      mode,
      content: [{ type: 'text', text: value }],
    }
    if (typeof clientTimeZone === 'string' && clientTimeZone) request.clientTimeZone = clientTimeZone
    return invoke('session', 'prompt', { request }, { timeoutMs: 45_000 })
  }

  async function cancel(sessionId) {
    return invoke('session', 'cancel', { request: { sessionId } })
  }

  async function createSession() {
    const workspace = defaultWorkspace()
    const request = workspace ? { workspaceId: workspace.id } : {}
    return invoke('session', 'create', { request })
  }

  async function searchSessions(query) {
    const value = String(query || '').trim()
    if (!value) return { items: [], hasMore: false }
    if (value.length > 200) throw new HttpError(400, 'bad-request', 'search query is too long')
    let result
    try {
      result = await invoke('session', 'search', { request: { query: value } }, { timeoutMs: 20_000 })
    } catch (error) {
      if (error?.code === 'SESSION_QUERY_SEARCH_DISABLED' || /session search is disabled/i.test(String(error?.message || ''))) {
        throw new HttpError(409, 'session-search-unavailable', 'session content search is not enabled on this host')
      }
      throw error
    }
    return {
      items: Array.isArray(result?.items)
        ? result.items
          .filter(item => item && typeof item.sessionId === 'string')
          .map(item => ({
            id: item.sessionId,
            snippet: typeof item.snippet === 'string' ? item.snippet : '',
          }))
        : [],
      hasMore: result?.hasMore === true,
    }
  }

  async function renameSession(sessionId, title) {
    if (typeof sessionId !== 'string' || !sessionId) throw new HttpError(400, 'bad-request', 'sessionId is required')
    const value = typeof title === 'string' ? title.trim() : ''
    if (!value) throw new HttpError(400, 'bad-title', 'session title is required')
    if (value.length > 200) throw new HttpError(413, 'title-too-long', 'session title is too long')
    return invoke('session', 'rename', { request: { sessionId, title: value } })
  }

  async function forkSession(sessionId, atSeq) {
    if (typeof sessionId !== 'string' || !sessionId) throw new HttpError(400, 'bad-request', 'sessionId is required')
    const request = { sessionId }
    if (Number.isFinite(Number(atSeq))) request.atSeq = Number(atSeq)
    return invoke('session', 'fork', { request })
  }

  /**
   * DSH's own browser-login and remote-connection service. These calls stay
   * on the Host's owner gateway so the generic remote-connection UI remains
   * the authority for reachability, one-use tickets, and owner approval.
   */
  async function remoteStatus() {
    return invoke('remoteConnection', 'status', { id: null }, { timeoutMs: 8_000 })
  }

  async function remoteTicket() {
    return invoke('remoteConnection', 'create', {}, { timeoutMs: 8_000 })
  }

  async function remoteLoginUrl() {
    return invoke('remoteConnection', 'loginUrl', {}, { timeoutMs: 8_000 })
  }

  return {
    available: () => {
      const service = getService(ctx, 'typertGateway')
      return Boolean(service && typeof service.invoke === 'function')
    },
    invoke,
    listSessions,
    sessionEvents,
    sessionState,
    prompt,
    cancel,
    createSession,
    searchSessions,
    renameSession,
    forkSession,
    remoteStatus,
    remoteTicket,
    remoteLoginUrl,
  }
}
