import { isThreadsHost, threadsMedia } from './threads-extractor';
import { dashMedia } from './fb-extractor';
import { instagramFromText, instagramMedia, matchInstagram, type InstagramMedia, type InstagramPick } from './ig-extractor';

const recent: InstagramMedia[] = [];
const hdAvatars = new Map<string, string>();
const avatarFileRe = /\/(\d+_\d+_\d+_[a-z])\./i;

function avatarKey(url: string): string | undefined {
  return avatarFileRe.exec(url)?.[1];
}

function cacheHdAvatar(url: unknown, username?: unknown, fallbackUrl?: unknown) {
  if (typeof url !== 'string' || !/^https:\/\/([\w-]+\.)*(cdninstagram\.com|fbcdn\.net)\//i.test(url)) return;
  if (hdAvatars.size > 400) hdAvatars.delete(hdAvatars.keys().next().value!);
  if (typeof username === 'string' && username.trim()) hdAvatars.set(`u:${username.trim().toLowerCase()}`, url);
  for (const candidate of [url, fallbackUrl]) {
    const key = typeof candidate === 'string' ? avatarKey(candidate) : undefined;
    if (key) hdAvatars.set(`f:${key}`, url);
  }
}

function collectHdAvatars(data: unknown, depth = 0) {
  if (depth > 14 || !data || typeof data !== 'object') return;
  if (Array.isArray(data)) {
    for (const item of data) collectHdAvatars(item, depth + 1);
    return;
  }
  const obj = data as Record<string, unknown>;
  const username = obj.username;
  const pic = obj.profile_pic_url;
  const hdInfo = obj.hd_profile_pic_url_info as { url?: unknown } | undefined;
  const hdVersions = Array.isArray(obj.hd_profile_pic_versions)
    ? [...(obj.hd_profile_pic_versions as { url?: unknown; width?: number; height?: number }[])]
      .sort((a, b) => ((b.width ?? 0) * (b.height ?? 0)) - ((a.width ?? 0) * (a.height ?? 0)))
    : [];
  const bestHd = obj.profile_pic_url_hd ?? hdInfo?.url ?? hdVersions[0]?.url;
  if (typeof bestHd === 'string') cacheHdAvatar(bestHd, username, pic);
  for (const value of Object.values(obj)) collectHdAvatars(value, depth + 1);
}

function indexHdAvatars(data: unknown) {
  if (typeof data === 'string') {
    if (data.length > 8_000_000 || !/profile_pic_url_hd|hd_profile_pic/i.test(data)) return;
    try { collectHdAvatars(JSON.parse(data)); } catch { /* ignore */ }
    return;
  }
  collectHdAvatars(data);
}

function resolveHdAvatar(element: Element, source?: string): InstagramMedia | undefined {
  if (!source || !/t51\.(?:2885|82787)-19|s(?:150|320)x(?:150|320)/i.test(source)) return;
  const fileKey = avatarKey(source);
  const profileLink = element.closest('a[href^="/@"], a[href^="/"]') as HTMLAnchorElement | null;
  const rowLink = profileLink ?? element.closest('article, [role="article"], [data-pressable-container]')?.querySelector('a[href^="/@"]');
  const handle = rowLink?.getAttribute('href')?.match(/^\/@?([\w.]+)\/?$/)?.[1]?.toLowerCase();
  const hdUrl = (fileKey && hdAvatars.get(`f:${fileKey}`)) || (handle && hdAvatars.get(`u:${handle}`));
  if (!hdUrl || hdUrl === source) return;
  return {
    mediaId: undefined, shortcode: '', parentId: undefined, index: 1, count: 1,
    sources: [hdUrl, source],
    kind: 'image', url: hdUrl, audioUrl: undefined, preview: hdUrl,
    width: 0, height: 0, duration: undefined,
    title: handle ? `${handle} avatar` : 'Avatar HD',
  };
}

function entriesFrom(data: unknown) {
  if (typeof data === 'string' && data.length > 8_000_000) return [];
  if (isThreadsHost(location.hostname)) return threadsMedia(data);
  return typeof data === 'string' ? instagramFromText(data) : instagramMedia(data);
}

export function rememberInstagram(data: unknown) {
  indexHdAvatars(data);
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
      if (raw && raw.length < 8_000_000) {
        indexHdAvatars(raw);
        candidates.push(...entriesFrom(raw));
      }
    }
  }
  const avatar = hint.kind === 'image' ? resolveHdAvatar(element, hint.source) : undefined;
  const media = avatar ?? matchInstagram(candidates, hint) ?? local;
  window.postMessage({ type: 'SAVEALL_IG_RESULT', token, media }, location.origin);
}
