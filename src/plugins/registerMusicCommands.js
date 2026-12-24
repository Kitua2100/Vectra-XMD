/** Register music discovery commands; audio delivery is intentionally separate. */
export function registerMusicCommands(router, musicSearch) {
  if (!musicSearch || typeof musicSearch.search !== 'function') {
    throw new Error('Music search service is required.');
  }

  const search = async ({ args, reply }) => {
    const query = args.trim();
    if (query.length < 2) {
      return reply('Usage: .song song name or artist\nSearches YouTube and Spotify.');
    }
    if (query.length > 120) return reply('Search query is too long (maximum 120 characters).');

    let response;
    try {
      response = await musicSearch.search(query);
    } catch {
      return reply('Music search is temporarily unavailable. Please try again later.');
    }

    if (!response.results.length) {
      return reply('No music results found. Check that YouTube and/or Spotify API credentials are configured.');
    }

    const lines = response.results.slice(0, 10).map((track, index) => {
      const source = track.source === 'spotify' ? 'Spotify' : 'YouTube';
      const album = track.album ? '\n   Album: ' + track.album : '';
      return [
        (index + 1) + '. *' + track.title + '*',
        '   Artist: ' + track.artist,
        '   Source: ' + source + album,
        '   ' + track.url
      ].join('\n');
    });

    return reply(
      '*Vectra-XMD Music Search*\n' +
      'Query: ' + response.query + '\n\n' +
      lines.join('\n\n') +
      '\n\nAudio downloads will be enabled when an authorized audio provider is configured.'
    );
  };

  router.register('song', search);
  router.register('play', search);
  return router;
}

export default registerMusicCommands;
