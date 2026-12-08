import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeSearchHtml, searchYouTube } from '../src/services/youtubeSearch.js';

test('parses and de-duplicates YouTube video search results', () => {
  const renderer = { videoRenderer: { videoId: 'abc123', title: { runs: [{ text: 'Example song' }] }, lengthText: { simpleText: '3:21' }, ownerText: { runs: [{ text: 'Artist' }] } } };
  const html = `<script>var ytInitialData = ${JSON.stringify({ contents: [renderer, renderer] })};</script>`;
  const results = parseYouTubeSearchHtml(html);
  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://www.youtube.com/watch?v=abc123');
  assert.equal(results[0].title, 'Example song');
});
test('searchYouTube validates input and handles HTTP errors', async () => {
  await assert.rejects(() => searchYouTube(' '), /query is required/);
  await assert.rejects(() => searchYouTube('test', { fetchImpl: async () => ({ ok: false, status: 503 }) }), /HTTP 503/);
});
