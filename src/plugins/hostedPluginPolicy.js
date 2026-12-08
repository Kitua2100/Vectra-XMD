// Hosted sessions start with a reviewed command set. Add plugins only after
// checking their permissions, process-wide side effects and session state.
export const HOSTED_PLUGIN_ALLOWLIST = Object.freeze([
  'alive.js', 'audioeffect.js', 'cal.js', 'crick.js', 'dbinary.js',
  'demote.js', 'dl-ringtone.js', 'dl-tiktok.js', 'ebinary.js',
  'emojimix.js', 'fb-dl.js', 'fetch-vv.js', 'flirt.js', 'gemini.js',
  'gimage.js', 'gpt.js', 'hd.js', 'hidetag.js', 'imdb.js',
  'insta-dl.js', 'lyrics.js', 'main-menu.js', 'menu.js', 'mode.js',
  'ping.js', 'play.js', 'play2.js', 'promote.js', 'qc.js',
  'qrgenerater.js', 'readqr.js', 'remove.js', 'report.js',
  'romovebg.js', 'setdesc.js', 'setgroupname.js', 'setprefix.js',
  'sticker.js', 'tagall.js', 'take.js', 'gpinfo.js', 'githubstalk.js'
]);

const allowed = new Set(HOSTED_PLUGIN_ALLOWLIST);
export function isHostedPluginAllowed(filename) {
  return allowed.has(filename);
}
