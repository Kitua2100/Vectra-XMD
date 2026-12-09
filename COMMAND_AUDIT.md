# Vectra-XMD command and runtime audit

Audit branch: `feat/hosted-group-commands`  
Runtime reviewed: Node.js 24, Baileys 7.1.1  
Production entrypoint: `src/app/runProductionLocal.js`

## Runtime finding

The production multi-user app composes `createMultiUserApp()` and attaches `attachHostedCommands()`. It does **not** attach `data/handler.js`, `attachLegacyPlugins.js`, or the legacy `index.js` command pipeline. Consequently, legacy plugins and the legacy menu do not become active just because they exist in `plugins/` or appear in a menu.

Before this change, hosted sessions exposed only `.ping` and `.help`. The previous `HOSTED_PLUGIN_ALLOWLIST` listed legacy plugins but was not connected to the production hosted runtime. Several listed plugins have process-global or shared-file state, so the list has been changed to fail closed (empty) until each plugin is individually reviewed and adapted.

## Implemented in this branch

These commands are native hosted handlers; they do not dynamically import legacy plugins:

| Command | Behaviour | Safety checks |
|---|---|---|
| `.alive`, `.uptime`, `.runtime` | Reports service uptime and online status | Uses process uptime only; no external media dependency |
| `.ebinary`, `.dbinary` | Converts text to/from binary code points | Input length and Unicode range validated |
| `.cal`, `.calc` | Evaluates basic arithmetic | Dedicated parser; no `eval` or `new Function`; expression and result bounds |
| `.toqr` | Generates a QR PNG in the current chat | Input length limited; in-memory image generation |
| `.readqr` | Decodes a quoted QR image | In-memory processing; 3 MB input and 12 MP dimension limits; no disk writes |
| `.autostatus`, `.autoview`, `.statusview` | Enables/disables automatic status viewing | Per-session preference is persisted; own statuses and duplicate status IDs are ignored |
| `.autoread` | Enables/disables read receipts for incoming private and group messages | Opt-in by default; per-session preference is persisted and duplicate message IDs are suppressed |
| `.ping` | Replies with message age in milliseconds when available | Only verified messages from the linked account |
| `.help`, `.menu`, `.commands` | Lists commands registered in the active hosted router | Generated from the router registry; does not advertise unregistered legacy commands |
| `.info` | Reports runtime, mode and active prefix | No secrets or session identifiers exposed |
| `.setprefix` | Changes the active session's command prefix | Validates 1–4 non-whitespace characters and persists per hosted session across restart |
| `.setowner` | Configures the owner contact number for the linked account | Validates international phone format; persists separately for each hosted session; self-chat only |
| `.owner` | Sends the configured owner as a WhatsApp contact card | Requires a configured per-session contact; self-chat only |
| `.report`, `.bug`, `.request` | Forwards a bounded issue or feature request to the configured owner contact | Self-chat only; 1,000-character limit, 30-second send cooldown and duplicate-message protection |
| `.gpinfo`, `.ginfo`, `.groupinfo` | Reports current group name, description, creation date, owner, member and admin counts | Group context required |
| `.tagall` | Sends a visible member list with mentions | Bot must be a group admin |
| `.hidetag` | Sends the supplied text while mentioning group members | Bot must be a group admin |
| `.promote`, `.admin` | Promotes mentioned, quoted or numbered group members | Bot admin required; targets must be current members |
| `.demote`, `.unadmin` | Demotes mentioned, quoted or numbered group members | Bot admin required; bot cannot demote itself |
| `.kick`, `.remove` | Removes mentioned, quoted or numbered group members | Bot admin required; cannot remove the bot or group owner |
| `.setdesc` | Updates the current group's description | Bot admin required; input length validated |
| `.setgroupname` | Updates the current group's subject | Bot admin required; input length validated |
| `.linkgc`, `.grouplink` | Shares the current group's invite link | Bot admin required; validates returned invite code |
| `.invite`, `.add` | Sends a group invitation link to one phone number | Bot admin required; country-code number validation and 15-second send throttle |
| `.revoke`, `.revokelink` | Revokes the current group invite link | Bot admin required; returns updated-link instructions |

Hosted command messages are accepted only when Baileys marks them as sent by the linked account. Private commands are restricted to the account's self-chat. Group commands additionally require the group message participant to match the linked account's own WhatsApp identity. Messages from other users, other private chats, and group messages without a verified own participant are ignored.

Participant mutations are limited to 10 targets per command. Group metadata and membership are fetched from the active session's socket; no global socket or cross-session lookup is used.

## High-priority findings before enabling more legacy plugins

1. **Cross-session conversation history:** `plugins/gpt.js` writes all users' conversation history to one repository-level `mistral_history.json`. This can expose one hosted user's conversation to another. It must be replaced with per-session storage and strict ownership tests before activation.
2. **Process-global sticker metadata:** `plugins/take.js` writes `global.packname` and `global.author`; `plugins/sticker.js` reads them. One user's settings can affect another user's sticker output. Move this state into the per-session settings store.
3. **Unsafe automatic blocking:** `plugins/autoaction.js` blocks senders whose numbers begin with `212`; `AUTO_BLOCK` defaults to true. This behaviour must be disabled by default and made explicit before any hosted integration.
4. **Legacy restart:** `plugins/restart.js` calls `process.exit()`. It must never be available to a hosted tenant.
5. **Legacy owner identity:** `config.cjs` contains a default owner number. Hosted sessions intentionally clear this value; owner-only commands must use the authenticated session identity or a separately provisioned per-session owner setting, never a process-wide owner number.
6. **Legacy menu blocking:** `plugins/menu.js` waits up to 60 seconds for a menu reply inside the sequential plugin handler. This can stall processing of later plugin work. The menu also references a local `media/khan.jpg` fallback that is not present in the repository tree.
7. **Broken image-search path:** `plugins/gimage.js` declares its query as `const` and later reassigns it when using quoted text, causing a runtime error in that path.
8. **Hard-coded / insecure external API configuration:** `plugins/imdb.js` embeds an API key and calls the API over plain HTTP. `plugins/flirt.js` embeds a provider key. Move secrets to configuration, use HTTPS, validate responses, and add request timeouts.
9. **Unbounded media work:** `plugins/play.js` downloads remote media and starts FFmpeg without a process timeout; it attempts to import `ffmpeg-static`, which is not declared in the current package manifest. Add download size, duration, timeout and concurrency limits before enabling it.
10. **Temporary-file handling:** `plugins/qrgenerater.js` writes generated PDFs into the project root and does not await stream errors/cleanup robustly. Use a unique temporary directory and guaranteed cleanup.
11. **Command menu drift:** the legacy menus advertise commands that are absent, renamed, or not enabled in hosted mode (including `hd`, `romovebg`, and several older menu entries). Menus should be generated from the actual command registry.
13. **Generic command toggles are not integrated:** the hosted preferences store now persists the command prefix and automatic-status preference per session. The separate `SqliteSettingsStore` is not wired into the router, so arbitrary per-command enable/disable settings are not yet durable.

## Not yet enabled in hosted sessions

The native hosted auto-status handler is enabled and session-isolated. Other legacy plugins remain disabled in hosted mode pending individual review. This includes downloads, AI, image tools, stickers, converters, owner controls, other status automation, and group-event automation. Their presence in the repository is not proof that they are functional or safe in a multi-user process.

The next review batches should be:

- **Utility / informational:** owner contact, group invite link and remaining informational commands.
- **Media:** sticker, take, image tools, audio effects, downloads and YouTube playback; enforce size/time/concurrency limits and per-session state.
- **AI / search:** Gemini, GPT, image search, IMDb, lyrics and GitHub lookup; remove hard-coded credentials, add timeouts, and isolate histories by session.
- **Owner / automation:** mode, prefix, report, auto-read, auto-typing, anti-call, welcome and block controls; authorize against the linked session and persist settings.
- **Group administration:** retain the native hosted handlers above; add remaining operations only with explicit admin checks and tests.

## Validation required before production deployment

- Full `npm test` suite and dependency audit pass on the PR head.
- Tests cover authorization, group membership, bot-admin checks, target validation, per-session isolation and actual message send/action calls.
- Real WhatsApp verification confirms that group messages from the linked account carry the expected Baileys `key.participant` identity.
- No production restart or deployment is performed as part of this branch's implementation work.
