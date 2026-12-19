/**
 * Small per-key attempt limiter. Timestamps older than the window are dropped
 * on every check, and stale keys are pruned once the map grows.
 */
export function createAttemptLimiter({ windowMs = 60_000, maxAttempts = 8, maxKeys = 1000 } = {}) {
  const attempts = new Map()
  return function allow(key) {
    const now = Date.now()
    const recent = (attempts.get(key) || []).filter(time => now - time < windowMs)
    if (recent.length >= maxAttempts) {
      attempts.set(key, recent)
      return false
    }
    recent.push(now)
    attempts.set(key, recent)
    if (attempts.size > maxKeys) {
      for (const [candidate, times] of attempts) {
        if (!times.length || now - times[times.length - 1] > windowMs) attempts.delete(candidate)
      }
    }
    return true
  }
}
