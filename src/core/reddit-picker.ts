import { extractRedditMedia, matchReddit, redditDash, redditImage, redditPostId, redditVideoId, type RedditMedia } from './reddit-extractor';

function lookup(kind: RedditMedia['kind'], source: string, postId?: string) {
  const token = crypto.randomUUID();
  return new Promise<RedditMedia | undefined>(resolve => {
    function finish(item?: RedditMedia) {
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      resolve(item);
    }
    function receive(event: MessageEvent) {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'SAVEALL_REDDIT_RESULT' || event.data.token !== token) return;
      const item: RedditMedia | undefined = event.data.media;
      if (!item || item.kind !== kind || typeof item.title !== 'string' || typeof item.url !== 'string'
        || (postId && postId !== item.postId) || item.audioUrl || (item.preview && (typeof item.preview !== 'string' || !redditImage(item.preview)))
        || (item.dashUrl && (typeof item.dashUrl !== 'string' || !redditVideoId(item.dashUrl)))
        || (item.url && !redditImage(item.url) && !redditVideoId(item.url))) return finish();
      const { index, title, url, dashUrl, preview, duration, width, height } = item;
      finish({ postId: item.postId, index, kind, title, url, dashUrl, preview, duration, width, height });
    }
    const timer = window.setTimeout(finish, 800);
    window.addEventListener('message', receive);
    window.postMessage({ type: 'SAVEALL_REDDIT_PICK', token, kind, source, postId }, location.origin);
  });
}

async function loadManifest(item: RedditMedia) {
  if (!item.dashUrl) return item;
  try {
    const response = await fetch(item.dashUrl, { credentials: 'omit', signal: AbortSignal.timeout(5000) });
    if (response.ok) {
      const xml = await response.text();
      if (/<ContentProtection\b/i.test(xml)) return;
      const tracks = redditDash(xml, item.dashUrl);
      if (tracks) return { ...item, ...tracks };
    }
  } catch {
    // The post may still supply a progressive fallback.
  }
  return item.url ? item : undefined;
}

export async function requestReddit(element: HTMLImageElement | HTMLVideoElement) {
  const video = element instanceof HTMLVideoElement;
  const kind = video ? 'video' : 'image';
  const root = element.getRootNode();
  const anchor = root instanceof ShadowRoot ? root.host : element;
  const post = anchor.closest('shreddit-post,article,[data-fullname]');
  const postId = (post?.getAttribute('data-fullname') || post?.id)?.match(/^t3_([a-z0-9]+)$/i)?.[1]
    || redditPostId(post?.getAttribute('permalink') || post?.querySelector('a[href*="/comments/"]')?.getAttribute('href') || '')
    || (!post ? redditPostId(location.pathname) : undefined);
  const player = anchor.closest('shreddit-player,shreddit-player-2');
  const urls = [element.currentSrc, element.src, player?.getAttribute('src'), post?.getAttribute('content-href'), location.href];
  const direct = video && urls.find(url => url && redditVideoId(url));
  const source = video ? direct || element.poster : element.currentSrc || element.src;
  let item = await lookup(kind, source, postId);
  if (!item && !direct && postId && /(^|\.)reddit\.com$/i.test(location.hostname)) {
    try {
      const response = await fetch('/comments/' + postId + '.json?raw_json=1', { signal: AbortSignal.timeout(4000) });
      if (response.ok) item = matchReddit(extractRedditMedia(await response.json()), kind, postId, source);
    } catch {
      return;
    }
  }
  if (!item && direct) {
    const id = redditVideoId(direct);
    item = { kind, title: post?.getAttribute('post-title') || 'Reddit ' + id, postId: postId || '', index: 1,
      url: /\.mp4(?:[?#]|$)/i.test(direct) ? direct : '', width: 0, height: 0,
      dashUrl: /\.mpd(?:[?#]|$)/i.test(direct) ? direct : 'https://v.redd.it/' + id + '/DASHPlaylist.mpd' };
  }
  if (item) return loadManifest(item);
}
