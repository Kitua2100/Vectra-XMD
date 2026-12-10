# Vectra-XMD deployment methods

This guide separates deployment methods that are documented and usable today from targets that still need engineering and live validation. Vectra-XMD maintains WhatsApp Web sessions and private credentials. A host must provide a continuously running Node.js process, persistent writable storage, outbound connectivity, and safe backups.

## Deployment support matrix

| Method | Status | Recommended use | Notes |
|---|---|---|---|
| Ubuntu VPS + systemd | Documented | Production self-hosting | Preferred for the current multi-user service. |
| Oracle Cloud Ubuntu | Documented | Current reference deployment | Follow the Ubuntu/systemd runbook; never expose port 8787. |
| Termux (Android) | Local workflow documented | Development and personal testing | Android may suspend processes; not a reliable public host. |
| PM2 | Legacy process script exists | Legacy single-process bot only | npm start does not start the new multi-user service. |
| Docker / Compose | Planned, not validated | Future portable deployment | Requires a reviewed image, volumes, health checks and proxy design. |
| Render / Railway / Koyeb | Experimental, not certified | Evaluation only | Persistent storage and long-running process support must be verified. |
| Generic Node.js panels | Conditional / unverified | Advanced users | Must support Node.js 24, persistent storage and long-running workers. |

Do not label an untested provider officially supported. Update this matrix only after clean deployment, live pairing, restart recovery, isolation and backup/restore tests.

## A. Ubuntu VPS / Oracle Cloud (recommended)

Use this for the current multi-user management service and optional hosted pairing.

1. Provision Ubuntu and a dedicated unprivileged Linux account named vectra.
2. Install Node.js 24 and compatible npm.
3. Clone the reviewed repository into /opt/vectra-xmd.
4. Create private auth/ and private/ directories owned by vectra with mode 700.
5. Provision the dashboard owner using the trusted CLI while the service is stopped.
6. Install production dependencies using the lockfile: npm ci --omit=dev.
7. Configure and enable deployment/vectra.service.example with systemd.
8. Keep the management service bound to 127.0.0.1:8787.
9. For hosted pairing, configure a domain, TLS and the restricted pairing-only Nginx example. Never proxy the dashboard or management API publicly.
10. Run tests, release preflight, live pairing, restart recovery, isolation and backup/restore checks.

Full procedure: [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md).

## B. Termux (Android)

Termux is useful for development, testing and a personal bot session. It is not recommended as a public multi-user host because Android may suspend or kill background processes and mobile connectivity is not guaranteed.

    pkg update && pkg upgrade
    pkg install git nodejs-lts
    git clone https://github.com/Kitua2100/Vectra-XMD.git
    cd Vectra-XMD
    npm ci
    node --test tests/*.test.js

Use a separate test checkout and an account you own. Never copy production auth/, private/ or .env into a shared phone or upload them. For the multi-user dashboard, provision an account and session with the trusted CLI, then start the local entry point:

    node src/app/provisionUser.js owner
    node src/app/manageSessions.js assign owner owner_phone
    node src/app/runLocal.js

The local service is intended for local access. Do not bind it to all interfaces or expose it through a public tunnel. For remote access, use a private SSH tunnel to a secured VPS.

## C. PM2 (legacy process manager)

The package's start, stop and restart scripts currently target the legacy index.js process. They do not start src/app/runProductionLocal.js.

For the current multi-user service, prefer the supplied systemd unit. If an operator deliberately chooses PM2, create and review a dedicated ecosystem configuration for src/app/runProductionLocal.js, configure the same environment and private directories as systemd, and run PM2 as the unprivileged vectra account. Do not run both systemd and PM2 for the same instance.

## D. Docker / Compose (planned)

Container deployment is not yet certified. Do not use an improvised Dockerfile in production. A safe implementation must provide:

- A pinned Node.js 24 base image and reproducible lockfile install.
- A non-root user and read-only application filesystem.
- Separate persistent volumes for auth/ and private/, with restrictive host permissions.
- A health check that does not expose management routes.
- Runtime secrets, never secrets baked into image layers.
- Graceful SIGTERM handling and documented backup/restore.
- A reviewed networking design. The current production entry point binds to loopback; container port publishing must not be assumed to work without an explicit secure listener/proxy design.

## E. Managed PaaS (Render, Railway, Koyeb)

These are evaluation targets, not verified deployment recipes. Before supporting a provider, validate:

1. A continuously running service is permitted for the intended account and plan.
2. Persistent disk is available for both private data directories.
3. Deployments do not silently discard session credentials.
4. Outbound WhatsApp connectivity is not restricted.
5. The app terminates gracefully and recovers after restart.
6. HTTPS and pairing-only routing can be configured without exposing the dashboard or management API.
7. Backups can be encrypted, exported and restored.

Never deploy a live WhatsApp account to an ephemeral filesystem. Do not put credentials in build-time variables or source control.

## F. Generic Node.js hosting panels

Use only panels that support a persistent Node.js 24 process, environment variables, persistent writable directories, log access and graceful restarts. The current production entry point binds to loopback and expects a local reverse proxy. If a panel requires a public bind address, do not expose the management API as a workaround; use a reviewed adapter and security review first.

## Release checklist for every new host

- [ ] Clean install from the lockfile on the target host.
- [ ] Test suite and release preflight pass.
- [ ] Service runs as an unprivileged account.
- [ ] Private data directories persist and have restrictive permissions.
- [ ] Management API is not publicly reachable.
- [ ] TLS and pairing-only routing are verified, if hosted pairing is enabled.
- [ ] Live QR and phone-number pairing work on an owned test account.
- [ ] Credentials survive a controlled restart.
- [ ] Two users cannot access each other's sessions or pairing material.
- [ ] Encrypted backup and restore are tested.
- [ ] Logs, alerts, rollback and incident response are documented.
- [ ] Provider policy and WhatsApp integration risks are reviewed.

Baileys is an unofficial WhatsApp Web integration. It is not the official WhatsApp Business Platform and may carry account or service continuity risks. Evaluate the official platform for business-critical deployments.
