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
  companionQuality?: 'best' | '1080' | '720' | 'audio';
};

function direct(format: Format, kind: 'audio' | 'video') {
  if (!format.url || format.signatureCipher || format.cipher || format.drmFamilies?.length || format.drmTrackType) return false;
  if (format.mimeType?.split(';')[0] !== kind + '/mp4') return false;
  const url = URL.parse(format.url);
  return url?.protocol === 'https:' && /(^|\.)googlevideo\.com$/.test(url.hostname)
    && url.pathname === '/videoplayback' && !url.searchParams.has('range');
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
  if (thumbnail) items.push({ kind: 'image', title, url: thumbnail.url, preview: thumbnail.url, resolution: resolution(thumbnail) });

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
  const companionItems: Item[] = [
    { kind: 'video', title, url: watchUrl, companionQuality: 'best', preview: thumbnail?.url, duration, resolution: 'Best MP4 · yt-dlp' },
    { kind: 'video', title, url: watchUrl, companionQuality: '1080', preview: thumbnail?.url, duration, resolution: '1080p MP4 · yt-dlp' },
    { kind: 'video', title, url: watchUrl, companionQuality: '720', preview: thumbnail?.url, duration, resolution: '720p MP4 · yt-dlp' },
    { kind: 'audio', title, url: watchUrl, companionQuality: 'audio', preview: thumbnail?.url, duration, resolution: 'Audio M4A · yt-dlp' },
  ];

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
  if (!best.audio && data.serverAbrStreamingUrl) {
    return {
      items: [...companionItems, ...items],
      hint: 'HD uses local yt-dlp companion; direct MP4 (360p) works without installing anything.',
    };
  }
  return { items, hint: '' };
}
