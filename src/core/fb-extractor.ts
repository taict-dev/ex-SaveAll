export interface FacebookExtractedMedia {
  url: string;
  kind: 'video' | 'audio';
  quality: 'HD' | 'SD' | 'DASH';
  label: string;
  mimeType: string;
  width?: number;
  height?: number;
}

const mp4Quality: Record<string, 'HD' | 'SD' | undefined> = {
  browser_native_hd_url: 'HD',
  playable_url_quality_hd: 'HD',
  hd_src_no_ratelimit: 'HD',
  hd_src: 'HD',
  browser_native_sd_url: 'SD',
  playable_url: 'SD',
  sd_src_no_ratelimit: 'SD',
  sd_src: 'SD'
};

const priority = { HD: 0, SD: 1, DASH: 2 };
const mediaFields = new RegExp(
  String.raw`"(${Object.keys(mp4Quality).join('|')}|dash_manifest(?:_xml_string)?|playable_url_dash|progressive_url)"\s*:\s*("(?:[^"\\]|\\.)*")|<MPD\b[\s\S]*?<\/MPD\s*>`,
  'g'
);

function httpHostname(url: string): string {
  if (!/^https?:\/\/[^\s/?#\\]\S*$/i.test(url)) return '';
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export function isFacebookHost(rawUrl: string): boolean {
  const host = httpHostname(rawUrl);
  return ['facebook.com', 'fb.com', 'fb.watch'].some(domain => host === domain || host.endsWith('.' + domain));
}

export function hasFacebookMediaMarker(text: string): boolean {
  return /playable_url|browser_native_|hd_src|sd_src|dash_manifest|progressive_url/.test(text);
}

function progressiveQuality(text: string, start: number, length: number): 'HD' | 'SD' {
  const radius = 256;
  const end = start + length;
  const before = text.slice(Math.max(0, start - radius), start).split(/[{}]/).pop();
  const after = text.slice(end, end + radius).split(/[{}]/, 1)[0];
  return /"quality"\s*:\s*"HD"|(?:^|\D)(?:1080|720)(?!\d)/i.test(`${before} ${after}`) ? 'HD' : 'SD';
}

function decodeField(quoted: string): string | undefined {
  try {
    // Facebook also escapes ampersands, which JSON does not allow.
    return JSON.parse(quoted.replace(/\\./g, pair => pair === '\\&' ? '&' : pair));
  } catch {
    return undefined;
  }
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#[xX][\da-fA-F]+);/g, (raw, name: string) => {
    if (name[0] !== '#') return entities[name];
    const code = Number(name.slice(1).replace(/^x/i, '0x'));
    return code <= 0x10ffff ? String.fromCodePoint(code) : raw;
  });
}

type Attributes = Record<string, string | undefined>;

function readAttributes(text: string): Attributes {
  const attrs: Attributes = Object.create(null);
  for (const [, key, double, single] of text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[key] = decodeXml(double ?? single);
  }
  return attrs;
}

function dimension(value?: string): number | undefined {
  const size = Number(value);
  return Number.isSafeInteger(size) && size > 0 ? size : undefined;
}

function dashTrack(url: string, attrs: Attributes): FacebookExtractedMedia {
  const width = dimension(attrs.width);
  const height = dimension(attrs.height);
  const audio = /^audio\//i.test(attrs.mimeType ?? '') ||
    /^audio(?:\b|_)/i.test(attrs.FBQualityLabel ?? '') ||
    attrs.codecs?.split(',').every(codec => /^(mp4a|aac|opus|ac-3|ec-3|vorbis|flac|mp3)(\.|$)/i.test(codec.trim()));
  const kind = audio ? 'audio' : 'video';
  return {
    url,
    kind,
    quality: 'DASH',
    label: audio ? 'Audio' : height ? `${height}p` : 'DASH',
    mimeType: attrs.mimeType || `${kind}/mp4`,
    ...(width && { width }),
    ...(height && { height })
  };
}

function* dashMedia(xml: string): Generator<FacebookExtractedMedia> {
  const tags = /<!--[\s\S]*?-->|<(\/?)(AdaptationSet|Representation)\b([^<>]*)>|<BaseURL\b[^<>]*>([^<]*)<\/BaseURL\s*>/g;
  let parent: Attributes = {};
  let representation: Attributes | undefined;

  for (const [, closing, tag, body, base] of xml.matchAll(tags)) {
    if (tag) {
      const attrs = closing || body.endsWith('/') ? undefined : readAttributes(body);
      if (tag === 'AdaptationSet') parent = attrs ?? {};
      representation = tag === 'Representation' && attrs ? { ...parent, ...attrs } : undefined;
    } else if (representation && base) {
      yield dashTrack(decodeXml(base).trim(), representation);
    }
  }
}

function compareMedia(a: FacebookExtractedMedia, b: FacebookExtractedMedia): number {
  return priority[a.quality] - priority[b.quality] || (b.height ?? 0) - (a.height ?? 0);
}

export function extractFacebookMediaFromText(text: string): FacebookExtractedMedia[] {
  if (!hasFacebookMediaMarker(text)) return [];

  const media = new Map<string, FacebookExtractedMedia>();
  function add(item: FacebookExtractedMedia): void {
    if (!httpHostname(item.url)) return;
    const key = `${item.kind}:${item.url}`;
    const previous = media.get(key);
    if (!previous || compareMedia(item, previous) < 0) media.set(key, item);
  }

  for (const entry of text.matchAll(mediaFields)) {
    const [match, field, quoted] = entry;
    const value = field ? decodeField(quoted) : match;
    if (!value) continue;
    const progressive = field === 'progressive_url';
    const quality = progressive ? progressiveQuality(text, entry.index, match.length) : mp4Quality[field];
    if (quality) {
      const label = progressive ? 'MP4' : `${quality} MP4`;
      add({ url: value, kind: 'video', quality, label, mimeType: 'video/mp4' });
    } else if (field === 'playable_url_dash' && !/^\s*<|<MPD\b/.test(value)) {
      add({ url: value, kind: 'video', quality: 'DASH', label: 'DASH', mimeType: 'application/dash+xml' });
    } else {
      for (const track of dashMedia(value)) add(track);
    }
  }
  return [...media.values()].sort(compareMedia);
}
