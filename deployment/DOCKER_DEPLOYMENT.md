# Vectra-XMD Docker deployment

This guide matches the current `main` branch files: `Dockerfile` and `compose.yaml`. It runs the multi-user management service, not the legacy `index.js` entry point.

## What is validated

The image has been built on Oracle Cloud and the isolated restart-persistence smoke test passed. That test verified health, login, session ownership recovery, and auth-volume persistence after a container restart.

This is **not** proof of live WhatsApp pairing, two-user isolation under real accounts, host-reboot recovery, or backup restoration. Complete those checks with a separate test account and isolated data before production migration.

## Security and storage

- The container runs as the unprivileged `node` user.
- `auth/` and `private/` are stored in separate named Docker volumes at `/data/auth` and `/data/private`.
- The host publishes the management listener on `127.0.0.1:8788`; the container listens on port `8787`.
- Linux capabilities are dropped, `no-new-privileges` is enabled, and temporary files use a bounded tmpfs.
- Do not expose port 8788 or the management API directly to the internet.
- The current Compose file does not set a read-only root filesystem; do not describe it as read-only.

## Requirements

- Docker Engine and Docker Compose v2.
- Outbound network access from the container to WhatsApp.
- A persistent Docker data root with enough free disk space.
- A real hostname, TLS certificate, and reviewed pairing-only reverse proxy before making hosted pairing available to users.

## 1. Get and review the source

Clone the repository and pin the deployment to a reviewed commit or release tag:

```sh
git clone https://github.com/Kitua2100/Vectra-XMD.git
cd Vectra-XMD
git checkout main
```

For production, replace the moving branch with the exact reviewed commit SHA.

## 2. Configure hosted pairing

The current Compose file defaults `VECTRA_HOSTED_PAIRING` to `1`. Keep it disabled until HTTPS and the pairing-only reverse proxy are ready by creating a private `.env` file:

```dotenv
VECTRA_MAX_SESSIONS=3
VECTRA_HOSTED_PAIRING=0
```

Restrict the file:

```sh
chmod 600 .env
```

Do not store WhatsApp credentials, pairing codes, QR payloads, or user passwords in `.env`.

## 3. Validate, build and start

```sh
docker compose -f compose.yaml config --quiet
docker compose -f compose.yaml build --pull
docker compose -f compose.yaml up -d
docker compose -f compose.yaml ps
docker compose -f compose.yaml logs --tail=100 vectra
```

Check the local health endpoint:

```sh
curl -fsS http://127.0.0.1:8788/health
```

A healthy response confirms that the management process is responding. It does not prove that WhatsApp is paired or connected.

## 4. Provision a dashboard owner

Only do this once for a new, empty deployment. These commands use the same Compose service and named volumes as the running container:

```sh
docker compose -f compose.yaml run --rm --no-deps vectra node src/app/provisionUser.js owner
docker compose -f compose.yaml run --rm --no-deps vectra node src/app/manageSessions.js assign owner owner_phone
```

Replace `owner_phone` with the intended session identifier. Do not repeat provisioning or reassign an existing session without reviewing the current user and ownership records.

Hosted pairing creates its own isolated hosted user/session when a user completes the pairing flow; that is separate from provisioning the dashboard owner.

## 5. Private access and reverse proxy

Keep port 8788 bound to loopback. For administration, use an SSH tunnel. If enabling hosted pairing, configure TLS and the repository's pairing-only Nginx example, and point its upstream to `127.0.0.1:8788`. Expose only the approved `/pair/` assets and pairing API routes. Do not proxy the dashboard or general management API publicly.

After the reverse proxy is configured and tested, set `VECTRA_HOSTED_PAIRING=1` in the private `.env` file and recreate the service:

```sh
docker compose -f compose.yaml up -d
```

Never share a pairing URL until the real-account isolation tests have passed.

## 6. Restart and update

```sh
docker compose -f compose.yaml restart vectra
docker compose -f compose.yaml ps
curl -fsS http://127.0.0.1:8788/health
```

Before updating, make and verify an encrypted backup of both named volumes. Then update to a reviewed commit, rebuild, and check the health endpoint, logs, dashboard login, session ownership, and WhatsApp reconnect behavior. Do not point the Docker stack at the systemd production auth directory.

## 7. Identify and back up the named volumes

Stop the service before filesystem-level backup so credential files are not being modified:

```sh
docker compose -f compose.yaml stop vectra
docker compose -f compose.yaml ps -a
```

Inspect the container's mount names (the Compose project name prefixes named volumes):

```sh
CID=$(docker compose -f compose.yaml ps -a -q vectra)
docker inspect "$CID" --format '{{range .Mounts}}{{println .Name .Destination}}{{end}}'
```

Back up the exact volume names reported for `/data/auth` and `/data/private` using a trusted temporary container and an encrypted backup workflow. Keep the two volumes separate. Verify the encrypted archives before deleting any unencrypted temporary archive.

A restore test must use a different Compose project and fresh test volumes. Never restore over the live production volumes as a test.

## 8. Release validation gates

- [x] Docker image builds from the lockfile.
- [x] Container health, test login, session ownership recovery, and auth-volume persistence after container restart pass in an isolated Oracle test.
- [ ] QR pairing with a real test WhatsApp account.
- [ ] Phone-number pairing with a real test WhatsApp account.
- [ ] Two-user session/QR ownership isolation.
- [ ] Recovery after host reboot or container replacement.
- [ ] Encrypted backup and restore on isolated test volumes.
- [ ] Review logs for accidental credential, token, pairing-code, or QR disclosure.

Do not migrate the existing Oracle systemd service or its credentials into Docker until every relevant gate above has passed and a separate rollback backup has been verified.
