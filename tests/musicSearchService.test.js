import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicSearchService } from '../src/plugins/music/MusicSearchService.js';
import { registerMusicCommands } from '../src/plugins/registerMusicCommands.js';
import SessionCommandRouter from '../src/plugins/SessionCommandRouter.js';

const spotifyTrack = {
  id: '12345678901234567890',
  name: 'Example Song',
  artists: [{ name: 'Example Artist' }],
  album: { name: 'Example Album' },
  external_urls: { spotify: 'https://open.spotify.com/track/12345678901234567890' }
};

test('search combines Spotify and YouTube results in a normalized format', async () => {
  const fetchImpl = async input => {
    const url = new URL(String(input));
    if (url.hostname === 'www.googleapis.com') {
      return { ok: true, json: async () => ({ items: [{
        id: { videoId: 'abcdefghijk' },
        snippet: { title: 'Example Song', channelTitle: 'Example Artist' }
      }] }) };
    }
    if (url.hostname === 'accounts.spotify.com') {
      return { ok: true, json: async () => ({ access_token: 'test-token', expires_in: 3600 }) };
    }
    if (url.hostname === 'api.spotify.com') {
      return { ok: true, json: async () => ({ tracks: { items: [spotifyTrack] } }) };
    }
    throw new Error('Unexpected host');
  };
  const service = new MusicSearchService({
    fetchImpl,
    env: {
      YOUTUBE_DATA_API_KEY: 'test-youtube-key',
      SPOTIFY_CLIENT_ID: 'test-client',
      SPOTIFY_CLIENT_SECRET: 'test-secret'
    }
  });
  const result = await service.search('Example Song');
  assert.equal(result.results.length, 2);
  assert.deepEqual(result.providers, { youtube: 1, spotify: 1 });
  assert.equal(result.results[0].source, 'youtube');
  assert.equal(result.results[1].artist, 'Example Artist');
});

test('provider failure does not suppress the other provider results', async () => {
  const fetchImpl = async input => {
    const url = new URL(String(input));
    if (url.hostname === 'www.googleapis.com') throw new Error('YouTube down');
    if (url.hostname === 'accounts.spotify.com') {
      return { ok: true, json: async () => ({ access_token: 'test-token', expires_in: 3600 }) };
    }
    if (url.hostname === 'api.spotify.com') {
      return { ok: true, json: async () => ({ tracks: { items: [spotifyTrack] } }) };
    }
    throw new Error('Unexpected host');
  };
  const service = new MusicSearchService({
    fetchImpl,
    env: { YOUTUBE_DATA_API_KEY: 'key', SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'secret' }
  });
  const result = await service.search('Example Song');
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].source, 'spotify');
});

test('search rejects short and oversized queries', async () => {
  const service = new MusicSearchService({ fetchImpl: async () => { throw new Error('must not fetch'); }, env: {} });
  await assert.rejects(service.search('x'), /at least two characters/);
  await assert.rejects(service.search('x'.repeat(121)), /at least two characters|too long/);
});

test('music commands are registered and respond with search links', async () => {
  const replies = [];
  const router = new SessionCommandRouter({ authorize: () => {}, prefix: '.' });
  registerMusicCommands(router, {
    search: async query => ({
      query,
      results: [{ source: 'spotify', title: 'Example Song', artist: 'Example Artist', album: 'Example Album', url: 'https://open.spotify.com/track/12345678901234567890' }]
    })
  });
  await router.dispatch({
    principal: 'user-a', sessionId: 'session-a', text: '.song Example Song',
    reply: async value => replies.push(value), isOwner: true
  });
  assert.match(replies[0], /Example Song/);
  assert.match(replies[0], /open\.spotify\.com/);
  assert.equal(await router.dispatch({
    principal: 'user-a', sessionId: 'session-a', text: '.play',
    reply: async value => replies.push(value), isOwner: true
  }), true);
  assert.match(replies[1], /Usage:/);
});

test('Spotify token is cached and malformed provider URLs are discarded', async () => {
  let tokenCalls = 0;
  const fetchImpl = async input => {
    const url = new URL(String(input));
    if (url.hostname === 'accounts.spotify.com') {
      tokenCalls += 1;
      return { ok: true, json: async () => ({ access_token: 'test-token', expires_in: 3600 }) };
    }
    if (url.hostname === 'api.spotify.com') {
      return { ok: true, json: async () => ({ tracks: { items: [
        spotifyTrack,
        { ...spotifyTrack, id: 'bad', external_urls: { spotify: 'javascript:alert(1)' } }
      ] } }) };
    }
    throw new Error('Unexpected host');
  };
  const service = new MusicSearchService({
    fetchImpl, env: { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'secret' }
  });
  const first = await service.searchSpotify('Example Song');
  const second = await service.searchSpotify('Example Song');
  assert.equal(first.length, 1);
  assert.equal(second.length, 1);
  assert.equal(tokenCalls, 1);
});
