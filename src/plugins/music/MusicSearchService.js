const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_QUERY_LENGTH = 120;
const MAX_RESULTS = 5;

function cleanText(value, max = 160) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
}

function validateQuery(value) {
  if (typeof value !== 'string' || value.trim().length > MAX_QUERY_LENGTH) {
    throw new Error('Search query is too long (maximum 120 characters).');
  }
  const query = cleanText(value, MAX_QUERY_LENGTH);
  if (query.length < 2) throw new Error('Enter at least two characters to search for a song.');
  return query;
}

function timeoutSignal() {
  return AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
}

export class MusicSearchService {
  constructor({ fetchImpl = globalThis.fetch, env = process.env } = {}) {
    if (typeof fetchImpl !== 'function') throw new Error('Fetch implementation is required.');
    this.fetch = fetchImpl;
    this.env = env;
    this.spotifyToken = null;
    this.spotifyTokenExpiresAt = 0;
  }

  async search(query) {
    const normalized = validateQuery(query);
    const providers = await Promise.all([
      this.searchYouTube(normalized).catch(() => []),
      this.searchSpotify(normalized).catch(() => [])
    ]);
    return {
      query: normalized,
      results: [...providers[0], ...providers[1]].slice(0, MAX_RESULTS * 2),
      providers: {
        youtube: providers[0].length,
        spotify: providers[1].length
      }
    };
  }

  async searchYouTube(query) {
    const key = cleanText(this.env.YOUTUBE_DATA_API_KEY, 256);
    if (!key) return [];
    const url = new URL('https://www.googleapis.com/youtube/v3/search');
    url.search = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      videoCategoryId: '10',
      maxResults: String(MAX_RESULTS),
      q: query,
      key
    }).toString();
    const response = await this.fetch(url, { signal: timeoutSignal() });
    if (!response.ok) throw new Error('YouTube search unavailable.');
    const payload = await response.json();
    return (Array.isArray(payload.items) ? payload.items : []).flatMap(item => {
      const id = cleanText(item?.id?.videoId, 32);
      const title = cleanText(item?.snippet?.title);
      const channel = cleanText(item?.snippet?.channelTitle);
      if (!/^[A-Za-z0-9_-]{6,20}$/.test(id) || !title) return [];
      return [{
        source: 'youtube',
        title,
        artist: channel || 'Unknown artist',
        album: '',
        url: 'https://www.youtube.com/watch?v=' + id
      }];
    });
  }

  async getSpotifyToken() {
    if (this.spotifyToken && this.spotifyTokenExpiresAt > Date.now() + 30_000) {
      return this.spotifyToken;
    }
    const clientId = cleanText(this.env.SPOTIFY_CLIENT_ID, 256);
    const clientSecret = cleanText(this.env.SPOTIFY_CLIENT_SECRET, 256);
    if (!clientId || !clientSecret) return null;
    const credentials = Buffer.from(clientId + ':' + clientSecret).toString('base64');
    const response = await this.fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + credentials,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials',
      signal: timeoutSignal()
    });
    if (!response.ok) throw new Error('Spotify authentication unavailable.');
    const payload = await response.json();
    if (typeof payload.access_token !== 'string' || !Number.isFinite(payload.expires_in)) {
      throw new Error('Spotify returned an invalid access token.');
    }
    this.spotifyToken = payload.access_token;
    this.spotifyTokenExpiresAt = Date.now() + Math.max(0, payload.expires_in) * 1000;
    return this.spotifyToken;
  }

  async searchSpotify(query) {
    const token = await this.getSpotifyToken();
    if (!token) return [];
    const url = new URL('https://api.spotify.com/v1/search');
    url.search = new URLSearchParams({ q: query, type: 'track', limit: String(MAX_RESULTS) }).toString();
    const response = await this.fetch(url, {
      headers: { Authorization: 'Bearer ' + token },
      signal: timeoutSignal()
    });
    if (!response.ok) throw new Error('Spotify search unavailable.');
    const payload = await response.json();
    return (Array.isArray(payload?.tracks?.items) ? payload.tracks.items : []).flatMap(track => {
      const id = cleanText(track?.id, 64);
      const title = cleanText(track?.name);
      const artists = Array.isArray(track?.artists)
        ? track.artists.map(artist => cleanText(artist?.name, 80)).filter(Boolean).slice(0, 3)
        : [];
      const album = cleanText(track?.album?.name);
      const url = cleanText(track?.external_urls?.spotify, 300);
      if (!/^[A-Za-z0-9]{10,64}$/.test(id) || !title || !url.startsWith('https://open.spotify.com/track/')) return [];
      return [{
        source: 'spotify',
        title,
        artist: artists.join(', ') || 'Unknown artist',
        album,
        url
      }];
    });
  }
}

export default MusicSearchService;
