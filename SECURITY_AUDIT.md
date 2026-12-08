# Dependency security audit

Audit target: `feature/restore-session-commands`  
Runtime: Node.js 24.22.3  
Lockfile: npm lockfile v3

## Initial locked-tree audit

The first GitHub Actions `npm audit --json` run reported 66 findings:
- 8 critical
- 48 high
- 10 moderate

The report grouped affected dependencies including Jimp 1.x and its legacy alias, the old request/unirest chain, axios copies pulled by legacy download/translation packages, adm-zip, pm2, node-cron, and several unmaintained direct dependencies.

## Remediation policy

A non-forced `npm audit fix` was applied on the feature branch and the complete Node test suite passed before the compatible dependency changes were committed. No `--force` upgrade was used.

Major-version migrations and removal/replacement of unmaintained packages remain gated on source-usage review and regression tests. Do not treat a successful test run as proof that the dependency audit is clean.

## Merge gate

Do not merge to `main` while critical vulnerabilities remain unresolved or explicitly accepted with documented mitigations. Re-run the audit against the final lockfile and verify the PR checks before merging.
