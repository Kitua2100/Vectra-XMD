#!/usr/bin/env bash
set -Eeuo pipefail

NAME="vectra-ci-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}-$$"
AUTH_VOL="${NAME}-auth"
PRIVATE_VOL="${NAME}-private"
PORT="${VECTRA_CI_PORT:-18787}"

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm "$AUTH_VOL" "$PRIVATE_VOL" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker volume create "$AUTH_VOL" >/dev/null
docker volume create "$PRIVATE_VOL" >/dev/null

# Seed the isolated persistent volumes BEFORE the application starts and loads
# its in-memory stores. The helper runs as the same unprivileged image user.
docker run --rm --user node \
  -v "$PRIVATE_VOL":/data/private \
  --entrypoint node vectra-xmd:ci --input-type=module -e '
    import OwnershipStore from "./src/core/OwnershipStore.js";
    import UserAuthStore from "./src/core/UserAuthStore.js";
    const users = await new UserAuthStore({ filePath: "/data/private/users.json" }).load();
    await users.createUser("ci_user", "CI-only-long-password-2026!");
    const owners = await new OwnershipStore({ filePath: "/data/private/session-owners.json" }).load();
    await owners.assign("ci_session", "ci_user");
  '

docker run --rm --user node \
  -v "$AUTH_VOL":/data/auth \
  --entrypoint node vectra-xmd:ci --input-type=module -e '
    import fs from "node:fs/promises";
    await fs.mkdir("/data/auth/ci_session", { recursive: true, mode: 0o700 });
    await fs.writeFile("/data/auth/ci_session/persistence-marker", "isolated-ci-auth-marker", { mode: 0o600 });
  '

docker run -d --name "$NAME" \
  -p "127.0.0.1:${PORT}:8787" \
  -v "$AUTH_VOL":/data/auth \
  -v "$PRIVATE_VOL":/data/private \
  -e VECTRA_MAX_SESSIONS=3 \
  -e VECTRA_HOSTED_PAIRING=1 \
  vectra-xmd:ci >/dev/null

wait_for_health() {
  for attempt in $(seq 1 40); do
    if curl --silent --fail "http://127.0.0.1:${PORT}/health" >/dev/null; then return 0; fi
    if [ "$attempt" -eq 40 ]; then docker logs "$NAME"; return 1; fi
    sleep 2
  done
}
wait_for_health

LOGIN_JSON="$(curl --silent --show-error --fail \
  -H 'content-type: application/json' \
  -d '{"userId":"ci_user","password":"CI-only-long-password-2026!"}' \
  "http://127.0.0.1:${PORT}/auth/login")"
TOKEN="$(printf '%s' "$LOGIN_JSON" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s);if(!v.token)process.exit(1);process.stdout.write(v.token)})')"
test -n "$TOKEN"

docker restart "$NAME" >/dev/null
wait_for_health

curl --silent --show-error --fail \
  -H "authorization: Bearer $TOKEN" \
  "http://127.0.0.1:${PORT}/sessions" > sessions-after-restart.json

node --input-type=module -e '
  import fs from "node:fs";
  const data = JSON.parse(fs.readFileSync("sessions-after-restart.json", "utf8"));
  if (!data.sessions?.some(s => s.sessionId === "ci_session")) {
    throw new Error("Owned session was not restored after container restart");
  }
'
docker exec "$NAME" sh -c 'test "$(cat /data/auth/ci_session/persistence-marker)" = "isolated-ci-auth-marker"'

echo "PASS: container health, persisted login token, ownership recovery and auth volume survive restart."
