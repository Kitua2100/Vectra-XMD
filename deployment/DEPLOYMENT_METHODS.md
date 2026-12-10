# Vectra-XMD deployment methods

This guide separates deployment methods that are documented and usable today from targets that still need engineering and live validation. Vectra-XMD maintains WhatsApp Web sessions and private credentials. A host must provide a continuously running Node.js process, persistent writable storage, outbound connectivity, and safe backups.

## Deployment support matrix

| Method | Status | Recommended use | Notes |
|---|---|---|---|
| Termux (Android) | Local workflow documented | Android phone hosting, development and personal testing | Android may suspend processes; not a reliable public host. |
| Ubuntu VPS | Documented | General Linux production hosting | Preferred self-hosted environment for the multi-user service. |
| Oracle Cloud Ubuntu | Documented | Our current primary production deployment | Follow the Ubuntu/systemd runbook; never expose port 8787. |
| Docker / Compose | Implementation in review; validation in progress | Portable container deployment | PR #43 adds a hardened multi-user image and Compose setup. CI and isolated Oracle validation must pass before production certification. |
| Render | Evaluation only, not certified | Managed cloud hosting | Verify persistent disk, always-on worker availability, outbound connectivity and restart recovery. |
| Railway | Evaluation only, not certified | Managed deployment | Verify persistent volumes, service lifecycle, networking and recovery before live sessions. |
| Koyeb | Evaluation only, not certified | Alternative managed cloud hosting | Verify persistent storage, worker availability, outbound connectivity and recovery. |
| Fly.io Machines + Volumes | Evaluation only, promising fit | Container hosting with attached persistent storage | Each volume attaches to one Machine; design single-session ownership, failover and independent backups. |
| AWS ECS / Fargate | Evaluation only, architecture required | Managed container hosting | Use persistent EFS for session data; task-local ephemeral storage is not sufficient. Validate single-worker ownership and recovery. |
| DigitalOcean App Platform | Not suitable with current local-file storage | Managed web services and workers | App Platform does not support mounted volumes; local files are ephemeral. Requires external durable AuthStore and state adapters. |
| Google Cloud Run | Not suitable with current local-file storage | Request-driven container hosting | No persistent instance disk; WebSockets have request timeouts. Requires external durable storage, reconnect handling and worker coordination. |
| Hetzner Cloud VPS | Documented via generic VPS path; not separately tested | Lower-level VPS hosting | Use Ubuntu/systemd or Docker with persistent local/attached storage, firewalling and backups. |
| Coolify / CapRover / Dokku | Conditional / unverified | Self-hosted PaaS on your own VPS | Must preserve Docker volumes, run a single session-owning worker and keep management routes private. |
| Kubernetes / k3s | Advanced / unverified | Cluster/container orchestration | Requires persistent volume claims, secrets management, one-owner session scheduling and tested failover; not a beginner deployment path. |
| Node.js hosting panels | Conditional / unverified | Panel-based Node.js hosting | Must support Node.js 24, persistent storage, environment variables and long-running workers. |
| PM2 | Legacy process script exists | Linux process management | Current npm start targets legacy index.js; a dedicated multi-user ecosystem config is required. |
| systemd | Documented and recommended | Production Linux service management | Current recommended manager for the Oracle/Ubuntu multi-user service. |
| Heroku | Blocked for live sessions / not certified | Future managed deployment after architecture changes | Dyno filesystem is ephemeral; current runtime stores credentials and private state on local disk and binds to loopback. |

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

## E. Render (managed cloud hosting)

Render is an evaluation target, not a verified deployment recipe. Before supporting it, validate:

1. A continuously running service is permitted for the intended account and plan.
2. Persistent disk is available for both private data directories.
3. Deployments do not silently discard session credentials.
4. Outbound WhatsApp connectivity is not restricted.
5. The app terminates gracefully and recovers after restart.
6. HTTPS and pairing-only routing can be configured without exposing the dashboard or management API.
7. Backups can be encrypted, exported and restored.

Never deploy a live WhatsApp account to an ephemeral filesystem. Do not put credentials in build-time variables or source control.

## F. Railway (managed deployment)

Railway is an evaluation target, not a verified deployment recipe. Validate persistent volumes for both auth/ and private/, always-on worker behavior, outbound WhatsApp connectivity, graceful shutdown, HTTPS pairing-only routing, encrypted backups and restore. Do not assume a default service filesystem is durable.

## G. Koyeb (alternative managed hosting)

Koyeb is an evaluation target, not a verified deployment recipe. Validate persistent storage, long-running worker availability, outbound WhatsApp connectivity, graceful shutdown, HTTPS pairing-only routing, encrypted backups and restore. Do not deploy live sessions until credentials and private state survive replacement and restart tests.

## H. Heroku

Heroku is a valid deployment target to evaluate, but the current Vectra-XMD multi-user runtime is **not ready for a safe live-session deployment on Heroku**.

Heroku dynos have ephemeral filesystems. Files written by a running dyno are discarded when it restarts or is replaced, and separate dynos do not share local files. Vectra currently stores WhatsApp credentials and private account/session metadata under local auth/ and private/ directories. A deploy using the current implementation could therefore lose linked WhatsApp sessions during dyno cycling or release replacement. Heroku also expects a web process to listen on the port supplied by its PORT environment variable, whereas the current production entry point binds to 127.0.0.1:8787 behind a separately managed reverse proxy.

Before enabling Heroku for real users, implement and test all of the following:

1. A durable AuthStore adapter that stores Baileys multi-file credentials and key updates in durable external storage (for example encrypted object storage), with atomic writes, concurrency control and safe recovery.
2. Durable shared ownership, user, preferences and audit state. Use a managed database rather than local JSON files.
3. A single-session-owner/worker design or distributed coordination so two dynos cannot open the same WhatsApp session simultaneously.
4. Separate Heroku web and worker process types. The web process must bind to 0.0.0.0:$PORT and expose only the reviewed HTTPS pairing interface; the worker owns WhatsApp sockets and must not serve public management routes.
5. Secret management through Heroku config vars, encrypted external backups, restore tests, and graceful SIGTERM handling.
6. Live tests for pairing, credential updates, dyno restart/cycling, deploy/release replacement, failover, user isolation and backup restoration.

Do not attempt to solve the storage issue by putting auth/ or private/ in the slug, committing credentials, or relying on a dyno's writable filesystem. Do not scale multiple workers until session ownership is coordinated.

After the architecture work is complete, the deployment workflow will use the Heroku CLI or GitHub integration, a reviewed Procfile with explicit web/worker process types, config vars, and a verified external storage service. The commands below are only a generic Heroku CLI workflow and are **not a deploy recipe for the current Vectra runtime**:

    heroku login
    heroku create YOUR_APP_NAME
    heroku buildpacks:set heroku/nodejs -a YOUR_APP_NAME
    heroku config:set NODE_ENV=production -a YOUR_APP_NAME
    git push heroku YOUR_BRANCH:main
    heroku logs --tail -a YOUR_APP_NAME

Do not run this generic sequence against the current repository as a live WhatsApp deployment. It is included to document the platform workflow only; the required Procfile, PORT listener, durable storage adapter and worker coordination have not yet been implemented or validated.

Heroku platform references:
- [Preparing a codebase for Heroku deployment](https://devcenter.heroku.com/articles/preparing-a-codebase-for-heroku-deployment)
- [Heroku dyno filesystem behavior](https://devcenter.heroku.com/articles/dyno-isolation)
- [How Heroku works](https://devcenter.heroku.com/articles/how-heroku-works)

## I. Fly.io Machines and Volumes (managed container hosting)

Fly.io is an evaluation target. A Fly Machine's root filesystem is temporary; session credentials and private state must be mounted on a persistent Fly Volume. A volume attaches to one Machine and is not automatically replicated. Start with one Machine and one session-owning worker. Validate volume attachment after deploy/replacement, backups, restore, outbound WhatsApp connectivity and controlled restart before enabling live users. Do not scale multiple Machines against the same logical session without explicit distributed ownership.

Official reference: [Fly Volumes](https://fly.io/volumes/).

## J. AWS ECS / Fargate (managed containers)

AWS ECS/Fargate is an evaluation target for a future container deployment. Do not store Baileys credentials or private account data in task ephemeral storage. Use a persistent storage design such as Amazon EFS, and keep a single coordinated owner for each WhatsApp session. Define task replacement, graceful shutdown, secret injection, network egress, encrypted backups and restore procedures. EBS persistence behavior differs between standalone tasks and tasks managed by a service, so do not assume a service task's attached EBS data will survive replacement.

Official references: [ECS data volumes](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/using_data_volumes.html) and [Fargate storage FAQ](https://aws.amazon.com/fargate/faqs/).

## K. DigitalOcean App Platform

DigitalOcean App Platform can run web services and background workers from a repository or container image, but it does not currently provide mounted persistent volumes. Its local container filesystem is ephemeral and is reset when instances are replaced or redeployed. Therefore it is **not suitable for the current local-file AuthStore and private JSON stores**. Reconsider only after durable external AuthStore and application-state adapters exist, with encryption, concurrency control, backup/restore and a single session-owning worker.

Official references: [App Platform storage](https://docs.digitalocean.com/products/app-platform/how-to/store-data/) and [worker components](https://docs.digitalocean.com/products/app-platform/how-to/manage-workers/).

## L. Google Cloud Run

Cloud Run supports WebSockets, but WebSocket connections remain subject to the configured request timeout, and Cloud Run instances do not have persistent disk storage. The current runtime's local auth/ and private/ directories therefore cannot be used for live sessions on Cloud Run. Treat this as blocked until credentials and private state are externalized, reconnect behavior is robust, and a separate coordinated worker architecture is available. Validate scale-to-zero, instance replacement, timeout handling and session ownership before any live-account test.

Official references: [Cloud Run WebSockets](https://docs.cloud.google.com/run/docs/triggering/websockets) and [instance management and storage behavior](https://docs.cloud.google.com/run/docs/instances/create-and-manage-instances).

## M. Hetzner Cloud VPS

Hetzner Cloud is another VPS provider, not a separate application runtime. Use the Ubuntu VPS procedure in section A, or install Docker and follow the Docker guide after it is certified. Keep auth/ and private/ on persistent storage, restrict SSH and firewall access, and configure independent encrypted backups. Hetzner volumes are attached block storage; verify mount behavior and include attached volumes in the backup plan because server backups do not include attached volumes.

Official references: [Hetzner Cloud documentation](https://docs.hetzner.com/cloud/) and [Volumes overview](https://docs.hetzner.com/cloud/volumes/overview/).

## N. Self-hosted PaaS: Coolify, CapRover and Dokku

These platforms can simplify deployments on a VPS, but they do not remove the operator's responsibility for persistent storage, networking or security. Treat them as conditional Docker-based hosting, not as certified Vectra-XMD providers. Verify persistent mounts for both private directories, disable unintended replicas, keep the management API private, configure TLS only for approved pairing routes, and test restart recovery and encrypted backup restoration.

## O. Kubernetes / k3s

Kubernetes and lightweight k3s are advanced options, not the recommended first deployment path. A safe design needs persistent volume claims, Kubernetes Secrets or an external secrets manager, restricted service accounts and network policies, plus scheduling or distributed locking that guarantees only one worker owns a WhatsApp session. A Deployment with multiple replicas must not open the same session concurrently. Validate node loss, pod replacement, storage reattachment, backup and restore before production use.

## P. Generic Node.js hosting panels

Use only panels that support a persistent Node.js 24 process, environment variables, persistent writable directories, log access and graceful restarts. The current production entry point binds to loopback and expects a local reverse proxy. If a panel requires a public bind address, do not expose the management API as a workaround; use a reviewed adapter and security review first.

## Q. systemd (production Linux service management)

systemd is the recommended process manager for the current Ubuntu VPS and Oracle Cloud deployment. It starts the multi-user production entry point, restarts it according to the unit policy, runs it under the dedicated unprivileged vectra account, and provides centralized logs through the system journal.

Use the maintained unit template at [vectra.service.example](vectra.service.example) and the full [production deployment guide](PRODUCTION_DEPLOYMENT.md). Keep the service bound to 127.0.0.1:8787; expose only the reviewed pairing routes through the reverse proxy. Do not run the same instance under systemd and PM2 simultaneously.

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
