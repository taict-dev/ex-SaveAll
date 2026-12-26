import { parseDashManifest } from './dash-parser';
import { rewriteToMaxRes } from './max-res-rewriter';

export function isRedditHost(host: string) {
  return /(^|\.)reddit\.com$|^[iv]\.redd\.it$/i.test(host);
}

export function redditPostId(path: string) {
  return path.match(/\/(?:comments|gallery)\/([a-z0-9]+)(?:\/|$)/i)?.[1];
}

type Node = Record<string, unknown>;
const object = (v: unknown): Node => v && typeof v === 'object' ? v as Node : {};
const text = (v: unknown) => typeof v === 'string' ? v.replace(/&amp;/g, '&') : '';
const size = (v: unknown) => typeof v === 'number' && v > 0 && Number.isFinite(v) ? v : 0;

export function redditVideoId(url: string) {
  return url.match(/^https:\/\/v\.redd\.it\/([\w-]+)(?:[/?#]|$)/i)?.[1];
}

export function redditImage(url: string) {
  if (/^https:\/\/(?:i|preview)\.redd\.it\/[^/?#]+/i.test(url)) return rewriteToMaxRes(url).url;
}

export type RedditMedia = {
  postId: string;
  index: number;
  kind: 'image' | 'video';
  title: string;
  url: string;
  dashUrl?: string;
  audioUrl?: string;
  preview?: string;
  duration?: number;
  width: number;
  height: number;
};

export function extractRedditMedia(payload: unknown) {
  const result: RedditMedia[] = [];
  const pending = [payload];
  const visited = new WeakSet<object>();
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object' || visited.has(node)) continue;
    visited.add(node);
    const post = object(node);
    for (const child of Object.values(post)) if (child && typeof child === 'object') pending.push(child);
    const postId = text(post.id || post.name).replace(/^t3_/, '');
    if (!/^[a-z0-9]+$/i.test(postId)) continue;
    const title = text(post.title) || 'Reddit ' + postId;
    const gallery = object(post.gallery_data).items;
    if (Array.isArray(gallery)) {
      gallery.forEach((item, i) => {
        const id = text(object(item).media_id);
        const meta = object(object(post.media_metadata)[id]);
        if (meta.status && meta.status !== 'valid') return;
        const source = object(meta.s);
        const url = redditImage(text(source.gif || source.u || source.mp4));
        if (url) result.push({ postId, index: i + 1, title: title + ' - ' + (i + 1), kind: /\.mp4$/i.test(url) ? 'video' : 'image',
          url, preview: text(source.u) || undefined, width: size(source.x), height: size(source.y) });
      });
      continue;
    }
    const images = object(post.preview).images;
    const source = object(object(Array.isArray(images) && images[0]).source);
    const preview = text(source.url) || undefined;
    const video = object(object(post.secure_media).reddit_video ?? object(post.media).reddit_video ?? post.reddit_video);
    const direct = text(post.url_overridden_by_dest || post.url);
    const fallback = text(video.fallback_url);
    const dashUrl = text(video.dash_url);
    const id = redditVideoId(fallback) || redditVideoId(dashUrl) || redditVideoId(direct);
    if (id) {
      result.push({ postId, index: 1, title, kind: 'video', url: fallback && redditVideoId(fallback) === id ? fallback : '',
        dashUrl: redditVideoId(dashUrl) === id ? dashUrl : 'https://v.redd.it/' + id + '/DASHPlaylist.mpd',
        preview, width: size(video.width), height: size(video.height), duration: size(video.duration) || undefined });
    } else {
      const url = redditImage(direct);
      if (url) result.push({ postId, index: 1, title, kind: 'image', url, preview, width: size(source.width), height: size(source.height) });
    }
  }
  return result;
}

export function matchReddit(entries: RedditMedia[], kind: RedditMedia['kind'], postId?: string, source = '') {
  const pool = entries.filter(item => item.kind === kind && (!postId || item.postId === postId));
  const id = redditVideoId(source);
  const image = redditImage(source)?.split('?')[0];
  const matches = pool.filter(item => id ? redditVideoId(item.dashUrl || item.url) === id
    : image ? [item.url, item.preview].some(url => url?.split('?')[0].split('/').pop() === image.split('/').pop())
    : !!postId);
  if (new Set(matches.map(item => item.postId + '/' + item.index)).size === 1) return matches[0];
}

export function redditDash(xml: string, manifest: string) {
  const id = redditVideoId(manifest);
  if (!id || /<ContentProtection\b/i.test(xml)) return;
  const parsed = parseDashManifest(xml, manifest);
  if (parsed.hasProtectedContent) return;
  const tracks = parsed.tracks.filter(t => !t.initUrl && t.segmentUrls.length === 1 && t.mimeType.endsWith('/mp4')
    && redditVideoId(t.segmentUrls[0]) === id && /\.mp4(?:[?#]|$)/i.test(t.segmentUrls[0]));
  const video = tracks.find(t => t.kind === 'video');
  const audio = tracks.filter(t => t.kind === 'audio').sort((a,b) => b.bandwidth - a.bandwidth)[0];
  if (video) return { url: video.segmentUrls[0], audioUrl: audio?.segmentUrls[0], width: video.width ?? 0, height: video.height ?? 0 };
}
