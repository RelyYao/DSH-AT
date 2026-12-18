/**
 * URL helpers shared by the Host admin state and the H5 quick-access link.
 */

/**
 * Normalize an HTTP(S) base URL. A configured base address is deliberately
 * path-prefix friendly (reverse proxies can mount the H5 below a path).
 */
export function normalizeBaseUrl(raw, { strict = true } = {}) {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (!value) return ''
  let url
  try {
    url = new URL(value)
  } catch {
    if (strict) throw new Error('URL must start with http:// or https://')
    return ''
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    if (strict) throw new Error('URL must start with http:// or https://')
    return ''
  }
  url.search = ''
  url.hash = ''
  const pathname = url.pathname.replace(/\/+$/, '')
  return url.origin + (pathname === '/' ? '' : pathname)
}

function withPairHash(base, value) {
  const normalized = normalizeBaseUrl(base, { strict: false })
  if (!normalized) return ''
  const url = new URL(normalized)
  url.hash = `pair=${value}`
  return url.toString()
}

/** QR destination for a direct H5 Host. */
export function directPairUrl(base, code) {
  if (!code) return ''
  return withPairHash(base, code)
}

/** QR destination for one Host shown inside a multi-machine Hub. */
export function hubPairUrl(hubUrl, instanceId, code) {
  if (!instanceId || !code) return ''
  return withPairHash(hubUrl, `${instanceId}:${code}`)
}

/** Best external-capable address first, then the LAN, then loopback. */
export function sortAccessLinks(links) {
  const order = { public: 0, hub: 1, lan: 2, local: 3 }
  return [...links].sort((left, right) => {
    const a = order[left.kind] ?? 9
    const b = order[right.kind] ?? 9
    return a - b
  })
}
