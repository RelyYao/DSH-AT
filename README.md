# DSH-AT

English | [简体中文](README.zh-CN.md)

DSH-AT is an independent H5 client and multi-machine hub for DeepSeek Harness, inspired by the AI-HUB mobile plugin.

Repository: <https://github.com/RelyYao/DSH-AT> · Plugin id: `dsh-at` · Local state: `~/.dsh/dsh-at/state.json`

1. **H5 access** — a phone browser can read Sessions, send prompts, queue messages and stop a turn.
2. **Multi-machine access** — one H5 address can reach several DeepSeek Harness computers through a hub, while each host still exposes its own direct LAN address.
3. **External access** — point a host at a public hub or set its public H5 URL, then scan a QR code from the computer to open H5 already paired.
4. **Keep DSH remote access** — DSH's own remote connection stays in place. When it is reachable from another device, the setup page can create a one-use login QR for the complete DSH web UI.
5. **Account-area entry** — the plugin adds an icon beside the account launcher. Clicking it opens the H5 setup page with the current QR codes.
6. **No dead end** — the setup page has a **Back to DSH** action, and an H5 opened from DSH keeps a **DSH** link back to the host. It works even when the entry opens in the same window.
7. **Bilingual UI** — the H5 and setup screens follow the browser language and include a **中文 / EN** switch in the top bar. Plugin metadata is localized for both languages.
8. **DSH Web-style workspace** — the H5 uses a sidebar with workspace groups, session search, an account-style machine switcher, a conversation surface and a docked composer. Sessions can be renamed and forked from the list.
9. **Plugin sync** — a computer can upload its installed bundle/plugin inventory and non-secret profile config to the hub. Select machines, merge/dedupe their snapshots, preview the result and apply it from the local setup page. Credential-like config fields are removed before upload.

It is a DeepSeek Harness plugin plus a small standalone hub server. It is not a native app.

## Architecture

```text
Phone / desktop browser
        │
        ├── direct LAN ──────────────► http://host:43110/ (H5 + paired API)
        │
        └── hub (HTTPS) ─────────────► Hub H5 + /api/aihub/hub/*
                                             ▲
                                             │ outbound WebSocket
                    ┌────────────────────────┴───────────────────────┐
                    │                                                │
             DSH host A                                       DSH host B
       plugin: HTTP H5 + WS client                    plugin: HTTP H5 + WS client
       gateway → ctx.typertGateway                    gateway → ctx.typertGateway
       session/list, events, prompt, cancel           session/list, events, prompt, cancel
```

Each host:

- starts a dedicated HTTP surface, binding `0.0.0.0:43110` by default;
- serves the H5 shell and static assets;
- exposes a small paired API under `/api/aihub/v1/*`;
- calls the Host's generated `ctx.typertGateway` as its owner browser peer;
- optionally keeps an outbound WebSocket to the hub.

The hub:

- serves the same H5 shell with `mode: hub`;
- lists connected hosts at `/api/aihub/hub/machines`;
- forwards `/api/aihub/host/:instanceId/api/aihub/v1/*` over the host's WebSocket;
- stores opted-in plugin-sync snapshots (bundle inventory, addressable plugin rows, non-secret profile config) in a data directory;
- does not store Session data, host tokens or plugin-private storage.

The H5:

- stores one host token per machine in the browser;
- keeps multiple direct hosts, or all hosts on a hub;
- polls the host Session API; prompts are queued when a turn is running.
- exposes a DSH Web-style sidebar with workspace groups, session search, rename, fork, a conversation view and a composer.
- can hand a paired browser over to the complete DSH web UI through DSH's own remote-connection login.

The setup page:

- generates QR codes for every usable H5 address, with a one-time pairing code embedded;
- shows the same QR codes for a public URL, a public hub, LAN, and loopback;
- creates a one-use DSH remote-connection login QR when DSH's advertised URL is reachable from another device.
- uploads and merges plugin snapshots with the configured hub, and applies a previewed merge to this computer.

## Install

From the DeepSeek Harness profile:

1. Open **Settings → Plugins** and install this directory as a local bundle, or use `plugin_manager` `install_bundle` with this directory.
2. The plugin starts a local H5 server. The log prints the chosen port, for example `http://127.0.0.1:43110/`.
3. On the computer, click the DSH-AT icon beside the account launcher, or open `http://127.0.0.1:43110/admin` (the actual port is printed by the plugin log and shown on the page).
4. Scan the QR code from the phone camera. The H5 opens already paired. You can also enter the six-digit code by hand.

The setup page has a **Back to DSH** button. When it was opened from DSH, it
returns to the exact DSH page it came from; otherwise it falls back to the DSH
Web advertised URL.

If port 43110 is busy, the plugin tries the next available port and remembers it in its state file. The admin page shows the actual port.

Default bind address: `0.0.0.0`. To bind loopback only:

```sh
DSH_AT_BIND=127.0.0.1
```

To prefer a specific port:

```sh
DSH_AT_PORT=43110
```

## Hub server

The `dsh-at-hub` binary is part of this package. It needs Node.js 20+.

```sh
cd /path/to/DSH-AT
npm install
DSH_AT_HUB_SECRET='replace-with-a-long-random-secret' \
  node bin/dsh-at-hub.js --port 43100 --data-dir /var/lib/dsh-at
```

Then on each computer:

- open its local admin page;
- under **Multi-machine hub**, set:
  - **Hub URL**: `http://hub-host:43100` or `https://hub.example.com`;
  - **Hub registration secret**: the same `DSH_AT_HUB_SECRET`;
- save. The admin page should show **Connected**.

Open the hub H5 at the hub URL. It lists all connected computers. Pair each one separately with its own local six-digit code.

### Environment

| Variable | Used by | Meaning |
|---|---|---|
| `DSH_AT_HUB_SECRET` | hub + host | Required shared registration secret. |
| `DSH_AT_HUB_PORT` | hub | Listen port, default `43100`. |
| `DSH_AT_HUB_HOST` | hub | Bind address, default `0.0.0.0`. |
| `DSH_AT_HUB_DATA_DIR` | hub | Directory for plugin-sync snapshots, default `./data` next to the package. Use a persistent path such as `/var/lib/dsh-at` in a service. |
| `DSH_AT_HUB_URL` | host | Fallback hub base URL when no URL is saved in the admin page. |
| `DSH_AT_BIND` | host | H5 bind address, default `0.0.0.0`. |
| `DSH_AT_PORT` | host | Preferred H5 port, default `43110`. |

The legacy names `AIHUB_HUB_SECRET`, `AIHUB_HUB_PORT`, `AIHUB_HUB_HOST`,
`AIHUB_HUB_URL`, `AIHUB_H5_BIND`, and `AIHUB_H5_PORT` are still accepted as
fallbacks, so existing deployments can be upgraded without rewriting their
environment files.

For a public hub, terminate TLS in front of the hub port (Caddy, Nginx, etc.) and use `https://` for the hub URL. The host upgrades the WebSocket to `wss://` automatically.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for a complete Linux server
installation with a fixed domain, systemd, and Caddy.

### Minimal systemd example

```ini
[Unit]
Description=DSH-AT hub
After=network.target

[Service]
WorkingDirectory=/opt/dsh-at
Environment=DSH_AT_HUB_SECRET=replace-me
Environment=DSH_AT_HUB_DATA_DIR=/var/lib/dsh-at
StateDirectory=dsh-at
StateDirectoryMode=0700
ReadWritePaths=/var/lib/dsh-at
ExecStart=/usr/bin/node /opt/dsh-at/bin/dsh-at-hub.js --port 43100
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

### Caddy example

```caddy
hub.example.com {
  reverse_proxy 127.0.0.1:43100
}
```

Caddy handles both the H5 HTTP traffic and the WebSocket upgrade.

## External access

The H5 server itself only listens on this computer. To reach it from the
internet, use one of these paths:

1. **Public hub (multi-machine).** Deploy `bin/dsh-at-hub.js` on a public server
   behind HTTPS, then set that hub URL and `DSH_AT_HUB_SECRET` on each computer.
   The setup page then offers a **Hub** QR. A phone opens the hub H5 and already
   pairs with the chosen computer.
2. **Public H5 URL (single host).** Put the H5 port behind a reverse proxy or
   tunnel and enter its HTTPS base address under **Public H5 address** on the
   setup page. The setup page adds a **Public address** QR.

The plugin does not create a tunnel, DNS record, or TLS certificate. Without a
public hub or a configured public URL, the QR codes point at LAN and loopback
addresses only.

## Scan to open

The setup page generates a QR for every usable H5 address:

- public URL (if configured),
- hub URL (if configured),
- LAN addresses,
- loopback.

The QR contains the current pairing code. A supported H5 parses a
`#pair=<code>` fragment for a direct host or `#pair=<instanceId>:<code>` for a
hub host, pairs once, removes the fragment from the address bar, and opens the
Session list. The code has the same ten-minute lifetime as manual pairing and
rotates after a successful pair, so treat the QR like a temporary password.

## DSH full web remote access

The plugin keeps DSH's own remote connection instead of inventing a second
owner credential. The setup page reads the deployment status from DSH's
`remoteConnection` service. When the DSH Web advertised URL is reachable from
another device, it can create a single-use login QR for the complete DSH web
UI. That ticket expires after two minutes.

The H5 Session list also exposes **Open the full DSH web page**; it requests the
same one-use ticket through the paired H5 API. If DSH's remote connection is
not configured for remote devices, the setup page shows the reason and links to
the local DSH web UI, and the H5 button reports the same error.

## Account-area entry

DSH exposes no official row-level extension point inside the account menu. The
plugin:

- registers a real action in `sidebar.footer.action` and moves it beside the
  account launcher while the sidebar is wide, following the same shell pattern
  as the upstream mobile plugin;
- adds a best-effort **DSH-AT** row inside the account dropdown by detecting
  the account menu's Settings/Feedback icons and cloning one of its rows.

The adjacent icon remains the reliable fallback if a future DSH shell changes
the menu structure. Clicking either entry opens a large DSH-AT panel inside
DSH (about 760×840, resizable), with **Open in browser** and a close button;
**Esc** also closes it. The panel embeds the local setup page, so it never
replaces the workspace. If the host does not expose an overlay slot, it falls
back to a new tab; the setup page's **Back to DSH** covers that path. The
plugin resolves the loopback setup URL through its host route first, so the
panel and **Open in browser** work under the DSH desktop's `dsh-app:` scheme
as well as under DSH Web.

## Security model

- Pairing uses a six-digit code with a ten-minute lifetime. A successful pair issues a 180-day per-browser token. Tokens are stored only as SHA-256 hashes on the host.
- Pair attempts are rate-limited per peer address. The hub also limits pairing attempts per public client address and adds an HMAC-signed client address when it forwards a request; the host accepts that address only with a signature derived from the shared hub secret. A browser on localhost cannot forge it, and direct localhost requests stay in a separate loopback bucket.
- The local admin page and its API accept only loopback clients with a loopback Host header and no proxy forwarding headers. Every admin request must also carry `X-DSH-AT-Admin: 1`; a cross-origin page cannot send that header without a blocked preflight. A phone on the LAN cannot read the pairing code or hub secret.
- The admin page can be framed only by its own origin, the DSH desktop shell, and the actual DSH Web origin (plus its loopback aliases on the same port). It is not frameable by arbitrary localhost services.
- A setup-page QR is a credential-bearing artifact: it includes the current pairing code. The setup page is loopback-only, and the code rotates after one successful pair.
- The full DSH login QR uses DSH's own one-use remote-connection ticket. The plugin never persists or logs that ticket; it is created only when the owner asks for it and expires after two minutes.
- The hub requires `DSH_AT_HUB_SECRET` for host registration. The host sends it as an `x-aihub-secret` header on the WebSocket handshake.
- Plugin-sync upload, list and merge endpoints also require `x-aihub-secret`; browsers on the hub H5 cannot read snapshots. Applying a merge is a loopback-only admin action.
- Plugin snapshots are sanitized on the source computer and again at the hub. Credential-like fields (`apiKey`, `token`, `secret`, `password`, `authorization`, `cookie`, `credential`, …) are removed, while env/file references such as `apiKeyEnv` survive. Local secrets are not deleted by a merge.
- Automatic install of missing bundles accepts only an npm-registry spec that matches the bundle name and has an explicit version or range. Git repositories, tarball URLs, local paths, and package aliases are never installed from a snapshot. Snapshots are still data from another computer; only apply them from machines you control and trust.
- Snapshot and config normalization drops `__proto__`, `constructor`, and `prototype` keys so a crafted snapshot cannot pollute object prototypes.
- Plugin sync covers installed bundles, addressable plugin rows and the profile patch's explicit config overrides. It does not upload Session content, plugin-private databases/memories, or secrets.
- The hub never stores host tokens; they are issued by the host and forwarded in the H5's `Authorization` header.
- A paired browser has full Session control on that host (read history, send prompts, cancel turns). Only pair devices you trust. Revoke lost devices from the host admin page.
- Direct LAN access uses plain HTTP. Do not use direct HTTP on an untrusted network. Use the hub behind HTTPS, or a private VPN.
- The H5 API is bearer-token based; CORS is open so a host's H5 can talk to another directly addressed host. Cookies and ambient credentials are not used.
- The public hub machine listings (`/health` and `/machines`) expose only each host's instance id, display name, and online flag. They no longer include host versions, connection timestamps, or plugin-sync state.
- The hub is a trusted relay. It does not persist Session content, but a request and its response pass through the hub process in clear (inside the TLS connection to the hub). Run your own hub; do not send private Sessions through a hub you do not trust.

## Known limits

- Internet access is not automatic: deploy the hub on a public server or configure a public H5 URL. The plugin deliberately does not bundle a third-party tunnel.
- The full DSH web login QR requires DSH's own remote connection to be reachable from another device. It is not a separate remote-access implementation and does not alter DSH's remote-connection settings.
- It does not reimplement the original AI-HUB's separate P2P "remote computer" host-pairing protocol; the full-web path uses DSH's own remote connection.
- The in-menu `DSH-AT` row is best-effort because DSH has no official menu-row slot; the sidebar icon beside the account launcher is the stable entry.
- Session updates are polled rather than streamed; approvals and questions are not answerable from the H5; file upload, Git, plugin management, schedules, and subagent controls are not exposed.
- H5 search uses DSH's session-query content index when enabled. If a deployment disables that index (`SESSION_QUERY_SEARCH_DISABLED` / `openAt: "never"`), the H5 falls back to session title and workspace-name matching and labels the result.
- Plugin sync automatically installs only npm-registry bundles. Git, tarball URL, local-path, and alias sources are never installed from a snapshot, and version differences are reported rather than silently upgraded. It does not sync plugin-private state such as memories, databases or sessions.

## Files and state

- State file: `$DSH_HOME/dsh-at/state.json` (or `~/.dsh/dsh-at/state.json`), mode `0600`.
  - host identity and name;
  - pairing code and expiry;
  - optional public H5 base URL;
  - hashed device tokens;
  - hub URL and secret.
- Plugin-sync apply backups: `$DSH_HOME/dsh-at/plugin-sync-backups/<timestamp>/` contains
  `cordis.patch.yml` and `package.json` from before an apply.
- H5 source: `web/`.
- H5 translations: `web/i18n.js` (`en` source strings plus the `zh` catalogue).
- Host entry: `index.js`.
- Client entry beside the account launcher: `client.js`.
- Host HTTP server: `lib/server.js`.
- Hub server: `lib/hub-server.js`.
- Plugin sync model and merge rules: `lib/plugin-sync.js`.
- Host plugin sync adapter: `lib/plugin-sync-host.js`.
- Hub plugin snapshot store: `lib/plugin-sync-store.js`.
- Hub entry point: `bin/dsh-at-hub.js`.
- Host gateway adapter: `lib/gateway.js`.
- URL and quick-pair helpers: `lib/links.js`.
- QR rendering: `lib/qr.js`.
- Event reduction: `lib/display.js`.
- External deployment guide: `docs/DEPLOYMENT.md`.

## API surface

Host, paired:

```text
GET  /api/aihub/v1/status
POST /api/aihub/v1/pair                    { code, deviceName }
GET  /api/aihub/v1/me
GET  /api/aihub/v1/sessions
GET  /api/aihub/v1/sessions/search?q=...
POST /api/aihub/v1/session                 create a conversation
GET  /api/aihub/v1/session/events?sessionId=...
POST /api/aihub/v1/session/prompt          { sessionId, text, mode? }
POST /api/aihub/v1/session/cancel          { sessionId }
POST /api/aihub/v1/session/rename          { sessionId, title }
POST /api/aihub/v1/session/fork            { sessionId, atSeq? }
POST /api/aihub/v1/remote-ticket           one-use DSH full-web login ticket
```

Admin, loopback only:

```text
GET  /api/aihub/admin/state
POST /api/aihub/admin/pairing/rotate
POST /api/aihub/admin/devices/revoke       { id }
POST /api/aihub/admin/hub                  { url, secret }
POST /api/aihub/admin/name                 { name }
POST /api/aihub/admin/public-url           { url }
POST /api/aihub/admin/remote/ticket        create one-use DSH login QR
GET  /api/aihub/admin/plugin-sync          local snapshot summary and capabilities
GET  /api/aihub/admin/plugin-sync/cloud    snapshots saved on the configured hub
POST /api/aihub/admin/plugin-sync/upload   upload this computer's snapshot
POST /api/aihub/admin/plugin-sync/preview  { instanceIds } merge + local change plan
POST /api/aihub/admin/plugin-sync/apply    apply a previewed merge
```

Admin requests must include `X-DSH-AT-Admin: 1`. Admin `POST` requests must
also use `Content-Type: application/json`; this surface intentionally sends no
CORS headers.

DSH Web side:

```text
GET  /api/dsh-at/open                    redirect to the loopback H5 setup page
GET  /api/dsh-at/open?format=json        return { adminUrl } for the DSH panel
```

Hub:

```text
GET  /api/aihub/hub/health
GET  /api/aihub/hub/machines
GET  /api/aihub/hub/plugin-sync/snapshots   list saved machine snapshots (host secret)
POST /api/aihub/hub/plugin-sync/snapshots   save one machine snapshot (host secret)
POST /api/aihub/hub/plugin-sync/merge       merge selected snapshots (host secret)
GET  /api/aihub/host/:instanceId/api/aihub/v1/*
WS   /api/aihub/hub/ws
```

## Development

```sh
npm install
npm test
```

Run the hub locally:

```sh
DSH_AT_HUB_SECRET=test-dsh-at-secret npm run hub
```

The original AI-HUB mobile plugin by WNLUO is a separate project. This implementation is not affiliated with it; it was written from its ideas around outbound host connections, multi-machine selection and explicit pairing. The AI-HUB project is MIT licensed.
