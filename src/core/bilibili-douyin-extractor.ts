type Row = Record<string, unknown>;

export type PickMedia = {
  kind: 'video' | 'image';
  title: string;
  url: string;
  audioUrl?: string;
  preview?: string;
  width?: number;
  height?: number;
  duration?: number;
};

export function isBilibiliHost(host: string) {
  return /(?:^|\.)(?:bilibili\.com|bilibili\.tv|b23\.tv)$/i.test(host);
}

export function isDouyinHost(host: string) {
  return /(?:^|\.)douyin\.com$/i.test(host);
}

function row(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
}

function rows(value: unknown) {
  return Array.isArray(value) ? value.map(row) : [];
}

function link(value: unknown, depth = 0): string | undefined {
  if (depth > 4) return;
  if (typeof value === 'string') {
    const url = value.startsWith('//') ? 'https:' + value : value;
    if (/^https?:\/\//i.test(url) && URL.canParse(url)) return url;
  } else if (Array.isArray(value)) {
    for (const candidate of value) {
      const url = link(candidate, depth + 1);
      if (url) return url;
    }
  } else if (value) {
    const addr = row(value);
    return link(addr.url_list ?? addr.urlList ?? addr.src, depth + 1);
  }
}

function positive(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function protectedTrack(item: Row) {
  return item.drm || item.is_drm || item.isDrm || item.is_drm_video || positive(item.drm_tech_type) || item.ContentProtection || item.contentProtection;
}

function best(tracks: Row[], video: boolean) {
  return tracks.flatMap(track => {
    if (protectedTrack(track) || (track.play_addr || track.playAddr) && (track.has_audio === false || track.hasAudio === false)) return [];
    const rawMime = track.mimeType ?? track.mime_type;
    const mime = typeof rawMime === 'string' ? rawMime.split(';', 1)[0].trim().toLowerCase() : undefined;
    if (mime && mime !== (video ? 'video/mp4' : 'audio/mp4')) return [];
    const addr = track.play_addr ?? track.playAddr;
    const url = link([addr, track.baseUrl, track.base_url, track.url, track.backupUrl, track.backup_url]);
    if (!url) return [];
    const width = positive(track.width ?? row(addr).width);
    const height = positive(track.height ?? row(addr).height);
    const rate = positive(track.bandwidth ?? track.bit_rate ?? track.bitRate) ?? 0;
    return [{ url, width, height, rate, pixels: (width ?? 1) * (height ?? 0) }];
  }).sort((a, b) => (video ? b.pixels - a.pixels : 0) || b.rate - a.rate)[0];
}

export function extractBilibiliMedia(payload: unknown, title = 'Bilibili'): PickMedia[] {
  const root = row(payload);
  const data = row(root.data ?? root.result ?? root);
  const dash = row(data.dash);
  if ([root, data, dash].some(protectedTrack)) return [];
  const video = best(rows(dash.video), true);
  const extraAudio = [
    ...rows(row(dash.flac).audio ? [row(dash.flac).audio] : []),
    ...rows(row(dash.dolby).audio),
  ];
  const audio = best([...rows(dash.audio), ...extraAudio], false);
  if (video && audio) {
    return [{ kind: 'video', title, url: video.url, audioUrl: audio.url, width: video.width, height: video.height, duration: positive(dash.duration) }];
  }
  const files = rows(data.durl);
  const file = files.length === 1 ? best(files, true) : undefined;
  return file ? [{ kind: 'video', title, url: file.url, duration: positive(data.timelength) && Number(data.timelength) / 1000 }] : [];
}

export function* douyinItems(payload: unknown, depth = 0): Generator<[string, Row]> {
  if (!payload || typeof payload !== 'object' || depth > 12) return;
  const item = row(payload);
  const id = item.aweme_id ?? item.awemeId;
  if (typeof id === 'string' && /^\d+$/.test(id) && (item.video || item.images)) {
    yield [id, item];
    return;
  }
  for (const child of Object.values(payload)) yield* douyinItems(child, depth + 1);
}

export function extractDouyinMedia(payload: unknown, id: string): PickMedia[] {
  for (const [key, item] of douyinItems(payload)) {
    if (key !== id || protectedTrack(item)) continue;
    const title = typeof item.desc === 'string' && item.desc.trim() || 'Douyin ' + id;
    const images = rows(item.images);
    if (images.length) return images.flatMap(image => {
      const url = link([image.download_url_list, image.downloadUrlList, image]);
      return url ? [{ kind: 'image' as const, title, url, width: positive(image.width), height: positive(image.height) }] : [];
    });
    const video = row(item.video);
    if (protectedTrack(video)) return [];
    const track = best(rows(video.bit_rate ?? video.bitRate), true) ?? best([video], true);
    if (!track) continue;
    const duration = positive(video.duration ?? item.duration);
    return [{ kind: 'video', title, url: track.url, width: track.width ?? positive(video.width), height: track.height ?? positive(video.height),
      preview: link([video.origin_cover, video.originCover, video.cover]), duration: duration && duration / 1000 }];
  }
  return [];
}
