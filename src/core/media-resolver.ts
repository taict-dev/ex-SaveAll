import type { MediaAdapter } from '../adapters/registry';
import type { MediaItem, MediaKind, MediaVariant, RawMediaCandidate, SizeStatus, TabMediaState } from './types';

const extensions: Record<MediaKind, RegExp> = {
  video: /\.(?:mp4|webm|mov|m3u8|mpd|m4v|mkv|avi|mpg|mpeg)$/i,
  audio: /\.(?:mp3|wav|aac|flac|ogg|m4a|opus|oga)$/i,
  image: /\.(?:jpe?g|png|webp|avif|gif|svg|bmp|tiff?)$/i,
  file: /\.(?:pdf|zip|rar|7z|docx?|xlsx?|pptx?|csv)$/i,
};
const mediaKinds = Object.keys(extensions) as MediaKind[];

function mimeBase(mimeType = ''): string {
  return mimeType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

export function stripByteRangeParams(rawUrl: string): string {
  if (!rawUrl.includes('bytestart') && !rawUrl.includes('byteend')) return rawUrl;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return rawUrl;
  if (!/(?:^|\.)(?:fbcdn\.net|fbsbx\.com)$/.test(parsed.hostname)) return rawUrl;

  // Reserializing URLSearchParams can change the encoding of signed values.
  const query = parsed.search.slice(1);
  const retained = query.split('&').filter(part => !/^(?:bytestart|byteend)(?:=|$)/.test(part)).join('&');
  if (retained === query) return rawUrl;
  parsed.search = retained;
  return parsed.href;
}

export function classifyMediaKind(url: string, mimeType?: string, hint?: MediaKind): MediaKind | null {
  const path = url.split(/[?#]/, 1)[0]?.replace(/\/+$/, '') ?? '';
  if (/\/(?:beacon|pixel|collect)(?:[./]|$)/i.test(path)) return null;
  const mime = mimeBase(mimeType);
  if (/^(?:application|audio)\/(?:vnd\.apple\.mpegurl|x-mpegurl|mpegurl|dash\+xml)$/.test(mime)) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (hint) return hint;
  for (const kind of mediaKinds) {
    if (extensions[kind].test(path)) return kind;
  }
  if (/\.(?:html?|[cm]?js|css|woff2?|ttf|otf|eot)$/i.test(path)) return null;

  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/ogg') return 'audio';
  const fbcdn = /^https?:\/\/(?:[\w-]+\.)+fbcdn\.net(?::\d+)?\//i.test(path);
  if (fbcdn && (/\/o1\/v\/|\/v\/.*\.mp4/i.test(path) || /^https?:\/\/video\./i.test(path))) return 'video';
  if (mime === 'text/csv' || /^application\/(?:pdf|zip|x-zip-compressed|x-rar-compressed|vnd\.rar|x-7z-compressed|octet-stream|msword|vnd\.ms-(?:excel|powerpoint)|vnd\.openxmlformats-officedocument\..+)$/.test(mime)) return 'file';
  return null;
}

export function parseContentLength(headers?: Array<{ name: string; value?: string }>, partial = false): { sizeBytes?: number; sizeStatus: SizeStatus } {
  const total = headers?.find(header => header.name.toLowerCase() === 'content-range')?.value?.match(/bytes\s+(?:\d+-\d+|\*)\/(\d+)/i)?.[1];
  // Content-Length on a partial response measures only the chunk.
  const length = partial ? undefined : headers?.find(header => header.name.toLowerCase() === 'content-length')?.value?.trim();
  for (const value of [total, length]) {
    if (!value || !/^\d+$/.test(value)) continue;
    const sizeBytes = Number(value);
    if (Number.isSafeInteger(sizeBytes)) return { sizeBytes, sizeStatus: 'actual' };
  }
  return { sizeStatus: 'unknown' };
}

function cleanFilenamePart(value: string): string {
  return value.replace(/[<>:"/\\|?*\u0000-\u0008\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
}

export function sanitizeFilename(raw: string, fallbackExt = ''): string {
  const name = cleanFilenamePart(raw) || 'download';
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1) : cleanFilenamePart(fallbackExt);
  const suffix = extension && extension.length < 119 ? '.' + extension : '';
  let base = dot > 0 && suffix ? name.slice(0, dot) : name;
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)) base = '_' + base;
  return base.slice(0, 120 - suffix.length).replace(/[\ud800-\udbff]$/, '').trimEnd() + suffix;
}

export function deriveVariantLabel(v: { width?: number; height?: number; mimeType?: string; isBlob?: boolean }): string {
  const parts: string[] = [];
  if (v.width && v.height) parts.push(v.width + '×' + v.height);
  else if (v.height) parts.push(v.height + 'p');
  else if (v.width) parts.push(v.width + 'px');
  const format = mimeBase(v.mimeType).split('/')[1];
  if (format && format !== 'octet-stream') parts.push(format.toUpperCase());
  if (v.isBlob) parts.push('Blob');
  return parts.join(' · ') || 'Original';
}

export function buildCanonicalMediaKey(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url.split(/[?#]/, 1)[0]?.replace(/\/+$/, '') ?? '';
  }

  const base = parsed.protocol === 'blob:' ? 'blob:' : parsed.origin;
  const identity = new URLSearchParams();
  parsed.searchParams.forEach((value, key) => {
    if (/^(?:id|v|file|filename|key|url|src|path|(?:media|video|audio|image|asset|file)[_-]?id)$/i.test(key)) {
      identity.append(key, value);
    }
  });
  identity.sort();
  const query = identity.toString();
  return base + parsed.pathname.replace(/\/+$/, '') + (query ? '?' + query : '');
}

const sizeRank: Record<SizeStatus, number> = { unknown: 0, estimated: 1, actual: 2 };

function updateVariant(variant: MediaVariant & { sizeSource?: RawMediaCandidate['source'] }, candidate: RawMediaCandidate, itemSource: MediaItem['source']): void {
  const { sizeBytes, width, height, mimeType, referrer } = candidate;
  if (sizeBytes !== undefined && Number.isSafeInteger(sizeBytes) && sizeBytes >= 0) {
    const status = candidate.sizeStatus ?? 'actual';
    const measured = variant.sizeStatus === 'actual' && (variant.sizeSource ?? itemSource) === 'webRequest';
    if (sizeRank[status] >= sizeRank[variant.sizeStatus] && (!measured || candidate.source === 'webRequest')) {
      variant.sizeBytes = sizeBytes;
      variant.sizeStatus = status;
      variant.sizeSource = candidate.source;
    }
  }
  if (width && Number.isFinite(width) && width > (variant.width ?? 0)) variant.width = width;
  if (height && Number.isFinite(height) && height > (variant.height ?? 0)) variant.height = height;
  if (mimeType && (!variant.mimeType || mimeBase(variant.mimeType) === 'application/octet-stream')) variant.mimeType = mimeType;
  if (referrer) variant.referrer = referrer;
  if (candidate.isBlob || variant.url.startsWith('blob:')) variant.isBlob = true;
  variant.label = deriveVariantLabel(variant);
}

function defaultTitle(url: string): string {
  const { hostname, pathname } = new URL(url);
  const name = pathname.split('/').pop() || hostname || 'download';
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

export function mergeCandidatesIntoState(
  state: TabMediaState,
  candidates: RawMediaCandidate[],
  adapters: MediaAdapter[],
  now = Date.now(),
): TabMediaState {
  const { tabId, documentUrl } = state;
  const items: MediaItem[] = [];
  const byKey = new Map<string, MediaItem>();
  for (const item of state.items) {
    const first = item.variants[0];
    if (item.tabId !== tabId || item.documentUrl !== documentUrl || !first) continue;
    const copy = { ...item, variants: item.variants.map(variant => ({ ...variant })) };
    items.push(copy);
    byKey.set(`${item.kind}:${buildCanonicalMediaKey(first.url)}`, copy);
  }

  for (const candidate of candidates) {
    if (!candidate.url.trim()) continue;
    let parsed: URL;
    try {
      parsed = new URL(candidate.url, documentUrl || undefined);
    } catch {
      continue;
    }
    if (parsed.protocol === 'data:' || parsed.protocol === 'javascript:') continue;
    if (parsed.hostname === 't.co' || /(?:^|\.)(?:analytics|tracking)\./.test(parsed.hostname)) continue;
    let kind = classifyMediaKind(parsed.href, candidate.mimeType, candidate.kind);
    const url = kind === 'video' || kind === 'audio' ? stripByteRangeParams(parsed.href) : parsed.href;
    const canonicalUrl = buildCanonicalMediaKey(url);
    if (!kind) {
      const [match, other] = mediaKinds.filter(type =>
        byKey.get(`${type}:${canonicalUrl}`)?.variants.some(entry => entry.url === url),
      );
      if (!match || other) continue;
      kind = match;
    }
    const key = `${kind}:${canonicalUrl}`;
    let item = byKey.get(key);
    let variant = item?.variants.find(entry => entry.url === url);
    const title = candidate.title?.trim();

    if (!item) {
      const adapter = adapters.find(entry => entry.matches?.(documentUrl)) ?? adapters.find(entry => !entry.matches);
      item = {
        id: crypto.randomUUID(),
        tabId,
        documentUrl,
        kind,
        title: title || defaultTitle(url),
        source: candidate.source,
        adapterId: adapter?.id ?? 'generic',
        variants: [],
        detectedAt: now,
      };
      byKey.set(key, item);
      items.push(item);
    } else {
      if (title && item.title === defaultTitle(item.variants[0]?.url ?? url)) item.title = title;
    }

    if (!variant) {
      variant = { id: crypto.randomUUID(), url, label: '', sizeStatus: 'unknown' };
      item.variants.push(variant);
    }
    updateVariant(variant, candidate, item.source);
  }
  return { tabId, documentUrl, items };
}
