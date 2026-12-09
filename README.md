# Vectra-XMD

The `main` branch includes a private dashboard for managing
assigned WhatsApp sessions and linking them with a phone-number code or QR code.

## Deployment

For the hosted pairing deployment, service hardening, backups, TLS/Nginx setup, validation gates, and rollback steps, follow [the production deployment runbook](deployment/PRODUCTION_DEPLOYMENT.md). Do not expose the management listener directly to the internet.

## Start the management service

On your Ubuntu server, enter the Vectra-XMD checkout and use Node.js 24
(tested with 24.22.3). Install dependencies from the lockfile:

```sh
cd ~/projects/Vectra-XMD
node --version
npm ci --omit=dev
```

With the service stopped, provision a dashboard account and assign a session
once. The first command prompts for a password.

```sh
node src/app/provisionUser.js owner
node src/app/manageSessions.js assign owner owner_phone
```

Start the service from the same checkout:

```sh
NODE_ENV=production node src/app/runProductionLocal.js
```

In a second server shell, check `curl -fsS http://127.0.0.1:8787/health`.
For access from Termux or a laptop, open an SSH tunnel with your usual SSH key
and server address:

```sh
ssh -N -L 127.0.0.1:8787:127.0.0.1:8787 ubuntu@YOUR_SERVER_IP
```

Leave the tunnel running and open <http://127.0.0.1:8787/dashboard/> on the
device running SSH. Keep port 8787 private.

## Link WhatsApp

1. Sign in. Your session opens automatically if you have one assigned session.
2. Enter your WhatsApp number with its country code, for example
   `+254712345678`, and select **Link WhatsApp**. The dashboard starts the
   session when needed and requests a pairing code.
3. On your primary phone, open WhatsApp and go to **Linked devices → Link a
   device → Link with phone number instead**. Enter the displayed code.
4. Confirm the session shows **connected** and WhatsApp lists the linked device.

For QR pairing, open the dashboard on a second screen, select **Connect**, and
select **Show QR** once the QR is available. Scan it from **Linked devices** on
your phone. Keep pairing codes, QR codes, and the `auth/` and `private/`
directories private.

## Run tests

```sh
node --test tests/*.test.js
```

## Host a shareable pairing page

The hosted pairing flow is opt-in. It creates an isolated session for each
successful link and keeps its credentials on your server. Users enter their
phone number at the pairing URL, confirm the code in WhatsApp, and can test
their bot with `.ping` in their WhatsApp self-chat. The hosted runtime
intentionally uses only the isolated built-in command router and currently
supports `.ping` and `.help` (or the configured prefix). Legacy plugins are
not loaded into hosted sessions.

Set `VECTRA_HOSTED_PAIRING=1` on the management process and run it as a
persistent service. Use [the pairing-only Nginx example](deployment/nginx-pairing.conf.example)
with your pairing hostname and TLS certificate. Share the resulting
`https://YOUR_PAIRING_HOST/pair/` URL. The public-facing site serves only
the pairing page and its endpoints. The dashboard and management API stay on
loopback. Run a real-account pairing test before sharing the URL.

Unfinished pairing slots expire automatically. Hosted sessions reconnect
from private credentials on service restart and count toward
`VECTRA_MAX_SESSIONS` (default 3). To retire a hosted session, unlink the
linked device in WhatsApp, stop the service, and use the trusted admin CLI to
revoke the session. Hosted session IDs appear in
`node src/app/manageSessions.js list`. Keep the `private/` and `auth/`
directories restricted.
