import config from '../../config.cjs';

const CONTROLS = [
  ['alwaysonline', 'ALWAYS_ONLINE', 'Always-online presence'],
  ['autotyping', 'AUTO_TYPING', 'Automatic typing presence'],
  ['autorecording', 'AUTO_RECORDING', 'Automatic recording presence'],
  ['autoreact', 'AUTO_REACT', 'Automatic message reactions'],
  ['anticall', 'REJECT_CALL', 'Automatic call rejection']
];

export function registerAutomationCommands(router, { onPreferenceChange } = {}) {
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
    });
  }
  return router;
}
