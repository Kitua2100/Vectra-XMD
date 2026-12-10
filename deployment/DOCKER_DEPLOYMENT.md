# Vectra-XMD Docker deployment

This guide deploys the **multi-user production service** from the repository's Dockerfile and Compose file. It does not run the legacy `index.js` bot entry point.

## Security and persistence model

- The image contains application code and production dependencies only. It must never contain WhatsApp credentials, user records, pairing codes, QR data, or local secrets.
- The host keeps persistent state in `./data/auth` and `./data/private`; Compose bind-mounts these directories into the container.
- The container runs as UID/GID `1000:1000` (the official Node image's unprivileged `node` account), with a read-only root filesystem and a small writable `/tmp`.
- The HTTP listener uses an explicit container-network opt-in. Compose publishes it only on host loopback: `127.0.0.1:8787`.
- Do not publish port 8787 on `0.0.0.0`, expose it directly to the internet, or bypass the reviewed TLS/pairing-only reverse-proxy configuration.
- Do not delete the `data/` directory or run cleanup commands that remove persistent data.

The Docker image is portable; the session data is deliberately not baked into it. Back up the host data directories separately and encrypt backups at rest.

## Requirements

- Docker Engine with Docker Compose v2.
- Git and enough disk space for the image, Node.js dependencies and persistent session data.
- Node.js is not required on the host.
- Outbound connectivity from the container to WhatsApp and any services enabled by your deployment.

## 1. Get the source

Clone the reviewed Vectra-XMD release or branch and enter its directory:

```sh
git clone https://github.com/Kitua2100/Vectra-XMD.git
cd Vectra-XMD
```

For production, pin the checkout to a reviewed release tag or commit instead of tracking a moving branch.

## 2. Create persistent directories

The container process uses UID/GID 1000. Create host directories and grant only that account access:

```sh
sudo mkdir -p data/auth data/private
sudo chown -R 1000:1000 data
sudo chmod 700 data data/auth data/private
```

If migrating existing Vectra data, stop the old service first, make a verified encrypted backup, and copy the existing `auth/` and `private/` contents into `data/auth/` and `data/private/` while preserving ownership and restrictive permissions. Never copy data while the old process is actively writing it. Do not perform a live migration until restore has been tested against a separate test copy.

## 3. Configure the service

Compose defaults to three sessions, hosted pairing disabled, and host port 8787. Optional overrides can be placed in a local `.env` file (this file is not sent into the image build context):

```dotenv
VECTRA_MAX_SESSIONS=3
VECTRA_HOSTED_PAIRING=0
VECTRA_HOST_PORT=8787
```

Keep this file private. Do not put WhatsApp credentials, dashboard passwords, pairing codes, or tokens in it. Hosted pairing should remain disabled until a real domain, TLS certificate, and the reviewed pairing-only reverse proxy have been configured.

## 4. Build and start

```sh
docker compose config
docker compose build --pull
docker compose up -d
docker compose ps
docker compose logs --tail=100 vectra
```

Check the local health endpoint:

```sh
curl -fsS http://127.0.0.1:8787/health
```

Expected response includes `"ok":true`. The health endpoint is a process check, not proof that WhatsApp is paired or connected.

## 5. Provision the dashboard owner

Run these commands only for a new empty deployment, with the same persistent bind mounts as the service. The first command prompts for the password:

```sh
docker compose run --rm --no-deps vectra node src/app/provisionUser.js owner
docker compose run --rm --no-deps vectra node src/app/manageSessions.js assign owner owner_phone
```

Replace `owner_phone` with the session identifier you intend to assign. Do not repeat provisioning on an existing deployment unless you have reviewed the CLI behavior and current user/session records.

Open the dashboard through a private SSH tunnel or the secured reverse proxy. Do not open port 8787 directly to the public internet.

## 6. Updates and rollback

Before updating:

1. Schedule a maintenance window.
2. Stop the container gracefully with `docker compose stop vectra`.
3. Create and verify an encrypted backup of both `data/auth/` and `data/private/`.
4. Update the checkout to a reviewed commit.
5. Build the new image and start it with `docker compose up -d --build`.
6. Check health, logs, dashboard login, session ownership and WhatsApp reconnect behavior.

If the update fails, stop the new container and restore the matching backup before starting the previous reviewed image. Never mix an old image with partially migrated state.

## 7. Backup and restore

Stop the service before making a filesystem-level backup so Baileys credentials and private JSON stores are not being modified during the copy:

```sh
docker compose stop vectra
sudo tar --numeric-owner -czf vectra-data-backup.tar.gz data/auth data/private
```

Encrypt the archive immediately using your approved backup encryption method, store it outside the server, and remove the unencrypted archive after verifying the encrypted copy. Restart with `docker compose start vectra`.

A restore test must use a separate test host or isolated copy of the data. Never test restore by overwriting the active production directories.

## 8. Validation gates

A Docker release is not production-certified until all checks pass:

- [ ] Image builds from the lockfile with no secrets in the build context or image layers.
- [ ] Container runs as non-root with a read-only root filesystem.
- [ ] Host port is bound to `127.0.0.1`, not a public interface.
- [ ] `/health` succeeds and the dashboard can be reached through the approved private route.
- [ ] Owner provisioning and session assignment work on a clean test dataset.
- [ ] QR and phone-number pairing both work with an account owned by the tester.
- [ ] Credentials and ownership survive container replacement and host restart.
- [ ] Two test users cannot access each other's sessions, QR codes or pairing material.
- [ ] Graceful stop and restart recover the test session without deleting credentials.
- [ ] Encrypted backup and restore succeed on an isolated test host.
- [ ] Logs contain no passwords, bearer tokens, pairing codes, QR payloads or credential contents.

Passing a container build or health check alone does not certify a live WhatsApp deployment. Do not point this Compose stack at Oracle production data until the isolated validation and a separately verified backup/restore have passed.
