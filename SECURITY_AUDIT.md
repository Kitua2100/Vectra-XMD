# Dependency security audit

Audit target: `feature/restore-session-commands`  
Runtime: Node.js 24.22.3  
Lockfile: npm lockfile v3

## Findings and remediation

The original locked dependency tree reported 66 findings: 8 critical, 48 high, and 10 moderate.

The vulnerable legacy packages were removed where they were unused or replaced:
- Removed `remove.bg` SDK and replaced it with the official HTTP API using `REMOVE_BG_API_KEY`; all embedded API keys were deleted from source.
- Removed `yt-search`, `gifted-dls`, and their vulnerable `node-fzf` / `redstar` dependency chain. Song commands now use the in-repository YouTube search adapter.
- Removed unused `google-it`, `translate-google-api`, `@xaviabot/fb-downloader`, `libphonenumber`, `adm-zip`, `node-cron`, and the unused `uuid` dependency.
- Upgraded `file-type` to 22.3.0, `jimp` to 2.3.0, and `pm2` to 7.1.4. The Jimp v2 migration covers the shared image helpers and profile-picture commands.

A fresh `npm audit --json` run after lockfile regeneration reported **0 vulnerabilities** (0 critical, 0 high, 0 moderate, 0 low). The automated test suite passed **113 tests, 0 failures** after dependency installation and compatible audit remediation.

## Operational notes

- Background removal now requires the service operator to configure `REMOVE_BG_API_KEY`; it fails with a clear message when the key is absent.
- YouTube search parses YouTube's search page response, so it is independent of the removed third-party scraper package. YouTube may change that response format; the parser has regression tests.
- No `npm audit fix --force` was used.

## Merge gate

Re-run both the full test suite and `npm audit` on the final pull-request head. Merge only when both pull-request checks pass and the pull request has no merge conflicts.
