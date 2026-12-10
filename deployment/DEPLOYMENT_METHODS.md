# Vectra-XMD deployment methods

This guide separates deployment methods that are documented and usable today from targets that still need engineering and live validation. Vectra-XMD maintains WhatsApp Web sessions and private credentials. A host must provide a continuously running Node.js process, persistent writable storage, outbound connectivity, and safe backups.

## Deployment support matrix

| Method | Status | Recommended use | Notes |
|---|---|---|---|
| Termux (Android) | Local workflow documented | Android phone hosting, development and personal testing | Android may suspend processes; not a reliable public host. |
| Ubuntu VPS | Documented | General Linux production hosting | Preferred self-hosted environment for the multi-user service. |
| Oracle Cloud Ubuntu | Documented | Our current primary production deployment | Follow the Ubuntu/systemd runbook; never expose port 8787. |
| Docker / Compose | Image build and isolated Oracle restart-persistence test passed; live pairing and backup/restore pending | Portable container deployment | Current `main` uses `Dockerfile` and `compose.yaml`; the isolated test verified login, ownership recovery and auth-volume persistence after restart. |
| Render | Evaluation candidate; not live-session certified | Managed cloud hosting | Paid persistent disks support one service instance only; use a single session-owning worker and test disk permissions, redeploy downtime and recovery. |
| Railway | Evaluation candidate; not live-session certified | Managed deployment | Volumes persist but prevent replicas and cause redeploy downtime; verify non-root volume permissions before considering live sessions. |
| Koyeb | Evaluation only; volume feature is preview | Alternative managed cloud hosting | Volumes are currently preview, limited to 1–10 GB and one service instance; region and recovery constraints must be tested. |
| Fly.io Machines + Volumes | First managed-container candidate; validation pending | Container hosting with attached persistent storage | Root disk is ephemeral; a volume attaches to one Machine and is not replicated. Current separate auth/private paths need a single-volume data-root option before a safe deployment test. |
| AWS ECS / Fargate | Architecture evaluation; no live test | Managed container hosting | Use EFS for durable session data, not Fargate task ephemeral storage. Enforce one session owner and test EFS file semantics, replacement and restore. |
| DigitalOcean App Platform | Deferred until external storage architecture | Managed web services and workers | No mounted persistent volumes; local files are ephemeral. Requires durable external AuthStore/state adapters and coordinated workers. DigitalOcean Droplets remain a separate VPS option. |
| Google Cloud Run | Deferred until external storage and worker architecture | Managed container hosting | Cloud Storage FUSE is not fully POSIX and does not provide file locking; WebSockets have request timeouts. Requires external durable AuthStore, reconnect handling and coordinated always-on workers. |
| Hetzner Cloud VPS | Documented via generic VPS path; not separately tested | Lower-level VPS hosting | Use Ubuntu/systemd or Docker with persistent local/attached storage, firewalling and backups. |
| Coolify / CapRover / Dokku | Conditional / unverified | Self-hosted PaaS on your own VPS | Must preserve Docker volumes, run a single session-owning worker and keep management routes private. |
| Kubernetes / k3s | Later roadmap; not in current deployment scope | Advanced orchestration | Future work: StatefulSets/PVCs, external secrets, network policies, per-session ownership/leases, disruption handling and tested restore/failover. |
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

## D. Docker / Compose (CI and Oracle isolated restart-persistence test passed)

The Docker implementation now on `main` passes its GitHub Actions checks. An isolated Oracle Cloud run also passed container health, test-user login, session-ownership recovery, and authentication-volume persistence after a container restart. This does not yet certify live WhatsApp pairing or backup restoration.

This is CI validation, not live WhatsApp certification. Oracle staging must still verify host bind-mount permissions, dashboard provisioning, QR and phone-number pairing with a test account, controlled restart recovery, user isolation, and encrypted backup/restore. Keep the existing systemd production service and its auth/private directories untouched during staging.

The current `compose.yaml` runs the Node image as its unprivileged `node` user, stores auth and private data in separate named Docker volumes, publishes host port `8788` on loopback only, drops Linux capabilities, enables `no-new-privileges`, configures a health check, and rotates container logs. It does not currently enable a read-only root filesystem. See the [Docker deployment guide](DOCKER_DEPLOYMENT.md).

## E. Render (managed cloud hosting)

Render supports persistent disks on paid web services, private services and background workers. Only files under the configured mount path persist. A disk is attached to one service instance, prevents scaling that service to multiple instances, and causes a short interruption during redeploy because Render stops the old instance before starting the replacement.

This makes a single background worker a possible evaluation target, but not a production-certified deployment. The current app writes to two separate directories, so confirm that both can be placed under one disk mount (or refactor the paths to a shared configurable data root). Test non-root ownership, graceful shutdown, outbound WhatsApp connectivity, restart/redeploy recovery, encrypted backup/restore and restricted pairing-only routing. Never run two active workers for the same session.

Official reference: [Render persistent disks](https://render.com/docs/disks).

## F. Railway (managed deployment)

Railway volumes persist across deployments and restarts, but a service with a volume cannot use replicas. Railway also prevents overlapping deployments that mount the same volume, so redeployments cause downtime. A service can have only one volume. The current Docker image runs as UID 1000, while Railway documents volume ownership/permission issues for non-root images; do not solve this by casually running Vectra as root.

Railway is a candidate for a single session-owning worker only after volume ownership can be made secure, both auth and private state fit under the same mount, and backup/restore, graceful shutdown and outbound connectivity are tested. Do not attach a live WhatsApp session until those gates pass.

Official references: [Railway volumes](https://docs.railway.com/volumes) and [volume limitations](https://docs.railway.com/volumes/reference).

## G. Koyeb (alternative managed hosting)

Koyeb local instance storage is ephemeral. Koyeb Volumes provide persistent block storage, but are currently in public preview and documented as suitable for testing only. Current limits include 1–10 GB capacity, availability in Washington, D.C. and Frankfurt, and a scale limit of one service instance. Redeployments with a volume may incur downtime; volumes are tied to a service and are not automatically redundant.

Treat Koyeb as a non-production evaluation target until the volume feature is generally available and Vectra has passed pairing, restart, backup/restore and ownership tests. Keep one session-owning worker and maintain independent backups.

Official references: [Koyeb Volumes](https://www.koyeb.com/docs/reference/volumes) and [local SSD storage](https://www.koyeb.com/docs/reference/storage).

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

Fly.io is the first managed-container candidate to validate after the Oracle Docker test. A Machine's root filesystem is temporary. Fly Volumes are persistent, encrypted at rest and snapshotted daily, but each volume attaches to one Machine and Fly does not replicate volume contents between Machines.

**Current Vectra compatibility gap:** the runtime currently stores credentials under auth/ and application/user state under private/. Fly's documented one-volume-per-Machine model means the app needs a configurable shared data root (for example, /data/auth and /data/private) before the container can use one volume safely. Do not mount a volume over /app, because that would hide the application code.

After that change, test one Machine and one session-owning worker first. Validate volume attachment after replacement, outbound WhatsApp connectivity, pairing, graceful shutdown, snapshots plus an independent encrypted backup, and restore to a separate test volume. Do not scale a second Machine to own the same session without distributed ownership and replication.

Official references: [Fly Volumes](https://fly.io/volumes/) and [volume management](https://fly.io/docs/volumes/volume-manage/).

## J. AWS ECS / Fargate (managed containers)

ECS/Fargate is a strong enterprise hosting candidate, but it needs an explicit storage and worker design. Fargate task ephemeral storage (20 GiB by default, configurable up to 200 GiB on supported platform versions) is temporary and must not hold Baileys credentials or private account state. ECS supports persistent EFS volumes on Fargate; EBS behavior differs, and EBS attached to a task maintained by an ECS service is documented as ephemeral.

Use EFS only after testing the file operations used by Baileys and the JSON stores, including atomic replacement, concurrent access and recovery. Enforce one active owner per WhatsApp session through a database-backed lease/worker coordinator; do not start duplicate socket owners just because the file system is shared. Inject secrets at runtime, restrict network ingress, allow required outbound connectivity, and test task replacement, graceful shutdown, encrypted backup and restore.

Official references: [ECS storage options](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/using_data_volumes.html), [Fargate task storage](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-storage.html), and [Fargate task definitions](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-tasks-services.html).

## K. DigitalOcean App Platform

Defer App Platform until the storage architecture is externalized. DigitalOcean documents that App Platform does not support persistent volumes; local filesystem changes are lost on deployment/replacement, and horizontally scaled instances each have separate filesystems. A mounted path cannot solve this on App Platform.

Required before reconsideration: durable AuthStore and application-state adapters, transactional/concurrency-safe storage, a single coordinated session-owning worker, external secret management, outbound connectivity checks, and encrypted backup/restore. A DigitalOcean Droplet is different: it can use the existing Ubuntu VPS deployment path today, but that is not App Platform validation.

Official references: [App Platform storage](https://docs.digitalocean.com/products/app-platform/how-to/store-data/) and [App Platform limits](https://docs.digitalocean.com/products/app-platform/details/limits/).

## L. Google Cloud Run

Defer Cloud Run until Vectra has a durable external AuthStore and a dedicated worker/ownership architecture. Cloud Run can mount Cloud Storage buckets through Cloud Storage FUSE, but Google explicitly documents that this is not a fully POSIX-compliant filesystem and does not provide concurrency control/file locking for concurrent writes to the same file. That is not a safe drop-in replacement for Baileys multi-file auth and local JSON stores.

Cloud Run WebSockets are supported, but streams remain subject to the service request timeout (up to 60 minutes) and clients must reconnect. This concerns HTTP WebSocket clients; the more fundamental Vectra requirement is a continuously available, coordinated outbound WhatsApp socket worker that is not duplicated or scaled to zero unexpectedly. Use a database/object storage design with transactional updates, explicit worker leases, reconnection and tested failover rather than treating a bucket mount as a POSIX disk.

Official references: [Cloud Storage volume mounts and limitations](https://docs.cloud.google.com/run/docs/configuring/services/cloud-storage-volume-mounts) and [Cloud Run WebSockets](https://docs.cloud.google.com/run/docs/triggering/websockets).

## M. Hetzner Cloud VPS

Hetzner Cloud is another VPS provider, not a separate application runtime. Use the Ubuntu VPS procedure in section A, or install Docker and follow the Docker guide after it is certified. Keep auth/ and private/ on persistent storage, restrict SSH and firewall access, and configure independent encrypted backups. Hetzner volumes are attached block storage; verify mount behavior and include attached volumes in the backup plan because server backups do not include attached volumes.

Official references: [Hetzner Cloud documentation](https://docs.hetzner.com/cloud/) and [Volumes overview](https://docs.hetzner.com/cloud/volumes/overview/).

## N. Self-hosted PaaS: Coolify, CapRover and Dokku

These platforms can simplify deployments on a VPS, but they do not remove the operator's responsibility for persistent storage, networking or security. Treat them as conditional Docker-based hosting, not as certified Vectra-XMD providers. Verify persistent mounts for both private directories, disable unintended replicas, keep the management API private, configure TLS only for approved pairing routes, and test restart recovery and encrypted backup restoration.

## O. Kubernetes / k3s (later roadmap)

Kubernetes and k3s are deliberately deferred. They are not part of the current deployment validation cycle. When the platform is ready, the design should include StatefulSets or a purpose-built worker controller, persistent volume claims, external secret management, restrictive network policies and database-backed per-session leases/ownership. Each WhatsApp session must have exactly one active socket owner; multiple replicas must never mount and mutate the same credentials without a coordinated design.

Future validation must cover pod/node loss, volume reattachment, rolling updates, disruption budgets, rescheduling, backup/restore and failover. Start with a single-node k3s lab only after the storage and worker architecture is provider-independent.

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
