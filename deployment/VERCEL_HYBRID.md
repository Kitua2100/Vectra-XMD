# Vercel + Oracle hybrid deployment

## Goal

Host the Vectra-XMD public web experience on Vercel while retaining the existing
Oracle VPS as the owner of WhatsApp sockets, Baileys credentials, persistent
session state and background workers.

This is a staged deployment. The Vercel static site in `web/` is ready for a
preview deployment. The full browser dashboard must not be exposed through
Vercel until its API authentication, origin/CSRF protections, session ownership,
rate limits and pairing-secret handling have passed a separate security review.

## Responsibility boundary

| Component | Host | Notes |
|---|---|---|
| Public landing page | Vercel | Static files from `web/`; no secrets required |
| Dashboard frontend | Vercel (next stage) | Browser UI only; authenticated API integration remains gated |
| Pairing and session API | Oracle VPS | Keep management listener on loopback; expose only reviewed routes |
| WhatsApp sockets and workers | Oracle VPS | Long-running process; do not deploy as Vercel Functions |
| Auth credentials and private data | Oracle persistent storage | Never place in Vercel environment variables, build output, Git, or browser storage |
| Backups | Encrypted off-server storage | Restrict access and test restoration |

## Create the Vercel project

1. Push/merge the reviewed branch after code review.
2. In Vercel, choose **Add New → Project** and import
   `Kitua2100/Vectra-XMD`.
3. Select the reviewed branch for the initial preview deployment.
4. Set the project root to the repository root.
5. The repository's `vercel.json` sets `framework: null` and
   `outputDirectory: web`; do not set the root directory to `web`.
6. No environment variables are required for the static landing page.
7. Deploy a preview and verify the homepage, CSS, mobile layout and external
   pairing link before assigning a production domain.

Vercel project configuration is committed in `vercel.json`. The build output
contains only the static `web/` directory, not the Node.js bot runtime,
`auth/`, `private/`, or server environment files.

## Pairing link

The landing page currently links to the existing pairing hostname:
`https://pair.jamrosea.duckdns.org/pair/`.

That hostname continues to terminate at the Oracle/Nginx pairing-only route.
It must not be changed to a general reverse proxy. The Nginx configuration
should expose only the specific pairing page and endpoints required by that
flow. The dashboard and management API remain private.

## Dashboard rollout gate

The existing dashboard in `src/dashboard/` is served by the Oracle management
service and is not yet a Vercel-hosted dashboard. Before moving its frontend to
Vercel, implement and verify all of the following:

- A dedicated, authenticated browser-facing API gateway; do not proxy all of
  port 8787 or create a catch-all rewrite to Oracle.
- Strong user authentication, secure cookie/session handling, CSRF protection
  where cookie auth is used, strict CORS allowlisting and origin validation.
- Per-user authorization for every session read/write/action; enforce ownership
  server-side, never trust a user/session ID supplied by the browser.
- Rate limits and abuse controls for login, pairing initiation, QR/code polling,
  connect/disconnect and other sensitive operations.
- Pairing codes and QR payloads must be scoped to the initiating authenticated
  user, short-lived, non-cacheable and excluded from logs/analytics.
- No credentials, Baileys auth state, private storage paths or privileged
  management secrets in Vercel environment variables or client bundles.
- Explicitly test login/logout, session expiry, cross-user isolation, CSRF/CORS,
  rate limiting, reconnect, browser refresh and failure handling.
- Preserve Oracle's current service, data directories, hostname and Nginx
  restrictions during development. Use an isolated staging service for tests.

Only after those checks pass should the dashboard frontend be deployed and
connected to a narrowly scoped API origin. Do not point Vercel rewrites at the
existing management listener as a shortcut.

## Production safety

- Do not change `/opt/vectra-xmd` or restart `vectra.service` as part of the
  Vercel website deployment.
- Do not put `auth/`, `private/`, SQLite databases, session files, pairing
  codes or secrets in GitHub or Vercel build artifacts.
- Keep Oracle port 8787 bound to loopback. Never open it in the cloud firewall.
- Keep exactly one active worker responsible for each WhatsApp session.
- Treat the current public site as a website and navigation layer, not proof
  that the remote dashboard or multi-user onboarding is production-ready.
