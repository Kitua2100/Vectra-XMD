# Vectra-XMD

The `development/multi-user` branch includes a private dashboard for managing
assigned WhatsApp sessions and linking them with a phone-number code or QR code.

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
