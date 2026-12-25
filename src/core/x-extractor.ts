import { rewriteToMaxRes } from './max-res-rewriter';

export type XVariant = { url: string; bitrate: number; resolution: string };
export type XMedia = {
  statusId: string;
  index: number;
  title: string;
  preview: string;
  type: 'photo' | 'video' | 'animated_gif';
  duration?: number;
  variants: XVariant[];
};

export function isXHost(host: string) {
  return /(^|\.)(x\.com|twitter\.com)$/i.test(host);
}

export function xStatus(path: string) {
  const match = path.match(/\/status(?:es)?\/(\d+)(?=\/|$)(?:\/(?:video|photo)\/(\d+))?/);
  return match && { statusId: match[1], index: Number(match[2]) || undefined };
}

export function xTitle(value: unknown) {
  return typeof value === 'string' ? value.replace(/(?:\s*https:\/\/t\.co\/\w+)+\s*$/, '').replace(/\s+/g, ' ').trim() : '';
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

export function xVideoUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/video\.twimg\.com\/[^?#]+\.(mp4|m3u8)(?:[?#]|$)/i.test(value);
}

function videoVariants(raw: unknown): XVariant[] {
  if (!Array.isArray(raw)) return [];
  const mp4 = new Map<string, XVariant>();
  let hls: XVariant | undefined;
  for (const entry of raw) {
    const { url, content_type, bitrate, has_audio } = record(entry);
    if (!xVideoUrl(url)) continue;
    const path = url.split(/[?#]/)[0];
    if (path.endsWith('.m3u8')) {
      hls ??= { url, bitrate: 0, resolution: 'HLS' };
    } else if (content_type === 'video/mp4' && has_audio !== false) {
      const size = path.match(/\/(\d+)x(\d+)\//);
      const rate = typeof bitrate === 'number' && Number.isFinite(bitrate) ? bitrate : 0;
      const resolution = size ? size[1] + '×' + size[2] : rate ? Math.round(rate / 1000) + ' kbps' : 'MP4';
      mp4.set(url, { url, bitrate: rate, resolution });
    }
  }
  return mp4.size ? [...mp4.values()].sort((a, b) => b.bitrate - a.bitrate) : hls ? [hls] : [];
}

export function extractXMedia(payload: unknown): XMedia[] {
  const result: XMedia[] = [];
  const pending = [payload];
  const visited = new WeakSet<object>();
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object' || visited.has(node)) continue;
    visited.add(node);
    const tweet = record(node);
    for (const [field, child] of Object.entries(tweet)) if (field !== "legacy" && child && typeof child === 'object') pending.push(child);
    const legacy = record(tweet.legacy ?? tweet);
    const statusId = tweet.rest_id ?? legacy.id_str;
    if (typeof statusId !== 'string' || !/^\d+$/.test(statusId)) continue;
    const media = record(legacy.extended_entities).media;
    if (!Array.isArray(media)) continue;
    const note = record(record(record(tweet.note_tweet).note_tweet_results).result);
    const title = xTitle(note.text) || xTitle(legacy.full_text ?? legacy.text) || 'X ' + statusId;
    media.forEach((item, i) => {
      const { type, media_url_https: preview, video_info } = record(item);
      if (type !== 'photo' && type !== 'video' && type !== 'animated_gif') return;
      if (typeof preview !== 'string' || !/^https:\/\/pbs\.twimg\.com\//.test(preview)) return;
      const { duration_millis: ms, variants: raw } = record(video_info);
      const duration = typeof ms === 'number' && ms > 0 ? ms / 1000 : undefined;
      const variants = type === 'photo'
        ? [{ url: rewriteToMaxRes(preview).url, bitrate: 0, resolution: 'Original' }]
        : videoVariants(raw);
      if (variants.length) result.push({ statusId, index: i + 1, type, title, preview, duration, variants });
    });
  }
  return result;
}

export function matchXVideo(media: Iterable<XMedia>, statusId?: string, poster?: string, index?: number) {
  const key = poster?.split(/[?#]/)[0];
  if (!statusId && !key) return;
  const matches = [...media].filter(item => item.type !== 'photo'
    && (!statusId || statusId === item.statusId)
    && (!index || item.index === index)
    && (!key || key === item.preview.split(/[?#]/)[0]));
  return matches.length === 1 ? matches[0] : undefined;
}
