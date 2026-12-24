# Vectra-XMD

The `main` branch includes a private dashboard for managing
assigned WhatsApp sessions and linking them with a phone-number code or QR code.

## Connect your WhatsApp account

**For people joining an existing Vectra server:** you do not need to install Node.js,
clone this repository, or open an SSH tunnel. Ask the Vectra server owner for the
official HTTPS pairing address. Only use a link supplied by the owner.

1. Open the pairing address in your phone's browser.
2. Enter your WhatsApp number with the country code (for example, `+254712345678`).
3. Select **Link WhatsApp** and wait for the pairing code to appear.
4. In WhatsApp, open **Linked devices → Link a device → Link with phone number instead**.
5. Enter the code shown on the pairing page and wait for the page to report **connected**.
6. Keep the pairing page private while linking. Never share your pairing code or QR image.

If the owner provides QR pairing instead, open **Linked devices → Link a device**
in WhatsApp and scan the QR shown on the trusted pairing page.

**Can't connect?** Check that the number includes its country code, request a fresh
code if the displayed one expires, and ask the server owner to check that hosted
pairing is enabled and the service is online. Never send your WhatsApp verification
code, pairing code, QR image, or session files to anyone.

> **Server-owner note:** A public pairing URL is not automatically available just
> because this repository is installed. Configure a real hostname, HTTPS/TLS,
> the hosted pairing service, and the pairing-only Nginx route first. Complete the
> live-account and isolation checks in the production runbook before sharing that URL.
> Until then, access is limited to the private dashboard setup described below.

## Vercel web platform

The Vercel-ready public web experience is in `web/`. It is intentionally deployed
separately from the WhatsApp runtime. See
[the Vercel hybrid deployment guide](deployment/VERCEL_HYBRID.md) for project
configuration, the Oracle/Vercel boundary, and the staged dashboard rollout.
Do not deploy the Node.js WhatsApp runtime as a Vercel Function or expose the
management API directly to the public internet.

## Deployment

Choose an installation path using the [deployment methods guide](deployment/DEPLOYMENT_METHODS.md), which identifies currently documented methods and hosting targets that are still experimental. For production hosted pairing, service hardening, backups, TLS/Nginx setup, validation gates, and rollback, follow [the production deployment runbook](deployment/PRODUCTION_DEPLOYMENT.md). Do not expose the management listener directly to the internet.

## Pairing documentation

See the [WhatsApp pairing guide](deployment/PAIRING_GUIDE.md) for phone-number pairing, QR pairing, hosted pairing, reconnection, logout, troubleshooting, and security procedures.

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
npm test
```

## Host a shareable pairing page

The hosted pairing flow is opt-in. It creates an isolated session for each
successful link and keeps its credentials on your server. Users enter their
phone number at the pairing URL, confirm the code in WhatsApp, and can test
their bot with commands sent from the linked WhatsApp account. The hosted
runtime uses an isolated, explicitly registered command router; legacy plugins
are not loaded into hosted sessions.

Available hosted commands (replace the dot with your configured prefix):

- **General:** `.ping`, `.help`, `.menu`, `.commands`, `.alive`, `.uptime`, `.runtime`, `.info`, `.setprefix <prefix>`.
- **Owner contact and reports:** `.setowner <international-number>`, `.owner`, `.report <message>`, `.bug <message>`, `.request <message>`. Configure the contact separately for each linked account; these commands work only in self-chat.
- **Automation and mode:** `.mode private|public`, `.autostatus on|off` (aliases: `.autoview`, `.statusview`), `.autoread on|off`, `.alwaysonline on|off`, `.autotyping on|off`, `.autorecording on|off`, `.autoreact on|off`, `.anticall on|off`.
- **Utilities:** `.cal`, `.calc`, `.ebinary`, `.dbinary`, `.toqr`, `.readqr`.
- **Status saver:** `.statuses`, `.save <number|all>`, `.statusclear`, `.statussettings`. Saving is manual; status media is downloaded only on request and delivered only to the linked account's self-chat. The temporary per-session index expires after 24 hours and holds at most 100 image/video statuses.
- **GitHub information:** `.repo`, `.sc`, `.script`, `.githubstalk <username>`, `.ghstalk <username>`.
- **Group information:** `.gpinfo`, `.ginfo`, `.groupinfo`.
- **Group administration:** `.tagall`, `.hidetag <message>`,
  `.promote`, `.admin`, `.demote`, `.unadmin`, `.kick`, `.remove`,
  `.join <WhatsApp-invite-link-or-code>` (run in self-chat), `.exit` (run inside the group Vectra should leave), `.linkgc`, `.grouplink`, `.invite` (share link in group) or `.invite <international-number>` (send privately), `.add <international-number>`,
  `.revoke`, `.revokelink`, `.setdesc <description>`, `.setgroupname <name>`, `.group open|close`.

Automatic status viewing is enabled by default for hosted sessions. Use `.autostatus off` to stop marking contacts' WhatsApp statuses as viewed, and `.autostatus on` to enable it again. Auto-read is disabled by default; use `.autoread on` to mark incoming private and group messages as read, or `.autoread off` to disable it. Both preferences are saved per hosted session and restored after reconnects and service restarts.

In **private mode**, commands are accepted only from the linked WhatsApp account in its own self-chat; commands from other users and group commands are ignored. In **public mode**, commands can be sent by other users in direct chats and groups. Group moderation, tagging and group-setting commands still require the requester to be a group admin and Vectra to be a group admin. Owner-only controls such as mode changes, prefix changes, session automation settings, joining groups and leaving groups remain restricted to the linked account owner.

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
