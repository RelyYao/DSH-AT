import test from 'node:test'
import assert from 'node:assert/strict'
import { createHubServer } from '../lib/hub-server.js'

test('the hub serves every static module the H5 entry imports', async () => {
  const hub = createHubServer({ port: 0, host: '127.0.0.1', secret: 'test-secret', version: 'test' })
  const { port } = await hub.start()
  try {
    for (const path of ['/', '/app.js', '/i18n.js', '/style.css']) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`)
      assert.equal(response.status, 200, path)
      assert.ok((await response.text()).length > 0, path)
    }
  } finally {
    await hub.stop()
  }
})
