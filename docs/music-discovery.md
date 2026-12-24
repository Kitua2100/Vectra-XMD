# Vectra-XMD music discovery

The hosted command router provides `.song <query>` and `.play <query>` for music discovery.

## Provider configuration

Set these optional environment variables in the server's protected environment file (never commit credentials):

- `YOUTUBE_DATA_API_KEY`: YouTube Data API v3 key with access to the Search endpoint.
- `SPOTIFY_CLIENT_ID`: Spotify developer application client ID.
- `SPOTIFY_CLIENT_SECRET`: Spotify developer application client secret.

Either provider can operate independently. If one provider is not configured or temporarily fails, results from the other provider can still be returned.

## Current scope

This stage searches official provider APIs and returns canonical YouTube or Spotify links. It does not download or rip audio streams. Spotify search provides metadata and links, not downloadable audio. YouTube search results are links, not permission to download their audiovisual content.

A future audio-delivery stage must use a separately licensed provider or content explicitly authorized for download. It must enforce provider terms, format/size/duration limits, per-session queues, private delivery, and temporary-file cleanup before it can send media through WhatsApp.

## Operational notes

- Uses Node.js built-in `fetch`; no new npm dependency is required.
- Each hosted WhatsApp session receives its own command registration.
- Search results are metadata only and no per-user media files are created.
- Requests are limited to 120 characters, five results per provider, and an eight-second provider timeout.
- Provider credentials are read from environment variables and must be supplied through the protected deployment environment.
