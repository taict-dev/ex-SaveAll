import { douyinItems, extractBilibiliMedia, extractDouyinMedia, isBilibiliHost, isDouyinHost, type PickMedia } from '../core/bilibili-douyin-extractor';

const recent = new Map<string, PickMedia[]>();
const bilibili = isBilibiliHost(location.hostname);
const douyin = isDouyinHost(location.hostname);

export function observesPlayback(url: string) {
  return (bilibili && /\/playurl(?:\?|$)/i.test(url)) || (douyin && url.includes('/aweme/'));
}

function remember(key: string, media: PickMedia[]) {
  if (!media.length) return;
  recent.delete(key);
  recent.set(key, media);
  if (recent.size > 100) recent.delete(recent.keys().next().value!);
}

export function cachePlayback(url: string, payload: unknown) {
  if (typeof payload === 'string') {
    if (payload.length > 5_000_000) return;
    try {
      payload = JSON.parse(payload);
    } catch {
      return;
    }
  }
  if (bilibili) {
    const query = new URL(url, location.href).searchParams;
    const cid = query.get('cid');
    const bvid = query.get('bvid');
    const media = extractBilibiliMedia(payload);
    if (cid) remember(cid, media);
    if (bvid) remember(bvid, media);
  } else if (douyin) {
    for (const [id, item] of douyinItems(payload)) remember(id, extractDouyinMedia(item, id));
  }
}

function bilibiliPick(target: Element) {
  if (!(target instanceof HTMLVideoElement)) return [];
  if (!target.closest('#bilibili-player, #bofqi, .bpx-player-container') && document.querySelectorAll('video').length !== 1) return [];
  const page = window as Window & {
    __playinfo__?: unknown;
    __INITIAL_STATE__?: { bvid?: string; cid?: number; videoData?: { bvid?: string; title?: string; pages?: { cid: number }[] } };
  };
  const state = page.__INITIAL_STATE__;
  const video = state?.videoData;
  const id = location.pathname.match(/\/video\/(BV\w+)/)?.[1];
  const initialId = video?.bvid ?? state?.bvid;
  const part = Number(new URLSearchParams(location.search).get('p') || 1);
  const cid = video?.pages?.[part - 1]?.cid ?? state?.cid;
  const title = video?.title || document.title;
  if (id && initialId && id !== initialId) return recent.get(id) ?? [];
  if (!cid && id && recent.has(id)) return recent.get(id) ?? [];
  const cached = cid && recent.get(String(cid));
  if (cached) return cached.map(item => ({ ...item, title }));
  if (cid && state?.cid && cid !== state.cid) return [];
  return extractBilibiliMedia(page.__playinfo__, title);
}

function douyinPick(target: Element) {
  const card = target.closest('[data-aweme-id], [data-item-id], [data-e2e="feed-active-video"], [data-e2e="feed-video"], article');
  const anchor = target.closest<HTMLAnchorElement>('a[href]') ?? card?.querySelector<HTMLAnchorElement>('a[href*="/video/"], a[href*="/note/"]');
  const pathId = (path: string) => path.match(/\/(?:video|note)\/(\d+)/)?.[1];
  const pageId = new URLSearchParams(location.search).get('modal_id') || pathId(location.pathname);
  const id = card?.getAttribute('data-aweme-id') || card?.getAttribute('data-item-id') || pathId(anchor?.pathname ?? '')
    || (card?.matches('[data-e2e="feed-active-video"]') || document.querySelectorAll('video').length <= 1 ? pageId : undefined);
  if (!id) return [];
  if (!recent.has(id)) {
    for (const script of document.querySelectorAll('script#RENDER_DATA, script#__NEXT_DATA__')) {
      const text = script.textContent?.trim();
      if (!text || text.length > 5_000_000) continue;
      cachePlayback('', text.startsWith('%') ? decodeURIComponent(text) : text);
    }
  }
  return recent.get(id) ?? [];
}

export function resolvePlaybackPick(event: Event) {
  if (!(event.target instanceof Element)) return;
  const media = bilibili ? bilibiliPick(event.target) : douyinPick(event.target);
  if (media.length) event.target.setAttribute('data-saveall-result', JSON.stringify(media));
}
