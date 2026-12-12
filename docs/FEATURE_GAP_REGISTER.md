# Vectra-XMD Feature-Gap Register

**Purpose:** Turn the competitive review of public WhatsApp bot projects into an independently designed, testable Vectra-XMD roadmap.

**Product direction:** Vectra-XMD remains its own project. Other bots are references for feature ideas and engineering patterns only; their code, branding, and undocumented assumptions are not copied.

**Register rules**
- Status describes evidence in this repository, not a promise that a feature works in production.
- `Implemented` means the relevant code exists in the current `main` branch.
- `Partial` means scaffolding or a limited implementation exists, but important integration or verification is missing.
- `Proposed` means planned, not implemented on `main`.
- `Unverified` means code or documentation exists but required runtime, live-account, security, or regression tests have not been demonstrated.
- A feature is not production-ready until its acceptance tests pass on the target deployment and its security/privacy requirements are reviewed.
- Never put WhatsApp credentials, pairing codes, QR images, session files, secrets, or personal message content in issues, logs, fixtures, or this register.

## Priority scale

- **P0 — Foundation:** security, tenant isolation, session reliability, data integrity, and safe deployment.
- **P1 — Core experience:** essential pairing, group administration, media and account controls.
- **P2 — Advanced:** automation, dashboards, integrations, and convenience features.
- **P3 — Optional:** experimental or niche features that should not delay reliability and safety.

## Feature register

| Area | Feature / capability | Current evidence in Vectra-XMD | Status | Priority | Acceptance / security notes |
|---|---|---|---|---|---|
| Multi-user core | Per-user session ownership and access checks | Hosted runtime has user/session ownership and access-control components. | Unverified | P0 | Prove that one user cannot enumerate, operate, or retrieve another user's session, QR, pairing code, messages, or audit data. |
| Multi-user core | Session limits and lifecycle management | Session manager and hosted session limit are documented; default limit is configurable. | Partial | P0 | Test concurrent creation, quota exhaustion, revocation, restart, and race conditions. |
| Multi-user core | Per-session command routing | Hosted runtime uses an explicitly registered command router; legacy plugins are not automatically loaded. | Partial | P0 | Establish a documented plugin contract and prove command/configuration state cannot leak between tenants. |
| Reliability | Reconnect supervisor | Reconnect-related components and earlier phase documentation exist. | Unverified | P0 | Test network loss, stale socket events, exponential backoff, manual reconnect, process restart, logout, and credential persistence. |
| Reliability | Duplicate-message protection | Not established by the reviewed main-branch documentation. | Proposed | P0 | Add bounded idempotency/deduplication; test retries and repeated Baileys events without duplicate actions. |
| Reliability | Structured health and readiness | Local health endpoint is documented. | Partial | P0 | Distinguish process liveness from WhatsApp session readiness; avoid leaking account/session identifiers. |
| Pairing | Phone-number pairing | Dashboard and hosted pairing flow are documented. | Unverified | P0 | Verify with an owned test account; enforce expiry, throttling, ownership, one-time use, and redacted logs. |
| Pairing | QR pairing | Dashboard QR flow is documented. | Unverified | P0 | Verify QR expiry and access controls; never cache or expose QR data across users. |
| Pairing | Hosted pairing page | Opt-in pairing-only route and Nginx example are documented. | Unverified | P0 | Verify HTTPS, origin boundaries, route isolation, abuse throttling, and that dashboard/management APIs remain private. |
| Pairing | Pairing recovery and device unlink/revocation | Session revocation workflow is documented. | Partial | P0 | Test user-initiated unlink, administrator revocation, stale credentials, and restart after revocation. |
| Group administration | Promote, demote, kick, invite, group settings | Hosted group commands are listed in README. | Unverified | P1 | Test permission checks, group context, malformed input, API errors, and audit events. |
| Group administration | Mute and unmute group | A separate feature branch contains an initial implementation; it is not part of main and tests are pending. | Proposed | P1 | Keep isolated until tests pass; require invoker admin and bot admin, handle API failures, and test correct group target. |
| Group administration | Timed mute/unmute | Reference bots advertise duration-based mute; no verified Vectra implementation on main. | Proposed | P2 | Use durable scheduled jobs, timezone-safe expiry, cancellation, restart recovery, and per-group authorization. |
| Group administration | Anti-link, anti-spam, warnings and escalation | Not established in the reviewed hosted command list. | Proposed | P1 | Configurable per group; avoid false positives, rate-limit actions, and maintain moderator override/audit trail. |
| Group administration | Welcome/goodbye and group protection settings | Not established as complete in hosted runtime. | Proposed | P2 | Per-group configuration, safe templates, opt-out, and no cross-tenant settings leakage. |
| Media | Image/video/audio utilities and sticker conversion | Legacy plugins exist, but hosted runtime deliberately does not load them wholesale. | Partial | P1 | Integrate only through a reviewed per-session plugin interface; enforce MIME/size/time limits and cleanup temporary media. |
| Media | View-once message parsing | Hosted command adapter unwraps some View Once and ephemeral wrappers for command text/captions. | Partial | P2 | Parsing is not media recovery. Preserve message semantics and test wrapper variants. |
| Media/privacy | View-once media handling | Legacy recovery code exists outside the hosted command path; it is not enabled in hosted runtime. | Not enabled | P2 | Do not silently bypass recipient privacy expectations. Any future feature must be explicit, consent-aware, owner-configurable, access-controlled, and reviewed against WhatsApp terms and applicable law. |
| Media | Media conversion and download safety | Not established as complete in hosted runtime. | Proposed | P1 | Validate type from content, bound downloads and memory, defend against malformed files, and remove temporary files on every exit path. |
| User controls | Per-user prefix, mode and automation preferences | Hosted commands and per-session preferences are documented. | Partial | P1 | Test persistence, validation, authorization, defaults, and isolation after reconnect/restart. |
| User controls | Per-user usage quotas and rate limits | Not established as complete in reviewed main-branch documentation. | Proposed | P1 | Apply limits to pairing, commands, media processing, and expensive external calls; protect shared server capacity. |
| Dashboard | Session status and pairing UX | Private dashboard and pairing flow are documented. | Partial | P1 | Add accessible error states, session lifecycle actions, and safe status refresh. |
| Dashboard | User/session administration and audit history | Ownership/access components and audit-store references exist. | Partial | P1 | Define retention, redaction, role boundaries, export controls, and tamper-resistant event handling. |
| Dashboard | Usage analytics and per-user limits | Not established as complete. | Proposed | P2 | Aggregate counts only where possible; avoid collecting message content. |
| Deployment | VPS/systemd and Nginx deployment | Production runbook and example configuration are present. | Partial | P0 | Verify from a clean host, least privilege, loopback binding, TLS, firewall, secret handling, restart, rollback, and log redaction. |
| Deployment | Docker/Compose deployment | Deployment methods guide references hosting methods; production readiness needs verification. | Unverified | P1 | Add reproducible image/build, non-root user, read-only filesystem where practical, health checks, volumes, resource limits, and upgrade/rollback tests. |
| Deployment | Termux deployment | Termux is part of the intended deployment scope, but a complete verified release path is not established here. | Proposed | P2 | Document supported Node version, storage permissions, process lifecycle, battery/background limitations, and backup/restore. |
| Operations | Encrypted backup and restore | Backup helper and operational notes are referenced in earlier release documentation. | Partial | P0 | Encrypt backups, exclude plaintext secrets from logs, test restore to a clean host, and document recovery objectives. |
| Operations | Monitoring, alerting and incident response | Health endpoint and audit logging are documented; complete operational coverage is not established. | Partial | P0 | Add service/session alerts, disk and memory monitoring, retention, incident runbook, and secret-safe diagnostics. |
| Release quality | Automated tests and release gates | Test suite and release checklists exist. | Partial | P0 | Require CI on supported Node versions, dependency/security checks, regression tests, and documented evidence for each release gate. |
| Compliance | WhatsApp platform and privacy review | Project documentation identifies Baileys as unofficial integration and notes account/service risks. | Unverified | P0 | Review applicable WhatsApp terms, privacy obligations, user consent, data retention, and feature-specific risks before public rollout. |

## Competitive references — ideas, not dependencies

| Reference project | Patterns worth studying | Vectra-XMD decision |
|---|---|---|
| Levanter | Broad plugin catalogue, group tools, deployment documentation | Study feature organization and deployment UX; do not import its identity or assume its architecture fits multi-tenant isolation. |
| Al-Jin | Pairing options, command breadth, media utilities, session management | Use as a feature-discovery reference; independently implement and security-test each capability. |
| Zoro | Group moderation, duration-based mute, pairing/dashboard ideas | Consider timed moderation after durable scheduling and authorization are in place. |
| ChisatoBOT | Typed message serialization, database-backed auth patterns, admin dashboard concepts | Study data modelling and tests; validate fit with Vectra's own session ownership model. |
| Nezuko | Typed auth-state implementation and focused auth tests | Study test design and persistence boundaries; do not assume a repository's implementation is production-secure. |
| Dreaded / Dreaded V2 | Command and plugin ideas | Treat README/source findings as version-specific; verify features in code before adopting. |

## Recommended implementation order

1. **P0 — Prove the foundation:** tenant isolation, session lifecycle, reconnect behavior, duplicate protection, pairing security, backup/restore, and production deployment gates.
2. **P1 — Complete core operations:** group administration, reviewed media plugin interface, per-user quotas, dashboard session controls, and monitoring.
3. **P2 — Add advanced capabilities:** scheduled moderation, automation, richer media tools, analytics, and optional privacy-reviewed media features.
4. **P3 — Polish and expand:** optional integrations, additional deployment targets, localization, and community-contributed plugins.

## Definition of done for every feature

- [ ] Design and threat/privacy considerations documented.
- [ ] Authorization checked at the point of action, not only in the UI.
- [ ] Per-user/per-session isolation tests added where applicable.
- [ ] Success, denial, timeout, malformed input, and upstream failure tests added.
- [ ] Resource limits, rate limits, and cleanup behavior considered.
- [ ] Logs redact secrets, pairing data, and private message content.
- [ ] Documentation and configuration defaults updated.
- [ ] CI passes and target-environment verification evidence is recorded.
- [ ] Feature is explicitly enabled for production only after review.

## Current first work items

- [ ] Re-run and record the test results for the group mute/unmute feature branch before considering a merge.
- [ ] Build a P0 test matrix for two independent users and multiple WhatsApp sessions.
- [ ] Verify the actual production deployment configuration against the current runbook without changing the live server.
- [ ] Define the hosted plugin interface before migrating legacy media and moderation plugins.
