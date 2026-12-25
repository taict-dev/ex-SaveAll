export interface HlsVariant {
  url: string;
  bandwidth: number;
  width?: number;
  height?: number;
  codecs?: string;
  audioGroupId?: string;
  label: string;
}

export interface HlsAudioTrack {
  groupId: string;
  name: string;
  language?: string;
  url?: string;
  isDefault: boolean;
}

export interface HlsKeyInfo {
  method: 'NONE' | 'AES-128' | 'UNSUPPORTED';
  uri?: string;
  ivHex?: string;
}

export interface HlsSegment {
  url: string;
  duration: number;
  sequence: number;
  key: HlsKeyInfo;
  byteRange?: { length: number; offset?: number };
  initUrl?: string;
}

export type HlsPlaylist =
  | { kind: 'master'; variants: HlsVariant[]; audioTracks: HlsAudioTrack[] }
  | { kind: 'media'; targetDuration: number; mediaSequence: number; isEndList: boolean; segments: HlsSegment[]; hasUnsupportedEncryption: boolean };

type Attributes = Record<string, string | undefined>;

function attributes(value: string): Attributes {
  const result: Attributes = {};
  for (const [, name, quoted, plain] of value.matchAll(/(?:^|,)\s*([A-Z0-9-]+)\s*=\s*(?:"([^"]*)"|([^,]*))/g)) {
    result[name] = quoted ?? plain.trim();
  }
  return result;
}

function parseVariant(attrs: Attributes, url: string): HlsVariant {
  const resolution = /^(\d+)x(\d+)$/i.exec(attrs.RESOLUTION ?? '');
  const height = resolution ? Number(resolution[2]) : undefined;
  const bandwidth = Number(attrs.BANDWIDTH ?? attrs['AVERAGE-BANDWIDTH']) || 0;
  return {
    url,
    bandwidth,
    width: resolution ? Number(resolution[1]) : undefined,
    height,
    codecs: attrs.CODECS,
    audioGroupId: attrs.AUDIO,
    label: height ? `${height}p` : attrs.NAME ?? `${Math.round(bandwidth / 1000)} kbps`
  };
}

function parseKey(attrs: Attributes, baseUrl: string): HlsKeyInfo {
  if (attrs.METHOD === 'NONE') return { method: 'NONE' };
  if (attrs.METHOD !== 'AES-128' || (attrs.KEYFORMAT ?? 'identity') !== 'identity') {
    return { method: 'UNSUPPORTED' };
  }
  return {
    method: 'AES-128',
    uri: attrs.URI ? new URL(attrs.URI, baseUrl).href : undefined,
    ivHex: attrs.IV
  };
}

export function parseHlsPlaylist(content: string, baseUrl: string): HlsPlaylist {
  const variants: HlsVariant[] = [];
  const audioTracks: HlsAudioTrack[] = [];
  const segments: HlsSegment[] = [];
  let pendingVariant: Attributes | undefined;
  let targetDuration = 0;
  let mediaSequence = 0;
  let isEndList = false;
  let hasUnsupportedEncryption = false;
  let key: HlsKeyInfo = { method: 'NONE' };
  let initUrl: string | undefined;
  let byteRange: HlsSegment['byteRange'];
  let duration = 0;

  for (const rawLine of content.split(/\r\n?|\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (!line.startsWith('#')) {
      const url = new URL(line, baseUrl).href;
      if (pendingVariant) {
        variants.push(parseVariant(pendingVariant, url));
        pendingVariant = undefined;
      } else {
        segments.push({ url, duration, sequence: mediaSequence + segments.length, key: { ...key }, byteRange, initUrl });
        duration = 0;
        byteRange = undefined;
      }
      continue;
    }

    const tag = line.split(':', 1)[0];
    const value = line.slice(tag.length + 1).trim();
    switch (tag) {
      case '#EXT-X-STREAM-INF':
        pendingVariant = attributes(value);
        break;
      case '#EXT-X-MEDIA': {
        const attrs = attributes(value);
        if (attrs.TYPE !== 'AUDIO') break;
        audioTracks.push({
          groupId: attrs['GROUP-ID'] ?? '',
          name: attrs.NAME ?? attrs.LANGUAGE ?? '',
          language: attrs.LANGUAGE,
          url: attrs.URI ? new URL(attrs.URI, baseUrl).href : undefined,
          isDefault: attrs.DEFAULT === 'YES'
        });
        break;
      }
      case '#EXT-X-TARGETDURATION':
        targetDuration = Number(value) || 0;
        break;
      case '#EXT-X-MEDIA-SEQUENCE':
        mediaSequence = Number(value) || 0;
        break;
      case '#EXT-X-MAP': {
        const { URI } = attributes(value);
        initUrl = URI ? new URL(URI, baseUrl).href : undefined;
        break;
      }
      case '#EXT-X-KEY':
        key = parseKey(attributes(value), baseUrl);
        hasUnsupportedEncryption ||= key.method === 'UNSUPPORTED';
        break;
      case '#EXT-X-BYTERANGE': {
        const [length, offset] = value.split('@');
        byteRange = { length: Number(length), offset: offset === undefined ? undefined : Number(offset) };
        break;
      }
      case '#EXTINF':
        duration = Number.parseFloat(value) || 0;
        break;
      case '#EXT-X-ENDLIST':
        isEndList = true;
        break;
    }
  }

  if (variants.length || audioTracks.length) {
    variants.sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || b.bandwidth - a.bandwidth);
    return { kind: 'master', variants, audioTracks };
  }
  return { kind: 'media', targetDuration, mediaSequence, isEndList, segments, hasUnsupportedEncryption };
}
