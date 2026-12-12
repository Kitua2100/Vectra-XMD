# Vectra-XMD WhatsApp pairing guide

This guide explains how an account owner links WhatsApp to a Vectra-XMD server. Pair only an account you own or are explicitly authorized to administer.

## Before pairing

- Obtain the pairing URL or dashboard address directly from the Vectra server administrator.
- Confirm the domain is the expected HTTPS hostname. Do not use pairing links posted by strangers.
- Keep the browser page private. A pairing code or QR code is a temporary credential.
- Never send pairing codes, QR screenshots, WhatsApp verification codes, auth/ files or private/ files to anyone.

## Method 1: Phone-number pairing (recommended for remote users)

1. Open the official Vectra pairing page supplied by the server administrator, or sign in to the private dashboard through the approved access method.
2. Enter the WhatsApp phone number in international format, including country code. Example for Kenya: +254712345678. Do not add a leading local zero after the country code.
3. Select Link WhatsApp and wait for the pairing code.
4. On the primary phone, open WhatsApp.
5. Open Linked devices → Link a device → Link with phone number instead. Labels can vary by WhatsApp version.
6. Enter the code displayed by Vectra.
7. Return to the Vectra page and wait until it reports the session as connected.
8. Confirm the new linked device appears in WhatsApp's Linked devices list.

If the code expires, request a fresh code from the trusted Vectra page. Do not retry an expired code.

## Method 2: QR-code pairing

1. Open the private Vectra dashboard or trusted hosted pairing page.
2. Select the session you are authorized to manage and choose Connect / Show QR when available.
3. On the primary phone, open WhatsApp → Linked devices → Link a device.
4. Authenticate on the phone if requested, then scan the QR displayed on the trusted Vectra screen.
5. Wait for Vectra to report connected and verify the device appears in Linked devices.

Use a second screen when possible. Never send the QR image to another person or place it in a public group, issue, log or screenshot.

## Method 3: Hosted pairing page

Hosted pairing lets an administrator operate a pairing-only HTTPS page so users do not need to install Node.js or clone the repository.

For users:
1. Obtain the exact HTTPS pairing address from the server owner.
2. Open the page and follow the phone-number pairing instructions above.
3. Keep the page open until it confirms the connection.
4. Test the account using the limited hosted commands documented in the repository README.
5. Contact the server owner if the page reports an error; do not share pairing codes or QR images.

For server owners:
1. Complete the production deployment runbook.
2. Set VECTRA_HOSTED_PAIRING=1 only after the private service and reverse proxy are configured.
3. Use the restricted nginx-pairing.conf.example route. Do not proxy the dashboard or management API.
4. Configure TLS and request rate limits; confirm only pairing assets and required endpoints are reachable publicly.
5. Perform a real-account pairing test and verify pairing material is visible only to the initiating browser.
6. Confirm per-user session isolation, persistent credential recovery, restart behavior and backups before inviting users.

Pairing notifications are sent only after WhatsApp reports a successful connection. They contain confirmation and session metadata only, never pairing codes, QR payloads, or credentials. Notification delivery is best-effort and does not affect the connection.

A public URL is not proof that pairing is enabled or safe. The server owner must verify the live service and domain before sharing it.

## Reconnection and linked-device management

- If the phone temporarily loses internet, restore connectivity and allow the server's reconnection supervisor to recover the session.
- If the session remains disconnected, ask the administrator to inspect service health and sanitized logs.
- If WhatsApp reports that the linked device has been logged out, remove the stale device from WhatsApp Linked devices and follow the administrator's fresh-pairing procedure.
- To unlink Vectra, use WhatsApp → Linked devices → select the Vectra device → Log out, then notify the server administrator so the server-side session can be revoked.
- Do not manually delete credential files while the service is running.

## Troubleshooting

| Symptom | What to do |
|---|---|
| Invalid phone number | Enter the full international number, including country code. |
| Pairing code expired | Request a new code from the trusted Vectra page. |
| QR cannot be scanned | Refresh the pairing flow to obtain a current QR; check brightness and camera focus. |
| Page never reports connected | Contact the administrator to check service health and sanitized logs. |
| Session disconnects after restart | Check persistent storage, permissions and recovery logs. |
| Pairing page unavailable | Verify DNS, TLS, Nginx and the local health endpoint. |
| Another user can see your session | Stop using the service and report it immediately; the administrator must disable hosted pairing and investigate. |

## Privacy and security

- Pair only your own account or an account you are authorized to manage.
- Never share a pairing code, QR image, WhatsApp OTP, password, access token or session directory.
- The server operator can control the bot process and may have access to session data. Use only an operator you trust.
- Server owners must restrict auth/ and private/, encrypt backups, limit administrator access and redact secrets from logs.
- Baileys is an unofficial WhatsApp integration. It is not the official WhatsApp Business API and may carry account or service continuity risks.
