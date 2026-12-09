// Legacy plugin modules have not passed multi-user isolation review.
// Hosted sessions use native, explicitly registered handlers instead. Keep
// this allowlist empty until a plugin has dedicated per-session tests.
export const HOSTED_PLUGIN_ALLOWLIST = Object.freeze([]);

const allowed = new Set(HOSTED_PLUGIN_ALLOWLIST);
export function isHostedPluginAllowed(filename) {
  return allowed.has(filename);
}
