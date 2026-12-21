import config from '../../config.cjs';

const CONTROLS = [
  ['alwaysonline', 'ALWAYS_ONLINE', 'Always-online presence'],
  ['autotyping', 'AUTO_TYPING', 'Automatic typing presence'],
  ['autorecording', 'AUTO_RECORDING', 'Automatic recording presence'],
  ['autoreact', 'AUTO_REACT', 'Automatic message reactions'],
  ['anticall', 'REJECT_CALL', 'Automatic call rejection']
];

export function registerAutomationCommands(router, { onPreferenceChange } = {}) {
  router.register('mode', async ({ args, reply }) => {
    const setting = args.trim().toLowerCase();
    if (!['private', 'public'].includes(setting)) {
      return reply('Usage: .mode private|public\nCurrent mode: ' + config.MODE.toUpperCase() +
        '\nPrivate: accepts commands only from the linked account and suppresses group commands/automations.\nPublic: accepts commands from other users in direct chats and groups; group moderation still requires group-admin privileges.');
    }
    const previous = config.MODE;
    config.MODE = setting;
    try {
      await onPreferenceChange?.('MODE', setting);
    } catch {
      config.MODE = previous;
      return reply('Unable to save the mode. Your previous setting has been restored.');
    }
    return reply('Vectra mode is now ' + setting.toUpperCase() +
      (setting === 'private'
        ? '. Group commands and automatic group reactions/presence are disabled.'
        : '. Public users can issue permitted commands in direct chats and groups; group-management commands still require both the requester and Vectra to be group admins.'));
  }, { ownerOnly: true });

  for (const [command, key, label] of CONTROLS) {
    router.register(command, async ({ args, reply }) => {
      const setting = args.trim().toLowerCase();
      if (!['on', 'off'].includes(setting)) {
        return reply('Usage: .' + command + ' on|off\nCurrent setting: ' + (config[key] ? 'ON' : 'OFF'));
      }
      const previous = config[key];
      const enabled = setting === 'on';
      config[key] = enabled;
      try {
        await onPreferenceChange?.(key, enabled);
      } catch {
        config[key] = previous;
        return reply('Unable to save this setting. Your previous preference has been restored.');
      }
      return reply(label + ' is now ' + (enabled ? 'ON' : 'OFF') + '.');
    }, { ownerOnly: true });
  }
  return router;
}
