const YOUTUBE_SEARCH_URL = 'https://www.youtube.com/results?search_query=';

function findVideoRenderers(value, output = []) {
  if (!value || typeof value !== 'object') return output;
  if (value.videoRenderer?.videoId) output.push(value.videoRenderer);
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') findVideoRenderers(child, output);
  }
  return output;
}
function textValue(value) {
  if (!value) return '';
  if (typeof value.simpleText === 'string') return value.simpleText;
  return Array.isArray(value.runs) ? value.runs.map(run => run.text || '').join('') : '';
}
export function parseYouTubeSearchHtml(html) {
  const match = html.match(/(?:var\s+ytInitialData\s*=|ytInitialData\s*=)\s*(\{[\s\S]*?\})\s*;\s*(?:<\/script>|\n)/);
  if (!match) throw new Error('YouTube search response format was not recognized');
  let data;
  try { data = JSON.parse(match[1]); } catch { throw new Error('YouTube search response was invalid JSON'); }
  const seen = new Set();
  return findVideoRenderers(data).filter(video => {
    if (seen.has(video.videoId)) return false;
    seen.add(video.videoId);
    return true;
  }).map(video => ({
    videoId: video.videoId,
    title: textValue(video.title),
    url: `https://www.youtube.com/watch?v=${video.videoId}`,
    duration: textValue(video.lengthText),
    views: textValue(video.viewCountText),
    author: textValue(video.ownerText)
  })).filter(video => video.title);
}
export async function searchYouTube(query, { limit = 10, fetchImpl = fetch } = {}) {
  const term = String(query || '').trim();
  if (!term) throw new TypeError('A YouTube search query is required');
  const response = await fetchImpl(YOUTUBE_SEARCH_URL + encodeURIComponent(term), {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; VectraXMD/1.0)' },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`YouTube search failed with HTTP ${response.status}`);
  return { videos: parseYouTubeSearchHtml(await response.text()).slice(0, limit) };
}
