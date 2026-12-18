#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHubServer } from '../lib/hub-server.js'

function usage() {
  return `DSH-AT hub

Usage:
  dsh-at-hub [--port 43100] [--host 0.0.0.0] [--data-dir ./data]

Environment:
  DSH_AT_HUB_SECRET   required. Same value the host plugin uses. (AIHUB_HUB_SECRET is accepted as a legacy alias.)
  DSH_AT_HUB_PORT     optional. Default 43100.
  DSH_AT_HUB_HOST     optional. Default 0.0.0.0.
  DSH_AT_HUB_DATA_DIR optional. Plugin-sync snapshot storage (default: ./data).

The hub serves the H5 client and keeps outbound WebSocket connections from
DeepSeek Harness hosts. Put it behind HTTPS when exposing it to the internet.`
}

const args = process.argv.slice(2)
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(`${usage()}\n`)
  process.exit(0)
}

function valueOf(flag) {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}

const here = path.dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(path.resolve(here, '..', 'package.json'), 'utf8'))
const port = Number(valueOf('--port') || process.env.DSH_AT_HUB_PORT || process.env.AIHUB_HUB_PORT || 43100)
const host = valueOf('--host') || process.env.DSH_AT_HUB_HOST || process.env.AIHUB_HUB_HOST || '0.0.0.0'
const secret = valueOf('--secret') || process.env.DSH_AT_HUB_SECRET || process.env.AIHUB_HUB_SECRET || ''
const dataDir = valueOf('--data-dir') || process.env.DSH_AT_HUB_DATA_DIR || path.resolve(here, '..', 'data')

if (!secret) {
  process.stderr.write('error: DSH_AT_HUB_SECRET is required.\n\n')
  process.stderr.write(`${usage()}\n`)
  process.exit(1)
}
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  process.stderr.write('error: port must be an integer from 0 to 65535.\n')
  process.exit(1)
}

const hub = createHubServer({
  port,
  host,
  secret,
  version: manifest.version,
  dataDir,
  log: {
    info: message => console.log(message),
    warn: message => console.warn(message),
  },
})

try {
  const address = await hub.start()
  const shown = address.host === '0.0.0.0' || address.host === '::' ? '0.0.0.0' : address.host
  console.log(`\nDSH-AT hub ${manifest.version} listening on http://${shown}:${address.port}`)
  console.log('Point the host plugin at this URL (DSH_AT_HUB_URL or the admin page).')
  console.log('For public access, terminate TLS in front of this port and use https:// / wss://.\n')
} catch (error) {
  console.error(`could not start the hub: ${error?.message || error}`)
  process.exit(1)
}

let closing = false
async function close(signal) {
  if (closing) return
  closing = true
  console.log(`\nreceived ${signal}; shutting down`)
  try { await hub.stop() } catch { /* ignore */ }
  process.exit(0)
}
process.on('SIGINT', () => void close('SIGINT'))
process.on('SIGTERM', () => void close('SIGTERM'))
