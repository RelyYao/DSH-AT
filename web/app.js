import { detectLocale, normalizeLocale, translate } from './i18n.js'

(() => {
  const cfg = window.__AIHUB__ || { mode: 'host', apiBase: '/api/aihub/v1', admin: false, version: '0' }
  const HUB_MODE = cfg.mode === 'hub'
  const ADMIN_ENABLED = !HUB_MODE && cfg.admin !== false
  const STORE_KEY = 'dsh-at.v1'
  const LEGACY_STORE_KEY = 'aihub-h5.v1'
  const LANG_KEY = 'dsh-at.lang'
  const DSH_URL = safeHttpUrl(cfg.dshUrl)
  const INITIAL_RETURN_URL = safeDshReturnUrl(new URLSearchParams(location.search).get('return'))
  const EMBED = new URLSearchParams(location.search).get('embed') === '1'
  const root = document.getElementById('view')
  const modalRoot = document.getElementById('modal-root')
  const toastRoot = document.getElementById('toast-root')

  function initialLocale() {
    try {
      const saved = localStorage.getItem(LANG_KEY)
      if (saved) return normalizeLocale(saved)
    } catch { /* private mode */ }
    return detectLocale(navigator.languages?.length ? navigator.languages : navigator.language)
  }

  let locale = initialLocale()

  function t(key, vars) {
    return translate(locale, key, vars)
  }

  function applyDocumentLanguage() {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
  }

  applyDocumentLanguage()

  function safeHttpUrl(value) {
    const raw = String(value || '').trim()
    if (!raw) return ''
    try {
      const url = new URL(raw)
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : ''
    } catch {
      return ''
    }
  }

  function safeDshReturnUrl(value) {
    const href = safeHttpUrl(value)
    if (!href || !DSH_URL) return ''
    try {
      return new URL(href).origin === new URL(DSH_URL).origin ? href : ''
    } catch {
      return ''
    }
  }

  const ICONS = {
    back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
    chevronRight: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
    arrowDown: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
    refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/></svg>',
    computers: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    computer: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    phone: '<svg viewBox="0 0 24 24"><rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/></svg>',
    hub: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M10.6 7.2L6.4 15.8M13.4 7.2l4.2 8.6M7.5 18h9"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    send: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    conversation: '<svg viewBox="0 0 24 24"><path d="M21 12a8.5 8.5 0 0 1-9 8.5 9.6 9.6 0 0 1-3.3-.6L3 21l1.2-4.4A8 8 0 0 1 3 12a8.5 8.5 0 0 1 9-8.5A8.5 8.5 0 0 1 21 12z"/></svg>',
    terminal: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/></svg>',
    wifi: '<svg viewBox="0 0 24 24"><path d="M3 9a15 15 0 0 1 18 0M6.5 12.5a9.5 9.5 0 0 1 11 0M10 16a4 4 0 0 1 4 0"/><circle cx="12" cy="19.5" r="0.8" fill="currentColor"/></svg>',
    remote: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4M12 13V8M9 10.5L12 7.5l3 3"/></svg>',
  }

  function svgIcon(name) {
    const holder = document.createElement('span')
    holder.innerHTML = ICONS[name] || ''
    const node = holder.firstElementChild
    if (node) node.setAttribute('aria-hidden', 'true')
    return node
  }

  function append(node, children) {
    for (const child of children.flat(Infinity)) {
      if (child === null || child === undefined || child === false || child === true) continue
      if (Array.isArray(child)) {
        append(node, child)
      } else if (child instanceof Node) {
        node.appendChild(child)
      } else {
        node.appendChild(document.createTextNode(String(child)))
      }
    }
    return node
  }

  function h(tag, attrs, ...children) {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue
      if (key === 'class') node.className = value
      else if (key === 'text') node.textContent = value
      else if (key === 'dataset' && typeof value === 'object') Object.assign(node.dataset, value)
      else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value)
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value)
      else if (value === true) node.setAttribute(key, '')
      else node.setAttribute(key, String(value))
    }
    append(node, children)
    return node
  }

  function clearNode(node) {
    if (node) node.replaceChildren()
  }

  function makeToast(message, tone = '') {
    const toast = h('div', { class: `toast ${tone}`.trim(), text: message, role: 'status' })
    toastRoot.appendChild(toast)
    setTimeout(() => toast.remove(), 3200)
  }

  function basename(value) {
    if (!value) return ''
    const clean = String(value).replace(/[/\\]+$/, '')
    const pieces = clean.split(/[/\\]/)
    return pieces[pieces.length - 1] || ''
  }

  function formatTime(ms) {
    const value = Number(ms)
    if (!Number.isFinite(value) || value <= 0) return ''
    const delta = Date.now() - value
    if (delta < 60_000) return t('now')
    if (delta < 3_600_000) return t('{count}m', { count: Math.floor(delta / 60_000) })
    if (delta < 86_400_000) return t('{count}h', { count: Math.floor(delta / 3_600_000) })
    if (delta < 7 * 86_400_000) return t('{count}d', { count: Math.floor(delta / 86_400_000) })
    return new Date(value).toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric' })
  }

  function formatDateTime(ms) {
    const value = Number(ms)
    if (!Number.isFinite(value) || value <= 0) return '—'
    return new Date(value).toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  function formatRemaining(ms) {
    const remaining = Math.max(0, Number(ms) - Date.now())
    const minutes = Math.floor(remaining / 60_000)
    const seconds = Math.floor((remaining % 60_000) / 1000)
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }

  function defaultDeviceName() {
    const platform = navigator.userAgentData?.platform || navigator.platform || ''
    return t('H5 on {platform}', { platform: platform || 'browser' }).slice(0, 80)
  }

  /** Read a one-shot QR pairing fragment and remove it from the address bar. */
  function takeQuickPair() {
    const raw = String(location.hash || '')
    if (!raw || raw.length < 2) return ''
    let value = ''
    try {
      value = new URLSearchParams(raw.slice(1)).get('pair') || ''
    } catch {
      return ''
    }
    if (!value) return ''
    try {
      history.replaceState(null, '', `${location.pathname}${location.search}`)
    } catch { /* private mode or file: URL; the initial boot already read it */ }
    return value
  }

  function pairAndOpen(machine, code) {
    return (async () => {
      try {
        const payload = await pairMachine(machine, code, defaultDeviceName())
        saveToken(machine, payload.token)
        saveMachineIdentity(machine, payload.host || { instanceId: machine.instanceId, name: machine.name })
        makeToast(t('Paired with {name}', { name: machineName(machine) }))
        openMachine(machine)
        return true
      } catch (error) {
        makeToast(`${messageOf(error)} ${t('Refresh the QR code and scan again.')}`, 'error')
        return false
      }
    })()
  }

  function loadData() {
    const fallback = { directHosts: [], hubTokens: {}, active: null, lastScreen: 'sessions', lastSession: {} }
    try {
      const parsed = JSON.parse(
        localStorage.getItem(STORE_KEY)
        || localStorage.getItem(LEGACY_STORE_KEY)
        || 'null',
      )
      if (!parsed || typeof parsed !== 'object') return fallback
      return {
        directHosts: Array.isArray(parsed.directHosts)
          ? parsed.directHosts.filter(item => item && typeof item.origin === 'string')
          : [],
        hubTokens: parsed.hubTokens && typeof parsed.hubTokens === 'object' ? parsed.hubTokens : {},
        active: parsed.active && typeof parsed.active === 'object' ? parsed.active : null,
        lastScreen: typeof parsed.lastScreen === 'string' ? parsed.lastScreen : 'sessions',
        lastSession: parsed.lastSession && typeof parsed.lastSession === 'object' ? parsed.lastSession : {},
      }
    } catch {
      return fallback
    }
  }

  let data = loadData()

  function saveData() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)) } catch { /* private mode etc. */ }
  }

  function currentOriginKey() {
    return `direct:${location.origin}`
  }

  function ensureCurrentEntry() {
    const key = currentOriginKey()
    let entry = data.directHosts.find(item => item.key === key)
    if (!entry) {
      entry = {
        key,
        origin: location.origin,
        name: location.hostname || t('This computer'),
        instanceId: '',
        token: '',
      }
      data.directHosts.push(entry)
      saveData()
    }
    return entry
  }

  function directMachine(entry) {
    return {
      kind: 'direct',
      key: entry.key,
      origin: entry.origin,
      apiBase: `${entry.origin}/api/aihub/v1`,
      name: entry.name || entry.origin,
      instanceId: entry.instanceId || '',
      token: entry.token || '',
    }
  }

  function hubMachine(item) {
    return {
      kind: 'hub',
      key: `hub:${item.instanceId}`,
      instanceId: item.instanceId,
      name: item.name || t('DSH computer'),
      apiBase: `${location.origin}/api/aihub/host/${encodeURIComponent(item.instanceId)}/api/aihub/v1`,
      token: data.hubTokens[item.instanceId] || '',
      online: true,
    }
  }

  function resolveActiveMachine() {
    if (!data.active) return null
    if (HUB_MODE) {
      if (data.active.kind !== 'hub') return null
      const item = state.hubMachines.find(candidate => candidate.instanceId === data.active.instanceId)
      return item ? hubMachine(item) : null
    }
    if (data.active.kind !== 'direct') return null
    const entry = data.directHosts.find(candidate => candidate.key === data.active.key)
    return entry ? directMachine(entry) : null
  }

  function setActive(machine) {
    state.active = machine
    data.active = machine.kind === 'hub'
      ? { kind: 'hub', instanceId: machine.instanceId }
      : { kind: 'direct', key: machine.key }
    saveData()
  }

  function saveToken(machine, token) {
    if (machine.kind === 'direct') {
      const entry = data.directHosts.find(item => item.key === machine.key)
      if (entry) entry.token = token
    } else {
      data.hubTokens[machine.instanceId] = token
    }
    machine.token = token
    if (state.active && state.active.key === machine.key) state.active.token = token
    saveData()
  }

  function saveMachineIdentity(machine, host) {
    if (!host || typeof host !== 'object') return
    if (typeof host.name === 'string' && host.name.trim()) {
      machine.name = host.name.trim()
      if (machine.kind === 'direct') {
        const entry = data.directHosts.find(item => item.key === machine.key)
        if (entry) entry.name = machine.name
      } else {
        const item = state.hubMachines.find(candidate => candidate.instanceId === machine.instanceId)
        if (item) item.name = machine.name
      }
    }
    if (typeof host.instanceId === 'string' && host.instanceId) {
      machine.instanceId = host.instanceId
      if (machine.kind === 'direct') {
        const entry = data.directHosts.find(item => item.key === machine.key)
        if (entry) entry.instanceId = host.instanceId
      }
    }
    saveData()
  }

  function clearToken(machine) {
    if (machine.kind === 'direct') {
      const entry = data.directHosts.find(item => item.key === machine.key)
      if (entry) entry.token = ''
    } else {
      delete data.hubTokens[machine.instanceId]
    }
    machine.token = ''
    if (state.active && state.active.key === machine.key) state.active.token = ''
    saveData()
  }

  function machineName(machine) {
    return machine?.name || machine?.origin || machine?.instanceId || 'computer'
  }

  class ApiError extends Error {
    constructor(message, status = 0, code = 'request-failed') {
      super(message)
      this.name = 'ApiError'
      this.status = status
      this.code = code
    }
  }

  function requestHeaders(machine) {
    const headers = { accept: 'application/json' }
    if (machine?.token) headers.authorization = `Bearer ${machine.token}`
    return headers
  }

  async function apiRequest(machine, path, { method = 'GET', body, timeoutMs = 25_000 } = {}) {
    if (!machine || !machine.apiBase) throw new ApiError(t('No computer is selected'), 0, 'no-machine')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const headers = requestHeaders(machine)
    if (body !== undefined) headers['content-type'] = 'application/json'
    try {
      const response = await fetch(`${machine.apiBase}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      })
      const raw = await response.text()
      let payload = null
      try { payload = raw ? JSON.parse(raw) : null } catch { /* non-JSON error */ }
      if (response.status === 401) {
        clearToken(machine)
        throw new ApiError(t('This browser is not paired. Enter the pairing code again.'), 401, 'unauthorized')
      }
      if (!response.ok || !payload || payload.ok === false) {
        throw new ApiError(
          payload?.error?.message || t('Request failed ({status})', { status: response.status }),
          response.status,
          payload?.error?.code || 'request-failed',
        )
      }
      return payload
    } catch (error) {
      if (error?.name === 'AbortError') throw new ApiError(t('The request timed out'), 0, 'timeout')
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  async function fetchStatus(origin) {
    const response = await fetch(`${origin}/api/aihub/v1/status`, { headers: { accept: 'application/json' } })
    let payload = null
    try { payload = await response.json() } catch { /* ignore */ }
    if (!response.ok || !payload?.ok) {
      throw new ApiError(payload?.error?.message || t('Could not read the computer status ({status})', { status: response.status }), response.status)
    }
    return payload
  }

  async function fetchHubMachines() {
    const response = await fetch(`${location.origin}/api/aihub/hub/machines`, { headers: { accept: 'application/json' } })
    let payload = null
    try { payload = await response.json() } catch { /* ignore */ }
    if (!response.ok || !payload?.ok) {
      throw new ApiError(payload?.error?.message || t('Could not read the hub ({status})', { status: response.status }), response.status)
    }
    return Array.isArray(payload.machines) ? payload.machines : []
  }

  async function pairMachine(machine, code, deviceName) {
    const response = await fetch(`${machine.apiBase}/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ code, deviceName }),
    })
    let payload = null
    try { payload = await response.json() } catch { /* ignore */ }
    if (response.status === 429) {
      throw new ApiError(t('Too many attempts. Wait a minute and try again.'), 429, 'pairing-rate-limited')
    }
    if (!response.ok || !payload?.ok) {
      throw new ApiError(
        response.status === 401
          ? t('The pairing code is incorrect or expired.')
          : payload?.error?.message || t('The pairing code is incorrect or expired.'),
        response.status,
        payload?.error?.code,
      )
    }
    return payload
  }

  async function adminRequest(path, { method = 'GET', body } = {}) {
    const headers = { accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const response = await fetch(`/api/aihub/admin/${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    let payload = null
    try { payload = await response.json() } catch { /* ignore */ }
    if (!response.ok || !payload?.ok) {
      throw new ApiError(
        payload?.error?.message || t('Admin request failed ({status})', { status: response.status }),
        response.status,
        payload?.error?.code,
      )
    }
    return payload
  }

  function messageOf(error) {
    if (error instanceof ApiError) return error.message
    return String(error?.message || error || t('Something went wrong'))
  }

  let activeTimer = null
  let chatPolling = false
  let adminCountdown = null

  function clearActiveTimer() {
    if (activeTimer) {
      clearTimeout(activeTimer)
      activeTimer = null
    }
  }

  function clearAdminTimers() {
    if (adminCountdown) {
      clearInterval(adminCountdown)
      adminCountdown = null
    }
  }

  function leaveScreen() {
    clearActiveTimer()
    clearAdminTimers()
    chatPolling = false
  }

  const state = {
    screen: 'loading',
    active: null,
    hubMachines: [],
    hubError: '',
    bootError: '',
    sessions: [],
    sessionsMachineKey: '',
    sessionsLoading: false,
    sessionsError: '',
    sessionTitle: '',
    currentSessionId: '',
    entries: [],
    running: false,
    pendingInput: [],
    chatLoading: true,
    chatError: '',
    chatCursor: -1,
    chatHasMore: false,
    chatSignature: '',
    chatTitle: '',
    forceScroll: true,
    sending: false,
    pairingTarget: null,
    admin: null,
    adminError: '',
    hubSignature: '',
    quickPair: '',
    remoteTicket: null,
    remoteError: '',
    remoteLoading: false,
    returnUrl: INITIAL_RETURN_URL,
  }

  function showLoading(label = t('Connecting…')) {
    leaveScreen()
    state.screen = 'loading'
    root.replaceChildren(h('div', { class: 'center' },
      h('div', { class: 'loading-mark' },
        h('img', { src: '/icon.svg', alt: '' }),
        h('div', { class: 'spinner' }),
        h('div', { text: label }),
      ),
    ))
  }

  function showBootError(message) {
    leaveScreen()
    state.screen = 'error'
    root.replaceChildren(h('div', { class: 'center' },
      h('div', { class: 'card', style: { maxWidth: '420px', width: '100%' } },
        h('h1', { class: 'card-title', text: t('Could not open DSH-AT') }),
        h('p', { class: 'muted small', text: message }),
        h('div', { class: 'form-actions' },
          h('button', { class: 'btn', type: 'button', onClick: () => location.reload() }, t('Reload')),
          h('button', { class: 'btn btn-primary', type: 'button', onClick: () => void boot() }, t('Retry')),
          langButton(),
        ),
      ),
    ))
  }

  function switchLanguage() {
    locale = locale === 'zh' ? 'en' : 'zh'
    try { localStorage.setItem(LANG_KEY, locale) } catch { /* private mode */ }
    applyDocumentLanguage()
    window.location.reload()
  }

  function langButton() {
    const target = locale === 'zh' ? 'en' : 'zh'
    const label = target === 'zh' ? '中文' : 'EN'
    const title = t(target === 'zh' ? 'Switch to Chinese' : 'Switch to English')
    return h('button', {
      class: 'btn btn-small btn-ghost lang-toggle',
      type: 'button',
      'aria-label': title,
      title,
      onClick: switchLanguage,
    }, label)
  }

  function brand() {
    return h('div', { class: 'brand' },
      h('span', { class: 'brand-mark' }, h('img', { src: '/icon.svg', alt: '' })),
      h('span', { class: 'brand-text' }, 'DSH-AT ', h('span', { text: 'H5' })),
    )
  }

  function brandMark() {
    return h('span', { class: 'brand-mark' }, h('img', { src: '/icon.svg', alt: '' }))
  }

  function returnTarget() {
    return state.returnUrl || state.admin?.remote?.dshWebUrl || DSH_URL
  }

  function returnToDsh() {
    const target = returnTarget()
    if (target) {
      location.href = target
      return
    }
    if (window.history.length > 1) {
      window.history.back()
      return
    }
    makeToast(t('Open DeepSeek Harness from its own window to return there.'), 'error')
  }

  function openH5Href() {
    return state.returnUrl ? `/?return=${encodeURIComponent(state.returnUrl)}` : '/'
  }

  function dshLink() {
    if (!state.returnUrl) return null
    return h('a', {
      class: 'btn btn-small btn-ghost',
      href: state.returnUrl,
      title: t('Return to DeepSeek Harness'),
      rel: 'noreferrer',
    }, 'DSH')
  }

  function backToDshButton() {
    return h('button', {
      class: 'btn btn-small',
      type: 'button',
      title: t('Return to DeepSeek Harness'),
      onClick: returnToDsh,
    }, t('Back to DSH'))
  }

  function topbar({ title, subtitle, left, right, className = '' } = {}) {
    if (left || title) {
      return h('header', { class: `topbar ${className}`.trim() },
        h('div', { class: 'topbar-left' },
          ...(left ? [left] : [brand()]),
          title ? h('div', { class: 'topbar-title' },
            h('strong', { text: title }),
            subtitle ? h('small', { text: subtitle }) : null,
          ) : null,
        ),
        h('div', { class: 'topbar-right' }, ...(right || [])),
      )
    }
    return h('header', { class: `topbar ${className}`.trim() },
      h('div', { class: 'topbar-left' }, brand()),
      h('div', { class: 'topbar-right' }, ...(right || [])),
    )
  }

  function iconButton(name, label, onClick, className = '') {
    return h('button', {
      class: `icon-btn ${className}`.trim(),
      type: 'button',
      'aria-label': label,
      title: label,
      onClick,
    }, svgIcon(name))
  }

  function emptyState(iconName, title, text) {
    return h('div', { class: 'empty-state' },
      svgIcon(iconName),
      h('strong', { text: title }),
      h('p', { text }),
    )
  }

  function errorBanner(message, onRetry) {
    return h('div', { class: 'error-banner', role: 'alert' },
      h('span', { text: message }),
      onRetry ? h('button', { type: 'button', onClick: onRetry }, t('Retry')) : null,
    )
  }

  async function boot() {
    if (ADMIN_ENABLED && (location.pathname === '/admin' || location.pathname === '/admin/')) {
      showAdmin()
      return
    }
    showLoading(HUB_MODE ? t('Checking the hub…') : t('Connecting to this computer…'))
    try {
      if (HUB_MODE) {
        state.hubMachines = await fetchHubMachines()
        state.hubSignature = signatureOfMachines(state.hubMachines)
        const quick = String(state.quickPair || '')
        state.quickPair = ''
        if (quick) {
          const split = quick.indexOf(':')
          const instanceId = split > 0 ? quick.slice(0, split) : ''
          const code = split > 0 ? quick.slice(split + 1) : ''
          const item = state.hubMachines.find(candidate => candidate.instanceId === instanceId)
          if (item) {
            const machine = hubMachine(item)
            if (machine.token) {
              restoreMachine(machine)
              return
            }
            if (code && await pairAndOpen(machine, code)) return
            showMachines()
            return
          }
          makeToast(t('That computer is not online on the hub. Refresh the hub and try again.'), 'error')
        }
        const machine = resolveActiveMachine()
        if (machine && machine.token) restoreMachine(machine)
        else showMachines()
        return
      }

      const entry = ensureCurrentEntry()
      try {
        const status = await fetchStatus(location.origin)
        saveMachineIdentity(directMachine(entry), status.host)
        state.bootError = ''
      } catch (error) {
        state.bootError = messageOf(error)
      }
      if (!data.active) {
        data.active = { kind: 'direct', key: entry.key }
        saveData()
      }
      const quick = String(state.quickPair || '')
      state.quickPair = ''
      if (quick) {
        const machine = directMachine(entry)
        if (machine.token) {
          restoreMachine(machine)
          return
        }
        if (await pairAndOpen(machine, quick)) return
        showMachines()
        return
      }
      const machine = resolveActiveMachine()
      if (machine && machine.token) restoreMachine(machine)
      else showMachines()
    } catch (error) {
      showBootError(messageOf(error))
    }
  }

  function restoreMachine(machine) {
    state.active = machine
    const saved = data.lastSession[machine.key]
    if (data.lastScreen === 'chat' && saved) {
      openChat(machine, saved)
    } else if (data.lastScreen === 'machines') {
      showMachines()
    } else {
      showSessions()
    }
  }

  function signatureOfMachines(machines) {
    return machines.map(item => `${item.instanceId}:${item.name}:${item.online ? 1 : 0}`).join('|')
  }

  // ── Machines ─────────────────────────────────────────────────────────────

  function showMachines() {
    leaveScreen()
    state.screen = 'machines'
    data.lastScreen = 'machines'
    saveData()
    renderMachines()
    if (HUB_MODE) {
      void refreshMachines()
      scheduleMachinesPoll(4000)
    }
  }

  function renderMachines() {
    const active = state.active || resolveActiveMachine()
    const currentEntry = HUB_MODE ? null : ensureCurrentEntry()
    const children = []

    if (HUB_MODE) {
      children.push(h('div', { class: 'section-title' }, t('Computers on this hub')))
      if (state.hubError) {
        children.push(errorBanner(state.hubError, () => void refreshMachines()))
      }
      if (!state.hubMachines.length) {
        children.push(emptyState('hub', t('No computers connected yet'), t('Install this plugin on a computer and point it at this hub. It will appear here automatically.')))
      } else {
        const list = h('div', { class: 'list', role: 'list' })
        for (const item of state.hubMachines) {
          const machine = hubMachine(item)
          const isActive = Boolean(machine.token) && active && active.key === machine.key
          list.appendChild(renderMachineCard(machine, {
            active: isActive,
            meta: machine.token ? t('Paired on this browser') : t('Pairing required'),
            paired: Boolean(machine.token),
          }))
        }
        children.push(list)
      }
      children.push(h('div', { class: 'card', style: { marginTop: '16px' } },
        h('h2', { class: 'card-title', text: t('Add more computers') }),
        h('p', { class: 'muted small', text: t('Run DeepSeek Harness on each computer, install this plugin, and set the same hub URL and secret in its local admin page. Each computer connects outward to the hub — no public address is needed.') }),
      ))
    } else {
      if (state.bootError) {
        children.push(errorBanner(t('Could not read this computer: {error}', { error: state.bootError }), () => void boot()))
      }
      children.push(h('div', { class: 'section-title' }, t('This computer')))
      const current = directMachine(currentEntry)
      children.push(renderMachineCard(current, {
        active: Boolean(current.token) && active && active.key === current.key,
        meta: current.token ? t('Paired on this browser') : t('Pairing required'),
        paired: Boolean(current.token),
      }))

      const others = data.directHosts
        .filter(entry => entry.key !== currentEntry.key)
        .map(directMachine)
      if (others.length) {
        children.push(h('div', { class: 'section-title' }, t('Other computers')))
        const list = h('div', { class: 'list' })
        for (const machine of others) {
          const card = renderMachineCard(machine, {
            active: Boolean(machine.token) && active && active.key === machine.key,
            meta: machine.token ? t('Paired on this browser') : t('Pairing required'),
            paired: Boolean(machine.token),
            onRemove: () => removeDirectHost(machine),
          })
          list.appendChild(card)
        }
        children.push(list)
      }

      children.push(h('div', { class: 'card', style: { marginTop: '16px' } },
        h('h2', { class: 'card-title', text: t('Add a computer by address') }),
        h('p', { class: 'muted small', text: t('Use a computer’s local address, or its public HTTPS address if you have one. You can pair it after adding it.') }),
        h('form', {
          class: 'add-host',
          onSubmit: event => {
            event.preventDefault()
            void addDirectHost(event.currentTarget)
          },
        },
          h('div', { class: 'field' },
            h('input', {
              class: 'input',
              name: 'url',
              type: 'url',
              inputmode: 'url',
              autocomplete: 'off',
              spellcheck: 'false',
              placeholder: 'http://192.168.1.20:43110',
              'aria-label': t('Computer address'),
              required: true,
            }),
          ),
          h('button', { class: 'btn btn-primary', type: 'submit' }, t('Add')),
        ),
        h('div', { class: 'form-error', id: 'add-host-error' }),
      ))

      children.push(h('div', { class: 'card', style: { marginTop: '12px' } },
        h('h2', { class: 'card-title', text: t('Where is the pairing code?') }),
        h('p', { class: 'muted small', text: t('On the computer you want to connect, open its local admin page: http://127.0.0.1:<port>/admin. The six-digit code is at the top of that page.') }),
      ))
    }

    const refresh = iconButton('refresh', t('Refresh'), () => void refreshMachines())
    const top = topbar({
      title: 'DSH-AT',
      subtitle: HUB_MODE ? t('Choose a computer on the hub') : t('Choose a computer'),
      left: brandMark(),
      right: [dshLink(), langButton(), refresh].filter(Boolean),
    })

    root.replaceChildren(
      h('div', { class: 'screen' },
        top,
        h('main', { class: 'content narrow' }, ...children),
      ),
    )
  }

  function renderMachineCard(machine, { active = false, meta = '', paired = false, onRemove } = {}) {
    const actions = []
    if (paired) {
      actions.push(h('button', {
        class: 'btn btn-primary btn-small',
        type: 'button',
        onClick: () => void openMachine(machine),
      }, t('Open')))
    } else {
      actions.push(h('button', {
        class: 'btn btn-small',
        type: 'button',
        onClick: () => openPairDialog(machine),
      }, t('Pair')))
    }
    if (onRemove) {
      actions.push(iconButton('close', t('Remove computer'), () => onRemove(), 'small'))
    }
    return h('div', { class: 'machine', role: 'listitem' },
      h('div', { class: `machine-icon ${active ? 'active' : ''}`.trim() }, svgIcon(machine.kind === 'hub' ? 'hub' : 'computer')),
      h('div', { class: 'machine-main' },
        h('div', { class: 'machine-name' },
          h('span', { class: 'machine-name-text', text: machineName(machine) }),
          active ? h('span', { class: 'badge', text: t('Active') }) : null,
        ),
        h('div', { class: 'machine-meta', text: meta }),
      ),
      h('div', { class: 'machine-actions' }, ...actions),
    )
  }

  async function refreshMachines() {
    if (state.screen !== 'machines') return
    if (HUB_MODE) {
      try {
        const machines = await fetchHubMachines()
        state.hubMachines = machines
        state.hubSignature = signatureOfMachines(machines)
        state.hubError = ''
        if (state.screen === 'machines') renderMachines()
      } catch (error) {
        state.hubError = messageOf(error)
        if (state.screen === 'machines') renderMachines()
      }
      return
    }
    try {
      const entry = ensureCurrentEntry()
      const status = await fetchStatus(location.origin)
      saveMachineIdentity(directMachine(entry), status.host)
      state.bootError = ''
    } catch (error) {
      state.bootError = messageOf(error)
    }
    if (state.screen === 'machines') renderMachines()
  }

  function scheduleMachinesPoll(delay) {
    clearActiveTimer()
    if (!HUB_MODE || state.screen !== 'machines') return
    activeTimer = setTimeout(async () => {
      if (state.screen !== 'machines') return
      if (document.hidden) {
        scheduleMachinesPoll(8000)
        return
      }
      try {
        const machines = await fetchHubMachines()
        const signature = signatureOfMachines(machines)
        if (signature !== state.hubSignature) {
          state.hubMachines = machines
          state.hubSignature = signature
          state.hubError = ''
          if (state.screen === 'machines') renderMachines()
        }
      } catch (error) {
        if (state.screen === 'machines') {
          state.hubError = messageOf(error)
          renderMachines()
        }
      }
      scheduleMachinesPoll(4000)
    }, delay)
  }

  async function addDirectHost(form) {
    const input = form.querySelector('input[name="url"]')
    const errorNode = document.getElementById('add-host-error')
    if (errorNode) errorNode.textContent = ''
    const raw = String(input?.value || '').trim()
    if (!raw) return
    let origin
    try {
      const parsed = new URL(raw)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('bad protocol')
      origin = parsed.origin
    } catch {
      if (errorNode) errorNode.textContent = t('Enter a full address such as http://192.168.1.20:43110.')
      return
    }
    if (origin === location.origin) {
      if (errorNode) errorNode.textContent = t('This is already the current computer.')
      return
    }
    const key = `direct:${origin}`
    let entry = data.directHosts.find(item => item.key === key)
    try {
      const status = await fetchStatus(origin)
      if (!entry) {
        entry = { key, origin, name: status.host?.name || parsedHost(origin), instanceId: status.host?.instanceId || '', token: '' }
        data.directHosts.push(entry)
      } else {
        entry.name = status.host?.name || entry.name
        entry.instanceId = status.host?.instanceId || entry.instanceId
      }
      saveData()
      makeToast(t('Added {name}', { name: entry.name }))
      if (state.screen === 'machines') renderMachines()
    } catch (error) {
      if (errorNode) errorNode.textContent = t('Could not reach that computer: {error}', { error: messageOf(error) })
    }
  }

  function parsedHost(origin) {
    try { return new URL(origin).hostname } catch { return origin }
  }

  function removeDirectHost(machine) {
    if (!window.confirm(t('Remove {name} from this browser?', { name: machine.name }))) return
    data.directHosts = data.directHosts.filter(item => item.key !== machine.key)
    if (data.active?.kind === 'direct' && data.active.key === machine.key) data.active = null
    if (state.active?.key === machine.key) state.active = null
    saveData()
    renderMachines()
  }

  // ── Pairing dialog ───────────────────────────────────────────────────────

  function closeDialog() {
    modalRoot.replaceChildren()
    state.pairingTarget = null
  }

  function openPairDialog(machine) {
    state.pairingTarget = machine
    const errorNode = h('div', { class: 'form-error', role: 'alert' })
    const codeInput = h('input', {
      class: 'input pair-code-input',
      name: 'code',
      inputmode: 'numeric',
      pattern: '[0-9]{6}',
      maxlength: '6',
      autocomplete: 'one-time-code',
      placeholder: '000000',
      'aria-label': t('Six-digit pairing code'),
      required: true,
    })
    const nameInput = h('input', {
      class: 'input',
      name: 'deviceName',
      type: 'text',
      maxlength: '80',
      autocomplete: 'off',
      value: defaultDeviceName(),
      'aria-label': t('This browser name'),
    })
    const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, t('Pair'))
    const form = h('form', {
      onSubmit: async event => {
        event.preventDefault()
        errorNode.textContent = ''
        const code = String(codeInput.value || '').replace(/\D/g, '').slice(0, 6)
        if (code.length !== 6) {
          errorNode.textContent = t('Enter the six-digit code shown on the computer.')
          codeInput.focus()
          return
        }
        submit.disabled = true
        submit.replaceChildren(h('span', { class: 'spinner small' }), h('span', { text: ` ${t('Pairing…')}` }))
        try {
          const payload = await pairMachine(machine, code, nameInput.value.trim() || defaultDeviceName())
          saveToken(machine, payload.token)
          saveMachineIdentity(machine, payload.host || { instanceId: machine.instanceId, name: machine.name })
          closeDialog()
          makeToast(t('Paired with {name}', { name: machineName(machine) }))
          await openMachine(machine)
        } catch (error) {
          errorNode.textContent = messageOf(error)
          submit.disabled = false
          submit.replaceChildren(t('Pair'))
          codeInput.focus()
          codeInput.select()
        }
      },
    },
      h('div', { class: 'form-row' },
        h('label', { for: 'pair-code', text: t('Pairing code') }),
        codeInput,
      ),
      h('div', { class: 'form-row' },
        h('label', { for: 'pair-device', text: t('Name this browser') }),
        nameInput,
      ),
      errorNode,
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', onClick: closeDialog }, t('Cancel')),
        submit,
      ),
    )
    form.id = 'pair-form'
    codeInput.id = 'pair-code'
    nameInput.id = 'pair-device'

    const dialog = h('div', { class: 'dialog dialog-backdrop-inner', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pair-title' },
      h('div', { class: 'dialog-head' },
        h('div', null,
          h('h2', { class: 'dialog-title', id: 'pair-title', text: t('Pair with {name}', { name: machineName(machine) }) }),
          h('p', { class: 'dialog-subtitle', text: t('Enter the six-digit code shown in that computer’s local admin page.') }),
        ),
        iconButton('close', t('Close'), closeDialog),
      ),
      form,
    )
    const backdrop = h('div', {
      class: 'dialog-backdrop',
      onClick: event => { if (event.target === backdrop) closeDialog() },
      onKeydown: event => { if (event.key === 'Escape') closeDialog() },
    }, dialog)
    modalRoot.replaceChildren(backdrop)
    setTimeout(() => codeInput.focus(), 20)
  }

  // ── Sessions ─────────────────────────────────────────────────────────────

  async function openMachine(machine) {
    if (!machine) return
    setActive(machine)
    if (!machine.token) {
      openPairDialog(machine)
      return
    }
    if (state.sessionsMachineKey !== machine.key) {
      state.sessions = []
      state.sessionsMachineKey = machine.key
    }
    showSessions()
  }

  function showSessions() {
    leaveScreen()
    if (!state.active || !state.active.token) {
      showMachines()
      return
    }
    state.screen = 'sessions'
    data.lastScreen = 'sessions'
    saveData()
    if (state.sessionsMachineKey !== state.active.key) {
      state.sessions = []
      state.sessionsMachineKey = state.active.key
    }
    root.replaceChildren(renderSessionsScreen())
    renderSessionsList()
    void loadSessions({ initial: true })
  }

  function renderSessionsScreen() {
    const machine = state.active
    const top = topbar({
      title: 'DSH-AT',
      subtitle: machineName(machine),
      left: brandMark(),
      right: [
        dshLink(),
        iconButton('remote', t('Open the full DSH web page'), () => void openFullDsh()),
        iconButton('computers', t('Switch computer'), showMachines),
        ...(ADMIN_ENABLED ? [iconButton('gear', t('Computer setup'), showAdmin)] : []),
        langButton(),
        iconButton('refresh', t('Refresh sessions'), () => void loadSessions({ manual: true })),
      ].filter(Boolean),
    })
    const newChat = h('button', { class: 'btn btn-primary', type: 'button', id: 'new-session', onClick: () => void createSession() },
      svgIcon('plus'), h('span', { text: t('New conversation') }),
    )
    return h('div', { class: 'screen' },
      top,
      h('main', { class: 'content narrow' },
        h('div', { class: 'new-chat-card' }, newChat),
        h('div', { id: 'sessions-error' }),
        h('div', { id: 'sessions-list' }),
      ),
    )
  }

  function renderSessionsList() {
    const container = document.getElementById('sessions-list')
    if (!container) return
    const errorContainer = document.getElementById('sessions-error')
    if (errorContainer) {
      clearNode(errorContainer)
      if (state.sessionsError) {
        errorContainer.appendChild(errorBanner(state.sessionsError, () => void loadSessions({ manual: true })))
      }
    }
    clearNode(container)
    if (state.sessionsLoading && state.sessions.length === 0) {
      container.appendChild(h('div', { class: 'empty-state' },
        h('span', { class: 'spinner' }),
        h('strong', { text: t('Loading conversations') }),
        h('p', { text: t('Reading sessions from this computer.') }),
      ))
      return
    }
    if (!state.sessions.length) {
      container.appendChild(emptyState('conversation', t('No conversations yet'), t('Start a new conversation, or pick an existing session from the computer after it appears here.')))
      return
    }
    container.appendChild(h('div', { class: 'section-title' }, t('Conversations · {count}', { count: state.sessions.length })))
    const list = h('div', { class: 'list' })
    for (const session of state.sessions) {
      list.appendChild(h('button', { class: 'session', type: 'button', onClick: () => openChat(state.active, session.id) },
        h('div', { class: 'session-main' },
          h('div', { class: 'session-title' },
            session.running ? h('span', { class: 'dot green', 'aria-label': t('running') }) : null,
            h('span', { class: 'session-title-text', text: session.title || (session.blank ? t('New conversation') : t('Conversation')) }),
          ),
          h('div', { class: 'session-meta', text: session.cwd ? basename(session.cwd) : t('No project folder') }),
        ),
        h('div', { class: 'session-time', text: formatTime(session.updatedAt) }),
        h('div', { class: 'session-chevron' }, svgIcon('chevronRight')),
      ))
    }
    container.appendChild(list)
  }

  function scheduleSessionsPoll(delay) {
    clearActiveTimer()
    if (state.screen !== 'sessions') return
    activeTimer = setTimeout(() => { void loadSessions() }, delay)
  }

  async function loadSessions({ initial = false, manual = false } = {}) {
    if (state.screen !== 'sessions' || !state.active?.token) return
    if (initial || state.sessions.length === 0) state.sessionsLoading = true
    if (initial) renderSessionsList()
    const machine = state.active
    if (manual) {
      const refreshButton = document.querySelector('.topbar-right .icon-btn:last-child')
      refreshButton?.classList.add('spinning')
    }
    try {
      const payload = await apiRequest(machine, '/sessions', { timeoutMs: 25_000 })
      if (state.screen !== 'sessions' || state.active?.key !== machine.key) return
      state.sessions = Array.isArray(payload.items) ? payload.items : []
      state.sessionsError = ''
      state.sessionsLoading = false
      renderSessionsList()
    } catch (error) {
      if (state.screen !== 'sessions' || state.active?.key !== machine.key) return
      state.sessionsLoading = false
      if (error instanceof ApiError && error.status === 401) {
        handleAuthLost(error)
        return
      }
      state.sessionsError = messageOf(error)
      renderSessionsList()
    } finally {
      if (manual) document.querySelector('.topbar-right .icon-btn:last-child')?.classList.remove('spinning')
    }
    if (state.screen === 'sessions') {
      scheduleSessionsPoll(document.hidden ? 8000 : 5000)
    }
  }

  function handleAuthLost(error) {
    clearActiveTimer()
    clearAdminTimers()
    makeToast(error?.message || t('Pair this browser again.'), 'error')
    showMachines()
  }

  async function createSession() {
    if (!state.active?.token) return
    const button = document.getElementById('new-session')
    if (button) {
      button.disabled = true
      button.replaceChildren(h('span', { class: 'spinner small' }), h('span', { text: ` ${t('Creating…')}` }))
    }
    try {
      const payload = await apiRequest(state.active, '/session', { method: 'POST', body: {} })
      if (state.screen === 'sessions' && state.active) {
        await loadSessions({ manual: false })
      }
      if (payload.sessionId) openChat(state.active, payload.sessionId)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleAuthLost(error)
      } else {
        makeToast(messageOf(error), 'error')
      }
    } finally {
      if (button) {
        button.disabled = false
        button.replaceChildren(svgIcon('plus'), h('span', { text: t('New conversation') }))
      }
    }
  }

  /**
   * Hand off to DSH's own remote-connection login. The ticket is issued by
   * the Host's owner connection and is single-use, so the H5 never invents
   * or stores a second owner credential.
   */
  async function openFullDsh() {
    if (!state.active?.token) return
    const popup = window.open('about:blank', '_blank')
    try {
      const payload = await apiRequest(state.active, '/remote-ticket', { method: 'POST', body: {} })
      const url = payload?.ticket?.url
      if (typeof url !== 'string' || !url) throw new Error(t('DSH did not return a remote login link'))
      if (popup) popup.location.href = url
      else location.href = url
    } catch (error) {
      try { popup?.close() } catch { /* ignore */ }
      makeToast(messageOf(error), 'error')
    }
  }

  // ── Chat ─────────────────────────────────────────────────────────────────

  function openChat(machine, sessionId) {
    if (!machine || !machine.token) {
      if (machine) openPairDialog(machine)
      return
    }
    leaveScreen()
    setActive(machine)
    state.screen = 'chat'
    state.currentSessionId = sessionId
    state.chatTitle = state.sessions.find(item => item.id === sessionId)?.title || ''
    state.entries = []
    state.running = false
    state.pendingInput = []
    state.chatLoading = true
    state.chatError = ''
    state.chatCursor = -1
    state.chatHasMore = false
    state.chatSignature = ''
    state.forceScroll = true
    state.sending = false
    data.lastScreen = 'chat'
    data.lastSession[machine.key] = sessionId
    saveData()
    root.replaceChildren(renderChatScreen())
    updateChatHeader()
    renderMessages({ initial: true })
    if (!state.chatTitle) {
      const machineRef = machine
      const sessionRef = sessionId
      void apiRequest(machineRef, '/sessions', { timeoutMs: 25_000 })
        .then(payload => {
          if (state.screen !== 'chat' || state.currentSessionId !== sessionRef || state.active?.key !== machineRef.key) return
          if (Array.isArray(payload.items)) {
            state.sessions = payload.items
            state.sessionsMachineKey = machineRef.key
            const found = payload.items.find(item => item.id === sessionRef)
            if (found?.title && found.title !== state.chatTitle) {
              state.chatTitle = found.title
              updateChatHeader()
            }
          }
        })
        .catch(() => {})
    }
    scheduleChatPoll(0)
  }

  function renderChatScreen() {
    const machine = state.active
    const top = h('header', { class: 'topbar chat-topbar' },
      h('div', { class: 'topbar-left' },
        iconButton('back', t('Back to conversations'), () => { showSessions() }),
        h('div', { class: 'topbar-title' },
          h('strong', { id: 'chat-title', text: state.chatTitle || t('Conversation') }),
          h('small', { id: 'chat-subtitle', text: machineName(machine) }),
        ),
      ),
      h('div', { class: 'topbar-right' },
        dshLink(),
        langButton(),
        h('button', {
          class: 'icon-btn filled danger',
          type: 'button',
          id: 'chat-stop',
          'aria-label': t('Stop the current turn'),
          title: t('Stop'),
          hidden: true,
          onClick: () => void cancelTurn(),
        }, svgIcon('stop')),
      ),
    )

    const body = h('div', { class: 'chat-body', id: 'chat-body' },
      h('div', { class: 'error-banner', id: 'chat-error', role: 'alert', hidden: true }),
      h('div', { class: 'messages', id: 'messages' }),
    )
    body.addEventListener('scroll', updateJumpButton, { passive: true })

    const jump = h('button', {
      class: 'jump-latest',
      type: 'button',
      id: 'jump-latest',
      hidden: true,
      onClick: () => {
        scrollToBottom(true)
        updateJumpButton()
      },
    }, svgIcon('arrowDown'), ' ', t('Latest'))

    const input = h('textarea', {
      class: 'textarea',
      id: 'chat-input',
      rows: '1',
      placeholder: t('Message this session…'),
      'aria-label': t('Message this session'),
      autocomplete: 'off',
    })
    const send = h('button', {
      class: 'composer-send',
      type: 'submit',
      id: 'chat-send',
      'aria-label': t('Send message'),
      title: t('Send'),
      disabled: true,
    }, svgIcon('send'))

    const form = h('form', {
      class: 'composer',
      id: 'chat-form',
      onSubmit: event => {
        event.preventDefault()
        void sendMessage()
      },
    }, input, send)
    form.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault()
        if (!send.disabled) form.requestSubmit()
      }
    })
    input.addEventListener('input', () => {
      autosize(input)
      updateSendButton()
    })

    const composerWrap = h('div', { class: 'composer-wrap' },
      form,
      h('div', { class: 'composer-hint', id: 'chat-hint', text: t('Enter to send · Shift+Enter for a new line') }),
    )

    return h('div', { class: 'screen chat-screen' }, top, body, jump, composerWrap)
  }

  function autosize(textarea) {
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(180, Math.max(38, textarea.scrollHeight))}px`
  }

  function updateSendButton() {
    const button = document.getElementById('chat-send')
    const input = document.getElementById('chat-input')
    if (!button || !input) return
    button.disabled = state.sending || !String(input.value || '').trim()
    button.replaceChildren(state.sending
      ? h('span', { class: 'spinner small' })
      : svgIcon('send'))
  }

  function updateChatHeader() {
    const title = document.getElementById('chat-title')
    const subtitle = document.getElementById('chat-subtitle')
    const stop = document.getElementById('chat-stop')
    const hint = document.getElementById('chat-hint')
    const input = document.getElementById('chat-input')
    if (title) title.textContent = state.chatTitle || t('Conversation')
    let status = machineName(state.active)
    if (state.running) status += ` · ${t('Running')}`
    if (state.pendingInput.includes('approval')) status += ` · ${t('Approval needed')}`
    else if (state.pendingInput.includes('question')) status += ` · ${t('Question pending')}`
    if (subtitle) subtitle.textContent = status
    if (stop) stop.hidden = !state.running
    if (input) input.placeholder = state.running ? t('Message while running (queued)…') : t('Message this session…')
    if (hint) hint.textContent = state.running ? t('Messages sent while a turn is running are queued.') : t('Enter to send · Shift+Enter for a new line')
    updateSendButton()
  }

  function runningLabel() {
    if (state.pendingInput.includes('approval')) return t('Waiting for approval on the computer')
    if (state.pendingInput.includes('question')) return t('Waiting for a question to be answered')
    return t('Working…')
  }

  function appendRichText(parent, text, depth = 0) {
    if (depth > 6) {
      parent.appendChild(document.createTextNode(text))
      return
    }
    const pattern = /\*\*([\s\S]+?)\*\*|`([^`\n]+)`|\[([^\]]+)\]\(([^)]+)\)/g
    let lastIndex = 0
    let match
    while ((match = pattern.exec(text))) {
      if (match.index > lastIndex) parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)))
      if (match[1] !== undefined) {
        parent.appendChild(h('strong', null, ...richNodes(match[1], depth + 1)))
      } else if (match[2] !== undefined) {
        parent.appendChild(h('code', { class: 'inline-code', text: match[2] }))
      } else if (match[3] !== undefined) {
        const label = match[3]
        const url = String(match[4] || '').trim().replace(/^<|>$/g, '')
        if (/^(?:https?:\/\/|mailto:)/i.test(url)) {
          parent.appendChild(h('a', {
            href: url,
            target: '_blank',
            rel: 'noopener noreferrer',
          }, ...richNodes(label, depth + 1)))
        } else {
          parent.appendChild(document.createTextNode(label))
        }
      }
      lastIndex = pattern.lastIndex
    }
    if (lastIndex < text.length) parent.appendChild(document.createTextNode(text.slice(lastIndex)))
  }

  function richNodes(text, depth) {
    const holder = document.createDocumentFragment()
    appendRichText(holder, text, depth)
    return [...holder.childNodes]
  }

  function renderText(text) {
    const wrapper = h('div', { class: 'message-text' })
    const pattern = /```([^\n`]*)\n?([\s\S]*?)```/g
    let lastIndex = 0
    let match
    while ((match = pattern.exec(text))) {
      if (match.index > lastIndex) appendRichText(wrapper, text.slice(lastIndex, match.index))
      wrapper.appendChild(h('pre', { class: 'code-block' }, h('code', { text: match[2].replace(/\n$/, '') })))
      lastIndex = pattern.lastIndex
    }
    if (lastIndex < text.length) appendRichText(wrapper, text.slice(lastIndex))
    if (!wrapper.childNodes.length) wrapper.textContent = text
    return wrapper
  }

  function messageNode(entry, results) {
    if (entry.type === 'user') {
      const bubble = h('div', { class: 'bubble' }, renderText(entry.text))
      if (entry.truncated) bubble.appendChild(h('div', { class: 'truncated-note', text: t('Message shortened in this view.') }))
      return h('div', { class: 'message user', 'aria-label': t('You') },
        bubble,
      )
    }

    if (entry.type === 'assistant') {
      const bubble = h('div', { class: 'bubble' })
      if (entry.reasoning) {
        const details = h('details', { class: 'reasoning' },
          h('summary', { text: t('Thinking') }),
          h('pre', { text: entry.reasoning }),
        )
        if (entry.reasoningTruncated) details.appendChild(h('div', { class: 'truncated-note', text: t('Reasoning shortened.') }))
        bubble.appendChild(details)
      }
      if (entry.text) bubble.appendChild(renderText(entry.text))
      if (entry.truncated) bubble.appendChild(h('div', { class: 'truncated-note', text: t('Reply shortened in this view.') }))
      return h('div', { class: 'message assistant', 'aria-label': t('Assistant') },
        bubble,
      )
    }

    if (entry.type === 'tool') {
      const result = entry.callId ? results.get(entry.callId) : null
      const failed = result?.isError === true
      const status = h('span', { class: `tool-status ${failed ? 'error' : ''}`.trim() })
      if (result) {
        status.classList.add('done')
        status.appendChild(svgIcon(failed ? 'x' : 'check'))
      } else if (state.running) {
        status.appendChild(h('span', { class: 'spinner small' }))
      } else {
        status.appendChild(h('span', { class: 'dot' }))
      }
      const content = h('div', { style: { flex: '1', minWidth: '0' } },
        h('div', null,
          h('span', { class: 'tool-name', text: entry.name }),
          entry.summary ? h('span', { class: 'tool-summary', text: entry.summary }) : null,
        ),
      )
      if (failed && result.preview) {
        content.appendChild(h('div', { class: 'tool-error', text: result.preview }))
      }
      return h('div', { class: `tool-row ${failed ? 'error' : ''}`.trim() }, status, content)
    }

    if (entry.type === 'notice') {
      return h('div', { class: `notice ${entry.tone || ''}`.trim(), text: entry.text })
    }

    return null
  }

  function updateJumpButton() {
    const body = document.getElementById('chat-body')
    const jump = document.getElementById('jump-latest')
    if (!body || !jump) return
    const away = body.scrollHeight - body.scrollTop - body.clientHeight > 180
    jump.hidden = !away
  }

  function scrollToBottom(force = false) {
    const body = document.getElementById('chat-body')
    if (!body) return
    body.scrollTop = body.scrollHeight
    if (force) updateJumpButton()
  }

  function renderChatError() {
    const node = document.getElementById('chat-error')
    if (!node) return
    if (!state.chatError) {
      node.hidden = true
      clearNode(node)
      return
    }
    node.hidden = false
    clearNode(node)
    node.appendChild(h('span', { text: state.chatError }))
    node.appendChild(h('button', { type: 'button', onClick: () => { state.chatError = ''; renderChatError(); void pollChat() } }, t('Retry')))
  }

  function renderMessages({ initial = false } = {}) {
    const body = document.getElementById('chat-body')
    const container = document.getElementById('messages')
    if (!body || !container) return
    const previousTop = body.scrollTop
    const nearBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 140
    const results = new Map()
    for (const entry of state.entries) {
      if (entry.type === 'tool-result' && entry.callId) results.set(entry.callId, entry)
    }

    const fragment = document.createDocumentFragment()
    if (state.chatLoading && state.entries.length === 0) {
      fragment.appendChild(h('div', { class: 'empty-state' },
        h('span', { class: 'spinner' }),
        h('strong', { text: t('Loading conversation') }),
        h('p', { text: t('Reading the session history from this computer.') }),
      ))
    } else if (state.entries.length === 0) {
      fragment.appendChild(emptyState('conversation', t('No messages yet'), t('Send a message below to start this conversation.')))
    } else {
      for (const entry of state.entries) {
        if (entry.type === 'title' || entry.type === 'tool-result') continue
        const node = messageNode(entry, results)
        if (node) fragment.appendChild(node)
      }
    }

    if (state.running) {
      fragment.appendChild(h('div', { class: 'typing' },
        h('span', { class: 'dots' }, h('i'), h('i'), h('i')),
        h('span', { text: runningLabel() }),
      ))
    }
    container.replaceChildren(fragment)
    if (state.forceScroll || initial || nearBottom) {
      state.forceScroll = false
      scrollToBottom(false)
    } else {
      body.scrollTop = previousTop
    }
    updateJumpButton()
  }

  function scheduleChatPoll(delay) {
    clearActiveTimer()
    if (state.screen !== 'chat') return
    activeTimer = setTimeout(() => { void pollChat() }, delay)
  }

  async function pollChat() {
    if (state.screen !== 'chat' || chatPolling) return
    if (!state.active?.token || !state.currentSessionId) return
    if (document.hidden) {
      scheduleChatPoll(5000)
      return
    }
    chatPolling = true
    const machine = state.active
    const sessionId = state.currentSessionId
    try {
      const payload = await apiRequest(machine, `/session/events?sessionId=${encodeURIComponent(sessionId)}&maxMessages=120`, { timeoutMs: 25_000 })
      if (state.screen !== 'chat' || state.currentSessionId !== sessionId || state.active?.key !== machine.key) return
      const lastSeq = payload.entries?.length ? payload.entries[payload.entries.length - 1].seq : -1
      const signature = [
        payload.cursor,
        payload.entries?.length || 0,
        lastSeq,
        payload.state?.running ? 1 : 0,
        (payload.state?.pendingInput || []).join(','),
        payload.title || '',
        payload.truncated ? 1 : 0,
      ].join(':')
      const changed = signature !== state.chatSignature
      state.chatLoading = false
      state.chatError = ''
      state.chatCursor = payload.cursor
      state.chatHasMore = payload.hasMore === true
      state.running = payload.state?.running === true
      state.pendingInput = Array.isArray(payload.state?.pendingInput) ? payload.state.pendingInput : []
      if (payload.title && payload.title !== state.chatTitle) {
        state.chatTitle = payload.title
        const known = state.sessions.find(item => item.id === sessionId)
        if (known) known.title = payload.title
      }
      if (changed) {
        state.chatSignature = signature
        state.entries = Array.isArray(payload.entries) ? payload.entries : []
        updateChatHeader()
        renderChatError()
        renderMessages()
      } else {
        updateChatHeader()
        renderChatError()
      }
    } catch (error) {
      if (state.screen !== 'chat' || state.currentSessionId !== sessionId) return
      state.chatLoading = false
      if (error instanceof ApiError && error.status === 401) {
        chatPolling = false
        handleAuthLost(error)
        return
      }
      state.chatError = messageOf(error)
      renderChatError()
      renderMessages()
    } finally {
      chatPolling = false
      if (state.screen === 'chat') {
        scheduleChatPoll(document.hidden ? 5000 : (state.running ? 1200 : 3000))
      }
    }
  }

  async function sendMessage() {
    if (state.sending || !state.active?.token || !state.currentSessionId) return
    const input = document.getElementById('chat-input')
    const text = String(input?.value || '').trim()
    if (!text) return
    state.sending = true
    updateSendButton()
    try {
      await apiRequest(state.active, '/session/prompt', {
        method: 'POST',
        body: {
          sessionId: state.currentSessionId,
          text,
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      })
      if (input) {
        input.value = ''
        autosize(input)
      }
      state.running = true
      updateChatHeader()
      clearActiveTimer()
      scheduleChatPoll(200)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleAuthLost(error)
      } else {
        makeToast(messageOf(error), 'error')
      }
    } finally {
      state.sending = false
      updateSendButton()
    }
  }

  async function cancelTurn() {
    if (!state.active?.token || !state.currentSessionId) return
    try {
      await apiRequest(state.active, '/session/cancel', {
        method: 'POST',
        body: { sessionId: state.currentSessionId },
      })
      makeToast(t('Stopping the current turn…'))
      clearActiveTimer()
      scheduleChatPoll(300)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) handleAuthLost(error)
      else makeToast(messageOf(error), 'error')
    }
  }

  // ── Admin ────────────────────────────────────────────────────────────────

  function showAdmin() {
    leaveScreen()
    state.screen = 'admin'
    root.replaceChildren(h('div', { class: 'screen' },
      h('header', { class: 'topbar' },
        h('div', { class: 'topbar-left' }, brandMark(),
          h('div', { class: 'topbar-title' },
            h('strong', { text: t('Computer setup') }),
            h('small', { text: t('Local admin') }),
          ),
        ),
        h('div', { class: 'topbar-right' },
          ...(EMBED ? [] : [
            backToDshButton(),
            h('button', { class: 'btn btn-small', type: 'button', onClick: () => { location.href = openH5Href() } }, t('Open H5')),
          ]),
          langButton(),
        ),
      ),
      h('main', { class: 'content narrow' },
        h('div', { id: 'admin-root' },
          h('div', { class: 'empty-state' },
            h('span', { class: 'spinner' }),
            h('strong', { text: t('Reading this computer') }),
          ),
        ),
      ),
    ))
    void loadAdmin()
  }

  function adminHeader() {
    return h('header', { class: 'topbar' },
      h('div', { class: 'topbar-left' }, brandMark(),
        h('div', { class: 'topbar-title' },
          h('strong', { text: t('Computer setup') }),
          h('small', { text: t('Local admin') }),
        ),
      ),
      h('div', { class: 'topbar-right' },
        ...(EMBED ? [] : [
          backToDshButton(),
          h('button', { class: 'btn btn-small', type: 'button', onClick: () => { location.href = openH5Href() } }, t('Open H5')),
        ]),
        langButton(),
        iconButton('refresh', t('Refresh setup'), () => void loadAdmin()),
      ),
    )
  }

  async function loadAdmin() {
    try {
      const payload = await adminRequest('state')
      if (state.screen !== 'admin') return
      state.admin = payload
      state.adminError = ''
      root.replaceChildren(renderAdminScreen())
      startAdminCountdown()
    } catch (error) {
      if (state.screen !== 'admin') return
      state.admin = null
      state.adminError = messageOf(error)
      root.replaceChildren(renderAdminError())
    }
  }

  function renderAdminError() {
    const forbidden = String(state.adminError).toLowerCase().includes('only on this computer')
    return h('div', { class: 'screen' },
      adminHeader(),
      h('main', { class: 'content narrow' },
        h('div', { class: 'card' },
          h('h2', { class: 'card-title', text: forbidden ? t('Open this page on the computer itself') : t('Could not read the setup state') }),
          h('p', { class: 'muted small', text: forbidden
            ? t('For safety, the pairing code and hub secret are only available on the computer where DeepSeek Harness is running. Open http://127.0.0.1:<port>/admin in a browser on that computer.')
            : state.adminError,
          }),
          h('div', { class: 'form-actions' },
            h('button', { class: 'btn', type: 'button', onClick: () => void loadAdmin() }, t('Retry')),
            h('button', { class: 'btn btn-primary', type: 'button', onClick: () => { location.href = openH5Href() } }, t('Open H5')),
          ),
        ),
      ),
    )
  }

  function quickLinkLabel(link) {
    switch (link.kind) {
      case 'public': return t('Public address')
      case 'hub': return link.connected ? t('Hub') : t('Hub (offline)')
      case 'lan': return t('Local network')
      case 'local': return t('On this computer')
      default: return t('H5 address')
    }
  }

  function renderQuickCard(info) {
    const quick = info.quickAccess || {}
    const links = Array.isArray(quick.links) ? quick.links : []
    const tiles = links
      .filter(link => link && link.qrDataUrl)
      .map(link => h('div', { class: 'qr-tile' },
        link.recommended ? h('span', { class: 'badge success', text: t('Recommended') }) : null,
        h('img', {
          class: 'qr-image',
          src: link.qrDataUrl,
          alt: t('QR code for {label}', { label: quickLinkLabel(link) }),
          width: 220,
          height: 220,
        }),
        h('strong', { class: 'qr-label', text: quickLinkLabel(link) }),
        link.baseUrl ? h('code', { class: 'qr-url', text: link.baseUrl }) : null,
        link.kind === 'hub' && link.connected === false
          ? h('div', { class: 'form-error', text: t('The hub is not connected right now.') })
          : null,
      ))
    return h('div', { class: 'card' },
      h('h2', { class: 'card-title', text: t('Scan to open H5') }),
      h('p', { class: 'muted small', text: t('Scan with the phone camera. The QR includes a one-time pairing code, so the H5 opens already paired. It expires with the pairing code.') }),
      tiles.length
        ? h('div', { class: 'qr-grid' }, ...tiles)
        : h('p', { class: 'faint small', text: t('No H5 address is available yet.') }),
      h('p', { class: 'kbd-note', text: t('Pairing code {code} · expires in {time} · refresh after a successful scan for a fresh code.', {
        code: info.pairing.code,
        time: formatRemaining(info.pairing.expiresAt),
      }) }),
    )
  }

  function renderPublicUrlCard(info) {
    const current = info.publicUrl || ''
    return h('div', { class: 'card' },
      h('h2', { class: 'card-title', text: t('Public H5 address') }),
      h('p', { class: 'muted small', text: t('Put the HTTPS base address of a reverse proxy or tunnel that forwards to this H5 server. The QR above switches to this address. Leave it blank to use a Hub or local addresses.') }),
      h('form', {
        class: 'add-host',
        onSubmit: async event => {
          event.preventDefault()
          const form = event.currentTarget
          const input = form.querySelector('input[name="publicUrl"]')
          const errorNode = form.querySelector('.form-error')
          errorNode.textContent = ''
          try {
            const result = await adminRequest('public-url', {
              method: 'POST',
              body: { url: input.value.trim() },
            })
            state.admin = result
            makeToast(result.publicUrl ? t('Public H5 address saved') : t('Public H5 address cleared'))
            rerenderAdmin()
          } catch (error) {
            errorNode.textContent = messageOf(error)
          }
        },
      },
        h('div', { class: 'field' },
          h('input', {
            class: 'input',
            name: 'publicUrl',
            type: 'url',
            inputmode: 'url',
            autocomplete: 'off',
            spellcheck: 'false',
            placeholder: 'https://h5.example.com',
            value: current,
            'aria-label': t('Public H5 address'),
          }),
        ),
        h('button', { class: 'btn btn-primary', type: 'submit' }, t('Save')),
        h('div', { class: 'form-error' }),
      ),
      h('p', { class: 'faint small', style: { marginTop: '8px' }, text: t('This plugin does not create the tunnel, DNS record, or TLS certificate. Submit an empty field to clear the address.') }),
    )
  }

  function renderRemoteCard(info) {
    const remote = info.remote || {}
    const available = remote.available === true
    const ticket = state.remoteTicket && state.remoteTicket.expiresAt > Date.now() ? state.remoteTicket : null
    const parts = []

    if (available) {
      parts.push(h('p', { class: 'muted small', text: t('Uses DSH’s own remote-connection login. Generate a one-use QR to sign another browser into the complete DSH web UI. The normal DSH remote connection remains the authority for access.') }))
      if (ticket) {
        parts.push(h('div', { class: 'remote-ticket' },
          h('img', { class: 'qr-image', src: ticket.qrDataUrl, alt: t('DSH remote login QR'), width: 220, height: 220 }),
          h('div', { class: 'pair-expiry', id: 'remote-expiry', text: t('Expires in {time}', { time: formatRemaining(ticket.expiresAt) }) }),
          h('div', { class: 'form-actions' },
            h('button', { class: 'btn btn-small', type: 'button', onClick: () => void copyText(ticket.url, t('DSH login link')) }, t('Copy login link')),
            h('button', { class: 'btn btn-small', type: 'button', disabled: state.remoteLoading, onClick: () => void createRemoteQr() }, state.remoteLoading ? t('Creating…') : t('New QR')),
          ),
        ))
      } else {
        parts.push(h('div', { class: 'form-actions' },
          h('button', {
            class: 'btn btn-primary',
            type: 'button',
            disabled: state.remoteLoading,
            onClick: () => void createRemoteQr(),
          }, state.remoteLoading ? t('Creating…') : t('Create DSH login QR')),
        ))
      }
      parts.push(h('p', { class: 'faint small', text: t('The QR is single-use and expires after two minutes. Only use it on a device you trust.') }))
    } else {
      parts.push(h('p', { class: 'muted small', text: t('DSH remote browser access is not reachable from another device yet. Configure the DSH Web public URL behind HTTPS and a trusted host first. This plugin keeps that connection untouched; it does not replace DSH’s own remote-access setup.') }))
      parts.push(h('p', { class: 'faint small', text: t('Status: {status}', { status: remote.availability || 'unavailable' }) + (remote.reason ? ` · ${remote.reason}` : '') }))
    }

    if (remote.dshWebUrl) {
      parts.push(h('div', { class: 'form-actions', style: { marginTop: '10px' } },
        h('a', {
          class: 'btn btn-small',
          href: remote.dshWebUrl,
          target: '_blank',
          rel: 'noreferrer',
        }, t('Open full DSH on this computer')),
      ))
    }
    if (state.remoteError) {
      parts.push(h('div', { class: 'form-error', role: 'alert', style: { marginTop: '8px' }, text: state.remoteError }))
    }

    return h('div', { class: 'card' },
      h('h2', { class: 'card-title', text: t('DSH full web remote access') }),
      ...parts,
    )
  }

  function renderAdminScreen() {
    const info = state.admin
    if (!info) return renderAdminError()
    const urls = info.urls || {}
    const urlsList = [
      [t('On this computer'), urls.localUrl],
      [t('Admin'), urls.adminUrl],
      ...(urls.lanUrls || []).map(url => [t('Local network'), url]),
    ].filter(([, value]) => value)

    const deviceRows = (info.devices || []).map(device => h('div', { class: 'device-row' },
      h('div', { class: 'device-main' },
        h('div', { class: 'device-name', text: device.name }),
        h('div', { class: 'device-meta', text: [
          t('Paired {time}', { time: formatDateTime(device.createdAt) }),
          ...(device.lastUsedAt ? [t('Last seen {time}', { time: formatDateTime(device.lastUsedAt) })] : []),
          t('Expires {time}', { time: formatDateTime(device.expiresAt) }),
        ].join(' · ') }),
      ),
      h('button', {
        class: 'btn btn-danger btn-small',
        type: 'button',
        onClick: () => void revokeDevice(device),
      }, t('Revoke')),
    ))

    const pairCard = h('div', { class: 'card pair-card' },
      h('h2', { class: 'card-title', text: t('Pair an H5 browser') }),
      h('p', { class: 'muted small', text: t('Scan a QR below, or open H5 on this computer and enter this code.') }),
      h('div', { class: 'pair-code', id: 'pair-code', text: info.pairing.code }),
      h('div', { class: 'pair-expiry', id: 'pair-expiry', text: t('Expires in {time}', { time: formatRemaining(info.pairing.expiresAt) }) }),
      h('div', { class: 'form-actions', style: { justifyContent: 'center' } },
        h('button', { class: 'btn btn-small', type: 'button', onClick: () => void rotatePairing() }, t('New code')),
      ),
    )

    const addressCard = h('div', { class: 'card' },
      h('h2', { class: 'card-title', text: t('Where to open H5') }),
      h('p', { class: 'muted small', text: t('Use a local-network address from a phone on the same Wi-Fi. For access from anywhere, connect this computer to a hub and open the hub address instead.') }),
      h('div', { class: 'url-list' },
        ...urlsList.map(([label, url]) => h('div', { class: 'url-item' },
          h('code', { title: url, text: url }),
          h('button', { class: 'copy-btn', type: 'button', onClick: () => void copyText(url, label) }, t('Copy')),
        )),
      ),
      h('p', { class: 'kbd-note', text: t('Bind: {bind} · Port: {port} · Admin is restricted to this computer.', {
        bind: urls.bind || '0.0.0.0',
        port: urls.port || '—',
      }) }),
    )

    const devicesCard = h('div', { class: 'card' },
      h('h2', { class: 'card-title', text: info.devices?.length ? t('Paired browsers · {count}', { count: info.devices.length }) : t('Paired browsers') }),
      h('p', { class: 'muted small', text: t('A paired browser can read sessions, send prompts and stop runs on this computer. Revoke any browser you no longer trust.') }),
      deviceRows.length ? h('div', { class: 'device-list' }, ...deviceRows) : h('p', { class: 'faint small', style: { marginTop: '10px' }, text: t('No browser is paired yet.') }),
    )

    const hub = info.hub || {}
    const hubStatus = hub.connected
      ? h('span', { class: 'badge success' }, h('span', { class: 'dot green' }), t('Connected'))
      : hub.configured
        ? h('span', { class: 'badge warn' }, h('span', { class: 'dot red' }), hub.connecting ? t('Connecting…') : t('Not connected'))
        : h('span', { class: 'badge' }, t('Not configured'))

    const hubCard = h('div', { class: 'card' },
      h('h2', { class: 'card-title', text: t('Multi-machine hub') }),
      h('p', { class: 'muted small', text: t('A hub lets one H5 address list and reach several computers. This computer connects outward, so it needs no public IP.') }),
      h('div', { class: 'hub-status-card', style: { marginTop: '12px' } },
        h('div', { class: 'hub-status-main' },
          h('div', { class: 'hub-status-title' }, t('Connection'), ' ', hubStatus),
          hub.url ? h('div', { class: 'hub-status-url', text: hub.url }) : h('div', { class: 'hub-status-url', text: t('No hub set') }),
          hub.lastError ? h('div', { class: 'form-error', style: { marginTop: '4px' }, text: hub.lastError }) : null,
        ),
      ),
      h('form', {
        style: { marginTop: '14px' },
        onSubmit: async event => {
          event.preventDefault()
          const form = event.currentTarget
          const urlInput = form.querySelector('input[name="hubUrl"]')
          const secretInput = form.querySelector('input[name="hubSecret"]')
          const errorNode = form.querySelector('.form-error')
          errorNode.textContent = ''
          try {
            const result = await adminRequest('hub', {
              method: 'POST',
              body: { url: urlInput.value.trim(), secret: secretInput.value.trim() },
            })
            state.admin = result
            makeToast(t('Hub settings saved'))
            if (state.screen === 'admin') {
              root.replaceChildren(renderAdminScreen())
              startAdminCountdown()
            }
            if (result.hub?.configured && !result.hub?.connected) {
              setTimeout(() => {
                if (state.screen === 'admin') void loadAdmin()
              }, 1800)
            }
          } catch (error) {
            errorNode.textContent = messageOf(error)
          }
        },
      },
        h('div', { class: 'form-row' },
          h('label', { for: 'hub-url', text: t('Hub URL') }),
          h('input', { class: 'input', id: 'hub-url', name: 'hubUrl', type: 'url', placeholder: 'https://hub.example.com', autocomplete: 'off', spellcheck: 'false', value: hub.url || '' }),
        ),
        h('div', { class: 'form-row' },
          h('label', { for: 'hub-secret', text: t('Hub registration secret') }),
          h('input', { class: 'input', id: 'hub-secret', name: 'hubSecret', type: 'password', autocomplete: 'new-password', placeholder: hub.secretSet ? t('Saved — leave blank to keep') : t('Same value as the hub server') }),
        ),
        h('div', { class: 'form-error' }),
        h('div', { class: 'form-actions' },
          hub.configured ? h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => void disconnectHub() }, t('Disconnect')) : null,
          h('button', { class: 'btn btn-primary', type: 'submit' }, t('Save and connect')),
        ),
      ),
    )

    const nameCard = h('div', { class: 'card' },
      h('h2', { class: 'card-title', text: t('Computer name') }),
      h('p', { class: 'muted small', text: t('This appears in the H5 and on the hub.') }),
      h('form', {
        class: 'add-host',
        onSubmit: async event => {
          event.preventDefault()
          const input = event.currentTarget.querySelector('input[name="hostName"]')
          try {
            const result = await adminRequest('name', { method: 'POST', body: { name: input.value.trim() } })
            state.admin = result
            makeToast(t('Computer name saved'))
            if (state.screen === 'admin') {
              root.replaceChildren(renderAdminScreen())
              startAdminCountdown()
            }
          } catch (error) {
            makeToast(messageOf(error), 'error')
          }
        },
      },
        h('div', { class: 'field' },
          h('input', { class: 'input', name: 'hostName', type: 'text', maxlength: '80', value: info.host.name, 'aria-label': t('Computer name') }),
        ),
        h('button', { class: 'btn', type: 'submit' }, t('Save')),
      ),
    )

    return h('div', { class: 'screen' },
      adminHeader(),
      h('main', { class: 'content narrow' },
        h('div', { class: 'admin-section', style: { marginTop: '0' } },
          h('p', { class: 'muted small', text: t('The admin data on this page belongs to {name} ({id}) and can only be read on this computer.', {
            name: info.host.name,
            id: info.host.instanceId,
          }) }),
        ),
        pairCard,
        renderQuickCard(info),
        renderPublicUrlCard(info),
        renderRemoteCard(info),
        addressCard,
        devicesCard,
        hubCard,
        nameCard,
      ),
    )
  }

  function rerenderAdmin() {
    if (state.screen !== 'admin') return
    root.replaceChildren(renderAdminScreen())
    startAdminCountdown()
  }

  function startAdminCountdown() {
    clearAdminTimers()
    const update = () => {
      const pairExpiry = document.getElementById('pair-expiry')
      if (pairExpiry && state.admin?.pairing) {
        const remaining = state.admin.pairing.expiresAt - Date.now()
        if (remaining <= 0) {
          pairExpiry.textContent = t('Pairing code expired — refreshing…')
          clearAdminTimers()
          void loadAdmin()
          return
        }
        pairExpiry.textContent = t('Expires in {time}', { time: formatRemaining(state.admin.pairing.expiresAt) })
      }
      const remoteExpiry = document.getElementById('remote-expiry')
      if (remoteExpiry && state.remoteTicket) {
        const remaining = state.remoteTicket.expiresAt - Date.now()
        if (remaining <= 0) {
          state.remoteTicket = null
          rerenderAdmin()
          return
        }
        remoteExpiry.textContent = t('Expires in {time}', { time: formatRemaining(state.remoteTicket.expiresAt) })
      }
    }
    update()
    adminCountdown = setInterval(() => {
      if (state.screen !== 'admin') {
        clearAdminTimers()
        return
      }
      update()
    }, 1000)
  }

  async function createRemoteQr() {
    if (state.screen !== 'admin') return
    state.remoteLoading = true
    state.remoteError = ''
    rerenderAdmin()
    try {
      const result = await adminRequest('remote/ticket', { method: 'POST', body: {} })
      state.remoteTicket = { ...result.ticket, qrDataUrl: result.qrDataUrl }
    } catch (error) {
      state.remoteTicket = null
      state.remoteError = messageOf(error)
    } finally {
      state.remoteLoading = false
      rerenderAdmin()
    }
  }

  async function rotatePairing() {
    try {
      const result = await adminRequest('pairing/rotate', { method: 'POST', body: {} })
      state.admin = result
      root.replaceChildren(renderAdminScreen())
      startAdminCountdown()
      makeToast(t('Pairing code replaced'))
    } catch (error) {
      makeToast(messageOf(error), 'error')
    }
  }

  async function revokeDevice(device) {
    if (!window.confirm(t('Revoke {name}? That browser will need to pair again.', { name: device.name }))) return
    try {
      const result = await adminRequest('devices/revoke', { method: 'POST', body: { id: device.id } })
      state.admin = result
      root.replaceChildren(renderAdminScreen())
      startAdminCountdown()
      makeToast(t('Browser revoked'))
    } catch (error) {
      makeToast(messageOf(error), 'error')
    }
  }

  async function disconnectHub() {
    if (!window.confirm(t('Disconnect this computer from its hub?'))) return
    try {
      const result = await adminRequest('hub', { method: 'POST', body: { url: '', secret: '' } })
      state.admin = result
      root.replaceChildren(renderAdminScreen())
      startAdminCountdown()
      makeToast(t('Hub disconnected'))
    } catch (error) {
      makeToast(messageOf(error), 'error')
    }
  }

  async function copyText(text, label) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        area.remove()
      }
      makeToast(t('{label} copied', { label }))
    } catch {
      makeToast(t('Could not copy automatically; long-press the address to copy.'), 'error')
    }
  }

  // ── Boot & routing ───────────────────────────────────────────────────────

  if (!(ADMIN_ENABLED && (location.pathname === '/admin' || location.pathname === '/admin/'))) {
    state.quickPair = takeQuickPair()
  }
  void boot()
})()
