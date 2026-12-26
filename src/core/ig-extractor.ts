import { dashMedia } from './fb-extractor';

type Node = Record<string, unknown>;
const object = (v: unknown): Node => v && typeof v === 'object' ? v as Node : {};
const list = (v: unknown) => Array.isArray(v) ? v.map(object) : [];
const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const size = (v: unknown) => Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0;

export interface InstagramPick {
  shortcode?: string;
  mediaId?: string;
  storyId?: string;
  source?: string;
  index?: number;
  kind?: 'video' | 'image';
}

export function isInstagramHost(hostname: string) {
  return /(^|\.)instagram\.com$/i.test(hostname);
}

export function instagramHint(href: string): InstagramPick {
  const url = new URL(href);
  if (!isInstagramHost(url.hostname)) return {};
  const storyId = url.pathname.match(/^\/stories\/[^/]+\/(\d+)/)?.[1];
  if (storyId) return { storyId };
  const shortcode = url.pathname.match(/\/(?:p|reels?|tv)\/([\w-]+)/)?.[1];
  const index = size(url.searchParams.get('img_index'));
  return shortcode ? { shortcode, index: index || undefined } : {};
}

function id(v: unknown) {
  return typeof v === 'number' && !Number.isSafeInteger(v) ? undefined : String(v).match(/^(\d+)(?:_\d+)?$/)?.[1];
}

function variant(v: Node) {
  const url = text(v.url || v.src);
  return { url, width: size(v.width || v.config_width), height: size(v.height || v.config_height), bitrate: size(v.bitrate) };
}
type Variant = ReturnType<typeof variant>;
const area = (v: Pick<Variant, "width" | "height">) => v.width * v.height;
const valid = (v: Variant) => /^https?:\/\/[^/\s]+\//i.test(v.url);
const best = (items: Variant[]) => items.filter(valid).sort((a,b) => area(b) - area(a) || b.bitrate - a.bitrate).at(0);

function caption(v: Node) {
  const edge = list(object(v.edge_media_to_caption).edges)[0];
  return text(object(v.caption).text) || text(v.caption) || text(object(edge?.node).text) || text(v.title);
}

function extract(v: Node, parent = v, index = 1, count = 1, platform = 'Instagram') {
  const dimensions = { width: v.original_width, height: v.original_height, ...object(v.dimensions) };
  const images = [...list(object(v.image_versions2).candidates), ...list(v.display_resources),
    { url: v.display_url, ...dimensions }, { url: v.thumbnail_src }].map(variant);
  const videos = [...list(v.video_versions), ...list(v.video_resources), { url: v.video_url, ...dimensions }].map(variant);
  const xml = text(v.video_dash_manifest || v.dash_info && object(v.dash_info).video_dash_manifest);
  const tracks = xml && !/<ContentProtection\b/i.test(xml) ? Array.from(dashMedia(xml.replace(/contentType=["']audio["']/g, 'mimeType="audio/mp4"')))
    .filter(t => t.mimeType.endsWith('/mp4')) : [];
  const audio = tracks.find(t => t.kind === 'audio');
  const dash = best(tracks.filter(t => t.kind === 'video').map(t => variant({ ...t })));
  const direct = best(videos);
  const poster = best(images);
  const mux = dash && audio && (!direct || area(dash) >= area(direct));
  const video = mux ? dash : direct;
  if (!video && (v.video_versions || v.video_url || v.is_video || v.media_type === 2 || xml || v.__typename === 'GraphVideo')) return;
  const chosen = video || poster;
  if (!chosen) return;
  const mediaId = id(v.pk) || id(v.media_id) || id(v.id) || id(v.story_id);
  const shortcode = text(parent.code || parent.shortcode);
  const title = caption(parent) || caption(v) || platform + ' ' + (shortcode || mediaId || 'media');
  return {
    mediaId, shortcode, parentId: id(parent.pk) || id(parent.id) || id(parent.media_id), index, count,
    sources: [...images, ...videos].filter(valid).map(t => t.url),
    kind: video ? 'video' as const : 'image' as const,
    url: chosen.url, audioUrl: mux ? audio?.url : undefined,
    width: chosen.width, height: chosen.height, preview: poster?.url,
    title: count > 1 ? title + ' - ' + index : title,
    duration: size(v.video_duration || v.duration) || undefined,
  };
}

export type InstagramMedia = NonNullable<ReturnType<typeof extract>>;

export function instagramMedia(root: unknown, platform = 'Instagram'): InstagramMedia[] {
  const media: InstagramMedia[] = [];
  function walk(value: unknown, depth: number) {
    if (depth > 60) return;
    if (typeof value === 'string' && /^[\[{]/.test(value) && /image_versions2|video_versions|display_url/.test(value)) {
      try { walk(JSON.parse(value), depth + 1); } catch { return; }
      return;
    }
    if (!value || typeof value !== 'object') return;
    const v = object(value);
    const parts = list(v.carousel_media);
    if (!parts.length) for (const edge of list(object(v.edge_sidecar_to_children).edges)) parts.push(object(edge.node));
    if (parts.length) {
      parts.forEach((part, i) => {
        const entry = extract(part, v, i + 1, parts.length, platform);
        if (entry) media.push(entry);
      });
      return;
    }
    if (v.image_versions2 || v.display_url || v.video_versions || v.video_url || v.video_dash_manifest || v.dash_info || v.display_resources) {
      const entry = extract(v, v, 1, 1, platform);
      if (entry) media.push(entry);
    }
    for (const child of Object.values(v)) walk(child, depth + 1);
  }
  walk(root, 0);
  return media;
}

export function instagramFromText(raw: string, platform = 'Instagram') {
  if (!/image_versions2|display_url|video_versions|video_url|video_dash_manifest|display_resources/.test(raw)) return [];
  const parse = (s: string) => instagramMedia(JSON.parse(s.replace(/^\s*for\s*\(;;\);/, '').replace(/("(?:pk|media_id|story_id|id)"\s*:\s*)(\d{16,})(?=\s*[,}])/g, '$1"$2"')), platform);
  try { return parse(raw); } catch {
    return raw.split('\n').flatMap(line => {
      try { return parse(line); } catch { return []; }
    });
  }
}

function filename(url: string) {
  return url.split(/[?#]/)[0].split('/').pop();
}

export function matchInstagram(entries: InstagramMedia[], pick: InstagramPick): InstagramMedia | undefined {
  const required = pick.storyId || pick.mediaId;
  let pool = entries.filter(m => (!required || m.mediaId === required || (!pick.storyId && m.parentId === required))
    && (!pick.shortcode || m.shortcode === pick.shortcode));
  const source = pick.source && filename(pick.source);
  const matching = source && pool.filter(m => m.sources.some(url => filename(url) === source));
  if (matching && matching.length) pool = matching;
  else {
    if (!required && !pick.shortcode) return;
    if (pick.index) pool = pool.filter(m => m.index === pick.index);
    else if (pool.some(m => m.count > 1 && (!required || m.mediaId !== required))) return;
  }
  if (pick.kind) pool = pool.filter(m => m.kind === pick.kind);
  if (new Set(pool.map(m => m.mediaId || (m.shortcode ? m.shortcode + '/' + m.index : m.url))).size !== 1) return;
  return pool.sort((a,b) => area(b) - area(a) || Number(!!b.audioUrl) - Number(!!a.audioUrl))[0];
}
