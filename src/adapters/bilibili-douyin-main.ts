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
    const bvid = query.get('bvid') ?? location.pathname.match(/\/video\/(BV\w+)/)?.[1];
    const media = extractBilibiliMedia(payload);
    if (cid) remember(cid, media);
    if (bvid) remember(bvid, media);
  } else if (douyin) {
    for (const [id, item] of douyinItems(payload)) remember(id, extractDouyinMedia(item, id));
  }
}

function extractJsonObject(text: string, marker: string): unknown {
  const start = text.indexOf(marker);
  if (start === -1) return undefined;
  const braceStart = text.indexOf('{', start + marker.length);
  if (braceStart === -1) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = braceStart; i < text.length; i++) {
    const ch = text[i];
    if (escaped) { escaped = false; continue; }
    if (inString) {
      if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try { return JSON.parse(text.slice(braceStart, i + 1)); } catch { return undefined; }
    }
  }
  return undefined;
}

function readInlinePlayinfo(): unknown {
  for (const script of document.querySelectorAll('script')) {
    const text = script.textContent;
    if (!text || !text.includes('__playinfo__') || text.length > 5_000_000) continue;
    const parsed = extractJsonObject(text, 'window.__playinfo__');
    if (parsed) return parsed;
  }
  return undefined;
}

function unwrapVueRef(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const obj = value as { _rawValue?: unknown; _value?: unknown };
  return obj._rawValue ?? obj._value ?? value;
}

function bilibiliPick(target: Element) {
  const inPlayer = target instanceof HTMLVideoElement
    || Boolean(target.closest('#bilibili-player, #bofqi, .bpx-player-container, .player-wrap, .player-mobile-video-wrap, .bstar-player, bwp-video'));
  const singlePlayer = document.querySelectorAll('video, bwp-video').length === 1;
  if (!inPlayer && !singlePlayer) return [];
  const page = window as Window & {
    __playinfo__?: unknown;
    __initialState?: { player?: { playUrl?: unknown }; ugc?: { archive?: { title?: string } } };
    __INITIAL_STATE__?: { bvid?: string; cid?: number; videoData?: { bvid?: string; title?: string; pages?: { cid: number }[] } };
  };
  const intlPlayUrl = unwrapVueRef(page.__initialState?.player?.playUrl);
  if (intlPlayUrl && typeof intlPlayUrl === 'object') {
    const intlTitle = page.__initialState?.ugc?.archive?.title || document.title;
    const intlMedia = extractBilibiliMedia({ data: intlPlayUrl }, intlTitle);
    if (intlMedia.length) return intlMedia;
  }
  const state = page.__INITIAL_STATE__;
  const video = state?.videoData;
  const id = location.pathname.match(/\/video\/(BV\w+)/)?.[1];
  const initialId = video?.bvid ?? state?.bvid;
  const part = Number(new URLSearchParams(location.search).get('p') || 1);
  const cid = video?.pages?.[part - 1]?.cid ?? state?.cid;
  const title = video?.title || document.title;
  const cached = (cid ? recent.get(String(cid)) : undefined)
    || (id ? recent.get(id) : undefined)
    || (singlePlayer && recent.size ? [...recent.values()].at(-1) : undefined);
  if (cached?.length) return cached.map(item => ({ ...item, title }));
  if (id && initialId && id !== initialId) return [];
  const info = page.__playinfo__ ?? readInlinePlayinfo();
  return extractBilibiliMedia(info, title);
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
