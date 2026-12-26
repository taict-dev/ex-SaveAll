import { extractRedditMedia, isRedditHost, matchReddit, type RedditMedia } from './reddit-extractor';

const recent: RedditMedia[] = [];

export function redditResponse(url: string) {
  return isRedditHost(location.hostname) && /\/graphql|\.json\b|gql\.reddit\.com/i.test(url)
    && isRedditHost(new URL(url, location.href).hostname);
}

export function rememberReddit(data: unknown) {
  if (typeof data === 'string') {
    if (data.length > 8_000_000 || !data.includes('redd.it')) return;
    try { data = JSON.parse(data); } catch { return; }
  }
  recent.unshift(...extractRedditMedia(data).slice(0, 256));
  recent.length = Math.min(recent.length, 256);
}

export function resolveReddit(event: MessageEvent) {
  if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'SAVEALL_REDDIT_PICK') return;
  const { token, kind, postId, source } = event.data;
  if (typeof token !== 'string' || typeof source !== 'string') return;
  const media = matchReddit(recent, kind, postId, source);
  window.postMessage({ type: 'SAVEALL_REDDIT_RESULT', token, media }, location.origin);
}
