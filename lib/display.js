const MAX_TEXT = 20_000
const MAX_REASONING = 4_000
const MAX_TOOL_SUMMARY = 260
const MAX_ENTRIES = 240

function truncate(value, limit) {
  const text = String(value ?? '')
  if (text.length <= limit) return { text, truncated: false }
  return { text: `${text.slice(0, limit)}\n…`, truncated: true }
}

function blocksToText(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) parts.push(block.text)
  }
  return parts.join('\n\n')
}

function assistantParts(content) {
  const text = []
  const reasoning = []
  if (!Array.isArray(content)) return { text: '', reasoning: '' }
  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) text.push(block.text)
    if (block.type === 'reasoning' && typeof block.text === 'string' && block.text.trim()) reasoning.push(block.text)
  }
  return { text: text.join('\n\n'), reasoning: reasoning.join('\n\n') }
}

function attachmentNote(content) {
  if (!Array.isArray(content)) return ''
  let images = 0
  let files = 0
  for (const block of content) {
    if (block?.type === 'image') images += 1
    if (block?.type === 'file') files += 1
  }
  const parts = []
  if (images) parts.push(`${images} image${images === 1 ? '' : 's'}`)
  if (files) parts.push(`${files} file${files === 1 ? '' : 's'}`)
  return parts.length ? `[${parts.join(', ')}]` : ''
}

function toolArgumentSummary(name, raw) {
  let value = raw
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw) } catch { value = raw }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of ['command', 'cmd', 'path', 'file_path', 'pattern', 'query', 'url', 'name']) {
      const found = value[key]
      if (typeof found === 'string' && found.trim()) return truncate(found.trim(), MAX_TOOL_SUMMARY).text
    }
    try {
      return truncate(JSON.stringify(value), MAX_TOOL_SUMMARY).text
    } catch { /* fall through */ }
  }
  return truncate(value, MAX_TOOL_SUMMARY).text
}

function toolResultText(message) {
  if (!message || typeof message !== 'object') return ''
  let content = message.content
  if (Array.isArray(content) && content.length === 1 && content[0] && typeof content[0].type !== 'string') {
    content = content[0].content
  }
  return blocksToText(content)
}

/**
 * Reduce raw Session events to a compact, presentation-safe list for the H5.
 * Large tool results and reasoning streams never leave the Host.
 */
export function displayEntries(events) {
  const entries = []
  let title = ''

  for (const event of events || []) {
    if (!event || typeof event !== 'object') continue
    const data = event.data && typeof event.data === 'object' ? event.data : {}

    if (event.type === 'session/title') {
      if (typeof data.title === 'string' && data.title.trim()) {
        title = data.title.trim()
        entries.push({ type: 'title', seq: event.seq, time: event.time, title })
      }
      continue
    }

    if (event.type === 'user/message') {
      const text = blocksToText(data.content)
      const note = attachmentNote(data.content)
      const combined = [text, note].filter(Boolean).join('\n')
      if (!combined.trim()) continue
      const cut = truncate(combined, MAX_TEXT)
      entries.push({
        type: 'user',
        seq: event.seq,
        time: event.time,
        text: cut.text,
        truncated: cut.truncated,
      })
      continue
    }

    if (event.type === 'assistant/message') {
      const message = data.message && typeof data.message === 'object'
        ? data.message
        : { content: data.message?.content }
      const parts = assistantParts(message.content)
      if (!parts.text.trim() && !parts.reasoning.trim()) continue
      const text = truncate(parts.text, MAX_TEXT)
      const reasoning = truncate(parts.reasoning, MAX_REASONING)
      entries.push({
        type: 'assistant',
        seq: event.seq,
        time: event.time,
        text: text.text,
        truncated: text.truncated,
        reasoning: reasoning.text,
        reasoningTruncated: reasoning.truncated,
      })
      continue
    }

    if (event.type === 'tool/call') {
      const callId = typeof data.callId === 'string' ? data.callId : ''
      entries.push({
        type: 'tool',
        seq: event.seq,
        time: event.time,
        callId,
        name: typeof data.name === 'string' ? data.name : 'tool',
        summary: toolArgumentSummary(data.name, data.arguments),
      })
      continue
    }

    if (event.type === 'tool/result') {
      const callId = typeof data.message?.toolCallId === 'string'
        ? data.message.toolCallId
        : (typeof data.callId === 'string' ? data.callId : '')
      const isError = data.message?.isError === true || Boolean(data.error)
      const preview = isError ? truncate(toolResultText(data.message), 320).text : ''
      entries.push({
        type: 'tool-result',
        seq: event.seq,
        time: event.time,
        callId,
        isError,
        preview,
      })
      continue
    }

    if (event.type === 'turn/end') {
      const kind = data.reason?.kind
      if (kind === 'completed' || kind === 'forked') continue
      let text = 'Turn ended'
      if (kind === 'aborted') text = 'Stopped'
      else if (kind === 'interrupted') text = 'Interrupted'
      else if (kind === 'blocked') text = 'Blocked'
      else if (kind === 'max-tokens') text = 'Stopped at the model output limit'
      else if (kind === 'error') {
        const message = data.reason?.error?.message
        text = message ? `Error: ${message}` : 'The model request failed'
      }
      entries.push({
        type: 'notice',
        seq: event.seq,
        time: event.time,
        tone: kind === 'error' ? 'error' : 'muted',
        text,
      })
      continue
    }

    if (event.type === 'approval/asked' || event.type === 'approval/requested') {
      const name = typeof data.toolName === 'string' && data.toolName ? ` (${data.toolName})` : ''
      entries.push({
        type: 'notice',
        seq: event.seq,
        time: event.time,
        tone: 'warn',
        text: `This Session is waiting for an approval on the host${name}. Open DeepSeek Harness on the host to respond.`,
      })
      continue
    }
  }

  const trimmed = entries.length > MAX_ENTRIES
    ? entries.slice(entries.length - MAX_ENTRIES)
    : entries
  return { entries: trimmed, title, truncated: entries.length > trimmed.length }
}
