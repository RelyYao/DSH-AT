import test from 'node:test'
import assert from 'node:assert/strict'
import { createGateway } from '../lib/gateway.js'

function fakeContext() {
  const calls = []
  const responses = {
    'session/list': {
      items: [
        { sessionId: 's1', blank: false, running: true, updatedAt: 100, cwd: '/work/alpha', projections: { values: { title: 'Alpha' } } },
        { sessionId: 's2', blank: true, running: false, updatedAt: 200, cwd: '/work/beta', projections: { values: { title: 'Old' } } },
        { sessionId: 'archived', blank: false, running: false, updatedAt: 300 },
        { sessionId: 'child', blank: false, running: false, updatedAt: 400, origin: 'subagent' },
      ],
    },
    'session/events': {
      records: [
        { type: 'event', event: { type: 'user/message', seq: 1, time: 1, data: { content: [{ type: 'text', text: 'hi' }] } } },
      ],
      cursor: 1,
      hasMore: false,
    },
    'session/state': { cursor: 1, active: true, running: false, queue: [], pendingInput: [] },
    'session/create': { sessionId: 'created', agentPreset: 'standard' },
    'session/search': {
      items: [
        { sessionId: 's1', snippet: 'hello world' },
        { sessionId: 's2', snippet: 'another hit' },
      ],
      hasMore: true,
    },
    'session/rename': { title: 'Renamed', seq: 9 },
    'session/fork': { sessionId: 'forked' },
    'session/prompt': { accepted: true },
    'session/cancel': { accepted: true },
    'remoteConnection/status': {
      url: 'https://dsh.example.com/',
      availability: 'available',
      loginUrlAllowed: true,
      ticket: 'none',
      pollIntervalMs: 1000,
    },
    'remoteConnection/create': {
      id: 'ticket-1',
      url: 'https://dsh.example.com/?login=qr#ticket',
      lifetimeMs: 120000,
    },
    'remoteConnection/loginUrl': 'https://dsh.example.com/?token=test',
  }
  const ctx = {
    get(name) {
      if (name === 'typertGateway') {
        return {
          async invoke(request) {
            calls.push(request)
            return responses[`${request.namespace}/${request.method}`]
          },
        }
      }
      if (name === 'connection') return { browserPeer: { id: 'owner' } }
      if (name === 'workspaceRegistry') {
        return {
          archivedSessionIds: ['archived'],
          list: () => [{ id: 'w1', path: '/work/alpha' }],
        }
      }
      if (name === 'workingDirectory') return { defaultDirectory: '/work/alpha' }
      return null
    },
  }
  return { ctx, calls }
}

test('session list filters archived and subagent rows, orders running first, and maps titles', async () => {
  const { ctx, calls } = fakeContext()
  const gateway = createGateway(ctx)
  const items = await gateway.listSessions()
  assert.deepEqual(items.map(item => item.id), ['s1', 's2'])
  assert.equal(items[0].title, 'Alpha')
  assert.equal(items[1].title, '')
  assert.equal(calls[0].namespace, 'session')
  assert.equal(calls[0].method, 'list')
  assert.deepEqual(calls[0].args, { _request: {} })
  assert.deepEqual(calls[0].peer, { id: 'owner' })
})

test('events, state, prompt, cancel and create use the Host gateway wire names', async () => {
  const { ctx, calls } = fakeContext()
  const gateway = createGateway(ctx)

  const page = await gateway.sessionEvents('s1', { maxMessages: 50 })
  assert.equal(page.events.length, 1)
  assert.equal(page.events[0].type, 'user/message')
  const state = await gateway.sessionState('s1')
  assert.equal(state.running, false)
  await gateway.prompt('s1', 'hello', { clientTimeZone: 'Asia/Taipei' })
  await gateway.cancel('s1')
  const created = await gateway.createSession()

  assert.equal(created.sessionId, 'created')
  const byMethod = method => calls.find(call => call.method === method)
  assert.deepEqual(byMethod('events').args, {
    request: { address: { kind: 'session', sessionId: 's1' }, maxMessages: 50 },
  })
  assert.deepEqual(byMethod('state').args, { request: { sessionId: 's1' } })
  const prompt = byMethod('prompt').args.request
  assert.equal(prompt.sessionId, 's1')
  assert.equal(prompt.mode, 'queue')
  assert.deepEqual(prompt.content, [{ type: 'text', text: 'hello' }])
  assert.equal(prompt.clientTimeZone, 'Asia/Taipei')
  assert.match(prompt.requestId, /^dsh-at-/)
  assert.deepEqual(byMethod('cancel').args, { request: { sessionId: 's1' } })
  assert.deepEqual(byMethod('create').args, { request: { workspaceId: 'w1' } })
})

test('DSH remote connection remains on the owner gateway with its generated method names', async () => {
  const { ctx, calls } = fakeContext()
  const gateway = createGateway(ctx)

  const status = await gateway.remoteStatus()
  assert.equal(status.availability, 'available')
  const ticket = await gateway.remoteTicket()
  assert.equal(ticket.id, 'ticket-1')
  const loginUrl = await gateway.remoteLoginUrl()
  assert.match(loginUrl, /token=test$/)

  const remoteCalls = calls.filter(call => call.namespace === 'remoteConnection')
  assert.deepEqual(remoteCalls.map(call => call.method), ['status', 'create', 'loginUrl'])
  assert.deepEqual(remoteCalls[0].args, { id: null })
  assert.deepEqual(remoteCalls[1].args, {})
  assert.deepEqual(remoteCalls[2].args, {})
  assert.deepEqual(remoteCalls[0].peer, { id: 'owner' })
})

test('search, rename, and fork use the Session gateway request shapes', async () => {
  const { ctx, calls } = fakeContext()
  const gateway = createGateway(ctx)

  const found = await gateway.searchSessions('  hello  ')
  assert.equal(found.items.length, 2)
  assert.deepEqual(found.items[0], { id: 's1', snippet: 'hello world' })
  assert.equal(found.hasMore, true)

  const renamed = await gateway.renameSession('s1', '  Renamed  ')
  assert.equal(renamed.title, 'Renamed')
  const forked = await gateway.forkSession('s1', 42)
  assert.equal(forked.sessionId, 'forked')

  const byMethod = method => calls.find(call => call.method === method)
  assert.deepEqual(byMethod('search').args, { request: { query: 'hello' } })
  assert.deepEqual(byMethod('rename').args, { request: { sessionId: 's1', title: 'Renamed' } })
  assert.deepEqual(byMethod('fork').args, { request: { sessionId: 's1', atSeq: 42 } })
  await assert.rejects(() => gateway.renameSession('s1', ' '), error => error.code === 'bad-title')
})

test('disabled content search is surfaced as a stable, non-fatal host capability error', async () => {
  const gateway = createGateway({
    get(name) {
      if (name !== 'typertGateway') return null
      return {
        async invoke() {
          throw Object.assign(
            new Error('session search is disabled: this deployment configures the session-query index with openAt "never"'),
            { code: 'SESSION_QUERY_SEARCH_DISABLED' },
          )
        },
      }
    },
  })
  await assert.rejects(
    () => gateway.searchSessions('hello'),
    error => error.code === 'session-search-unavailable' && error.status === 409,
  )
})
