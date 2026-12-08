# Hosted WhatsApp pairing deployment

This deploys the hosted pairing page at `https://YOUR_DOMAIN/pair/`.
The management process remains bound to loopback; TLS stays at Nginx.

## Runtime layout

- Application: `/opt/vectra-xmd`
- Node runtime: `/opt/vectra-runtime/bin/node` (Node.js 24)
- Persistent private data: `/opt/vectra-xmd/private`
- WhatsApp credentials: `/opt/vectra-xmd/auth`
- Local listener: `127.0.0.1:8787`

Do not place the runtime under `/home`: the systemd unit uses `ProtectHome=true`.
Do not expose port 8787 publicly.

## Prepare the host

Install the reviewed repository revision into `/opt/vectra-xmd` and install production dependencies with `npm ci --omit=dev`. Copy the compatible Node 24 runtime from its current installation into `/opt/vectra-runtime`, preserving the runtime's directory layout. Do not point systemd at a Node binary beneath `/home`, because `ProtectHome=true` hides home directories from the service. Create the service account and private directories:

```sh
sudo useradd --system --home /nonexistent --shell /usr/sbin/nologin vectra
sudo install -d -o vectra -g vectra -m 0700 /opt/vectra-xmd/private /opt/vectra-xmd/auth
sudo chown -R root:root /opt/vectra-xmd
sudo chown -R vectra:vectra /opt/vectra-xmd/private /opt/vectra-xmd/auth
sudo chmod 0755 /opt/vectra-runtime /opt/vectra-runtime/bin
sudo chmod 0755 /opt/vectra-runtime/bin/node
```

The service account needs read/execute access to application files and write access only to `private` and `auth`.

Install `deployment/vectra.service.example` as `/etc/systemd/system/vectra.service`. Review the paths and values before enabling it. The unit explicitly enables hosted pairing and caps concurrent sessions at three.

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now vectra
sudo systemctl status vectra --no-pager
curl -fsS http://127.0.0.1:8787/health
```

## Nginx integration

Back up the active HTTPS site file first. Add the contents of
`deployment/nginx-pairing-location.example` **inside the existing HTTPS
server block** for your domain. Do not replace the server block: preserve
existing Xray locations and TLS certificate directives. The snippet forwards
only `/pair/` to the loopback service and leaves all other routes unchanged.

For request throttling, install `deployment/nginx-pairing-rate-limit.example`
under `/etc/nginx/conf.d/` (Ubuntu includes this directory from inside
`http {}`). The HTTPS location snippet already applies that zone only to
`/pair/api/start`. Add the zone only once; never place it inside a
`server {}` block.

Validate before reloading:

```sh
sudo nginx -t
sudo systemctl reload nginx
```

## Verification

```sh
curl -i http://127.0.0.1:8787/pair/
curl -i https://YOUR_DOMAIN/pair/
curl -i https://YOUR_DOMAIN/pair/app.js
curl -i https://YOUR_DOMAIN/pair/style.css
curl -i https://YOUR_DOMAIN/health
```

The last route should remain whatever the existing site configured; it is not
a Vectra endpoint. The pairing API is same-origin and must not be given a
public CORS policy.

## Pairing acceptance test

1. Open `https://YOUR_DOMAIN/pair/`.
2. Enter a WhatsApp number in international format (for Kenya, e.g. `2547XXXXXXXX`).
3. On the phone, open WhatsApp → Linked devices → Link a device → Link with phone number instead.
4. Enter the code shown on the page.
5. Keep the page open until it reports the bot online; then send `!ping` in the bot's self-chat.

Never share the pairing code, auth directory, or session credentials. Test using
a WhatsApp account you control. A successful HTTP health check does not prove
WhatsApp pairing; the final acceptance test must complete on the phone.

## Operations

- Logs: `sudo journalctl -u vectra -f`
- Restart: `sudo systemctl restart vectra`
- Stop: `sudo systemctl stop vectra`

Do not run the legacy `index.js`/PM2 process as a substitute for this hosted
multi-user service. Keep the existing Xray service and routes unchanged.
