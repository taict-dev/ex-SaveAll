type Dict = Record<string, unknown>;

export type TikTokMedia = {
  kind: 'video' | 'image' | 'audio';
  url: string;
  title: string;
  preview?: string;
  width?: number;
  height?: number;
  duration?: number;
};

export function isTikTokHost(hostname: string) {
  return /(^|\.)tiktok\.com$/i.test(hostname);
}

function object(value: unknown): Dict {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Dict : {};
}

function positive(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function url(value: unknown, depth = 0): string | undefined {
  if (depth > 4) return;
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value) && URL.canParse(value)) return value;
    return;
  }
  if (Array.isArray(value)) {
    for (const part of value) {
      const link = url(part, depth + 1);
      if (link) return link;
    }
  } else if (value && typeof value === 'object') {
    const addr = object(value);
    return url(addr.UrlList ?? addr.urlList ?? addr.src, depth + 1);
  }
}

export function* tikTokItems(payload: unknown): Generator<Dict> {
  const root = object(payload);
  const scope = object(root.__DEFAULT_SCOPE__ ?? root);
  const detail = object(scope['webapp.video-detail']);
  for (const source of [root, object(root.data), detail]) {
    const list = source.itemList;
    for (const value of [source, object(source.itemInfo).itemStruct, source.itemStruct,
      ...Object.values(object(source.ItemModule)), ...(Array.isArray(list) ? list : [])]) {
      const item = object(value);
      if (typeof item.id === 'string' && /^\d+$/.test(item.id) && (item.video || item.imagePost || item.music)) yield item;
    }
  }
}

function bestVideo(video: Dict) {
  const candidates: { url: string; width?: number; height?: number; rate: number }[] = [];
  for (const entry of Array.isArray(video.bitrateInfo) ? video.bitrateInfo : []) {
    const variant = object(entry);
    const addr = variant.PlayAddr ?? variant.playAddr;
    const link = url(addr);
    const info = object(addr);
    if (!link || variant.IsWatermark || info.IsWatermark || variant.HasAudio === false || info.HasAudio === false) continue;
    candidates.push({
      url: link,
      width: positive(info.Width ?? info.width ?? variant.width),
      height: positive(info.Height ?? info.height ?? variant.height),
      rate: positive(variant.Bitrate ?? variant.bitrate) ?? 0,
    });
  }
  const dimensions = { width: positive(video.width), height: positive(video.height) };
  const play = url(video.playAddr) ?? url(video.PlayAddrStruct);
  if (play) candidates.push({ url: play, ...dimensions, rate: positive(video.bitrate) ?? 0 });
  const area = (v: typeof candidates[number]) => (v.width ?? 0) * (v.height ?? 0);
  const best = candidates.sort((a, b) => area(b) - area(a) || b.rate - a.rate)[0];
  if (best) return { url: best.url, width: best.width ?? dimensions.width, height: best.height ?? dimensions.height };
  const download = url(video.downloadAddr);
  if (download) return { url: download, ...dimensions };
}

export function extractTikTokMedia(payload: unknown, id: string): TikTokMedia[] {
  const media: TikTokMedia[] = [];
  for (const item of tikTokItems(payload)) {
    if (item.id !== id) continue;
    const video = object(item.video);
    const post = object(item.imagePost);
    const music = object(item.music);
    const title = [post.title, item.desc, item.title, music.title].find((s): s is string => typeof s === 'string' && !!s.trim())?.trim() || 'TikTok ' + id;
    const cover = url(video.originCover) ?? url(video.cover) ?? url(video.dynamicCover);
    if (Array.isArray(post.images) && post.images.length) {
      for (const raw of post.images) {
        const image = object(raw);
        const src = url(image.imageURL) ?? url(image.displayImage);
        if (src) media.push({ kind: 'image', title, url: src, preview: src, width: positive(image.imageWidth), height: positive(image.imageHeight) });
      }
    } else {
      const best = bestVideo(video);
      if (best) media.push({ kind: 'video', title, ...best, duration: positive(video.duration), preview: cover });
    }
    const audio = url(music.playUrl);
    if (audio) {
      const audioTitle = typeof music.title === 'string' && music.title.trim() ? music.title.trim() : title;
      media.push({ kind: 'audio', title: audioTitle, url: audio, duration: positive(music.duration), preview: url(music.coverLarge) ?? media[0]?.preview ?? cover });
    }
    if (media.length) break;
  }
  return media;
}
