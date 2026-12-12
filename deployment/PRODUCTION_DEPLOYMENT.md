# Production deployment runbook

This runbook deploys the **hosted pairing-only** interface behind Nginx. It does not make the full multi-user bot release-ready. The release candidate still requires live WhatsApp pairing, credential-recovery, persistence, backup/restore, and security validation before public onboarding. Hosted sessions deliberately do not load the legacy plugin pipeline; only the isolated built-in command router is enabled.

## 1. Pre-deployment gates

- Use a dedicated Ubuntu service account named `vectra`; do not run the bot as root.
- Use Node.js 24 (the project CI currently tests 24.22.3) and a compatible npm release that supports the repository's `allowScripts` policy.
- Have a domain pointed at the server and a valid TLS certificate.
- Keep the management listener on `127.0.0.1:8787`. Never open port 8787 in the cloud firewall or UFW.
- Back up `/opt/vectra-xmd/auth` and `/opt/vectra-xmd/private` before changing code. These directories contain WhatsApp credentials and account/session metadata; keep backups encrypted and access-restricted.

Do not continue if you cannot identify and preserve the existing credential and private-data directories.

## 2. Back up and update the production checkout

Run as an administrator on the server. Stop the service before replacing files:

```sh
sudo systemctl stop vectra
sudo install -d -m 700 -o root -g root /var/backups/vectra-xmd
sudo tar --numeric-owner -czf "/var/backups/vectra-xmd/predeploy-$(date -u +%Y%m%dT%H%M%SZ).tar.gz" \
  -C /opt/vectra-xmd auth private
```

Review the archive permissions and store a second encrypted copy off-server. Do not upload credentials or backups to GitHub.

Update the checkout from the reviewed `main` branch. Preserve the existing `auth/` and `private/` directories; never replace them with repository copies:

```sh
sudo -u vectra git -C /opt/vectra-xmd fetch origin
sudo -u vectra git -C /opt/vectra-xmd checkout main
sudo -u vectra git -C /opt/vectra-xmd pull --ff-only origin main
sudo -u vectra git -C /opt/vectra-xmd status --short --branch
```

If the checkout has local changes, stop and inspect them instead of using `reset --hard` or `git clean`.

Install only production dependencies using the lockfile:

```sh
sudo -u vectra npm --prefix /opt/vectra-xmd ci --omit=dev
```

The repository's `.npmrc` enables strict install-script allowlisting. If installation fails because a package script is not approved, stop and review that exact package/version; do not bypass the policy with `--ignore-scripts` or a blanket approval.

## 3. Verify service account and persistent directories

The service unit expects these writable directories:

```sh
sudo install -d -o vectra -g vectra -m 700 /opt/vectra-xmd/auth /opt/vectra-xmd/private
sudo -u vectra test -r /opt/vectra-xmd/package.json
sudo -u vectra test -w /opt/vectra-xmd/auth
sudo -u vectra test -w /opt/vectra-xmd/private
```

If those directories already contain data, do not recreate, empty, or replace them. Confirm their ownership and permissions without displaying their contents.

## 4. Configure pairing notifications

Set the server owner's WhatsApp number in international format. After a newly paired account is confirmed connected, Vectra sends a private confirmation to that linked account and a pairing alert to this server-owner number. For phone-number pairing, the account notification is sent to the number entered on the pairing page; for QR pairing, Vectra uses the connected account identity returned by WhatsApp.

Create a restricted systemd environment file. Do not commit this file or paste its contents into support requests:

```sh
sudo install -d -o root -g vectra -m 750 /etc/vectra-xmd
sudo install -o root -g vectra -m 640 /dev/null /etc/vectra-xmd/vectra.env
sudoedit /etc/vectra-xmd/vectra.env
```

Add this line, replacing the example with the server owner's WhatsApp number:

```ini
VECTRA_SERVER_OWNER_NUMBER=254700000001
```

Use digits with the country code. The notification service sends no pairing codes, QR payloads, tokens, or credentials. Delivery is best-effort: a WhatsApp send failure is logged without exposing recipient numbers or interrupting pairing. If the owner number is unset or invalid, the linked-account notification can still be sent but the server-owner alert is disabled.

## 5. Install and start the systemd service

Review `deployment/vectra.service.example` and confirm its paths match the server. Then install it:

```sh
sudo install -m 644 deployment/vectra.service.example /etc/systemd/system/vectra.service
sudo systemctl daemon-reload
sudo systemctl enable vectra
sudo systemctl start vectra
sudo systemctl status vectra --no-pager
```

The service must run as `vectra` and listen only on loopback. Check:

```sh
sudo systemctl show vectra -p User -p Group -p WorkingDirectory -p ExecStart
sudo ss -ltnp | grep ':8787'
curl -fsS --max-time 5 http://127.0.0.1:8787/health
```

The listener should be `127.0.0.1:8787`, not `0.0.0.0:8787` or a public interface. If health fails or the listener is public, stop the service and investigate.

## 5. Configure Nginx and TLS

1. Replace `pair.example.com` in `deployment/nginx-pairing.conf.example` with the real pairing hostname and certificate paths.
2. Put the two `limit_*_zone` directives inside Nginx's `http` context, not inside a `server` block.
3. Install the server block in Nginx's enabled sites and validate it with `sudo nginx -t` before reloading.
4. Ensure the public firewall allows only the required web ports (normally 80 for certificate issuance/redirect and 443 for HTTPS); do not expose 8787.
5. Confirm the pairing hostname redirects to HTTPS and that unrelated paths, dashboard routes, and management API routes return 404.

The example intentionally proxies only the hosted pairing page and its required endpoints. Do not add a catch-all proxy to port 8787.

## 6. Validate before sharing the URL

- Run the complete test suite from the exact deployed checkout: `node --test tests/*.test.js`.
- Run `npm audit --omit=dev` and investigate every reported vulnerability.
- Test the pairing flow with an account you own. Confirm the code/QR is visible only to the initiating browser and never appears in logs or another user's session.
- Confirm a successful link survives a controlled service restart and that a second user cannot read, control, or revoke the first user's session.
- With the default prefix (`.`), verify `.ping` and `.help` only. If `PREFIX` is overridden in the environment, use that configured prefix instead. The hosted runtime intentionally does not load the legacy plugin command set.
- Review logs for secrets before sharing any output: `sudo journalctl -u vectra -n 100 --no-pager`.

**Do not advertise this as a fully functional public multi-user bot yet.** The legacy plugin/message pipeline remains excluded from hosted sessions until every plugin's process-wide state and permissions have been reviewed. Real-world pairing, recovery, storage durability, backups, monitoring, load, and security review remain release gates. Baileys is an unofficial WhatsApp integration and may carry account/service risk; evaluate the official WhatsApp Business Platform for production use.

## 7. Rollback

Stop the service, restore the previous reviewed application revision, reinstall its lockfile dependencies, and start the service. Restore `auth/` and `private/` only from the matching pre-deployment backup if data corruption is confirmed. Never mix credentials from different backups or delete live session data as a routine rollback step.

After rollback, verify the loopback listener, health endpoint, and Nginx configuration again.
