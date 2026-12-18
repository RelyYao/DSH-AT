import test from 'node:test'
import assert from 'node:assert/strict'
import { displayEntries } from '../lib/display.js'

const user = {
  type: 'user/message',
  seq: 1,
  time: 10,
  data: { content: [{ type: 'text', text: 'Hello there' }] },
}
const assistant = {
  type: 'assistant/message',
  seq: 2,
  time: 11,
  data: {
    message: {
      content: [
        { type: 'reasoning', text: 'Think first.' },
        { type: 'text', text: 'Hi! How can I help?' },
      ],
    },
  },
}
const call = {
  type: 'tool/call',
  seq: 3,
  time: 12,
  data: { callId: 'call-1', name: 'bash', arguments: JSON.stringify({ command: 'ls -la' }) },
}
const result = {
  type: 'tool/result',
  seq: 4,
  time: 13,
  data: {
    message: {
      toolCallId: 'call-1',
      content: [{ type: 'text', text: 'a very long tool result that should not be sent in full' }],
      isError: false,
    },
  },
}
const title = {
  type: 'session/title',
  seq: 5,
  time: 14,
  data: { title: 'A meaningful title' },
}

test('raw Session events become a compact display list', () => {
  const view = displayEntries([title, user, assistant, call, result])
  assert.equal(view.title, 'A meaningful title')
  assert.deepEqual(view.entries.map(entry => entry.type), ['title', 'user', 'assistant', 'tool', 'tool-result'])
  assert.equal(view.entries[1].text, 'Hello there')
  assert.equal(view.entries[2].text, 'Hi! How can I help?')
  assert.equal(view.entries[2].reasoning, 'Think first.')
  assert.equal(view.entries[3].name, 'bash')
  assert.equal(view.entries[3].summary, 'ls -la')
  assert.equal(view.entries[4].isError, false)
  assert.equal(view.entries[4].preview, '')
})

test('large assistant text is bounded and marked as truncated', () => {
  const huge = {
    type: 'assistant/message',
    seq: 9,
    time: 20,
    data: { message: { content: [{ type: 'text', text: 'x'.repeat(25_000) }] } },
  }
  const view = displayEntries([huge])
  assert.equal(view.entries[0].truncated, true)
  assert.ok(view.entries[0].text.length < 25_000)
  assert.match(view.entries[0].text, /…$/)
})

test('turn errors and approval waits become notices', () => {
  const events = [
    {
      type: 'turn/end',
      seq: 1,
      time: 1,
      data: { reason: { kind: 'error', error: { message: 'model unavailable' } } },
    },
    {
      type: 'approval/asked',
      seq: 2,
      time: 2,
      data: { toolName: 'bash' },
    },
  ]
  const view = displayEntries(events)
  assert.match(view.entries[0].text, /model unavailable/)
  assert.equal(view.entries[0].tone, 'error')
  assert.equal(view.entries[1].tone, 'warn')
  assert.match(view.entries[1].text, /approval on the host/)
})

test('attachment-only user messages keep a visible marker', () => {
  const event = {
    type: 'user/message',
    seq: 1,
    time: 1,
    data: { content: [{ type: 'image', mediaType: 'image/png', data: 'x' }] },
  }
  const view = displayEntries([event])
  assert.equal(view.entries[0].type, 'user')
  assert.match(view.entries[0].text, /1 image/)
})
