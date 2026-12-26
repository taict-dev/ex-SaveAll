import { isThreadsHost, threadsMedia } from './threads-extractor';
import { dashMedia } from './fb-extractor';
import { instagramFromText, instagramMedia, matchInstagram, type InstagramMedia, type InstagramPick } from './ig-extractor';

const recent: InstagramMedia[] = [];

function entriesFrom(data: unknown) {
  if (typeof data === 'string' && data.length > 8_000_000) return [];
  if (isThreadsHost(location.hostname)) return threadsMedia(data);
  return typeof data === 'string' ? instagramFromText(data) : instagramMedia(data);
}

export function rememberInstagram(data: unknown) {
  const entries = entriesFrom(data);
  if (!entries.length) return;
  recent.unshift(...entries.slice(0, 300));
  recent.length = Math.min(recent.length, 300);
}

type Fiber = { return?: Fiber; memoizedProps?: Record<string, unknown> };

function corePlayerMedia(props: Record<string, unknown>): InstagramMedia | undefined {
  const implementations = props.implementations;
  if (!Array.isArray(implementations)) return;
  let hdSrc = '';
  let sdSrc = '';
  let manifest = '';
  for (const impl of implementations) {
    const data = impl && typeof impl === 'object' ? (impl as { data?: Record<string, unknown> }).data : undefined;
    if (!data || typeof data !== 'object') continue;
    if (typeof data.hdSrc === 'string' && /^https?:\/\//i.test(data.hdSrc)) hdSrc ||= data.hdSrc;
    if (typeof data.sdSrc === 'string' && /^https?:\/\//i.test(data.sdSrc)) sdSrc ||= data.sdSrc;
    if (typeof data.manifest === 'string' && data.manifest.includes('<MPD')) manifest ||= data.manifest;
  }
  const meta = props.coreVideoPlayerMetaData && typeof props.coreVideoPlayerMetaData === 'object'
    ? props.coreVideoPlayerMetaData as Record<string, unknown>
    : undefined;
  const mediaId = typeof meta?.videoFBID === 'string' ? meta.videoFBID : undefined;
  const tracks = manifest && !/<ContentProtection\b/i.test(manifest)
    ? Array.from(dashMedia(manifest)).filter(t => t.mimeType.endsWith('/mp4'))
    : [];
  const audio = tracks.find(t => t.kind === 'audio');
  const dashVideo = tracks
    .filter(t => t.kind === 'video')
    .sort((a, b) => ((b.width ?? 0) * (b.height ?? 0)) - ((a.width ?? 0) * (a.height ?? 0)))[0];
  if (dashVideo && audio) {
    return {
      mediaId, shortcode: '', parentId: undefined, index: 1, count: 1,
      sources: [dashVideo.url, hdSrc, sdSrc].filter(Boolean),
      kind: 'video', url: dashVideo.url, audioUrl: audio.url,
      width: dashVideo.width ?? 0, height: dashVideo.height ?? 0, preview: undefined,
      title: isThreadsHost(location.hostname) ? 'Threads' : 'Instagram Reel', duration: undefined,
    };
  }
  const direct = hdSrc || sdSrc;
  if (!direct) return;
  return {
    mediaId, shortcode: '', parentId: undefined, index: 1, count: 1,
    sources: [hdSrc, sdSrc].filter(Boolean),
    kind: 'video', url: direct, audioUrl: undefined,
    width: 0, height: 0, preview: undefined,
    title: isThreadsHost(location.hostname) ? 'Threads' : 'Instagram Reel', duration: undefined,
  };
}

function localMedia(element: Element, hint: InstagramPick) {
  const key = Object.keys(element).find(name => name.startsWith('__reactFiber$'));
  let fiber: Fiber | undefined = key && Reflect.get(element, key);
  let fallbackPlayer: InstagramMedia | undefined;
  for (let depth = 0; fiber && depth < 35; depth++, fiber = fiber.return) {
    const props: Record<string, unknown> = fiber.memoizedProps ?? {};
    for (const field of ['media', 'item', 'post', 'reelMedia', 'story', 'mediaData']) {
      const value = props[field];
      if (!value || typeof value !== 'object' || !('image_versions2' in value || 'video_versions' in value || 'carousel_media' in value || 'display_url' in value)) continue;
      const entries = entriesFrom(value);
      const entry = matchInstagram(entries, hint);
      if (entry) return entry;
      if (!hint.storyId && !hint.shortcode && !hint.mediaId && entries.length === 1 && entries[0].count === 1 && hint.kind === 'video' && entries[0].kind === 'video') return entries[0];
    }
    if (!fallbackPlayer && (hint.kind === 'video' || element instanceof HTMLVideoElement)) {
      fallbackPlayer = corePlayerMedia(props);
    }
  }
  return fallbackPlayer;
}

export function resolveInstagram(event: MessageEvent) {
  if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'SAVEALL_IG_PICK') return;
  const { token, hint } = event.data;
  if (typeof token !== 'string' || !/^[\da-f-]{36}$/.test(token) || !hint) return;
  const element = document.querySelector('[data-saveall-ig="' + token + '"]');
  if (!element) return;
  if (hint.source !== undefined && typeof hint.source !== 'string') return;
  const local = localMedia(element, hint);
  const known = matchInstagram(recent, hint);
  const candidates = [known, local].filter((v): v is InstagramMedia => !!v);
  if (!known && !local) {
    for (const script of document.querySelectorAll('script[type="application/json"]')) {
      const raw = script.textContent;
      if (raw && raw.length < 8_000_000) candidates.push(...entriesFrom(raw));
    }
  }
  const media = matchInstagram(candidates, hint) ?? local;
  window.postMessage({ type: 'SAVEALL_IG_RESULT', token, media }, location.origin);
}
