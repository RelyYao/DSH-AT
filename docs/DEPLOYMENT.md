# Deploying the DSH-AT hub

The hub is the fixed public endpoint for H5 access and multi-machine
connections. It listens on a loopback port and a reverse proxy such as Caddy
terminates HTTPS. Hosts connect outward to the hub, so only the hub needs a
public address.

## Requirements

- a Linux server with systemd;
- Node.js 20 or newer;
- Caddy (recommended) or Nginx;
- a domain whose `A`/`AAAA` records point to the server;
- inbound TCP 80 and 443 allowed. Do not expose the hub's own port publicly.

On Debian/Ubuntu, install the prerequisites with your distribution's packages:

```sh
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs caddy
```

## Install

Copy or clone this repository to the server, then run the following from the
repository root. Replace the example domain.

```sh
sudo install -d -m 755 /opt/dsh-at
sudo rsync -a --delete --exclude node_modules --exclude .git ./ /opt/dsh-at/
cd /opt/dsh-at
sudo npm ci --omit=dev

sudo useradd --system --home /opt/dsh-at --shell /usr/sbin/nologin dsh-at 2>/dev/null || true
sudo chown -R root:dsh-at /opt/dsh-at
sudo chmod -R g+rX /opt/dsh-at
sudo install -d -m 700 /etc/dsh-at
sudo install -d -m 700 -o dsh-at -g dsh-at /var/lib/dsh-at
```

Create the environment file with a long random shared secret. Keep this file
private; every host plugin that connects to the hub needs the same value.

```sh
sudo sh -c 'umask 077; secret=$(openssl rand -base64 32 | tr -d "\n"); printf "DSH_AT_HUB_HOST=127.0.0.1\nDSH_AT_HUB_PORT=43100\nDSH_AT_HUB_SECRET=%s\nDSH_AT_HUB_DATA_DIR=/var/lib/dsh-at\n" "$secret" > /etc/dsh-at/hub.env'
```

Install and start the service:

```sh
sudo install -m 644 /opt/dsh-at/deploy/dsh-at-hub.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now dsh-at-hub
sudo systemctl status dsh-at-hub --no-pager
```

The unit runs `/opt/dsh-at/bin/dsh-at-hub.js` as the `dsh-at` user and reads
`/etc/dsh-at/hub.env`. It uses systemd's `StateDirectory` and an explicit
`ReadWritePaths=/var/lib/dsh-at` for plugin-sync snapshots. To inspect the
generated secret for entry into each host's local admin page:

```sh
sudo cat /etc/dsh-at/hub.env
```

Never commit that value to the repository or paste it into a public channel.

## TLS and fixed domain

Point the domain at the server, then add the Caddy site block. If Caddy is
dedicated to DSH-AT, the example can be the whole Caddyfile; otherwise merge
just the site block into the existing file.

```sh
sudo cp deploy/Caddyfile.example /etc/caddy/dsh-at.Caddyfile
# edit /etc/caddy/dsh-at.Caddyfile and replace dsh-at.example.com with your domain
# On a dedicated server use it as /etc/caddy/Caddyfile. Otherwise add:
#   import /etc/caddy/dsh-at.Caddyfile
# to the main Caddyfile.
sudo systemctl reload caddy
```

Caddy obtains and renews the certificate automatically. It proxies both the H5
HTTP endpoints and the hub WebSocket upgrade to `127.0.0.1:43100`.

The hub limits pairing attempts per public client address. When the immediate
peer is loopback, it reads the rightmost `X-Forwarded-For` value; it ignores
`X-Real-IP`, because some proxies pass a client-supplied `X-Real-IP` through
unchanged. The example Caddyfile sets both headers from the real remote host,
and the Nginx configuration appends the real address to `X-Forwarded-For`.
Keep that behavior: if your proxy does not set `X-Forwarded-For`, every
proxied user shares the proxy's address and the per-client limit is less
precise.

Now verify the public endpoint:

```sh
curl -fsS https://dsh-at.example.com/api/aihub/hub/health
```

Open `https://dsh-at.example.com/` to see the hub H5. It lists connected
computers.

## Connect each DSH computer

On each computer that runs DeepSeek Harness:

1. Open DSH-AT's local admin page.
2. Under **Multi-machine hub**, enter `https://dsh-at.example.com` and the same
   `DSH_AT_HUB_SECRET`.
3. Save and confirm the status becomes **Connected**.
4. Open the hub H5 and pair that computer with its local six-digit code.
   Each computer keeps its own code and device list.

Plugin sync is optional. From a computer's local setup page, use **Plugin
sync → Upload snapshot** to save its bundle/plugin inventory and non-secret
profile config on the hub. Select machines in the same card, preview the
merge, and apply it locally. Pairing/auth tokens, session content,
plugin-private storage and credential-like config fields are not uploaded.

The hub stores one JSON file per instance under
`$DSH_AT_HUB_DATA_DIR/snapshots`. Keep that directory private; it is written
only by the hub service.

## Upgrade

```sh
cd /opt/dsh-at
sudo rsync -a --delete --exclude node_modules --exclude .git /path/to/DSH-AT/ ./
sudo chown -R root:dsh-at /opt/dsh-at
sudo chmod -R g+rX /opt/dsh-at
sudo npm ci --omit=dev
sudo install -m 644 /opt/dsh-at/deploy/dsh-at-hub.service /etc/systemd/system/
sudo install -d -m 700 -o dsh-at -g dsh-at /var/lib/dsh-at
sudo systemctl daemon-reload
sudo systemctl restart dsh-at-hub
```

Existing installations upgrading from a version without plugin sync must also
add `DSH_AT_HUB_DATA_DIR=/var/lib/dsh-at` to `/etc/dsh-at/hub.env` and install
the updated unit. Without the writable data directory the hub still runs, but
the plugin-sync endpoints report `plugin-sync-unavailable`.

## Troubleshooting

- **Service exits immediately**: check `journalctl -u dsh-at-hub -n 80`.
- **A static file such as `i18n.js` returns 404 while the service is active**:
  the `dsh-at` service user cannot read the file (for example an upload kept
  mode `0600`). Restore access with
  `sudo chown -R root:dsh-at /opt/dsh-at && sudo chmod -R g+rX /opt/dsh-at`,
  then retry; no restart is required for static files.
- **Certificate not issued**: confirm DNS points to this server and ports 80/443
  are reachable.
- **Host remains "Not connected"**: confirm the hub URL starts with `https://`
  and the registration secret matches `/etc/dsh-at/hub.env`.
- **Hub lists no computers**: check the host admin page for a last error. The
  host connects outward; it does not require an inbound port on the computer.
- **Plugin sync reports `plugin-sync-unavailable`**: confirm the service unit
  has `StateDirectory=dsh-at` / `ReadWritePaths=/var/lib/dsh-at`, the data
  directory is writable by `dsh-at`, and `/etc/dsh-at/hub.env` sets
  `DSH_AT_HUB_DATA_DIR=/var/lib/dsh-at`. Restart the service after changing
  the unit or environment file.
- **Snapshot upload returns 413 behind Nginx**: raise `client_max_body_size` to
  at least `2m` for the hub vhost; a snapshot is capped at 1 MiB by the hub.
