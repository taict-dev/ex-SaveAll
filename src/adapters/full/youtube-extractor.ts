type Format = {
  url?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  qualityLabel?: string;
  bitrate?: number;
  contentLength?: string;
  audioTrack?: { audioIsDefault?: boolean };
  drmFamilies?: string[];
  drmTrackType?: string;
  signatureCipher?: string;
  cipher?: string;
};

export type PlayerResponse = {
  playabilityStatus?: { status?: string };
  videoDetails?: {
    videoId: string;
    title?: string;
    lengthSeconds?: string;
    isLive?: boolean;
    thumbnail?: { thumbnails?: { url: string; width?: number; height?: number }[] };
  };
  streamingData?: {
    formats?: Format[];
    adaptiveFormats?: Format[];
    serverAbrStreamingUrl?: string;
    licenseInfos?: unknown[];
    drmFamilies?: string[];
  };
};

type Item = {
  kind: 'video' | 'audio' | 'image';
  title: string;
  resolution: string;
  preview?: string;
  duration?: number;
  sizeBytes?: number;
  url?: string;
  audioUrl?: string;
  isThumbnail?: boolean;
  companionQuality?: 'best' | 'audio' | `${number}`;
};

function direct(format: Format, kind: 'audio' | 'video') {
  if (!format.url || format.signatureCipher || format.cipher || format.drmFamilies?.length || format.drmTrackType) return false;
  if (format.mimeType?.split(';')[0] !== kind + '/mp4') return false;
  const url = URL.parse(format.url);
  return url?.protocol === 'https:' && /(^|\.)googlevideo\.com$/.test(url.hostname)
    && url.pathname === '/videoplayback' && !url.searchParams.has('range');
}

function formatHeight(format: Format) {
  return format.height || parseInt(format.qualityLabel ?? '', 10) || 0;
}

function tierHeight(format: Format) {
  const labelHeight = parseInt(format.qualityLabel ?? '', 10) || 0;
  if (labelHeight > 0) return labelHeight;
  if (format.width && format.height) return Math.min(format.width, format.height);
  return format.height || 0;
}

function tierLabel(format: Format) {
  const label = format.qualityLabel?.trim();
  const tier = tierHeight(format);
  const base = label || (tier ? `${tier}p` : 'HD');
  if (tier >= 4320) return /^8k/i.test(base) ? base : `8K (${base})`;
  if (tier >= 2160) return /^4k/i.test(base) ? base : `4K (${base})`;
  if (tier >= 1440) return /^2k/i.test(base) ? base : `2K (${base})`;
  return base;
}

function buildCompanionItems(
  adaptive: Format[],
  watchUrl: string,
  title: string,
  preview: string | undefined,
  duration: number | undefined,
): Item[] {
  const audioFormats = adaptive.filter(f =>
    f.mimeType?.startsWith('audio/') && !f.drmFamilies?.length && !f.drmTrackType);
  const bestAudio = audioFormats.sort((a, b) =>
    Number(!!b.audioTrack?.audioIsDefault) - Number(!!a.audioTrack?.audioIsDefault)
    || Number(b.mimeType?.split(';')[0] === 'audio/mp4') - Number(a.mimeType?.split(';')[0] === 'audio/mp4')
    || bitrate(a, b))[0];
  const audioBytes = Number(bestAudio?.contentLength) || 0;

  const byHeight = new Map<number, Format>();
  for (const format of adaptive) {
    if (!format.mimeType?.startsWith('video/') || format.drmFamilies?.length || format.drmTrackType) continue;
    const height = formatHeight(format);
    if (height < 144) continue;
    const current = byHeight.get(height);
    if (!current) {
      byHeight.set(height, format);
      continue;
    }
    const isMp4 = format.mimeType.split(';')[0] === 'video/mp4';
    const currentIsMp4 = current.mimeType?.split(';')[0] === 'video/mp4';
    if ((isMp4 && !currentIsMp4)
      || (isMp4 === currentIsMp4 && (format.bitrate ?? 0) > (current.bitrate ?? 0))) {
      byHeight.set(height, format);
    }
  }

  const audioItem: Item = {
    kind: 'audio',
    title,
    url: watchUrl,
    companionQuality: 'audio',
    preview,
    duration,
    resolution: 'Audio M4A · yt-dlp',
    sizeBytes: audioBytes > 0 && Number.isSafeInteger(audioBytes) ? audioBytes : undefined,
  };

  if (byHeight.size === 0) {
    return [
      { kind: 'video', title, url: watchUrl, companionQuality: 'best', preview, duration, resolution: 'Best MP4 · yt-dlp' },
      { kind: 'video', title, url: watchUrl, companionQuality: '1080', preview, duration, resolution: '1080p MP4 · yt-dlp' },
      { kind: 'video', title, url: watchUrl, companionQuality: '720', preview, duration, resolution: '720p MP4 · yt-dlp' },
      audioItem,
    ];
  }

  const heights = [...byHeight.keys()].sort((a, b) => b - a);
  return [
    ...heights.map<Item>((height) => {
      const format = byHeight.get(height)!;
      const totalBytes = (Number(format.contentLength) || 0) + audioBytes;
      return {
        kind: 'video',
        title,
        url: watchUrl,
        companionQuality: `${height}`,
        preview,
        duration,
        resolution: `${tierLabel(format)} MP4 · yt-dlp`,
        sizeBytes: totalBytes > 0 && Number.isSafeInteger(totalBytes) ? totalBytes : undefined,
      };
    }),
    audioItem,
  ];
}

function pixels(format: Format) {
  const height = format.height || parseInt(format.qualityLabel ?? '', 10) || 0;
  return (format.width || height * 16 / 9) * height;
}

function bitrate(a: Format, b: Format) {
  return (b.bitrate ?? 0) - (a.bitrate ?? 0);
}

function resolution(format: Format) {
  return format.width && format.height ? format.width + ' × ' + format.height : format.qualityLabel ?? '';
}

export function extractYouTube(response: PlayerResponse, id: string) {
  const details = response.videoDetails;
  if (!details || details.videoId !== id) return;
  const title = details.title?.trim() || id;
  const items: Item[] = [];
  const thumbnail = details.thumbnail?.thumbnails
    ?.filter(t => {
      const url = URL.parse(t.url);
      return url?.protocol === 'https:' && /(^|\.)ytimg\.com$/.test(url.hostname);
    }).sort((a, b) => pixels(b) - pixels(a))[0];
  if (thumbnail) items.push({ kind: 'image', title, url: thumbnail.url, preview: thumbnail.url, isThumbnail: true, resolution: resolution(thumbnail) });

  const data = response.streamingData;
  const status = response.playabilityStatus?.status;
  if (!data || details.isLive || (status && status !== 'OK') || data.licenseInfos?.length || data.drmFamilies?.length) {
    return { items, hint: 'Video unavailable. Live and protected streams are unsupported.' };
  }
  const adaptive = data.adaptiveFormats ?? [];
  const audio = adaptive.filter(f => direct(f, 'audio')).sort((a, b) =>
    Number(!!b.audioTrack?.audioIsDefault) - Number(!!a.audioTrack?.audioIsDefault) || bitrate(a, b))[0];
  const candidates = [
    ...(data.formats ?? []).filter(f => direct(f, 'video')).map(video => ({ video, audio: undefined })),
    ...adaptive.filter(f => audio && direct(f, 'video')).map(video => ({ video, audio })),
  ];
  candidates.sort((a, b) => pixels(b.video) - pixels(a.video) || bitrate(a.video, b.video));
  const duration = Number(details.lengthSeconds) || undefined;
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
  const companionItems = buildCompanionItems(adaptive, watchUrl, title, thumbnail?.url, duration);

  const best = candidates[0];
  if (!best) {
    return {
      items: [...companionItems, ...items],
      hint: 'Requires local yt-dlp companion (run companion/install-native-host.sh once).',
    };
  }

  const size = Number(best.video.contentLength) + (best.audio ? Number(best.audio.contentLength) : 0);
  items.unshift({
    kind: 'video', title, url: best.video.url, audioUrl: best.audio?.url,
    preview: thumbnail?.url, duration,
    resolution: resolution(best.video), sizeBytes: Number.isSafeInteger(size) && size > 0 ? size : undefined,
  });
  const bestHeight = formatHeight(best.video);
  const hasHigherAdaptive = adaptive.some(f =>
    f.mimeType?.startsWith('video/') && !f.drmFamilies?.length && !f.drmTrackType && formatHeight(f) > bestHeight);
  if ((!best.audio && data.serverAbrStreamingUrl) || (!best.audio && hasHigherAdaptive)) {
    return {
      items: [...companionItems, ...items],
      hint: `HD/4K/8K uses local yt-dlp companion; direct MP4 (${resolution(best.video) || '360p'}) works without installing anything.`,
    };
  }
  return { items, hint: '' };
}
